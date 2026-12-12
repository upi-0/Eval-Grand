"""X (formerly Twitter) scraper, built on Selenium.

Location : services/crawler/scraper/x.py
Sibling  : instagram.py (same contract, different technique)

PURPOSE
-------
Collect public posts from X and hand them to the crawler pipeline as
``PostInformation`` objects, exactly like ``InstagramScraper`` does. Two entry
points are supported (both defined by ``Scraper`` in ``_base.py``):

    seeds_from_tag(tag, amount)    posts for a hashtag, newest first
    seeds_from_user(user, amount)  posts on a profile page

STRUCTURE (deliberately the same as instagram.py)
-------------------------------------------------
    instagram.py                        x.py
    ----------------------------------  ----------------------------------------
    constants (SESSION_FILE, ...)       constants (AUTH_TOKEN_FILE, ...) + Selectors
    get_client()                        get_driver()      -> ready, logged-in browser
    InstagramScraper                    XScraper
      .__init__   client = get_client()   .__init__   driver = get_driver()
      ._fetch_hashtag_medias()            ._fetch_hashtag_tweets() / ._fetch_user_tweets()
      .seeds_from_tag()                   .seeds_from_tag() / .seeds_from_user()
    Media (instagrapi's model)          Tweet + _parse_tweet() (X has no library,
                                        so we read the model from the page)

HOW IT WORKS
------------
Instagram has a usable client library (instagrapi). X does not, so we drive a
real Chrome browser and read what is rendered on the page:

    1. Start Chrome and log in by injecting the ``auth_token`` cookie
                                                     -> get_driver()
    2. Open a search / profile URL                   -> _fetch_tweets()
    3. Scroll, and on EVERY scroll read the tweets
       that are on screen                            -> _fetch_tweets()
    4. Convert each tweet to ``PostInformation``     -> _to_post()

Why step 3 reads on every scroll: X "virtualizes" its timeline, meaning tweets
that scroll far out of view are REMOVED from the page. Reading only once at the
end would lose most of the tweets.

SETUP
-----
    pip install selenium            (Chrome must be installed; Selenium >= 4.6
                                     downloads the matching driver by itself)

    Get your auth token: log in to x.com in a browser -> F12 -> Application ->
    Cookies -> https://x.com -> copy the value of ``auth_token``. Provide it in
    ONE of these ways (checked in this order):

        1. environment variable  X_AUTH_TOKEN   (a ``.env`` file works too,
           because bob.py calls load_dotenv() at import time)
        2. a file named          .x_auth_token  (in the working directory)

    Never commit the token: it is as sensitive as a password. Make sure
    ``.env`` and ``.x_auth_token`` are listed in .gitignore.

    Optional: set X_HEADLESS=0 to watch the browser while debugging.

USAGE
-----
    with XScraper() as scraper:                 # closes Chrome automatically
        for post in scraper.seeds_from_tag("#jakarta", amount=10):
            print(post.url, post.caption)

    ``seeds_from_*`` are generators: nothing is scraped until you iterate them.

OUTPUT CONTRACT
---------------
Each ``PostInformation`` has:

    source         "x:tags" or "x:users"
    url            link to the tweet
    taken_at       ISO 8601 string, e.g. "2026-12-07T01:10:00.000Z"
    caption        the tweet text (may be an empty string)
    thumbnail_bob  URL of the first photo / video poster, or None if the
                   tweet has no media (common on X, unlike Instagram!)
    metadata       dict, see ``Tweet.to_metadata``. It reuses the Instagram key
                   names (rank, id, url, taken_at, username, full_name,
                   like_count, comment_count, caption_text, thumbnail_url) so
                   downstream code can treat both platforms the same, plus
                   X-only keys (repost_count, view_count, ...).

MAINTENANCE (read this when the scraper suddenly returns nothing)
-----------------------------------------------------------------
X has no public API for this and changes its page markup without notice.
Everything that depends on the markup lives in ``Selectors`` (and in the
"Parsing" section's patterns) so a breakage is usually fixed there. To debug,
run ``debug_x.py``, or set X_HEADLESS=0, open DevTools on a tweet and compare
it with ``Selectors``.

KNOWN LIMITATIONS
-----------------
    * Scraping may violate X's Terms of Service. Use a dedicated account,
      never your personal one: it can be rate limited or suspended.
    * The browser UI language is forced to English because metric labels
      ("12 likes") are parsed from English text.
    * Pinned and reposted tweets can appear in profile results (reposts are
      flagged with ``is_repost`` in the metadata).
    * ``seeds_from_user`` returns what the profile shows (pinned tweet first,
      then newest), not a guaranteed chronological list.
"""

from __future__ import annotations

import os
import random
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Optional
from urllib.parse import quote, unquote, urlparse

from selenium import webdriver
from selenium.common.exceptions import (
    StaleElementReferenceException,
    TimeoutException,
)
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.remote.webdriver import WebDriver
from selenium.webdriver.remote.webelement import WebElement
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

from ._base import Scraper
from ..output import PostInformation


# =============================================================================
# Configuration
# =============================================================================

BASE_URL = "https://x.com"

# Credentials (the counterpart of IG_SESSIONID / .sessionid in instagram.py):
# environment variable first, then the file.
ENV_AUTH_TOKEN = "X_AUTH_TOKEN"
AUTH_TOKEN_FILE = Path(".x_auth_token")

# Set X_HEADLESS=0 to see the browser window (useful for debugging).
ENV_HEADLESS = "X_HEADLESS"

# Timing. Random pauses between scrolls make the traffic look less robotic
# (this plays the same role as ``cl.delay_range`` in instagram.py).
PAGE_TIMEOUT = 20                 # seconds to wait for a page or an element
LOGIN_TIMEOUT = 30                # seconds to wait for X to settle after login (slower)
SCROLL_DELAY_RANGE = (1.5, 3.0)   # random pause (seconds) after each scroll
SCROLL_STEP_RATIO = 0.8           # scroll this fraction of the window height
MAX_IDLE_SCROLLS = 6              # give up after this many scrolls with no new tweet

# Wording that is recognised on the page (the UI language is forced to English).
REPOST_WORD = "reposted"          # first line of a repost card: "Alice reposted"


class Selectors:
    """Every CSS selector that depends on X's markup, in one place.

    If X changes its page and the scraper returns nothing, start here.
    """

    # NOTE: X removed most ``data-testid`` attributes from its pages (checked on
    # 2026-12-08: only SearchBox_Search_Input and premium-signup-tab were left).
    # So these selectors rely on page STRUCTURE (tags, links, lang, role) instead.
    TWEET = "article"                                    # one tweet card
    STATUS_LINK = 'a[href*="/status/"]'                  # links to /<user>/status/<id>
    TIMESTAMP = "time"                                   # <time datetime="..."> (inside a status link)
    TWEET_TEXT = "div[lang]"                             # the tweet text block carries a lang attribute
    PROFILE_LINK = 'a[href="/{username}"]'               # template: link to a user's profile (its text = display name)
    PHOTO = 'img[src*="pbs.twimg.com/media"]'            # attached photos (not avatars)
    VIDEO = "video"                                      # attached video (poster image)
    METRICS = 'div[role="group"]'                        # bar holding like/repost/... counts (aria-label)
    # Elements shown only to a logged-in user. This is a CSS selector LIST (comma
    # separated): matching ANY one of them counts as logged in. Several are listed
    # on purpose, because X renames or hides some of them depending on window size.
    LOGGED_IN_MARKER = ", ".join([
        '[data-testid="SideNav_AccountSwitcher_Button"]',   # account button (bottom of sidebar)
        '[data-testid="AppTabBar_Home_Link"]',              # "Home" link in the sidebar
        '[data-testid="SideNav_NewTweet_Button"]',          # "Post" button in the sidebar
        'a[href="/compose/post"]',                          # compose link
    ])


class XLoginError(RuntimeError):
    """Raised when the auth token is missing, invalid or expired."""


# =============================================================================
# Data model
# =============================================================================

@dataclass
class Tweet:
    """One tweet as read from the page. Internal to this module.

    The counterpart of ``Media`` (instagrapi) in instagram.py. Kept separate
    from ``PostInformation`` so that "what X gave us" and "what the pipeline
    expects" stay two distinct, easy-to-read steps.

    Counts are ``None`` only when the whole metrics bar was not found; X omits
    zero counts from it, so those are filled with 0 (see ``_parse_metrics``).
    """

    id: str
    url: str
    taken_at: str                    # ISO 8601, UTC (from <time datetime>, else decoded from the id)
    username: str                    # handle without "@"
    full_name: Optional[str]
    text: str
    media_urls: list[str] = field(default_factory=list)
    is_repost: bool = False
    like_count: Optional[int] = None
    reply_count: Optional[int] = None
    repost_count: Optional[int] = None
    view_count: Optional[int] = None
    bookmark_count: Optional[int] = None

    @property
    def thumbnail_url(self) -> Optional[str]:
        """First photo / video poster, or None for text-only tweets."""
        return self.media_urls[0] if self.media_urls else None

    def to_metadata(self, rank: int) -> dict:
        """Build the ``PostInformation.metadata`` dict.

        Keys shared with instagram.py come first; X-only keys come after.
        ``comment_count`` is the number of replies (X's equivalent).
        """
        return {
            # --- shared with Instagram ---------------------------------
            "rank": rank,
            "id": self.id,
            "url": self.url,
            "taken_at": self.taken_at,
            "username": self.username,
            "full_name": self.full_name,
            "like_count": self.like_count,
            "comment_count": self.reply_count,
            "caption_text": self.text,
            "thumbnail_url": self.thumbnail_url,
            # --- X only ------------------------------------------------
            "repost_count": self.repost_count,
            "view_count": self.view_count,
            "bookmark_count": self.bookmark_count,
            "media_urls": self.media_urls,
            "is_repost": self.is_repost,
        }


# =============================================================================
# Browser and login
# =============================================================================

def _start_chrome() -> WebDriver:
    """Start a Chrome window (or headless Chrome) with settings that suit scraping."""
    options = Options()

    if os.environ.get(ENV_HEADLESS, "1") != "0":
        options.add_argument("--headless=new")
    options.add_argument("--window-size=1280,1600")  # tall window = more tweets per screen

    # Force an English UI: metric labels such as "12 likes" are parsed as English.
    options.add_argument("--lang=en-US")
    options.add_experimental_option("prefs", {"intl.accept_languages": "en-US,en"})

    # Reduce obvious automation fingerprints.
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_experimental_option("excludeSwitches", ["enable-automation"])

    driver = webdriver.Chrome(options=options)
    driver.set_page_load_timeout(PAGE_TIMEOUT * 2)
    return driver


def load_auth_token() -> str:
    """Read the ``auth_token`` cookie value (environment first, then file)."""
    token = os.environ.get(ENV_AUTH_TOKEN)
    if not token and AUTH_TOKEN_FILE.exists():
        token = AUTH_TOKEN_FILE.read_text(encoding="utf-8").strip()

    if not token:
        raise XLoginError(
            f"Missing credentials. Set {ENV_AUTH_TOKEN} or put the auth_token "
            f"cookie value in {AUTH_TOKEN_FILE}."
        )
    return unquote(token)  # browsers sometimes show the cookie URL-encoded


def _is_logged_in(driver: WebDriver) -> bool:
    return bool(driver.find_elements(By.CSS_SELECTOR, Selectors.LOGGED_IN_MARKER))


def _on_home(driver: WebDriver) -> bool:
    """True while the browser is still on x.com/home (i.e. not redirected away)."""
    return urlparse(driver.current_url).path.startswith("/home")


def login(driver: WebDriver) -> None:
    """Log in by injecting the ``auth_token`` cookie.

    Same idea as ``login_by_sessionid`` in instagram.py: no password, no 2FA
    prompt, no login form to automate. X issues the companion ``ct0`` cookie
    by itself once the page loads.

    Raises:
        XLoginError: token missing, invalid or expired.
    """
    token = load_auth_token()
    print("Logging in via auth_token...")

    # Selenium only accepts a cookie for the site that is currently open,
    # so load the domain first.
    driver.get(BASE_URL)
    driver.add_cookie({
        "name": "auth_token",
        "value": token,
        "domain": ".x.com",
        "path": "/",
        "secure": True,
    })

    # X is a single-page app: after the page loads it may still redirect a
    # logged-out visitor away from /home. Wait until we SEE the logged-in UI
    # or get redirected somewhere else (login page, /i/flow, landing page...).
    driver.get(f"{BASE_URL}/home")
    try:
        WebDriverWait(driver, LOGIN_TIMEOUT).until(
            lambda d: _is_logged_in(d) or not _on_home(d)
        )
    except TimeoutException:
        pass  # decided by the checks below

    if _is_logged_in(driver):
        return

    if _on_home(driver):
        # Still on /home (so X did NOT reject the token) but none of the known
        # markers were found: X most likely changed its markup. Carry on and let
        # the scraping step report a clear problem if the page really is unusable.
        print(
            "Warning: login looks OK (still on /home) but no logged-in element was "
            "recognised. If scraping returns nothing, update Selectors.LOGGED_IN_MARKER."
        )
        return

    raise XLoginError(
        "Login failed: X redirected away from /home "
        f"(now at {driver.current_url}). The auth_token is invalid or expired, "
        "or X is asking for a verification step: open that page in the browser to see."
    )


def get_driver() -> WebDriver:
    """Return a browser that is already logged in to X.

    The counterpart of ``get_client()`` in instagram.py: one call gives a
    ready-to-use session. Raises ``XLoginError`` if the login does not work
    (the browser is closed first, so no orphan Chrome stays behind).
    """
    driver = _start_chrome()
    try:
        login(driver)
    except Exception:
        driver.quit()
        raise
    return driver


# =============================================================================
# Parsing (page elements -> Tweet). Helpers are listed in the order that
# _parse_tweet() uses them, so the section reads top to bottom.
# =============================================================================

# The tweet's own link looks like  https://x.com/<user>/status/<id>  and nothing
# more. Links such as .../status/<id>/photo/1 or .../analytics do not match.
_STATUS_HREF = re.compile(r"^(?:https?://[^/]+)?/([^/?#]+)/status/(\d+)/?(?:[?#].*)?$")

# Tweet ids are "snowflake" ids; their upper bits count milliseconds since this
# moment (2010-11-04), which lets us decode the posting time from the id alone.
_TWITTER_EPOCH_MS = 1_288_834_974_657

# Matches pieces of the metrics bar label, which reads like:
#   "12 replies, 34 reposts, 56 likes, 7 bookmarks, 1.2K views"
_METRIC_PATTERN = re.compile(
    r"([\d.,]+\s*[KMB]?)\s+(repl|repost|like|view|bookmark)", re.IGNORECASE
)
_METRIC_FIELDS = {          # first letters of the word -> Tweet field
    "repl": "reply_count",
    "repost": "repost_count",
    "like": "like_count",
    "view": "view_count",
    "bookmark": "bookmark_count",
}
_SUFFIX_MULTIPLIER = {"K": 1_000, "M": 1_000_000, "B": 1_000_000_000}


def _find_status_link(article: WebElement) -> Optional[tuple[WebElement, str, str]]:
    """Find the link that identifies the tweet: ``(element, username, tweet_id)``.

    The first matching link in the card is the tweet's own (the header
    timestamp); a quoted tweet, if any, comes later. Ads and placeholders have
    no such link, which is how they get skipped.
    """
    for link in article.find_elements(By.CSS_SELECTOR, Selectors.STATUS_LINK):
        match = _STATUS_HREF.match(link.get_attribute("href") or "")
        if match:
            return link, match.group(1), match.group(2)
    return None


def _taken_at_from_id(tweet_id: str) -> str:
    """Decode the posting time from the tweet id (ISO 8601, UTC).

    Exact, and independent of the page markup, so it is the fallback when the
    <time> element is missing (as seen on 2026-12-08).
    """
    millis = (int(tweet_id) >> 22) + _TWITTER_EPOCH_MS
    moment = datetime.fromtimestamp(millis / 1000, tz=timezone.utc)
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _parse_taken_at(article: WebElement, link: WebElement, tweet_id: str) -> str:
    """ISO 8601 time: from <time datetime> if present, otherwise from the id."""
    candidates = link.find_elements(By.CSS_SELECTOR, Selectors.TIMESTAMP)
    candidates += article.find_elements(By.CSS_SELECTOR, Selectors.TIMESTAMP)
    for el in candidates:
        value = el.get_attribute("datetime")
        if value:
            return value
    return _taken_at_from_id(tweet_id)


def _parse_full_name(article: WebElement, username: str) -> Optional[str]:
    """Display name = text of the first profile link (/<username>) that has text."""
    selector = Selectors.PROFILE_LINK.format(username=username)
    for link in article.find_elements(By.CSS_SELECTOR, selector):
        name = link.text.split("\n")[0].strip()
        if name and not name.startswith("@"):
            return name
    return None


def _parse_media_urls(article: WebElement) -> list[str]:
    """Photo URLs (at large size) followed by video poster images."""
    urls: list[str] = []
    for img in article.find_elements(By.CSS_SELECTOR, Selectors.PHOTO):
        src = img.get_attribute("src")
        if src:
            urls.append(re.sub(r"name=\w+", "name=large", src))  # ask for the big version
    for video in article.find_elements(By.CSS_SELECTOR, Selectors.VIDEO):
        poster = video.get_attribute("poster")
        if poster:
            urls.append(poster)
    return urls


def _to_int(text: str) -> Optional[int]:
    """Convert "1,234" -> 1234 and "1.2K" -> 1200. Returns None if unparsable."""
    text = text.replace(" ", "").replace(",", "").upper()
    multiplier = _SUFFIX_MULTIPLIER.get(text[-1:], 1)
    if multiplier != 1:
        text = text[:-1]
    try:
        return int(float(text) * multiplier)
    except ValueError:
        return None


def _parse_metrics(label: Optional[str]) -> dict[str, Optional[int]]:
    """Turn the metrics bar label into ``{field_name: count}``.

    Every field is always present. X leaves a metric OUT of the label when it
    is zero (observed: a fresh tweet reads just "50 views"), so:

        * label has at least one metric -> a missing metric means 0
        * no label at all (not found)   -> every metric is ``None`` (unknown)
    """
    counts = {name: None for name in _METRIC_FIELDS.values()}
    for number, word in _METRIC_PATTERN.findall(label or ""):
        counts[_METRIC_FIELDS[word.lower()]] = _to_int(number)

    if any(value is not None for value in counts.values()):
        return {name: (0 if value is None else value) for name, value in counts.items()}
    return counts


def _parse_tweet(article: WebElement) -> Optional[Tweet]:
    """Read one tweet card. Returns None for ads and other non-tweet cards."""
    found = _find_status_link(article)
    if found is None:
        return None
    link, username, tweet_id = found

    text_els = article.find_elements(By.CSS_SELECTOR, Selectors.TWEET_TEXT)
    metrics_els = article.find_elements(By.CSS_SELECTOR, Selectors.METRICS)

    # A repost shows a first line like "Alice reposted" above the original tweet.
    # ("Pinned" uses the same spot, which is why we check the wording.)
    first_line = (article.text or "").split("\n")[0].lower()

    return Tweet(
        id=tweet_id,
        url=f"{BASE_URL}/{username}/status/{tweet_id}",
        taken_at=_parse_taken_at(article, link, tweet_id),
        username=username,
        full_name=_parse_full_name(article, username),
        text=text_els[0].text if text_els else "",
        media_urls=_parse_media_urls(article),
        is_repost=REPOST_WORD in first_line,
        # The metrics bar is the last role="group" in the card.
        **_parse_metrics(metrics_els[-1].get_attribute("aria-label") if metrics_els else None),
    )


# =============================================================================
# Scraper
# =============================================================================

class XScraper(Scraper):
    """Scrapes X through a real Chrome browser. See the module docstring."""

    driver: WebDriver

    # ---- lifecycle --------------------------------------------------------

    def __init__(self):
        super().__init__()
        self.driver = get_driver()

    def close(self) -> None:
        """Close the browser. Safe to call more than once."""
        try:
            self.driver.quit()
        except Exception:
            pass

    def __enter__(self) -> "XScraper":
        return self

    def __exit__(self, *exc_info) -> None:
        self.close()

    # ---- public API (the contract defined in _base.py) --------------------

    def seeds_from_tag(self, tag, amount=5) -> Iterable[PostInformation]:
        tweets = self._fetch_hashtag_tweets(tag, amount=amount)
        for rank, tweet in enumerate(tweets, 1):
            yield self._to_post(tweet, rank, source="x:tags")

    def seeds_from_user(self, user, amount=5) -> Iterable[PostInformation]:
        tweets = self._fetch_user_tweets(user, amount=amount)
        for rank, tweet in enumerate(tweets, 1):
            yield self._to_post(tweet, rank, source="x:users")

    # ---- fetching (the counterpart of _fetch_hashtag_medias) --------------

    def _fetch_hashtag_tweets(self, tag: str, amount: int = 5) -> list[Tweet]:
        """Latest tweets for a hashtag, newest first. ``tag`` may have a '#'."""
        clean_tag = tag.lstrip("#").strip()
        # f=live selects the "Latest" tab; the default is "Top".
        url = f"{BASE_URL}/search?q={quote('#' + clean_tag)}&src=typed_query&f=live"
        tweets = self._fetch_tweets(url, amount)

        # The "Latest" tab is only ROUGHLY chronological (seen on 30 posts), so
        # sort explicitly, as instagram.py does. All taken_at values share one
        # ISO format, so sorting the strings is the same as sorting the dates.
        tweets.sort(key=lambda t: t.taken_at, reverse=True)
        return tweets

    def _fetch_user_tweets(self, user: str, amount: int = 5) -> list[Tweet]:
        """Tweets shown on a profile (pinned first, then newest). ``user`` may have an '@'."""
        clean_user = user.lstrip("@").strip()
        return self._fetch_tweets(f"{BASE_URL}/{clean_user}", amount)

    def _fetch_tweets(self, url: str, amount: int) -> list[Tweet]:
        """Open ``url``, scroll, and return up to ``amount`` unique tweets."""
        self.driver.get(url)
        if not self._wait_for_first_tweet(url):
            return []

        collected: dict[str, Tweet] = {}  # keyed by id: removes duplicates, keeps order
        idle_scrolls = 0
        while len(collected) < amount and idle_scrolls < MAX_IDLE_SCROLLS:
            found_new = self._read_visible_tweets(collected)
            idle_scrolls = 0 if found_new else idle_scrolls + 1

            if len(collected) >= amount:
                break
            self._scroll_down()

        return list(collected.values())[:amount]

    def _wait_for_first_tweet(self, url: str) -> bool:
        try:
            WebDriverWait(self.driver, PAGE_TIMEOUT).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, Selectors.TWEET))
            )
            return True
        except TimeoutException:
            print(
                f"Warning: no tweets found at {url} (account missing or protected, "
                "rate limited, or X changed its markup: check Selectors)."
            )
            return False

    def _read_visible_tweets(self, collected: dict[str, Tweet]) -> bool:
        """Parse the tweets currently on screen into ``collected``.

        Returns True if at least one NEW tweet was added.
        """
        before = len(collected)
        for article in self.driver.find_elements(By.CSS_SELECTOR, Selectors.TWEET):
            try:
                tweet = _parse_tweet(article)
            except StaleElementReferenceException:
                continue  # X removed this card while we were reading it
            except Exception as exc:
                print(f"Warning: skipping malformed tweet node: {exc}")
                continue

            if tweet and tweet.id not in collected:
                collected[tweet.id] = tweet
        return len(collected) > before

    def _scroll_down(self) -> None:
        self.driver.execute_script(
            f"window.scrollBy(0, window.innerHeight * {SCROLL_STEP_RATIO});"
        )
        time.sleep(random.uniform(*SCROLL_DELAY_RANGE))

    # ---- conversion (Tweet -> PostInformation) ----------------------------

    @staticmethod
    def _to_post(tweet: Tweet, rank: int, source: str) -> PostInformation:
        """Build the pipeline's ``PostInformation`` from one ``Tweet``."""
        return PostInformation(
            source=source,
            url=tweet.url,
            taken_at=tweet.taken_at,
            caption=tweet.text,
            thumbnail_bob=tweet.thumbnail_url,
            metadata=tweet.to_metadata(rank),
        ).fill_followed_tags()

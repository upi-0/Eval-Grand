import html as html_lib
import json
import logging
import os
import re
import sys
import hashlib
import threading

from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any, Iterable, Optional
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from instagrapi import Client
from instagrapi.extractors import extract_media_v1
from instagrapi.types import Media
from ._base import ScrapeData, Scraper
from ..output import *

logger = logging.getLogger(__name__)

SESSION_FILE = Path("session.json")
SESSIONID_FILE = Path(".sessionid")
INSTAGRAM_COOKIE_DOMAIN = ".instagram.com"

# Instagram's current Relay doc_id for Hashtag / Keyword Search Explore Grid
KEYWORD_SEARCH_EXPLORE_DOC_ID = "30002314729354907"

_CACHED_CLIENTS: dict[str, Client] = {}
_SESSION_LOCK = threading.Lock()
_SESSION_INDEX = 0


def _has_session_auth(cl: Client) -> bool:
    return bool(cl.sessionid or cl.cookie_dict or cl.authorization_data)


def _configure_transport(cl: Client, proxy: Optional[str], tls_verify: bool | str) -> None:
    if proxy:
        # nimper-proxy terminates TLS over HTTP/1.1 locally and impersonates HTTP/2/3 upstream.
        # instagrapi's default curl private transport forces HTTP/2 prior knowledge to the proxy,
        # which causes: ConnectionError: curl private transport failed (HTTPError).
        cl.set_retry_config(
            private_transport="requests",
            public_transport="requests",
        )
        cl.set_proxy(proxy)
    cl.set_tls_verify(tls_verify)


ef _load_session_ids() -> list[str]:
    """Load daftar session_id dari IG_SESSIONIDS, IG_SESSIONID, atau SESSIONID_FILE."""
    raw_items: list[str] = []

    env_multi = os.environ.get("IG_SESSIONIDS", "")
    if env_multi:
        raw_items.extend(part.strip() for part in env_multi.replace("\n", ",").split(","))

    env_single = os.environ.get("IG_SESSIONID", "").strip()
    if env_single:
        raw_items.append(env_single)

    if not raw_items and SESSIONID_FILE.exists():
        for line in SESSIONID_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                raw_items.append(line)

    seen: set[str] = set()
    result: list[str] = []
    for item in raw_items:
        if item and item not in seen:
            seen.add(item)
            result.append(item)
    return result


def _next_session_id(exclude: Optional[str] = None) -> Optional[str]:
    """Ambil session_id berikutnya secara round-robin (thread-safe)."""
    global _SESSION_INDEX
    pool = _load_session_ids()
    if not pool:
        return None

    with _SESSION_LOCK:
        for _ in range(len(pool)):
            sid = pool[_SESSION_INDEX % len(pool)]
            _SESSION_INDEX = (_SESSION_INDEX + 1) % len(pool)
            if exclude is None or sid != exclude or len(pool) == 1:
                return sid
        return pool[0]


def _session_key(sessionid: str) -> str:
    """Hash pendek untuk cache key & nama file session per akun."""
    return hashlib.sha256(unquote(sessionid).encode("utf-8")).hexdigest()[:12]


def _session_file_for(key: str) -> Path:
    return SESSION_FILE.with_name(f"{SESSION_FILE.stem}_{key}{SESSION_FILE.suffix}")


def get_client(
    force_refresh: bool = False,
    proxy: Optional[str] = None,
    tls_verify: bool | str = False,
    sessionid: Optional[str] = None,
    rotate: bool = False,
) -> Client:
    resolved_proxy = proxy if proxy is not None else os.environ.get("IG_PROXY", "http://localhost:56767")

    target_sid = sessionid
    if target_sid is None:
        if rotate:
            target_sid = _next_session_id()
        else:
            pool = _load_session_ids()
            target_sid = pool[0] if pool else None

    if target_sid:
        key = _session_key(target_sid)
        session_file = _session_file_for(key)

        if not force_refresh and key in _CACHED_CLIENTS and _has_session_auth(_CACHED_CLIENTS[key]):
            return _CACHED_CLIENTS[key]

        cl = Client(
            private_transport="requests" if resolved_proxy else None,
            public_transport="requests" if resolved_proxy else None,
        )
        _configure_transport(cl, resolved_proxy, tls_verify)
        cl.delay_range = [1, 3]

        if not force_refresh and session_file.exists():
            logger.info("[instagram] Loading existing session [%s] from %s", key, session_file)
            try:
                cl.load_settings(session_file)
                # Re-apply proxy/transport/TLS settings because load_settings() restores
                # private_transport and tls_verify from session.json.
                _configure_transport(cl, resolved_proxy, tls_verify)
                if _has_session_auth(cl):
                    _CACHED_CLIENTS[key] = cl
                    return cl
            except Exception as exc:
                logger.warning("[instagram] Failed to load %s: %s", session_file, exc)

        logger.info("[instagram] Logging in via sessionid [%s]", key)
        cl.login_by_sessionid(unquote(target_sid))
        cl.dump_settings(session_file)
        _CACHED_CLIENTS[key] = cl
        return cl

    # Fallback: username + password atau session.json default
    username = os.environ.get("IG_USERNAME")
    password = os.environ.get("IG_PASSWORD")
    verification_code = os.environ.get("IG_2FA_CODE", "")
    fallback_key = f"user_{username}" if username else "default"

    if not force_refresh and fallback_key in _CACHED_CLIENTS and _has_session_auth(_CACHED_CLIENTS[fallback_key]):
        return _CACHED_CLIENTS[fallback_key]

    cl = Client(
        private_transport="requests" if resolved_proxy else None,
        public_transport="requests" if resolved_proxy else None,
    )
    _configure_transport(cl, resolved_proxy, tls_verify)
    cl.delay_range = [1, 3]

    if not force_refresh and SESSION_FILE.exists():
        logger.info("[instagram] Loading existing session from %s", SESSION_FILE)
        try:
            cl.load_settings(SESSION_FILE)
            # Re-apply proxy/transport/TLS settings because load_settings() restores
            # private_transport and tls_verify from session.json.
            _configure_transport(cl, resolved_proxy, tls_verify)
            if _has_session_auth(cl):
                _CACHED_CLIENTS[fallback_key] = cl
                return cl
        except Exception as exc:
            logger.warning("[instagram] Failed to load %s: %s", SESSION_FILE, exc)

    if username and password:
        logger.info("[instagram] Logging in as %s", username)
        cl.login(username, password, verification_code=verification_code)
        cl.dump_settings(SESSION_FILE)
        _CACHED_CLIENTS[fallback_key] = cl
        return cl

    raise RuntimeError(
        "Missing credentials. Set IG_SESSIONIDS / IG_SESSIONID, put sessionids in .sessionid, "
        "or set IG_USERNAME and IG_PASSWORD."
    )


def fetch_hashtag_medias(cl: Client, tag: str, amount: int = 5) -> list[Media]:
    clean_tag = tag.lstrip("#").strip()
    data = cl.public_doc_id_graphql_request(
        doc_id=KEYWORD_SEARCH_EXPLORE_DOC_ID,
        variables={
            "query": f"#{clean_tag}",
            "search_session_id": "",
            "serp_session_id": "",
        },
        url=cl.GRAPHQL_PUBLIC_WEB_API_URL,
        include_lsd=True,
        include_fb_dtsg=True,
    )

    edges = (data.get("xdt_fbsearch__top_serp_graphql") or {}).get("edges") or []
    raw_items = []
    for edge in edges:
        node = edge.get("node") or {}
        for item in node.get("items") or []:
            raw_items.append(item)

    extracted: list[Media] = []
    for item in raw_items:
        try:
            extracted.append(extract_media_v1(item))
        except Exception as exc:
            logger.warning("[instagram] Skipping malformed media node: %s", exc)

    # Sort descending by taken_at so the most recent posts appear first
    extracted.sort(key=lambda m: m.taken_at or 0, reverse=True)
    return extracted[:amount]

def _cookie_to_selenium_dict(cookie: Any, default_domain: str = INSTAGRAM_COOKIE_DOMAIN) -> dict[str, Any]:
    item: dict[str, Any] = {
        "name": str(cookie.name),
        "value": "" if cookie.value is None else str(cookie.value),
        "domain": cookie.domain or default_domain,
        "path": cookie.path or "/",
        "secure": bool(cookie.secure),
    }

    if cookie.expires is not None:
        item["expiry"] = int(cookie.expires)

    http_only = cookie.get_nonstandard_attr("HttpOnly")
    if http_only is None:
        http_only = cookie.get_nonstandard_attr("httponly")
    if http_only:
        item["httpOnly"] = True

    same_site = cookie.get_nonstandard_attr("SameSite") or cookie.get_nonstandard_attr("samesite")
    if same_site in ("Strict", "Lax", "None"):
        item["sameSite"] = same_site

    return item


_POST_PATH_RE = re.compile(r"^/(?:[^/]+/)?(p|reel|tv)/([A-Za-z0-9_-]+)/?(?:\?.*)?$")
_JSON_SCRIPT_RE = re.compile(
    r'<script[^>]*type=["\']application/json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)
_ALT_DATE_RE = re.compile(r"\bon\s+([A-Z][a-z]+\s+\d{1,2},\s+\d{4})\b")
_META_CAPTION_RE = re.compile(r':\s*"(.*)"\s*$', re.DOTALL)
_RESERVED_PROFILE_SLUGS = {
    "explore",
    "p",
    "reel",
    "reels",
    "tv",
    "stories",
    "accounts",
    "direct",
    "developer",
    "about",
    "legal",
}


def _unix_to_iso(value: Any) -> Optional[str]:
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(value, tz=timezone.utc).isoformat()
        except (OSError, OverflowError, ValueError):
            return None
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit():
            return _unix_to_iso(int(text))
        return text or None
    return None


def _parse_alt_date(alt_text: Optional[str]) -> Optional[str]:
    if not alt_text:
        return None
    match = _ALT_DATE_RE.search(alt_text)
    if not match:
        return None
    try:
        dt = datetime.strptime(match.group(1), "%B %d, %Y").replace(tzinfo=timezone.utc)
        return dt.isoformat()
    except ValueError:
        return None


def _extract_caption_from_meta(meta_desc: Optional[str]) -> Optional[str]:
    if not meta_desc:
        return None
    match = _META_CAPTION_RE.search(meta_desc.strip())
    if match:
        return html_lib.unescape(match.group(1)).strip()
    return html_lib.unescape(meta_desc).strip() or None


def _extract_media_dict_fields(node: dict[str, Any]) -> dict[str, Any]:
    fields: dict[str, Any] = {}
    code = node.get("code") or node.get("shortcode")
    if isinstance(code, str) and code:
        fields["code"] = code

    if node.get("pk") is not None:
        fields["pk"] = str(node["pk"])
    if node.get("id") is not None:
        fields["id"] = str(node["id"])

    taken_at = _unix_to_iso(node.get("taken_at") or node.get("taken_at_timestamp"))
    if taken_at:
        fields["taken_at"] = taken_at

    caption_obj = node.get("caption")
    if isinstance(caption_obj, dict) and isinstance(caption_obj.get("text"), str):
        fields["caption"] = caption_obj["text"]
    elif isinstance(caption_obj, str) and caption_obj:
        fields["caption"] = caption_obj
    elif isinstance(node.get("edge_media_to_caption"), dict):
        edges = node["edge_media_to_caption"].get("edges") or []
        if edges and isinstance(edges[0], dict):
            text = (edges[0].get("node") or {}).get("text")
            if isinstance(text, str):
                fields["caption"] = text

    user = node.get("user") or node.get("owner")
    if isinstance(user, dict):
        if user.get("username"):
            fields["username"] = str(user["username"])
        if user.get("full_name"):
            fields["full_name"] = str(user["full_name"])

    thumb_url: Optional[str] = None
    image_versions = node.get("image_versions2")
    if isinstance(image_versions, dict):
        candidates = image_versions.get("candidates") or []
        if candidates and isinstance(candidates[0], dict) and candidates[0].get("url"):
            thumb_url = str(candidates[0]["url"])
    if not thumb_url:
        for key in ("display_uri", "display_url", "thumbnail_src"):
            if isinstance(node.get(key), str) and node[key]:
                thumb_url = node[key]
                break
    if thumb_url:
        fields["thumbnail_url"] = thumb_url

    video_versions = node.get("video_versions")
    if isinstance(video_versions, list) and video_versions:
        first_vid = video_versions[0]
        if isinstance(first_vid, dict) and first_vid.get("url"):
            fields["video_url"] = str(first_vid["url"])
    elif isinstance(node.get("video_url"), str) and node["video_url"]:
        fields["video_url"] = node["video_url"]

    for key in ("media_type", "product_type", "like_count", "comment_count", "accessibility_caption"):
        if node.get(key) is not None:
            fields[key] = node[key]

    return fields


def _merge_media_fields(base: dict[str, Any], incoming: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in incoming.items():
        if value is None or value == "":
            continue
        if key not in merged or merged[key] in (None, ""):
            merged[key] = value
    return merged


def _extract_embedded_json_medias(raw_html: str) -> dict[str, dict[str, Any]]:
    medias_by_code: dict[str, dict[str, Any]] = {}

    def walk(obj: Any) -> None:
        if isinstance(obj, dict):
            code = obj.get("code") or obj.get("shortcode")
            if isinstance(code, str) and code and any(
                k in obj
                for k in (
                    "taken_at",
                    "taken_at_timestamp",
                    "image_versions2",
                    "video_versions",
                    "display_uri",
                    "display_url",
                    "edge_media_to_caption",
                )
            ):
                extracted = _extract_media_dict_fields(obj)
                if extracted.get("code"):
                    existing = medias_by_code.get(code, {})
                    medias_by_code[code] = _merge_media_fields(existing, extracted)
            for value in obj.values():
                if isinstance(value, (dict, list)):
                    walk(value)
        elif isinstance(obj, list):
            for item in obj:
                if isinstance(item, (dict, list)):
                    walk(item)

    for script_body in _JSON_SCRIPT_RE.findall(raw_html):
        if '"code"' not in script_body and '"shortcode"' not in script_body:
            continue
        try:
            parsed = json.loads(script_body)
        except json.JSONDecodeError:
            continue
        walk(parsed)

    return medias_by_code


class _InstagramPageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.meta: dict[str, str] = {}
        self.times: list[str] = []
        self.anchors: list[dict[str, Any]] = []
        self._current_anchor: Optional[dict[str, Any]] = None
        self._anchor_depth: int = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}

        if tag == "meta":
            key = attr_map.get("property") or attr_map.get("name")
            content = attr_map.get("content")
            if key and content:
                self.meta[key.lower()] = content
            return

        if tag == "time":
            dt = attr_map.get("datetime")
            if dt:
                self.times.append(dt)
                if self._current_anchor is not None and not self._current_anchor.get("taken_at"):
                    self._current_anchor["taken_at"] = dt
            return

        if tag == "a":
            href = attr_map.get("href", "")
            if self._current_anchor is None:
                match = _POST_PATH_RE.match(href)
                if match:
                    kind, code = match.group(1), match.group(2)
                    self._current_anchor = {
                        "href": href,
                        "kind": kind,
                        "code": code,
                        "img_src": None,
                        "img_alt": None,
                        "video_src": None,
                        "video_poster": None,
                        "taken_at": None,
                        "labels": [],
                    }
                    self._anchor_depth = 1
                    self.anchors.append(self._current_anchor)
                    return
            else:
                self._anchor_depth += 1
                return

        if self._current_anchor is not None:
            if tag == "img":
                if not self._current_anchor["img_src"] and attr_map.get("src"):
                    self._current_anchor["img_src"] = attr_map["src"]
                if not self._current_anchor["img_alt"] and attr_map.get("alt"):
                    self._current_anchor["img_alt"] = attr_map["alt"]
            elif tag == "video":
                if not self._current_anchor["video_src"] and attr_map.get("src"):
                    self._current_anchor["video_src"] = attr_map["src"]
                if not self._current_anchor["video_poster"] and attr_map.get("poster"):
                    self._current_anchor["video_poster"] = attr_map["poster"]

    def handle_data(self, data: str) -> None:
        if self._current_anchor is not None:
            text = data.strip()
            if text:
                self._current_anchor["labels"].append(text)

    def handle_endtag(self, tag: str) -> None:
        if self._current_anchor is not None and tag == "a":
            self._anchor_depth -= 1
            if self._anchor_depth <= 0:
                self._current_anchor = None
                self._anchor_depth = 0


class InstagramScraper(Scraper):
    client: Client
    _current_sessionid: Optional[str]

    def __init__(self):
        super().__init__()
        self._current_sessionid = None
        self.host = "instagram.com"
        self.switch()  # Otomatis rotate session setiap kali __init__() dipanggil

    def switch(
        self,
        force_refresh: bool = False,
        proxy: Optional[str] = None,
        tls_verify: bool | str = False,
    ) -> Client:
        """Pindah ke session_id berikutnya secara round-robin (dengan failover jika ada session mati)."""
        pool = _load_session_ids()
        if not pool:
            # Fallback ke username/password jika pool kosong
            self.client = get_client(
                force_refresh=force_refresh,
                proxy=proxy,
                tls_verify=tls_verify,
            )
            return self.client

        last_error: Optional[Exception] = None
        for _ in range(len(pool)):
            next_sid = _next_session_id(exclude=self._current_sessionid)
            if not next_sid:
                break
            try:
                self.client = get_client(
                    force_refresh=force_refresh,
                    proxy=proxy,
                    tls_verify=tls_verify,
                    sessionid=next_sid,
                )
                self._current_sessionid = next_sid
                logger.info(
                    "[instagram] Switched active session to [%s] (user_id=%s)",
                    _session_key(next_sid),
                    getattr(self.client, "user_id", None),
                )
                return self.client
            except Exception as exc:
                logger.warning(
                    "[instagram] Session [%s] failed, trying next session: %s",
                    _session_key(next_sid),
                    exc,
                )
                self._current_sessionid = next_sid
                last_error = exc

        raise RuntimeError(f"All {len(pool)} Instagram sessions failed") from last_error

    def _login_cookie(self) -> list[dict[str, Any]]:
        if getattr(self, "client", None) is None or not _has_session_auth(self.client):
            self.switch()

        cookies_by_name: dict[str, dict[str, Any]] = {}
        for session_attr in ("public", "graphql", "private"):
            session = getattr(self.client, session_attr, None)
            jar = getattr(session, "cookies", None)
            if jar is None:
                continue
            for cookie in jar:
                cookies_by_name[cookie.name] = _cookie_to_selenium_dict(cookie)

        if self.client.sessionid and "sessionid" not in cookies_by_name:
            cookies_by_name["sessionid"] = {
                "name": "sessionid",
                "value": str(self.client.sessionid),
                "domain": INSTAGRAM_COOKIE_DOMAIN,
                "path": "/",
                "secure": True,
                "httpOnly": True,
            }

        if self.client.user_id and "ds_user_id" not in cookies_by_name:
            cookies_by_name["ds_user_id"] = {
                "name": "ds_user_id",
                "value": str(self.client.user_id),
                "domain": INSTAGRAM_COOKIE_DOMAIN,
                "path": "/",
                "secure": True,
            }

        return list(cookies_by_name.values())

    def user_url(self, user) -> Iterable[str]:
        return [
            f"/{user}/"
        ]
    
    def _tag_url(self, tag):
        for t in tag:
            yield f"/explore/search/keyword/?q=%23" + t
        

    def _fetch_hashtag_medias(self, tag: str, amount: int = 5) -> list[Media]:
        clean_tag = tag.lstrip("#").strip()
        cl = self.client
        data = cl.public_doc_id_graphql_request(
            doc_id=KEYWORD_SEARCH_EXPLORE_DOC_ID,
            variables={
                "query": f"#{clean_tag}",
                "search_session_id": "",
                "serp_session_id": "",
            },
            url=cl.GRAPHQL_PUBLIC_WEB_API_URL,
            include_lsd=True,
            include_fb_dtsg=True,
        )

        edges = (data.get("xdt_fbsearch__top_serp_graphql") or {}).get("edges") or []
        raw_items = []
        for edge in edges:
            node = edge.get("node") or {}
            for item in node.get("items") or []:
                raw_items.append(item)

        extracted: list[Media] = []
        for item in raw_items:
            try:
                extracted.append(extract_media_v1(item))
            except Exception as exc:
                logger.warning("[instagram] Skipping malformed media node: %s", exc)

        extracted.sort(key=lambda m: m.taken_at or 0, reverse=True)
        return extracted[:amount]        

    def seeds_from_tag(self, tag, amount = 5) -> Iterable[PostInformation]:
        medias = self._fetch_hashtag_medias(tag, amount=amount)
        for idx, m in enumerate(medias, 1):
            post_url = f"https://www.instagram.com/p/{m.code}/"
            item = {
                "rank": idx,
                "id": str(m.id),
                "pk": str(m.pk),
                "code": m.code,
                "url": post_url,
                "taken_at": m.taken_at.isoformat() if m.taken_at else None,
                "username": m.user.username if m.user else None,
                "full_name": m.user.full_name if m.user else None,
                "media_type": m.media_type,
                "like_count": m.like_count,
                "comment_count": m.comment_count,
                "caption_text": m.caption_text,
                "thumbnail_url": str(m.thumbnail_url) if m.thumbnail_url else None,
            }
            
            yield PostInformation(
                source="instagram:tags",
                url=post_url,
                taken_at=item["taken_at"],
                caption=m.caption_text,
                thumbnail_bob=item["thumbnail_url"],
                metadata=item
            ).fill_followed_tags()

    def _scrape(self, data: ScrapeData) -> Iterable[PostInformation]:
        if not data.html:
            return

        parsed_url = urlsplit(data.url or "")
        path = parsed_url.path or ""
        post_match = _POST_PATH_RE.match(path)

        parser = _InstagramPageParser()
        parser.feed(data.html)
        embedded_medias = _extract_embedded_json_medias(data.html)

        # Case 1: Single Instagram post / reel page
        if post_match:
            kind, code = post_match.group(1), post_match.group(2)
            media = embedded_medias.get(code, {})
            meta = parser.meta

            canonical_url = meta.get("og:url") or f"https://www.instagram.com/{kind}/{code}/"
            taken_at = (
                media.get("taken_at")
                or (parser.times[0] if parser.times else None)
                or ""
            )
            caption = (
                media.get("caption")
                or _extract_caption_from_meta(meta.get("og:description") or meta.get("description"))
                or None
            )
            thumbnail = (
                media.get("thumbnail_url")
                or meta.get("og:image")
                or meta.get("twitter:image")
                or media.get("video_url")
                or ""
            )

            metadata: dict[str, Any] = {
                "code": code,
                "url": canonical_url,
                "page_url": data.url,
                "taken_at": taken_at or None,
                "caption_text": caption or None,
                "thumbnail_url": thumbnail or None,
            }
            for key in (
                "id",
                "pk",
                "username",
                "full_name",
                "media_type",
                "product_type",
                "like_count",
                "comment_count",
                "video_url",
                "accessibility_caption",
            ):
                if key in media and media[key] is not None:
                    metadata[key] = media[key]

            yield PostInformation(
                source="instagram:post",
                url=canonical_url,
                taken_at=taken_at,
                caption=caption,
                thumbnail_bob=thumbnail,
                metadata=metadata,
            ).fill_followed_tags()
            return

        # Case 2: Listing / Explore / Tag search / User profile page
        query_params = parse_qs(parsed_url.query)
        search_query = (query_params.get("q") or [""])[0]
        source = "instagram:page"
        page_context: dict[str, Any] = {"page_url": data.url}

        if path.startswith("/explore/search") or path.startswith("/explore/tags"):
            source = "instagram:tags"
            if search_query:
                page_context["query"] = search_query
            elif path.startswith("/explore/tags/"):
                segments = [s for s in path.split("/") if s]
                if len(segments) >= 3:
                    page_context["tag"] = segments[2]
        else:
            segments = [s for s in path.split("/") if s]
            if len(segments) == 1 and segments[0].lower() not in _RESERVED_PROFILE_SLUGS:
                source = "instagram:user"
                page_context["profile_username"] = segments[0]

        seen_codes: set[str] = set()
        for rank, anchor in enumerate(parser.anchors, 1):
            code = anchor["code"]
            if code in seen_codes:
                continue
            seen_codes.add(code)

            kind = anchor["kind"]
            media = embedded_medias.get(code, {})
            post_url = f"https://www.instagram.com/{kind}/{code}/"

            caption = media.get("caption") or None
            alt_text = anchor.get("img_alt") or media.get("accessibility_caption")
            taken_at = (
                media.get("taken_at")
                or anchor.get("taken_at")
                or _parse_alt_date(anchor.get("img_alt"))
                or ""
            )
            thumbnail = (
                media.get("thumbnail_url")
                or anchor.get("img_src")
                or anchor.get("video_poster")
                or anchor.get("video_src")
                or media.get("video_url")
                or ""
            )

            video_url = media.get("video_url") or anchor.get("video_src")
            media_type = media.get("media_type") or ("video" if video_url else "image")

            metadata = {
                "rank": rank,
                "code": code,
                "href": anchor["href"],
                "url": post_url,
                "taken_at": taken_at or None,
                "caption_text": caption or None,
                "thumbnail_url": thumbnail or None,
                "media_type": media_type,
                **page_context,
            }
            if video_url:
                metadata["video_url"] = video_url
            if alt_text:
                metadata["alt_text"] = alt_text
            if anchor.get("labels"):
                metadata["labels"] = anchor["labels"]
            for key in ("id", "pk", "username", "full_name", "product_type", "like_count", "comment_count"):
                if key in media and media[key] is not None:
                    metadata[key] = media[key]

            yield PostInformation(
                source=source,
                url=post_url,
                taken_at=taken_at,
                caption=caption,
                thumbnail_bob=thumbnail,
                metadata=metadata,
            ).fill_followed_tags()

        # Fallback: if DOM had no post anchors, yield any embedded JSON media items
        if not seen_codes and embedded_medias:
            for rank, (code, media) in enumerate(embedded_medias.items(), 1):
                post_url = f"https://www.instagram.com/p/{code}/"
                taken_at = media.get("taken_at") or ""
                caption = media.get("caption") or None
                thumbnail = media.get("thumbnail_url") or media.get("video_url") or ""
                metadata = {
                    "rank": rank,
                    "code": code,
                    "url": post_url,
                    "taken_at": taken_at or None,
                    "caption_text": caption or None,
                    "thumbnail_url": thumbnail or None,
                    **page_context,
                }
                for key in (
                    "id",
                    "pk",
                    "username",
                    "full_name",
                    "media_type",
                    "product_type",
                    "like_count",
                    "comment_count",
                    "video_url",
                    "accessibility_caption",
                ):
                    if key in media and media[key] is not None:
                        metadata[key] = media[key]

                yield PostInformation(
                    source=source,
                    url=post_url,
                    taken_at=taken_at,
                    caption=caption,
                    thumbnail_bob=thumbnail,
                    metadata=metadata,
                ).fill_followed_tags()

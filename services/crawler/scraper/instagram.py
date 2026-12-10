import json
import os
import sys

from typing import Any, Iterable, Optional
from pathlib import Path
from urllib.parse import unquote
from instagrapi import Client
from instagrapi.extractors import extract_media_v1
from instagrapi.types import Media
from ._base import Scraper
from ..output import *

SESSION_FILE = Path("session.json")
SESSIONID_FILE = Path(".sessionid")
INSTAGRAM_COOKIE_DOMAIN = ".instagram.com"

# Instagram's current Relay doc_id for Hashtag / Keyword Search Explore Grid
KEYWORD_SEARCH_EXPLORE_DOC_ID = "30002314729354907"

_CACHED_CLIENT: Optional[Client] = None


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


def get_client(
    force_refresh: bool = False,
    proxy: Optional[str] = None,
    tls_verify: bool | str = False,
) -> Client:
    global _CACHED_CLIENT

    if not force_refresh and _CACHED_CLIENT is not None and _has_session_auth(_CACHED_CLIENT):
        return _CACHED_CLIENT

    resolved_proxy = proxy if proxy is not None else os.environ.get("IG_PROXY", "http://localhost:56767")

    cl = Client(
        private_transport="requests" if resolved_proxy else None,
        public_transport="requests" if resolved_proxy else None,
    )
    _configure_transport(cl, resolved_proxy, tls_verify)
    cl.delay_range = [1, 3]

    if not force_refresh and SESSION_FILE.exists():
        print(f"Loading existing session from {SESSION_FILE}...")
        try:
            cl.load_settings(SESSION_FILE)
            # Re-apply proxy/transport/TLS settings because load_settings() restores
            # private_transport and tls_verify from session.json.
            _configure_transport(cl, resolved_proxy, tls_verify)
            if _has_session_auth(cl):
                _CACHED_CLIENT = cl
                return cl
        except Exception as exc:
            print(f"Warning: failed to load {SESSION_FILE}: {exc}")

    sessionid = os.environ.get("IG_SESSIONID")
    if not sessionid and SESSIONID_FILE.exists():
        sessionid = SESSIONID_FILE.read_text(encoding="utf-8").strip()

    username = os.environ.get("IG_USERNAME")
    password = os.environ.get("IG_PASSWORD")
    verification_code = os.environ.get("IG_2FA_CODE", "")

    if sessionid:
        print("Logging in via sessionid...")
        cl.login_by_sessionid(unquote(sessionid))
        cl.dump_settings(SESSION_FILE)
        _CACHED_CLIENT = cl
        return cl

    if username and password:
        print(f"Logging in as {username}...")
        cl.login(username, password, verification_code=verification_code)
        cl.dump_settings(SESSION_FILE)
        _CACHED_CLIENT = cl
        return cl

    raise RuntimeError(
        "Missing credentials. Set IG_SESSIONID, put sessionid in .sessionid, "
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
            print(f"Warning: skipping malformed media node: {exc}")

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


class InstagramScraper(Scraper):
    client: Client

    def __init__(self):
        super().__init__()
        self.client = get_client()
        self.host = "instagram.com"

    def _login_cookie(self) -> list[dict[str, Any]]:
        if getattr(self, "client", None) is None or not _has_session_auth(self.client):
            self.client = get_client()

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
                print(f"Warning: skipping malformed media node: {exc}")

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

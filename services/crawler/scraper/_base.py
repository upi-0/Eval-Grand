import logging
from typing import (
    Any,
    Iterable
)
from ..output import *
from dataclasses import dataclass

logger = logging.getLogger(__name__)

@dataclass(frozen=True)
class ScrapeData:
    url: str
    html: str
    cookie: list[dict[str, Any]]
    target: str

class Scraper:
    host: str

    def _login_cookie(self) -> list[dict[str, Any]]:
        logger.warning("[scraper] Not implemented: getting login cookie")
        return []

    def seeds_from_tag(self, tag: str, amount: int) -> Iterable[PostInformation]:
        logger.warning("[scraper] Not implemented: seeding from tag")
        return []

    def seeds_from_user(self, user: str, amount: int) -> Iterable[PostInformation]:
        logger.warning("[scraper] Not implemented: seeding from user")
        return []

    def _tag_url(self, tag: list[str]) -> Iterable[str]:
        return []

    def tag_url(self, tag: list[str]) -> list[str]:
        result = []
        for t in self._tag_url(tag):
            result.append(
                f"https://{self.host}" + t
            )
        return result    

    def _scrape(self, data: ScrapeData) -> Iterable[PostInformation]:
        logger.warning("[scraper] Not implemented: scraping page")
        return []

    @property
    def cookie(self):
        return self._login_cookie()

    def scrape(self, data: ScrapeData) -> Iterable[PostInformation]:
        for da in self._scrape(data):
            yield da

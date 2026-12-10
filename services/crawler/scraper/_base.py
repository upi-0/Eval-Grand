from typing import (
    Any,
    Iterable
)
from ..output import *
from dataclasses import dataclass

@dataclass(frozen=True)
class ScrapeData:
    url: str
    html: str
    cookie: list[dict[str, Any]]
    target: str

class Scraper:
    host: str

    def _login_cookie(self) -> list[dict[str, Any]]:
        print("Warning: Not Implemented. Getting login cookie")
        return []

    def seeds_from_tag(self, tag: str, amount: int) -> Iterable[PostInformation]:
        print("Warning: Not Implemented. Seeding from tag")
        return []

    def seeds_from_user(self, user: str, amount: int) -> Iterable[PostInformation]:
        print("Warning: Not Implemented. Seeding from user")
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

    def _scrape(self, data: ScrapeData) -> PostInformation:
        print("Warning: Not Implemented. Seeding from user")
        return []

    @property
    def cookie(self):
        return self._login_cookie()

    # Callback
    def scrape_process(self, browser_output: list[dict]) -> Iterable[PostInformation]:
        for bo in browser_output:
            data = ScrapeData(
                url=bo["url"],
                html=bo["html"],
                cookie=bo["cookie"],
                target=bo["target"]
            )            
            yield self._scrape(data)

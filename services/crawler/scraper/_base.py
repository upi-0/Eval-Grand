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

    def _scrape(self, data: ScrapeData) -> Iterable[PostInformation] | PostInformation:
        print("Warning: Not Implemented. Scraping page")
        return []

    @property
    def cookie(self):
        return self._login_cookie()

    # Callback
    def scrape_process(self, browser_output: dict | list[dict]) -> Iterable[PostInformation]:
        if isinstance(browser_output, dict):
            if "data" in browser_output and isinstance(browser_output["data"], list):
                items = browser_output["data"]
            elif "url" in browser_output and "html" in browser_output:
                items = [browser_output]
            else:
                items = []
        else:
            items = browser_output

        for bo in items:
            data = ScrapeData(
                url=bo["url"],
                html=bo["html"],
                cookie=bo["cookie"],
                target=bo["target"]
            )
            result = self._scrape(data)
            if result is None:
                continue
            if isinstance(result, PostInformation):
                yield result
            else:
                yield from result

from typing import (
    Any,
    Iterable
)
from ..output import *

class Scraper:
    def _login_cookie(self) -> list[dict[str, Any]]:
        print("Warning: Not Implemented. Getting login cookie")
        return []

    def seeds_from_tag(self, tag: str, amount: int) -> Iterable[PostInformation]:
        print("Warning: Not Implemented. Seeding from tag")
        return []

    def seeds_from_user(self, user: str, amount: int) -> Iterable[PostInformation]:
        print("Warning: Not Implemented. Seeding from user")
        return []

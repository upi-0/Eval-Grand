import logging
from typing import (
    Iterable
)
from .output import PostInformation
from .scraper._base import Scraper

from ..bob import BlockObject

logger = logging.getLogger(__name__)
bob = BlockObject()

def pipelinePrint(scraper: Scraper, data: Iterable[PostInformation]) -> Iterable[PostInformation]:
    for d in data:
        d.thumbnail_bob = "bob.put(d.thumbnail_bob)"
        yield d

def pipelinePrint2(scraper: Scraper, data: Iterable[PostInformation]) -> Iterable[PostInformation]:
    for d in data:
        logger.debug("[pipeline] thumbnail_bob=%s", bob.get(d.thumbnail_bob))
        yield d


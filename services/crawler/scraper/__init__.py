from .instagram import InstagramScraper
from ._base import Scraper

SCRAPER = {
    "instagram": InstagramScraper,
    "instagram.com": InstagramScraper,
    "www.instagram.com": InstagramScraper,
}
from dataclasses import asdict
import json
import logging

from pika.spec import BasicProperties
from pika.channel import Channel
from ..scraper import SCRAPER, ScrapeData
from ..output import PostInformation

from services.bob import BlockObject
import requests

logger = logging.getLogger(__name__)

AI_EXCHANGE = "ai"
FIRST_VALIDATE_ROUTING_KEY = "first_validate"


def callback(ch: Channel, method, properties: BasicProperties, body):
    browser_output: dict | list[dict] = json.loads(body)
    scraper = SCRAPER[browser_output["target"]]()
    
    if isinstance(browser_output, dict):
        if "data" in browser_output and isinstance(browser_output["data"], list):
            items = browser_output["data"]
        elif "url" in browser_output and "html" in browser_output:
            items = [browser_output]
        else:
            items = []
    else:
        items = browser_output

    bob = BlockObject()

    ch.exchange_declare(
        exchange=AI_EXCHANGE,
        exchange_type="direct",
        durable=True,
    )

    logger.info("[scrape] Processing %d item(s)", len(items))

    for bo in items:
        logger.debug("[scrape] Fetching HTML for target=%s url=%s", bo["target"], bo["url"])
        html = requests.get(
            bob.get(bo["html"])
        )
        data = ScrapeData(
            url=bo["url"],
            html=str(html.content),
            cookie=bo["cookie"],
            target=bo["target"]
        )
        result = list(scraper.scrape(data))

        if not result:
            logger.warning("[scrape] No posts scraped for target=%s url=%s", bo["target"], bo["url"])
        else:
            logger.info(
                "[scrape] Scraped %d post(s) for target=%s url=%s -> %s.%s",
                len(result),
                bo["target"],
                bo["url"],
                AI_EXCHANGE,
                FIRST_VALIDATE_ROUTING_KEY,
            )

        for post in result:
            ch.basic_publish(
                exchange=AI_EXCHANGE,
                routing_key=FIRST_VALIDATE_ROUTING_KEY,
                body=json.dumps(asdict(post)),
            )

    ch.basic_ack(delivery_tag=method.delivery_tag)

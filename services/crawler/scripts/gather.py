import json
import logging

from pika.spec import BasicProperties
from pika.channel import Channel
from ..scraper import SCRAPER
from ..output import *
from ..pipeline import *

logger = logging.getLogger(__name__)

def callback(ch: Channel, method, properties: BasicProperties, body):
    payload: dict = json.loads(body)
    
    target: str = payload["target"]
    tags: list[str] = payload.get("tags", [])
    logger.info("[gather] Gathering URLs for target=%s tags=%s", target, tags)

    scraper = SCRAPER[target]()
    urls: list[str] = list(scraper.tag_url(tags))

    browser_loadpage_payload = {
        "target": target,
        "urls": urls,
        "cookie": scraper.cookie,
        "continue_to": {
            "exchange": "crawler",
            "route_key": "scrape"
        }
    }
    ch.exchange_declare(
        exchange="browser",
        durable=True,
        exchange_type="direct"
    )

    ch.basic_publish(
        exchange="browser",
        routing_key="load_page",
        body=json.dumps(browser_loadpage_payload)
    )
    logger.info(
        "[gather] Published %d URL(s) for target=%s -> browser.load_page",
        len(urls),
        target,
    )

    ch.basic_ack(method.delivery_tag)

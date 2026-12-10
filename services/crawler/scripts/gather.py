import json

from pika.spec import BasicProperties
from pika.channel import Channel
from ..scraper import InstagramScraper
from ..output import *
from ..pipeline import *

SCRAPER = {
    "instagram": InstagramScraper()
}

PIPELINE = {
    "default": [
        pipelinePrint,
        pipelinePrint2
    ]
}

def callback(ch: Channel, method, properties: BasicProperties, body):
    payload: dict = json.loads(body)
    
    target: str = payload["target"]
    tags: list[str] = payload.get("tags", [])
    scraper = SCRAPER["instagram"]
    urls: list[str] = list(scraper.tag_url(tags))

    browser_loadpage_payload = {
        "urls": urls,
        "cookie": scraper.cookie,
        "continue_to": {
            "exchange": "crawler",
            "route_key": "scrape"
        }
    }
    print(browser_loadpage_payload)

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

    ch.basic_ack(method.delivery_tag)

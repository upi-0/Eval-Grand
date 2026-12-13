from dataclasses import asdict
import json

from pika.spec import BasicProperties
from pika.channel import Channel
from ..scraper import SCRAPER, ScrapeData
from ..output import PostInformation

from services.bob import BlockObject
import requests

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

    print("MANA ANJING", len(items))

    bob = BlockObject(dir="eg-dump/html/" + browser_output["target"])

    ch.exchange_declare(
        exchange=AI_EXCHANGE,
        exchange_type="direct",
        durable=True,
    )

    for bo in items:
        html = requests.get(
            bob.get(bo["html"])
        )
        data = ScrapeData(
            url=bo["url"],
            html=str(html.content),
            cookie=bo["cookie"],
            target=bo["target"]
        )
        result = scraper.scrape(data)

        if result is None:
            continue

        for post in result:
            print(post.url)
            print(
                list(post.metadata.keys()) if post.metadata else []
            )
            ch.basic_publish(
                exchange=AI_EXCHANGE,
                routing_key=FIRST_VALIDATE_ROUTING_KEY,
                body=json.dumps(asdict(post)),
            )

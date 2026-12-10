import json

from pika.spec import BasicProperties
from pika.channel import Channel
from ..scraper import SCRAPER

def callback(ch: Channel, method, properties: BasicProperties, body):
    payload: list[dict] = json.loads(body)
    scraper = SCRAPER[payload["target"]]()
    
    for post in scraper.scrape_process(payload):
        print(post)
        print("")

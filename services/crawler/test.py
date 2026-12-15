from .scraper import InstagramScraper
import pika
import json
from sys import argv

scraper = InstagramScraper()    
cookie = scraper._login_cookie()
connection = pika.BlockingConnection(
    pika.ConnectionParameters(host="localhost")
)

channel = connection.channel()

channel.exchange_declare(
    exchange="crawler",
    exchange_type="direct",
    durable=True
)

payload = {
    "tags": argv[1:],
    "target": "instagram.com"
}

channel.basic_publish(
    exchange="crawler",
    routing_key="gather",
    body=json.dumps(payload)
)

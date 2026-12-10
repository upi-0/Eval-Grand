import json

from pika.spec import BasicProperties
from pika.channel import Channel

def callback(ch: Channel, method, properties: BasicProperties, body):
    payload: list[dict] = json.loads(body)
    
    for p in payload:
        print(p["url"])

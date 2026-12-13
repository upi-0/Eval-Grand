import os
import pika
from dotenv import load_dotenv
from .scripts.gather import callback
from .scripts.fulfill import callback as fulfill_callback
from .scripts.scrape import callback as scrape_callback

load_dotenv()

EXCHANGE = "crawler"
RABBITMQ_HOST = os.getenv("RABBITMQ_HOST") or "localhost"

connection = pika.BlockingConnection(
    pika.ConnectionParameters(host=RABBITMQ_HOST)
)
channel = connection.channel()
workers = [
    {
        "name": "gather",
        "callback": callback,
        "auto_act": False
    }, {
        "name": "fulfill",
        "callback": fulfill_callback,
        "auto_act": False
    }, {
        "name": "scrape",
        "callback": scrape_callback,
    }
]

channel.exchange_declare(
    exchange=EXCHANGE,
    exchange_type="direct",
    durable=True
)

for worker in workers:
    queue_name = EXCHANGE + "." + worker["name"]
    channel.queue_declare(
        queue= queue_name,
        durable=True
    )

    channel.queue_bind(
        queue=queue_name,
        routing_key=worker["name"],
        exchange=EXCHANGE
    )    

    channel.basic_consume(
        queue=queue_name,
        on_message_callback=worker["callback"],
        auto_ack=worker.get("auto_act", True)
    )

channel.start_consuming()

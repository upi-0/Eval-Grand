from __future__ import annotations

import logging
import os

import pika
from dotenv import load_dotenv

from .scripts.fulfill import callback as fulfill_callback
from .scripts.gather import callback as gather_callback
from .scripts.scrape import callback as scrape_callback

load_dotenv()

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

EXCHANGE = "crawler"
RABBITMQ_HOST = os.getenv("RABBITMQ_HOST") or "localhost"


def main() -> None:
    connection = pika.BlockingConnection(
        pika.ConnectionParameters(host=RABBITMQ_HOST)
    )
    channel = connection.channel()
    workers = [
        {
            "name": "gather",
            "callback": gather_callback,
            "auto_act": False,
        },
        {
            "name": "fulfill",
            "callback": fulfill_callback,
            "auto_act": False,
        },
        {
            "name": "scrape",
            "callback": scrape_callback,
        },
    ]

    channel.exchange_declare(
        exchange=EXCHANGE,
        exchange_type="direct",
        durable=True,
    )

    for worker in workers:
        queue_name = EXCHANGE + "." + worker["name"]
        channel.queue_declare(
            queue=queue_name,
            durable=True,
        )

        channel.queue_bind(
            queue=queue_name,
            routing_key=worker["name"],
            exchange=EXCHANGE,
        )

        channel.basic_consume(
            queue=queue_name,
            on_message_callback=worker["callback"],
            auto_ack=worker.get("auto_act", True),
        )
        logger.info("Registered crawler queue=%s routing_key=%s", queue_name, worker["name"])

    logger.info("Starting services.crawler RabbitMQ consumer on exchange=%s", EXCHANGE)
    channel.start_consuming()


if __name__ == "__main__":
    main()

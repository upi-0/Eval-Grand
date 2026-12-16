from __future__ import annotations

import logging
import time

import pika
from pika.exceptions import AMQPConnectionError

from .config import AIConfig
from .scripts import (
    audit_authority_message_callback,
    first_validate_callback,
    second_validate_callback,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


def connect_rabbitmq(cfg: AIConfig) -> pika.BlockingConnection:
    params = pika.ConnectionParameters(
        host=cfg.rabbitmq.host,
        port=cfg.rabbitmq.port,
        heartbeat=cfg.rabbitmq.heartbeat,
    )
    last_err: Exception | None = None
    for attempt in range(1, cfg.rabbitmq.connect_retries + 1):
        try:
            return pika.BlockingConnection(parameters=params)
        except AMQPConnectionError as exc:
            last_err = exc
            logger.warning(
                "RabbitMQ connection attempt %d/%d failed (%s); retrying in %.1fs...",
                attempt,
                cfg.rabbitmq.connect_retries,
                exc,
                cfg.rabbitmq.retry_delay,
            )
            time.sleep(cfg.rabbitmq.retry_delay)
    assert last_err is not None
    raise last_err


def main() -> None:
    cfg = AIConfig.from_env()
    exchange = cfg.rabbitmq.ai_exchange

    connection = connect_rabbitmq(cfg)
    channel = connection.channel()

    workers = [
        {
            "name": "first_validate",
            "callback": first_validate_callback,
            "auto_ack": False,
        },
        {
            "name": "second_validate",
            "callback": second_validate_callback,
            "auto_ack": False,
        },
        {
            "name": cfg.rabbitmq.audit_authority_routing_key,
            "callback": audit_authority_message_callback,
            "auto_ack": False,
        },
    ]

    channel.basic_qos(prefetch_count=1)
    channel.exchange_declare(
        exchange=exchange,
        exchange_type="direct",
        durable=True,
    )

    for worker in workers:
        queue_name = f"{exchange}.{worker['name']}"
        channel.queue_declare(queue=queue_name, durable=True)
        channel.queue_bind(
            queue=queue_name,
            routing_key=worker["name"],
            exchange=exchange,
        )
        channel.basic_consume(
            queue=queue_name,
            on_message_callback=worker["callback"],
            auto_ack=worker.get("auto_ack", False),
        )
        logger.info("Registered AI router queue=%s routing_key=%s", queue_name, worker["name"])

    logger.info("Starting services.ai RabbitMQ consumer on exchange=%s", exchange)
    channel.start_consuming()


if __name__ == "__main__":
    main()

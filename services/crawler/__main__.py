from __future__ import annotations

import argparse
import logging
import os
import signal
import time
from collections.abc import Sequence
from typing import Any

import pika
from dotenv import load_dotenv
from pika.exceptions import AMQPConnectionError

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
RABBITMQ_PORT = int(os.getenv("RABBITMQ_PORT") or "5672")
RABBITMQ_HEARTBEAT = int(os.getenv("RABBITMQ_HEARTBEAT") or "600")
RABBITMQ_CONNECT_RETRIES = int(os.getenv("RABBITMQ_CONNECT_RETRIES") or "15")
RABBITMQ_RETRY_DELAY = float(os.getenv("RABBITMQ_RETRY_DELAY") or "2.0")

WORKERS: dict[str, dict[str, Any]] = {
    "gather": {
        "name": "gather",
        "callback": gather_callback,
        "auto_ack": False,
    },
    "fulfill": {
        "name": "fulfill",
        "callback": fulfill_callback,
        "auto_ack": False,
    },
    "scrape": {
        "name": "scrape",
        "callback": scrape_callback,
        "auto_ack": False,
    },
}
ALL_ROUTES = tuple(WORKERS.keys())


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="services.crawler",
        description="Run the services.crawler RabbitMQ consumer for selected route keys.",
    )
    parser.add_argument(
        "--routes",
        nargs="+",
        choices=ALL_ROUTES,
        default=list(ALL_ROUTES),
        metavar="ROUTE_KEY",
        help=(
            "Route keys to consume on the crawler exchange "
            f"(choices: {', '.join(ALL_ROUTES)}; default: all)."
        ),
    )
    args = parser.parse_args(argv)
    # Preserve order while deduplicating repeated route keys
    args.routes = list(dict.fromkeys(args.routes))
    return args


def connect_rabbitmq() -> pika.BlockingConnection:
    params = pika.ConnectionParameters(
        host=RABBITMQ_HOST,
        port=RABBITMQ_PORT,
        heartbeat=RABBITMQ_HEARTBEAT,
    )
    last_err: Exception | None = None
    for attempt in range(1, RABBITMQ_CONNECT_RETRIES + 1):
        try:
            return pika.BlockingConnection(parameters=params)
        except AMQPConnectionError as exc:
            last_err = exc
            logger.warning(
                "RabbitMQ connection attempt %d/%d failed (%s); retrying in %.1fs...",
                attempt,
                RABBITMQ_CONNECT_RETRIES,
                exc,
                RABBITMQ_RETRY_DELAY,
            )
            time.sleep(RABBITMQ_RETRY_DELAY)
    raise RuntimeError(
        f"Could not connect to RabbitMQ at {RABBITMQ_HOST}:{RABBITMQ_PORT}"
    ) from last_err


def register_workers(channel: Any, routes: Sequence[str]) -> list[str]:
    channel.exchange_declare(
        exchange=EXCHANGE,
        exchange_type="direct",
        durable=True,
    )

    registered: list[str] = []
    for route_key in routes:
        if route_key not in WORKERS:
            raise ValueError(
                f"Unknown route_key '{route_key}'. Valid choices: {', '.join(ALL_ROUTES)}"
            )
        worker = WORKERS[route_key]
        queue_name = f"{EXCHANGE}.{worker['name']}"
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
            auto_ack=worker.get("auto_ack", False),
        )
        registered.append(worker["name"])
        logger.info(
            "Registered crawler queue=%s routing_key=%s auto_ack=%s",
            queue_name,
            worker["name"],
            worker.get("auto_ack", False),
        )

    return registered


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    connection = connect_rabbitmq()
    channel = connection.channel()
    channel.basic_qos(prefetch_count=1)

    registered = register_workers(channel, args.routes)

    def _handle_shutdown(signum: int, _frame: Any) -> None:
        logger.info("Received signal %s, stopping crawler consumer...", signum)
        if connection.is_open:
            connection.add_callback_threadsafe(channel.stop_consuming)

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)

    try:
        logger.info(
            "Starting services.crawler RabbitMQ consumer on exchange=%s routes=%s",
            EXCHANGE,
            ",".join(registered),
        )
        channel.start_consuming()
    except Exception:
        logger.exception("Crawler consumer stopped due to unhandled error")
        raise
    finally:
        logger.info("Shutting down crawler service...")
        if connection.is_open:
            connection.close()


if __name__ == "__main__":
    main()

import json
import logging
import os
import signal
import time
from typing import Any
from urllib import parse

import pika
from pika.channel import Channel
from pika.exceptions import AMQPConnectionError
from pika.spec import BasicProperties
from selenium import webdriver

from ..bob import BlockObject
from .driver import create_driver, load_page
from .scroll import parse_scroll_config

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

# Configuration (defaults preserve local development behavior)
RABBITMQ_HOST = os.environ.get("RABBITMQ_HOST", "localhost")
RABBITMQ_PORT = int(os.environ.get("RABBITMQ_PORT", "5672"))
RABBITMQ_HEARTBEAT = int(os.environ.get("RABBITMQ_HEARTBEAT", "600"))
RABBITMQ_CONNECT_RETRIES = int(os.environ.get("RABBITMQ_CONNECT_RETRIES", "15"))
RABBITMQ_RETRY_DELAY = float(os.environ.get("RABBITMQ_RETRY_DELAY", "2"))

driver: webdriver.Chrome | None = None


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
    raise RuntimeError(f"Could not connect to RabbitMQ at {RABBITMQ_HOST}:{RABBITMQ_PORT}") from last_err


# Define Callback
def callback(
    ch: Channel,
    method,
    properties: BasicProperties,
    body,
    *,
    browser_driver: Any | None = None,
):
    active_driver = browser_driver if browser_driver is not None else driver
    if active_driver is None:
        raise RuntimeError("Browser driver is not initialized")

    payload: dict = json.loads(body)
    urls: list[str] = payload["urls"]
    cookies_in = payload["cookie"] if "cookie" in payload else None
    target = payload.get("target") or (parse.urlsplit(urls[0]).hostname if urls else "")
    bob = BlockObject(dir="eg-dump/html/" + target)
    continue_exchange = payload["continue_to"]["exchange"]
    continue_route_key = payload["continue_to"]["route_key"]
    scroll_cfg = parse_scroll_config(payload.get("scroll"))

    logger.info(
        "[browser] Processing %d URL(s) for target=%s -> %s.%s",
        len(urls),
        target,
        continue_exchange,
        continue_route_key,
    )

    for url in urls:
        logger.info("[browser] Loading url=%s", url)
        started = time.monotonic()
        try:
            page_source, cookies_out = load_page(
                active_driver,
                url,
                cookies=cookies_in,
                scroll_cfg=scroll_cfg,
            )
            output_payload = {
                "target": target,
                "url": url,
                "html": bob.put(page_source),
                "cookie": cookies_out,
            }
            ch.basic_publish(
                exchange=continue_exchange,
                routing_key=continue_route_key,
                body=json.dumps(output_payload),
            )
            elapsed = time.monotonic() - started
            logger.info(
                "[browser] Published url=%s html_chars=%d cookies=%d elapsed=%.2fs",
                url,
                len(page_source),
                len(cookies_out),
                elapsed,
            )
        except Exception:
            logger.exception("[browser] Failed to load/publish url=%s", url)

    ch.basic_ack(delivery_tag=method.delivery_tag)


def main() -> None:
    global driver
    logger.info("Initializing browser WebDriver...")
    driver = create_driver()
    connection = connect_rabbitmq()
    channel = connection.channel()
    channel.basic_qos(prefetch_count=1)

    channel.exchange_declare(
        exchange="browser",
        exchange_type="direct",
        durable=True,
    )
    channel.queue_declare(
        queue="browser.load_page",
        durable=True,
    )
    channel.queue_bind(
        queue="browser.load_page",
        routing_key="load_page",
        exchange="browser",
    )
    channel.basic_consume(
        queue="browser.load_page",
        on_message_callback=callback,
    )
    logger.info("Registered browser queue=%s routing_key=%s", "browser.load_page", "load_page")

    def _handle_shutdown(signum, _frame):
        logger.info("Received signal %s, stopping consumer...", signum)
        if connection.is_open:
            connection.add_callback_threadsafe(channel.stop_consuming)

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)
    try:
        logger.info("Starting services.browser RabbitMQ consumer on exchange=%s", "browser")
        channel.start_consuming()
    except Exception:
        logger.exception("Browser consumer stopped due to unhandled error")
    finally:
        logger.info("Shutting down browser service...")
        if connection.is_open:
            connection.close()
        driver.quit()


if __name__ == "__main__":
    main()

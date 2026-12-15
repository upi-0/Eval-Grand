import json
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
            print(
                f"RabbitMQ connection failed ({attempt}/{RABBITMQ_CONNECT_RETRIES}): {exc}. "
                f"Retrying in {RABBITMQ_RETRY_DELAY}s..."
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

    for url in urls:
        print("IN", url)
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
            print("OUT", url)
        except Exception as e:
            print(f"ERR {url}: {e}")

    ch.basic_ack(delivery_tag=method.delivery_tag)


def main() -> None:
    global driver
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

    def _handle_shutdown(signum, _frame):
        print(f"Received signal {signum}, stopping consumer...")
        if connection.is_open:
            connection.add_callback_threadsafe(channel.stop_consuming)

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)
    try:
        channel.start_consuming()
    except Exception as e:
        print(e)
    finally:
        if connection.is_open:
            connection.close()
        driver.quit()


if __name__ == "__main__":
    main()

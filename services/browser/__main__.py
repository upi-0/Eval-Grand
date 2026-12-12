import json
import os
import signal
import time
from pathlib import Path
from random import randrange
from urllib import parse

import pika
from pika.channel import Channel
from pika.exceptions import AMQPConnectionError
from pika.spec import BasicProperties
from selenium import webdriver
from selenium.webdriver.chrome.options import Options

from ..bob import BlockObject

# Configuration (defaults preserve local development behavior)
RABBITMQ_HOST = os.environ.get("RABBITMQ_HOST", "localhost")
RABBITMQ_PORT = int(os.environ.get("RABBITMQ_PORT", "5672"))
RABBITMQ_HEARTBEAT = int(os.environ.get("RABBITMQ_HEARTBEAT", "600"))
RABBITMQ_CONNECT_RETRIES = int(os.environ.get("RABBITMQ_CONNECT_RETRIES", "15"))
RABBITMQ_RETRY_DELAY = float(os.environ.get("RABBITMQ_RETRY_DELAY", "2"))
PROXY_URL = os.environ.get("PROXY_URL", "http://localhost:56767")
DEBUG_SCREENSHOT = os.environ.get("DEBUG_SCREENSHOT", "").strip()

# Stealth script injected before every document loads via CDP
STEALTH_JS = Path(__file__).with_name("stealth.js").read_text(encoding="utf-8")

# Define Browser Driver
options = Options()
options.add_argument("--headless=new")
options.add_argument("--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36")
if PROXY_URL:
    options.add_argument(f"--proxy-server={PROXY_URL}")
options.add_argument("--ignore-certificate-errors")
options.add_argument("--window-size=1920,1080")
options.add_argument("--disable-blink-features=AutomationControlled")
options.add_argument("--no-sandbox")
options.add_argument("--disable-dev-shm-usage")
options.add_experimental_option("excludeSwitches", ["enable-automation"])
options.add_experimental_option("useAutomationExtension", False)

driver = webdriver.Chrome(
    options=options
)
driver.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {"source": STEALTH_JS})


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


# Define RabbitMQ Consumer
connection = connect_rabbitmq()
channel = connection.channel()
channel.basic_qos(prefetch_count=1)

channel.exchange_declare(
    exchange="browser",
    exchange_type="direct",
    durable=True
)
channel.queue_declare(
    queue="browser.load_page",
    durable=True
)
channel.queue_bind(
    queue="browser.load_page",
    routing_key="load_page",
    exchange="browser"
)

# Define Callback
def callback(ch: Channel, method, properties: BasicProperties, body):
    payload: dict = json.loads(body)
    urls: list[str] = payload["urls"]
    set_cookie = "cookie" in payload.keys()
    target = payload.get("target") or (parse.urlsplit(urls[0]).hostname if urls else "")
    bob = BlockObject(dir="eg-dump/html/" + target)
    continue_exchange = payload["continue_to"]["exchange"]
    continue_route_key = payload["continue_to"]["route_key"]

    for url in urls:
        print("IN", url)
        try:
            if set_cookie:
                driver.execute_cdp_cmd("Network.enable", {})
                for cookie in payload["cookie"]:
                    c = dict(cookie)
                    if "url" not in c and "domain" not in c:
                        c["url"] = url
                    driver.execute_cdp_cmd("Network.setCookie", c)

            driver.execute_cdp_cmd("Page.navigate", {"url": url})
            time.sleep(2 + randrange(1, 5))
            driver.execute_cdp_cmd("Page.stopLoading", {})
            if DEBUG_SCREENSHOT:
                driver.get_screenshot_as_file(DEBUG_SCREENSHOT)

            cookies = driver.execute_cdp_cmd("Network.getCookies", {"urls": [url]})["cookies"]
            output_payload = {
                "target": target,
                "url": url,
                "html": bob.put(driver.page_source),
                "cookie": cookies,
            }
            ch.basic_publish(
                exchange=continue_exchange,
                routing_key=continue_route_key,
                body=json.dumps(output_payload)
            )
            print("OUT", url)
        except Exception as e:
            print(f"ERR {url}: {e}")

    ch.basic_ack(delivery_tag=method.delivery_tag)

channel.basic_consume(
    queue="browser.load_page",
    on_message_callback=callback
)


def _handle_shutdown(signum, _frame):
    print(f"Received signal {signum}, stopping consumer...")
    if connection.is_open:
        connection.add_callback_threadsafe(channel.stop_consuming)


if __name__ == "__main__":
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

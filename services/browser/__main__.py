import json
import os
import random
import signal
import time
from pathlib import Path
from random import randrange
from typing import Any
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

# Default scroll configuration
DEFAULT_SCROLL_TIMES = 3
DEFAULT_SCROLL_DELAY_MIN = 1.0
DEFAULT_SCROLL_DELAY_MAX = 3.0
DEFAULT_SCROLL_DELTA_MIN = 600
DEFAULT_SCROLL_DELTA_MAX = 1100
DEFAULT_SCROLL_MAX_STALE = 2

# Stealth script injected before every document loads via CDP
STEALTH_JS = Path(__file__).with_name("stealth.js").read_text(encoding="utf-8")

driver: webdriver.Chrome | None = None


def create_driver() -> webdriver.Chrome:
    options = Options()
    options.add_argument("--headless=new")
    options.add_argument(
        "--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
    )
    if PROXY_URL:
        options.add_argument(f"--proxy-server={PROXY_URL}")
    options.add_argument("--ignore-certificate-errors")
    options.add_argument("--window-size=1920,1080")
    options.add_argument("--disable-blink-features=AutomationControlled")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_experimental_option("excludeSwitches", ["enable-automation"])
    options.add_experimental_option("useAutomationExtension", False)

    browser_driver = webdriver.Chrome(options=options)
    browser_driver.execute_cdp_cmd(
        "Page.addScriptToEvaluateOnNewDocument",
        {"source": STEALTH_JS},
    )
    return browser_driver


def parse_scroll_config(raw_scroll: Any) -> dict[str, Any]:
    """Normalize the optional payload `scroll` field into kwargs for `scroll_down`."""
    config: dict[str, Any] = {
        "times": DEFAULT_SCROLL_TIMES,
        "delay_min": DEFAULT_SCROLL_DELAY_MIN,
        "delay_max": DEFAULT_SCROLL_DELAY_MAX,
        "delta_min": DEFAULT_SCROLL_DELTA_MIN,
        "delta_max": DEFAULT_SCROLL_DELTA_MAX,
        "stop_on_end": True,
        "max_stale": DEFAULT_SCROLL_MAX_STALE,
    }

    if raw_scroll is None:
        return config

    if isinstance(raw_scroll, bool):
        config["times"] = DEFAULT_SCROLL_TIMES if raw_scroll else 0
        return config

    if isinstance(raw_scroll, (int, float)):
        config["times"] = max(0, int(raw_scroll))
        return config

    if isinstance(raw_scroll, dict):
        times = raw_scroll.get("times", DEFAULT_SCROLL_TIMES)
        delay_min = max(0.0, float(raw_scroll.get("delay_min", DEFAULT_SCROLL_DELAY_MIN)))
        delay_max = max(
            delay_min,
            float(raw_scroll.get("delay_max", max(DEFAULT_SCROLL_DELAY_MAX, delay_min))),
        )
        delta_min = max(1, int(raw_scroll.get("delta_min", DEFAULT_SCROLL_DELTA_MIN)))
        delta_max = max(
            delta_min,
            int(raw_scroll.get("delta_max", max(DEFAULT_SCROLL_DELTA_MAX, delta_min))),
        )
        config.update(
            {
                "times": max(0, int(times)),
                "delay_min": delay_min,
                "delay_max": delay_max,
                "delta_min": delta_min,
                "delta_max": delta_max,
                "stop_on_end": bool(raw_scroll.get("stop_on_end", True)),
                "max_stale": max(1, int(raw_scroll.get("max_stale", DEFAULT_SCROLL_MAX_STALE))),
            }
        )
        return config

    raise ValueError(f"Unsupported scroll config type: {type(raw_scroll).__name__}")


def _get_scroll_metrics(browser_driver: Any) -> tuple[int, float]:
    metrics = browser_driver.execute_script(
        "return ["
        "Math.max("
        "document.body ? document.body.scrollHeight : 0, "
        "document.documentElement ? document.documentElement.scrollHeight : 0"
        "), "
        "window.scrollY || window.pageYOffset || 0"
        "];"
    )
    return int(metrics[0]), float(metrics[1])


def scroll_down(
    browser_driver: Any,
    times: int = DEFAULT_SCROLL_TIMES,
    delay_min: float = DEFAULT_SCROLL_DELAY_MIN,
    delay_max: float = DEFAULT_SCROLL_DELAY_MAX,
    delta_min: int = DEFAULT_SCROLL_DELTA_MIN,
    delta_max: int = DEFAULT_SCROLL_DELTA_MAX,
    stop_on_end: bool = True,
    max_stale: int = DEFAULT_SCROLL_MAX_STALE,
) -> int:
    """Scroll down using CDP mouseWheel events with human-like timing.

    Returns the number of scroll steps performed.
    """
    if times <= 0:
        return 0

    delay_min = max(0.0, float(delay_min))
    delay_max = max(delay_min, float(delay_max))
    delta_min = max(1, int(delta_min))
    delta_max = max(delta_min, int(delta_max))
    max_stale = max(1, int(max_stale))

    prev_metrics = _get_scroll_metrics(browser_driver) if stop_on_end else None
    stale_count = 0
    steps_done = 0

    for _ in range(times):
        total_delta = random.randint(delta_min, delta_max)
        ticks = random.randint(3, 6)
        base_x = random.randint(640, 1280)
        base_y = random.randint(360, 720)
        remaining = total_delta

        for tick_idx in range(ticks):
            if tick_idx == ticks - 1:
                tick_delta = remaining
            else:
                avg = max(1, remaining // (ticks - tick_idx))
                low = max(1, int(avg * 0.7))
                high = max(low, int(avg * 1.3))
                tick_delta = min(remaining, random.randint(low, high))
                remaining -= tick_delta

            if tick_delta <= 0:
                continue

            browser_driver.execute_cdp_cmd(
                "Input.dispatchMouseEvent",
                {
                    "type": "mouseWheel",
                    "x": base_x + random.randint(-15, 15),
                    "y": base_y + random.randint(-15, 15),
                    "deltaX": 0,
                    "deltaY": tick_delta,
                },
            )
            if tick_idx < ticks - 1:
                time.sleep(random.uniform(0.03, 0.09))

        steps_done += 1
        time.sleep(random.uniform(delay_min, delay_max))

        if stop_on_end:
            curr_metrics = _get_scroll_metrics(browser_driver)
            if curr_metrics == prev_metrics:
                stale_count += 1
                if stale_count >= max_stale:
                    break
            else:
                stale_count = 0
                prev_metrics = curr_metrics

    return steps_done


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
    set_cookie = "cookie" in payload.keys()
    target = payload.get("target") or (parse.urlsplit(urls[0]).hostname if urls else "")
    bob = BlockObject(dir="eg-dump/html/" + target)
    continue_exchange = payload["continue_to"]["exchange"]
    continue_route_key = payload["continue_to"]["route_key"]
    scroll_cfg = parse_scroll_config(payload.get("scroll"))

    for url in urls:
        print("IN", url)
        try:
            if set_cookie:
                active_driver.execute_cdp_cmd("Network.enable", {})
                for cookie in payload["cookie"]:
                    c = dict(cookie)
                    if "url" not in c and "domain" not in c:
                        c["url"] = url
                    active_driver.execute_cdp_cmd("Network.setCookie", c)

            active_driver.execute_cdp_cmd("Page.navigate", {"url": url})
            time.sleep(2 + randrange(1, 5))
            if scroll_cfg["times"] > 0:
                scroll_down(active_driver, **scroll_cfg)
            active_driver.execute_cdp_cmd("Page.stopLoading", {})
            if DEBUG_SCREENSHOT:
                active_driver.get_screenshot_as_file(DEBUG_SCREENSHOT)

            cookies = active_driver.execute_cdp_cmd("Network.getCookies", {"urls": [url]})["cookies"]
            output_payload = {
                "target": target,
                "url": url,
                "html": bob.put(active_driver.page_source),
                "cookie": cookies,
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

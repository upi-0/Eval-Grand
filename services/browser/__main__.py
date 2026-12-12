import pika
import json
import time
from pathlib import Path
from random import randrange
from ..bob import BlockObject

from selenium import webdriver
from urllib import parse
from selenium.webdriver.chrome.options import Options
from pika.spec import BasicProperties
from pika.channel import Channel

# Stealth script injected before every document loads via CDP
STEALTH_JS = Path(__file__).with_name("stealth.js").read_text(encoding="utf-8")

# Define Browser Driver
options = Options()
options.add_argument("--headless=new")
options.add_argument("--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36")
options.add_argument("--proxy-server=http://localhost:56767")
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

# Define RabbitMQ Consumer
connection = pika.BlockingConnection(
    parameters=pika.ConnectionParameters(host="localhost")
)
channel = connection.channel()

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

    # ch.basic_ack(delivery_tag=method.delivery_tag)
    # return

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
            driver.get_screenshot_as_file("xxx.png")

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

if __name__ == "__main__":
    try:
        channel.start_consuming()
    except Exception as e:
        print(e)
    finally:
        driver.quit()    

import pika
import json
import time

from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from pika.spec import BasicProperties
from pika.channel import Channel

# Define Browser Driver
options = Options()
options.add_argument("--start-maximized")

driver = webdriver.Remote(
    command_executor="http://localhost:4444",
    options=options
)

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
    url = payload["url"]
    delay = payload.get("delay", 5)
    screenshot = "screenshot" in payload.keys()
    
    driver.get(url)
    time.sleep(delay)

    if screenshot:
        driver.get_screenshot_as_file("xxx.png")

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
        driver.close()    

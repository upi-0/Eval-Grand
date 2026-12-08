from __future__ import annotations

from .config import BrowserConfig, RabbitMQConfig
from .consumer import RabbitMQConsumer
from .driver import BrowserDriver
from .handlers import make_load_page_callback


def main(
    browser_config: BrowserConfig | None = None,
    rabbitmq_config: RabbitMQConfig | None = None,
) -> None:
    """Start the browser service RabbitMQ worker."""
    resolved_browser_config = browser_config or BrowserConfig.from_env()
    resolved_rabbitmq_config = rabbitmq_config or RabbitMQConfig.from_env()

    with BrowserDriver(config=resolved_browser_config) as browser:
        callback = make_load_page_callback(browser, config=resolved_browser_config)
        with RabbitMQConsumer(config=resolved_rabbitmq_config) as consumer:
            try:
                consumer.consume(on_message_callback=callback)
            except Exception as exc:
                print(exc)


if __name__ == "__main__":
    main()

from __future__ import annotations

from collections.abc import Callable
import json
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from pika.channel import Channel
    from pika.spec import Basic, BasicProperties

    from .config import BrowserConfig
    from .driver import BrowserDriver

MessageCallback = Callable[["Channel", "Basic.Deliver", "BasicProperties", bytes], None]


def make_load_page_callback(
    browser: BrowserDriver,
    config: BrowserConfig | None = None,
) -> MessageCallback:
    """Create a RabbitMQ callback that loads a requested page using `browser`."""
    resolved_config = config or browser.config

    def callback(
        ch: Channel,
        method: Basic.Deliver,
        properties: BasicProperties,
        body: bytes,
    ) -> None:
        payload: dict[str, Any] = json.loads(body)
        url: str = payload["url"]
        delay: float = payload.get("delay", resolved_config.default_delay)
        screenshot: bool = bool(payload.get("screenshot", False))
        screenshot_path: str | None = payload.get("screenshot_path")

        browser.load_page(
            url=url,
            delay=delay,
            screenshot=screenshot,
            screenshot_path=screenshot_path,
        )
        ch.basic_ack(delivery_tag=method.delivery_tag)

    return callback

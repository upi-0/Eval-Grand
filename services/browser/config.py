from __future__ import annotations

from dataclasses import dataclass
import os


DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
)


@dataclass(frozen=True)
class BrowserConfig:
    """Configuration for the Selenium Chrome driver."""

    headless: bool = True
    user_agent: str = DEFAULT_USER_AGENT
    proxy_server: str | None = "http://localhost:56767"
    ignore_certificate_errors: bool = True
    window_size: str = "1920,1080"
    no_sandbox: bool = True
    disable_dev_shm_usage: bool = True
    default_delay: float = 5.0
    default_screenshot_path: str = "xxx.png"

    @classmethod
    def from_env(cls) -> BrowserConfig:
        proxy = os.environ.get("BROWSER_PROXY_SERVER", cls.proxy_server)
        return cls(
            headless=os.environ.get("BROWSER_HEADLESS", "true").lower() != "false",
            user_agent=os.environ.get("BROWSER_USER_AGENT", cls.user_agent),
            proxy_server=proxy if proxy else None,
            window_size=os.environ.get("BROWSER_WINDOW_SIZE", cls.window_size),
        )


@dataclass(frozen=True)
class RabbitMQConfig:
    """Configuration for the RabbitMQ browser service consumer."""

    host: str = "localhost"
    exchange: str = "browser"
    exchange_type: str = "direct"
    queue: str = "browser.load_page"
    routing_key: str = "load_page"
    durable: bool = True

    @classmethod
    def from_env(cls) -> RabbitMQConfig:
        return cls(
            host=os.environ.get("RABBITMQ_HOST", cls.host),
            exchange=os.environ.get("BROWSER_EXCHANGE", cls.exchange),
            exchange_type=os.environ.get("BROWSER_EXCHANGE_TYPE", cls.exchange_type),
            queue=os.environ.get("BROWSER_QUEUE", cls.queue),
            routing_key=os.environ.get("BROWSER_ROUTING_KEY", cls.routing_key),
        )

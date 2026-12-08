from __future__ import annotations

import time
from types import TracebackType

from selenium import webdriver
from selenium.webdriver.chrome.options import Options

from .config import BrowserConfig
from .stealth import apply_stealth, disable_runtime


def build_chrome_options(config: BrowserConfig) -> Options:
    """Build ChromeOptions from a BrowserConfig instance."""
    options = Options()
    if config.headless:
        options.add_argument("--headless=new")
    if config.user_agent:
        options.add_argument(f"--user-agent={config.user_agent}")
    if config.proxy_server:
        options.add_argument(f"--proxy-server={config.proxy_server}")
    if config.ignore_certificate_errors:
        options.add_argument("--ignore-certificate-errors")
    if config.window_size:
        options.add_argument(f"--window-size={config.window_size}")

    options.add_argument("--disable-blink-features=AutomationControlled")

    if config.no_sandbox:
        options.add_argument("--no-sandbox")
    if config.disable_dev_shm_usage:
        options.add_argument("--disable-dev-shm-usage")

    options.add_experimental_option("excludeSwitches", ["enable-automation"])
    options.add_experimental_option("useAutomationExtension", False)
    return options


class BrowserDriver:
    """Manages a stealth-configured Selenium Chrome WebDriver session."""

    def __init__(
        self,
        config: BrowserConfig | None = None,
        driver: webdriver.Chrome | None = None,
    ) -> None:
        self.config = config or BrowserConfig()
        if driver is not None:
            self._driver = driver
        else:
            options = build_chrome_options(self.config)
            self._driver = webdriver.Chrome(options=options)
            apply_stealth(self._driver)

    @property
    def driver(self) -> webdriver.Chrome:
        return self._driver

    def load_page(
        self,
        url: str,
        delay: float | None = None,
        screenshot: bool = False,
        screenshot_path: str | None = None,
    ) -> None:
        """Navigate to a URL, wait for `delay` seconds, and optionally capture a screenshot."""
        wait_seconds = self.config.default_delay if delay is None else delay
        disable_runtime(self._driver)
        self._driver.get(url)
        time.sleep(wait_seconds)

        if screenshot:
            target_path = screenshot_path or self.config.default_screenshot_path
            self._driver.get_screenshot_as_file(target_path)

    def quit(self) -> None:
        """Shut down the underlying WebDriver instance."""
        self._driver.quit()

    def __enter__(self) -> BrowserDriver:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: TracebackType | None,
    ) -> None:
        self.quit()

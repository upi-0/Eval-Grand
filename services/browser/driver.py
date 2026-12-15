import logging
import os
import time
from pathlib import Path
from random import randrange
from typing import Any

from selenium import webdriver
from selenium.webdriver.chrome.options import Options

from .scroll import scroll_down

logger = logging.getLogger(__name__)

PROXY_URL = os.environ.get("PROXY_URL", "http://localhost:56767")
DEBUG_SCREENSHOT = os.environ.get("DEBUG_SCREENSHOT", "").strip()

# Stealth script injected before every document loads via CDP
STEALTH_JS = Path(__file__).with_name("stealth.js").read_text(encoding="utf-8")


def create_driver(proxy_url: str | None = None) -> webdriver.Chrome:
    """Create a headless Chrome WebDriver configured with stealth injection."""
    resolved_proxy = PROXY_URL if proxy_url is None else proxy_url
    logger.info(
        "[driver] Creating headless Chrome WebDriver (proxy=%s)",
        resolved_proxy or "none",
    )

    options = Options()
    options.add_argument("--headless=new")
    options.add_argument(
        "--user-agent=Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36"
    )
    if resolved_proxy:
        options.add_argument(f"--proxy-server={resolved_proxy}")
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
    logger.debug("[driver] Injected stealth script (%d chars)", len(STEALTH_JS))
    return browser_driver


def load_page(
    browser_driver: Any,
    url: str,
    *,
    cookies: list[dict[str, Any]] | None = None,
    scroll_cfg: dict[str, Any] | None = None,
    debug_screenshot: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Load a URL in the browser driver, optionally setting cookies and scrolling.

    Returns a tuple of ``(page_source, cookies)``.
    """
    if cookies is not None:
        logger.debug("[driver] Setting %d cookie(s) for url=%s", len(cookies), url)
        browser_driver.execute_cdp_cmd("Network.enable", {})
        for cookie in cookies:
            c = dict(cookie)
            if "url" not in c and "domain" not in c:
                c["url"] = url
            browser_driver.execute_cdp_cmd("Network.setCookie", c)

    logger.debug("[driver] Navigating to url=%s", url)
    browser_driver.execute_cdp_cmd("Page.navigate", {"url": url})
    time.sleep(2 + randrange(1, 5))

    if scroll_cfg and scroll_cfg.get("times", 0) > 0:
        logger.debug("[driver] Scrolling url=%s config=%s", url, scroll_cfg)
        scroll_down(browser_driver, **scroll_cfg)

    browser_driver.execute_cdp_cmd("Page.stopLoading", {})

    screenshot_path = DEBUG_SCREENSHOT if debug_screenshot is None else debug_screenshot
    if screenshot_path:
        browser_driver.get_screenshot_as_file(screenshot_path)
        logger.debug("[driver] Saved debug screenshot to %s", screenshot_path)

    page_cookies = browser_driver.execute_cdp_cmd("Network.getCookies", {"urls": [url]})["cookies"]
    return browser_driver.page_source, page_cookies

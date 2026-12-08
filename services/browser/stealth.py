from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from selenium.webdriver.chrome.webdriver import WebDriver

_STEALTH_SCRIPT_PATH = Path(__file__).with_name("stealth.js")


def load_stealth_script() -> str:
    """Load the CDP stealth JavaScript payload from disk."""
    return _STEALTH_SCRIPT_PATH.read_text(encoding="utf-8")


STEALTH_JS: str = load_stealth_script()


def disable_runtime(driver: WebDriver) -> None:
    """Disable CDP Runtime domain to reduce automation detection surface."""
    driver.execute_cdp_cmd("Runtime.disable", {})


def apply_stealth(driver: WebDriver) -> None:
    """Inject stealth script before every document loads and disable CDP Runtime."""
    driver.execute_cdp_cmd(
        "Page.addScriptToEvaluateOnNewDocument",
        {"source": STEALTH_JS},
    )
    disable_runtime(driver)

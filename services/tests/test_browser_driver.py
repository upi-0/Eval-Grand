from __future__ import annotations

import unittest
from unittest.mock import MagicMock, patch

from services.browser import driver as browser_driver


class TestCreateDriver(unittest.TestCase):
    @patch("services.browser.driver.webdriver.Chrome")
    def test_create_driver_configures_options_proxy_and_stealth(self, mock_chrome: MagicMock) -> None:
        mock_instance = MagicMock()
        mock_chrome.return_value = mock_instance

        result = browser_driver.create_driver(proxy_url="http://proxy.local:8080")

        self.assertIs(result, mock_instance)
        options = mock_chrome.call_args.kwargs["options"]
        self.assertIn("--headless=new", options.arguments)
        self.assertIn("--proxy-server=http://proxy.local:8080", options.arguments)
        self.assertIn("--window-size=1920,1080", options.arguments)
        self.assertIn("--disable-blink-features=AutomationControlled", options.arguments)
        mock_instance.execute_cdp_cmd.assert_called_once_with(
            "Page.addScriptToEvaluateOnNewDocument",
            {"source": browser_driver.STEALTH_JS},
        )

    @patch("services.browser.driver.webdriver.Chrome")
    def test_create_driver_omits_proxy_when_empty(self, mock_chrome: MagicMock) -> None:
        mock_chrome.return_value = MagicMock()

        browser_driver.create_driver(proxy_url="")

        options = mock_chrome.call_args.kwargs["options"]
        self.assertFalse(any(arg.startswith("--proxy-server=") for arg in options.arguments))


class TestLoadPage(unittest.TestCase):
    @patch("services.browser.driver.time.sleep")
    @patch("services.browser.driver.scroll_down")
    def test_load_page_sets_cookies_scrolls_and_captures_screenshot(
        self,
        mock_scroll_down: MagicMock,
        _mock_sleep: MagicMock,
    ) -> None:
        driver = MagicMock()
        driver.page_source = "<html>ok</html>"
        events: list[tuple[str, dict]] = []

        def cdp_side_effect(cmd: str, params: dict):
            events.append((cmd, params))
            if cmd == "Network.getCookies":
                return {"cookies": [{"name": "session", "value": "abc"}]}
            return {}

        driver.execute_cdp_cmd.side_effect = cdp_side_effect
        mock_scroll_down.side_effect = lambda *_a, **_kw: events.append(("scroll_down", {})) or 2

        html, cookies = browser_driver.load_page(
            driver,
            "https://example.com/feed",
            cookies=[
                {"name": "c1", "value": "v1"},
                {"name": "c2", "value": "v2", "domain": ".example.com"},
            ],
            scroll_cfg={"times": 2, "stop_on_end": False},
            debug_screenshot="/tmp/debug.png",
        )

        self.assertEqual(html, "<html>ok</html>")
        self.assertEqual(cookies, [{"name": "session", "value": "abc"}])
        self.assertEqual(
            [cmd for cmd, _ in events],
            [
                "Network.enable",
                "Network.setCookie",
                "Network.setCookie",
                "Page.navigate",
                "scroll_down",
                "Page.stopLoading",
                "Network.getCookies",
            ],
        )
        # First cookie had no url/domain so load_page injects url; second keeps its domain
        self.assertEqual(
            events[1][1],
            {"name": "c1", "value": "v1", "url": "https://example.com/feed"},
        )
        self.assertEqual(
            events[2][1],
            {"name": "c2", "value": "v2", "domain": ".example.com"},
        )
        mock_scroll_down.assert_called_once_with(driver, times=2, stop_on_end=False)
        driver.get_screenshot_as_file.assert_called_once_with("/tmp/debug.png")

    @patch("services.browser.driver.time.sleep")
    @patch("services.browser.driver.scroll_down")
    def test_load_page_skips_cookies_scroll_and_screenshot_when_unset(
        self,
        mock_scroll_down: MagicMock,
        _mock_sleep: MagicMock,
    ) -> None:
        driver = MagicMock()
        driver.page_source = "<html>plain</html>"
        driver.execute_cdp_cmd.return_value = {"cookies": []}

        html, cookies = browser_driver.load_page(
            driver,
            "https://example.com/",
            cookies=None,
            scroll_cfg={"times": 0},
            debug_screenshot="",
        )

        self.assertEqual(html, "<html>plain</html>")
        self.assertEqual(cookies, [])
        mock_scroll_down.assert_not_called()
        driver.get_screenshot_as_file.assert_not_called()
        cmds = [call.args[0] for call in driver.execute_cdp_cmd.call_args_list]
        self.assertEqual(cmds, ["Page.navigate", "Page.stopLoading", "Network.getCookies"])


if __name__ == "__main__":
    unittest.main()

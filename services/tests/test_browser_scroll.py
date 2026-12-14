from __future__ import annotations

import json
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from services.browser import __main__ as browser_main
from services.browser import scroll as browser_scroll


class TestParseScrollConfig(unittest.TestCase):
    def test_missing_defaults_to_three(self) -> None:
        cfg = browser_scroll.parse_scroll_config(None)
        self.assertEqual(cfg["times"], 3)
        self.assertTrue(cfg["stop_on_end"])
        self.assertEqual(cfg["max_stale"], browser_scroll.DEFAULT_SCROLL_MAX_STALE)

    def test_bool_values(self) -> None:
        self.assertEqual(browser_scroll.parse_scroll_config(False)["times"], 0)
        self.assertEqual(browser_scroll.parse_scroll_config(True)["times"], 3)

    def test_int_values_and_clamping(self) -> None:
        self.assertEqual(browser_scroll.parse_scroll_config(0)["times"], 0)
        self.assertEqual(browser_scroll.parse_scroll_config(5)["times"], 5)
        self.assertEqual(browser_scroll.parse_scroll_config(-3)["times"], 0)

    def test_dict_overrides_and_bounds(self) -> None:
        cfg = browser_scroll.parse_scroll_config(
            {
                "times": 4,
                "delay_min": 2.5,
                "delay_max": 1.0,
                "delta_min": 900,
                "delta_max": 500,
                "stop_on_end": False,
                "max_stale": 0,
            }
        )
        self.assertEqual(cfg["times"], 4)
        self.assertEqual(cfg["delay_min"], 2.5)
        self.assertEqual(cfg["delay_max"], 2.5)
        self.assertEqual(cfg["delta_min"], 900)
        self.assertEqual(cfg["delta_max"], 900)
        self.assertFalse(cfg["stop_on_end"])
        self.assertEqual(cfg["max_stale"], 1)

    def test_unsupported_type_raises(self) -> None:
        with self.assertRaises(ValueError):
            browser_scroll.parse_scroll_config("3")


class TestScrollDown(unittest.TestCase):
    @patch("services.browser.scroll.time.sleep")
    def test_zero_times_does_nothing(self, mock_sleep: MagicMock) -> None:
        driver = MagicMock()
        steps = browser_scroll.scroll_down(driver, times=0)
        self.assertEqual(steps, 0)
        driver.execute_cdp_cmd.assert_not_called()
        driver.execute_script.assert_not_called()
        mock_sleep.assert_not_called()

    @patch("services.browser.scroll.time.sleep")
    def test_dispatches_cdp_mouse_wheel_events(self, mock_sleep: MagicMock) -> None:
        driver = MagicMock()
        driver.execute_script.side_effect = [
            [2000, 0],
            [2800, 700],
            [3600, 1400],
        ]

        steps = browser_scroll.scroll_down(
            driver,
            times=2,
            delay_min=0.1,
            delay_max=0.2,
            delta_min=600,
            delta_max=800,
            stop_on_end=True,
            max_stale=2,
        )

        self.assertEqual(steps, 2)
        cdp_calls = driver.execute_cdp_cmd.call_args_list
        self.assertGreaterEqual(len(cdp_calls), 6)  # >= 3 ticks per step
        total_delta = 0
        for call in cdp_calls:
            cmd, params = call.args
            self.assertEqual(cmd, "Input.dispatchMouseEvent")
            self.assertEqual(params["type"], "mouseWheel")
            self.assertEqual(params["deltaX"], 0)
            self.assertGreater(params["deltaY"], 0)
            total_delta += params["deltaY"]
        self.assertGreaterEqual(total_delta, 1200)
        self.assertLessEqual(total_delta, 1600)
        self.assertGreaterEqual(mock_sleep.call_count, 2)

    @patch("services.browser.scroll.time.sleep")
    def test_stops_early_after_max_stale_unchanged_checks(self, _mock_sleep: MagicMock) -> None:
        driver = MagicMock()
        # Initial metrics + 3 steps: step 1 grows, step 2 unchanged (stale=1), step 3 unchanged (stale=2 -> stop)
        driver.execute_script.side_effect = [
            [2000, 0],
            [2500, 800],
            [2500, 800],
            [2500, 800],
        ]

        steps = browser_scroll.scroll_down(
            driver,
            times=10,
            stop_on_end=True,
            max_stale=2,
        )

        self.assertEqual(steps, 3)

    @patch("services.browser.scroll.time.sleep")
    def test_stop_on_end_false_skips_metrics_check(self, _mock_sleep: MagicMock) -> None:
        driver = MagicMock()
        steps = browser_scroll.scroll_down(driver, times=3, stop_on_end=False)
        self.assertEqual(steps, 3)
        driver.execute_script.assert_not_called()


class TestCallbackScrollIntegration(unittest.TestCase):
    @patch("services.browser.driver.time.sleep")
    @patch("services.browser.__main__.BlockObject")
    @patch("services.browser.driver.scroll_down")
    def test_callback_defaults_to_scroll_3_before_stop_loading(
        self,
        mock_scroll_down: MagicMock,
        mock_bob_cls: MagicMock,
        _mock_sleep: MagicMock,
    ) -> None:
        events: list[str] = []
        driver = MagicMock()
        driver.page_source = "<html>scrolled</html>"

        def cdp_side_effect(cmd: str, _params: dict):
            events.append(cmd)
            if cmd == "Network.getCookies":
                return {"cookies": [{"name": "sid", "value": "123"}]}
            return {}

        driver.execute_cdp_cmd.side_effect = cdp_side_effect
        mock_scroll_down.side_effect = lambda *_a, **_kw: events.append("scroll_down") or 3
        mock_bob_cls.return_value.put.return_value = "eg-dump/html/instagram/abc.txt"

        ch = MagicMock()
        method = SimpleNamespace(delivery_tag=42)
        body = json.dumps(
            {
                "target": "instagram",
                "urls": ["https://instagram.com/explore/tags/test/"],
                "continue_to": {"exchange": "crawler", "route_key": "scrape"},
            }
        ).encode("utf-8")

        browser_main.callback(ch, method, None, body, browser_driver=driver)

        mock_scroll_down.assert_called_once_with(
            driver,
            times=3,
            delay_min=browser_scroll.DEFAULT_SCROLL_DELAY_MIN,
            delay_max=browser_scroll.DEFAULT_SCROLL_DELAY_MAX,
            delta_min=browser_scroll.DEFAULT_SCROLL_DELTA_MIN,
            delta_max=browser_scroll.DEFAULT_SCROLL_DELTA_MAX,
            stop_on_end=True,
            max_stale=browser_scroll.DEFAULT_SCROLL_MAX_STALE,
        )
        self.assertEqual(
            events,
            ["Page.navigate", "scroll_down", "Page.stopLoading", "Network.getCookies"],
        )
        ch.basic_publish.assert_called_once()
        published = json.loads(ch.basic_publish.call_args.kwargs["body"])
        self.assertEqual(published["html"], "eg-dump/html/instagram/abc.txt")
        ch.basic_ack.assert_called_once_with(delivery_tag=42)

    @patch("services.browser.driver.time.sleep")
    @patch("services.browser.__main__.BlockObject")
    @patch("services.browser.driver.scroll_down")
    def test_callback_scroll_zero_disables_scrolling(
        self,
        mock_scroll_down: MagicMock,
        mock_bob_cls: MagicMock,
        _mock_sleep: MagicMock,
    ) -> None:
        driver = MagicMock()
        driver.page_source = "<html>no-scroll</html>"
        driver.execute_cdp_cmd.return_value = {"cookies": []}
        mock_bob_cls.return_value.put.return_value = "eg-dump/html/instagram/no-scroll.txt"

        ch = MagicMock()
        method = SimpleNamespace(delivery_tag=7)
        body = json.dumps(
            {
                "target": "instagram",
                "urls": ["https://instagram.com/p/123/"],
                "scroll": 0,
                "continue_to": {"exchange": "crawler", "route_key": "scrape"},
            }
        ).encode("utf-8")

        browser_main.callback(ch, method, None, body, browser_driver=driver)

        mock_scroll_down.assert_not_called()
        ch.basic_publish.assert_called_once()
        ch.basic_ack.assert_called_once_with(delivery_tag=7)


if __name__ == "__main__":
    unittest.main()

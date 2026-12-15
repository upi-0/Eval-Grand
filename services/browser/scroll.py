import logging
import random
import time
from typing import Any

logger = logging.getLogger(__name__)

# Default scroll configuration
DEFAULT_SCROLL_TIMES = 3
DEFAULT_SCROLL_DELAY_MIN = 1.0
DEFAULT_SCROLL_DELAY_MAX = 3.0
DEFAULT_SCROLL_DELTA_MIN = 600
DEFAULT_SCROLL_DELTA_MAX = 1100
DEFAULT_SCROLL_MAX_STALE = 2


def parse_scroll_config(raw_scroll: Any) -> dict[str, Any]:
    """Normalize the optional payload `scroll` field into kwargs for `scroll_down`."""
    config: dict[str, Any] = {
        "times": DEFAULT_SCROLL_TIMES,
        "delay_min": DEFAULT_SCROLL_DELAY_MIN,
        "delay_max": DEFAULT_SCROLL_DELAY_MAX,
        "delta_min": DEFAULT_SCROLL_DELTA_MIN,
        "delta_max": DEFAULT_SCROLL_DELTA_MAX,
        "stop_on_end": True,
        "max_stale": DEFAULT_SCROLL_MAX_STALE,
    }

    if raw_scroll is None:
        return config

    if isinstance(raw_scroll, bool):
        config["times"] = DEFAULT_SCROLL_TIMES if raw_scroll else 0
        return config

    if isinstance(raw_scroll, (int, float)):
        config["times"] = max(0, int(raw_scroll))
        return config

    if isinstance(raw_scroll, dict):
        times = raw_scroll.get("times", DEFAULT_SCROLL_TIMES)
        delay_min = max(0.0, float(raw_scroll.get("delay_min", DEFAULT_SCROLL_DELAY_MIN)))
        delay_max = max(
            delay_min,
            float(raw_scroll.get("delay_max", max(DEFAULT_SCROLL_DELAY_MAX, delay_min))),
        )
        delta_min = max(1, int(raw_scroll.get("delta_min", DEFAULT_SCROLL_DELTA_MIN)))
        delta_max = max(
            delta_min,
            int(raw_scroll.get("delta_max", max(DEFAULT_SCROLL_DELTA_MAX, delta_min))),
        )
        config.update(
            {
                "times": max(0, int(times)),
                "delay_min": delay_min,
                "delay_max": delay_max,
                "delta_min": delta_min,
                "delta_max": delta_max,
                "stop_on_end": bool(raw_scroll.get("stop_on_end", True)),
                "max_stale": max(1, int(raw_scroll.get("max_stale", DEFAULT_SCROLL_MAX_STALE))),
            }
        )
        return config

    raise ValueError(f"Unsupported scroll config type: {type(raw_scroll).__name__}")


def _get_scroll_metrics(browser_driver: Any) -> tuple[int, float]:
    metrics = browser_driver.execute_script(
        "return ["
        "Math.max("
        "document.body ? document.body.scrollHeight : 0, "
        "document.documentElement ? document.documentElement.scrollHeight : 0"
        "), "
        "window.scrollY || window.pageYOffset || 0"
        "];"
    )
    return int(metrics[0]), float(metrics[1])


def scroll_down(
    browser_driver: Any,
    times: int = DEFAULT_SCROLL_TIMES,
    delay_min: float = DEFAULT_SCROLL_DELAY_MIN,
    delay_max: float = DEFAULT_SCROLL_DELAY_MAX,
    delta_min: int = DEFAULT_SCROLL_DELTA_MIN,
    delta_max: int = DEFAULT_SCROLL_DELTA_MAX,
    stop_on_end: bool = True,
    max_stale: int = DEFAULT_SCROLL_MAX_STALE,
) -> int:
    """Scroll down using CDP mouseWheel events with human-like timing.

    Returns the number of scroll steps performed.
    """
    if times <= 0:
        return 0

    delay_min = max(0.0, float(delay_min))
    delay_max = max(delay_min, float(delay_max))
    delta_min = max(1, int(delta_min))
    delta_max = max(delta_min, int(delta_max))
    max_stale = max(1, int(max_stale))

    prev_metrics = _get_scroll_metrics(browser_driver) if stop_on_end else None
    stale_count = 0
    steps_done = 0

    logger.debug(
        "[scroll] Starting scroll_down times=%d stop_on_end=%s max_stale=%d",
        times,
        stop_on_end,
        max_stale,
    )

    for _ in range(times):
        total_delta = random.randint(delta_min, delta_max)
        ticks = random.randint(3, 6)
        base_x = random.randint(640, 1280)
        base_y = random.randint(360, 720)
        remaining = total_delta

        for tick_idx in range(ticks):
            if tick_idx == ticks - 1:
                tick_delta = remaining
            else:
                avg = max(1, remaining // (ticks - tick_idx))
                low = max(1, int(avg * 0.7))
                high = max(low, int(avg * 1.3))
                tick_delta = min(remaining, random.randint(low, high))
                remaining -= tick_delta

            if tick_delta <= 0:
                continue

            browser_driver.execute_cdp_cmd(
                "Input.dispatchMouseEvent",
                {
                    "type": "mouseWheel",
                    "x": base_x + random.randint(-15, 15),
                    "y": base_y + random.randint(-15, 15),
                    "deltaX": 0,
                    "deltaY": tick_delta,
                },
            )
            if tick_idx < ticks - 1:
                time.sleep(random.uniform(0.03, 0.09))

        steps_done += 1
        time.sleep(random.uniform(delay_min, delay_max))

        if stop_on_end:
            curr_metrics = _get_scroll_metrics(browser_driver)
            if curr_metrics == prev_metrics:
                stale_count += 1
                if stale_count >= max_stale:
                    logger.debug(
                        "[scroll] Stopping early after %d/%d step(s) (stale_count=%d)",
                        steps_done,
                        times,
                        stale_count,
                    )
                    break
            else:
                stale_count = 0
                prev_metrics = curr_metrics

    logger.debug("[scroll] Completed %d/%d scroll step(s)", steps_done, times)
    return steps_done

from __future__ import annotations

import argparse
import logging
import os
import signal
import subprocess
import threading
import time
from collections.abc import Callable, Sequence
from typing import Any

import pika
from pika.exceptions import AMQPConnectionError

from .config import AIConfig
from .scripts import (
    audit_authority_message_callback,
    first_validate_callback,
    second_validate_callback,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

ALL_ROUTES: tuple[str, ...] = (
    "first_validate",
    "second_validate",
    "audit_authority_message",
)


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="services.ai",
        description="Run the services.ai RabbitMQ consumer for selected route keys.",
    )
    parser.add_argument(
        "--routes",
        nargs="+",
        choices=ALL_ROUTES,
        default=list(ALL_ROUTES),
        metavar="ROUTE_KEY",
        help=(
            "Route keys to consume on the AI exchange "
            f"(choices: {', '.join(ALL_ROUTES)}; default: all)."
        ),
    )
    args = parser.parse_args(argv)
    # Preserve order while deduplicating repeated route keys
    args.routes = list(dict.fromkeys(args.routes))
    return args


def build_workers(cfg: AIConfig) -> dict[str, dict[str, Any]]:
    return {
        "first_validate": {
            "name": "first_validate",
            "callback": first_validate_callback,
            "auto_ack": False,
        },
        "second_validate": {
            "name": "second_validate",
            "callback": second_validate_callback,
            "auto_ack": False,
        },
        "audit_authority_message": {
            "name": cfg.rabbitmq.audit_authority_routing_key,
            "callback": audit_authority_message_callback,
            "auto_ack": False,
        },
    }


def check_agy_auth(
    cfg: AIConfig,
    *,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> tuple[bool, str]:
    """Return (is_authenticated, detail) by running `agy login --status`."""
    cmd = [cfg.agy.binary, "login", "--status"]
    try:
        proc = runner(
            cmd,
            capture_output=True,
            text=True,
            check=False,
            timeout=15,
        )
    except subprocess.TimeoutExpired:
        return False, f"'{cfg.agy.binary} login --status' timed out"
    except OSError as exc:
        return False, f"failed to invoke '{cfg.agy.binary}': {exc}"

    detail = (proc.stderr or proc.stdout or "").strip()
    return proc.returncode == 0, detail


def wait_for_agy_auth(
    cfg: AIConfig,
    *,
    poll_interval: float = 10.0,
    stop_event: threading.Event | None = None,
    runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
) -> bool:
    """Block until `agy login --status` succeeds or stop_event is set."""
    event = stop_event or threading.Event()
    logged_instructions = False

    while not event.is_set():
        ok, detail = check_agy_auth(cfg, runner=runner)
        if ok:
            logger.info("agy CLI authentication verified (%s).", cfg.agy.binary)
            return True

        if not logged_instructions:
            logger.warning(
                "agy CLI is not authenticated (%s). Waiting for login before consuming "
                "second_validate. Run: docker compose run --rm ai-osint agy login --no-browser",
                detail or "not signed in",
            )
            logged_instructions = True
        else:
            logger.info(
                "Still waiting for agy CLI authentication (%s); checking again in %.0fs...",
                detail or "not signed in",
                poll_interval,
            )

        if event.wait(timeout=poll_interval):
            return False

    return False


def connect_rabbitmq(cfg: AIConfig) -> pika.BlockingConnection:
    params = pika.ConnectionParameters(
        host=cfg.rabbitmq.host,
        port=cfg.rabbitmq.port,
        heartbeat=cfg.rabbitmq.heartbeat,
    )
    last_err: Exception | None = None
    for attempt in range(1, cfg.rabbitmq.connect_retries + 1):
        try:
            return pika.BlockingConnection(parameters=params)
        except AMQPConnectionError as exc:
            last_err = exc
            logger.warning(
                "RabbitMQ connection attempt %d/%d failed (%s); retrying in %.1fs...",
                attempt,
                cfg.rabbitmq.connect_retries,
                exc,
                cfg.rabbitmq.retry_delay,
            )
            time.sleep(cfg.rabbitmq.retry_delay)
    assert last_err is not None
    raise last_err


def register_workers(channel: Any, cfg: AIConfig, routes: Sequence[str]) -> list[str]:
    exchange = cfg.rabbitmq.ai_exchange
    workers = build_workers(cfg)

    channel.exchange_declare(
        exchange=exchange,
        exchange_type="direct",
        durable=True,
    )

    registered: list[str] = []
    for route_key in routes:
        if route_key not in workers:
            raise ValueError(
                f"Unknown route_key '{route_key}'. Valid choices: {', '.join(ALL_ROUTES)}"
            )
        worker = workers[route_key]
        queue_name = f"{exchange}.{worker['name']}"
        channel.queue_declare(queue=queue_name, durable=True)
        channel.queue_bind(
            queue=queue_name,
            routing_key=worker["name"],
            exchange=exchange,
        )
        channel.basic_consume(
            queue=queue_name,
            on_message_callback=worker["callback"],
            auto_ack=worker.get("auto_ack", False),
        )
        registered.append(worker["name"])
        logger.info("Registered AI router queue=%s routing_key=%s", queue_name, worker["name"])

    return registered


def main(argv: Sequence[str] | None = None) -> None:
    args = parse_args(argv)
    cfg = AIConfig.from_env()
    stop_event = threading.Event()

    def _handle_early_shutdown(signum: int, _frame: Any) -> None:
        logger.info("Received signal %s, shutting down AI service...", signum)
        stop_event.set()

    signal.signal(signal.SIGTERM, _handle_early_shutdown)
    signal.signal(signal.SIGINT, _handle_early_shutdown)

    if "second_validate" in args.routes:
        poll_interval = float(os.getenv("AI_AGY_AUTH_POLL_INTERVAL") or "10.0")
        if not wait_for_agy_auth(cfg, poll_interval=poll_interval, stop_event=stop_event):
            logger.info("AI service stopped before agy authentication completed.")
            return

    if stop_event.is_set():
        return

    connection = connect_rabbitmq(cfg)
    channel = connection.channel()
    channel.basic_qos(prefetch_count=1)

    registered = register_workers(channel, cfg, args.routes)

    def _handle_shutdown(signum: int, _frame: Any) -> None:
        logger.info("Received signal %s, stopping AI consumer...", signum)
        stop_event.set()
        if connection.is_open:
            connection.add_callback_threadsafe(channel.stop_consuming)

    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)

    try:
        logger.info(
            "Starting services.ai RabbitMQ consumer on exchange=%s routes=%s",
            cfg.rabbitmq.ai_exchange,
            ",".join(registered),
        )
        channel.start_consuming()
    except Exception:
        logger.exception("AI consumer stopped due to unhandled error")
        raise
    finally:
        logger.info("Shutting down AI service...")
        if connection.is_open:
            connection.close()


if __name__ == "__main__":
    main()

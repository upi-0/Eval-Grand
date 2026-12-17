from __future__ import annotations

import subprocess
import threading
import unittest
from unittest.mock import MagicMock

from services.ai.__main__ import (
    ALL_ROUTES,
    check_agy_auth,
    parse_args,
    register_workers,
    wait_for_agy_auth,
)
from services.ai.config import (
    AIConfig,
    AgyConfig,
    DecisionConfig,
    FirstValidateCriteriaConfig,
    RabbitMQConfig,
    StorageConfig,
)


def _make_config() -> AIConfig:
    return AIConfig(
        rabbitmq=RabbitMQConfig(),
        decision=DecisionConfig(),
        first_validate=FirstValidateCriteriaConfig(),
        storage=StorageConfig(),
        agy=AgyConfig(),
    )


class TestMainRoutes(unittest.TestCase):
    def test_parse_args_defaults_to_all_routes(self) -> None:
        args = parse_args([])
        self.assertEqual(args.routes, list(ALL_ROUTES))

    def test_parse_args_selected_and_deduplicated(self) -> None:
        args = parse_args(
            ["--routes", "first_validate", "audit_authority_message", "first_validate"]
        )
        self.assertEqual(args.routes, ["first_validate", "audit_authority_message"])

    def test_parse_args_rejects_unknown_route(self) -> None:
        with self.assertRaises(SystemExit):
            parse_args(["--routes", "unknown_route"])

    def test_register_workers_selected_routes_only(self) -> None:
        cfg = _make_config()
        channel = MagicMock()

        registered = register_workers(channel, cfg, ["second_validate"])

        self.assertEqual(registered, ["second_validate"])
        channel.exchange_declare.assert_called_once_with(
            exchange="ai",
            exchange_type="direct",
            durable=True,
        )
        channel.queue_declare.assert_called_once_with(
            queue="ai.second_validate",
            durable=True,
        )
        channel.queue_bind.assert_called_once_with(
            queue="ai.second_validate",
            routing_key="second_validate",
            exchange="ai",
        )
        channel.basic_consume.assert_called_once()


class TestAgyAuthGate(unittest.TestCase):
    def test_check_agy_auth_success(self) -> None:
        cfg = _make_config()

        def fake_runner(cmd, **kwargs):
            self.assertEqual(cmd, ["agy", "login", "--status"])
            return subprocess.CompletedProcess(cmd, 0, stdout="Signed in\n", stderr="")

        ok, detail = check_agy_auth(cfg, runner=fake_runner)
        self.assertTrue(ok)
        self.assertEqual(detail, "Signed in")

    def test_check_agy_auth_not_signed_in(self) -> None:
        cfg = _make_config()

        def fake_runner(cmd, **kwargs):
            return subprocess.CompletedProcess(cmd, 1, stdout="", stderr="Not signed in\n")

        ok, detail = check_agy_auth(cfg, runner=fake_runner)
        self.assertFalse(ok)
        self.assertEqual(detail, "Not signed in")

    def test_check_agy_auth_missing_binary(self) -> None:
        cfg = _make_config()

        def fake_runner(cmd, **kwargs):
            raise FileNotFoundError("agy not found")

        ok, detail = check_agy_auth(cfg, runner=fake_runner)
        self.assertFalse(ok)
        self.assertIn("failed to invoke", detail)

    def test_wait_for_agy_auth_polls_until_ready(self) -> None:
        cfg = _make_config()
        calls = {"count": 0}

        def fake_runner(cmd, **kwargs):
            calls["count"] += 1
            rc = 0 if calls["count"] >= 2 else 1
            return subprocess.CompletedProcess(cmd, rc, stdout="", stderr="not logged in")

        result = wait_for_agy_auth(cfg, poll_interval=0.01, runner=fake_runner)
        self.assertTrue(result)
        self.assertEqual(calls["count"], 2)

    def test_wait_for_agy_auth_stops_on_event(self) -> None:
        cfg = _make_config()
        stop_event = threading.Event()

        def fake_runner(cmd, **kwargs):
            stop_event.set()
            return subprocess.CompletedProcess(cmd, 1, stdout="", stderr="not logged in")

        result = wait_for_agy_auth(
            cfg,
            poll_interval=60.0,
            stop_event=stop_event,
            runner=fake_runner,
        )
        self.assertFalse(result)


if __name__ == "__main__":
    unittest.main()

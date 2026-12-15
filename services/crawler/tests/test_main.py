from __future__ import annotations

import unittest
from unittest.mock import MagicMock

from services.crawler.__main__ import ALL_ROUTES, EXCHANGE, parse_args, register_workers


class TestCrawlerMain(unittest.TestCase):
    def test_parse_args_defaults_to_all_routes(self) -> None:
        args = parse_args([])
        self.assertEqual(args.routes, list(ALL_ROUTES))

    def test_parse_args_accepts_subset_and_deduplicates(self) -> None:
        args = parse_args(["--routes", "gather", "scrape", "gather"])
        self.assertEqual(args.routes, ["gather", "scrape"])

    def test_parse_args_single_route(self) -> None:
        args = parse_args(["--routes", "fulfill"])
        self.assertEqual(args.routes, ["fulfill"])

    def test_parse_args_rejects_unknown_route(self) -> None:
        with self.assertRaises(SystemExit) as ctx:
            parse_args(["--routes", "unknown_route"])
        self.assertNotEqual(ctx.exception.code, 0)

    def test_register_workers_binds_only_selected_routes(self) -> None:
        channel = MagicMock()
        registered = register_workers(channel, ["gather", "scrape"])

        self.assertEqual(registered, ["gather", "scrape"])
        channel.exchange_declare.assert_called_once_with(
            exchange=EXCHANGE,
            exchange_type="direct",
            durable=True,
        )
        self.assertEqual(channel.queue_declare.call_count, 2)
        self.assertEqual(channel.queue_bind.call_count, 2)
        self.assertEqual(channel.basic_consume.call_count, 2)

        declared_queues = [c.kwargs["queue"] for c in channel.queue_declare.call_args_list]
        self.assertEqual(declared_queues, ["crawler.gather", "crawler.scrape"])

        auto_acks = [c.kwargs["auto_ack"] for c in channel.basic_consume.call_args_list]
        self.assertEqual(auto_acks, [False, False])


if __name__ == "__main__":
    unittest.main()

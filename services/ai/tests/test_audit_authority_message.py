from __future__ import annotations

import json
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

from services.ai.config import (
    AIConfig,
    AgyConfig,
    DecisionConfig,
    FirstValidateCriteriaConfig,
    RabbitMQConfig,
    StorageConfig,
)
from services.ai.decision import DecisionAPIError, DecisionClient, DecisionResponse
from services.ai.schemas import AuditAuthorityMessageResult
from services.ai.scripts.audit_authority_message import (
    callback as audit_authority_callback,
    process_audit_authority_message,
)


def _make_config() -> AIConfig:
    return AIConfig(
        rabbitmq=RabbitMQConfig(
            core_exchange="core",
            core_audit_result_routing_key="audit_authority_message",
            audit_authority_routing_key="audit_authority_message",
        ),
        decision=DecisionConfig(
            base_url="https://api.typesafe.ai",
            endpoint="systemone",
            api_key="test-key",
            model="jev-1.14",
            max_retries=1,
            retry_backoff=0.0,
        ),
        first_validate=FirstValidateCriteriaConfig(),
        storage=StorageConfig(),
        agy=AgyConfig(),
    )


def _sample_request(**overrides) -> dict:
    base = {
        "response_id": "resp-001",
        "report_id": "rep-uuid-001",
        "public_id": "rep_abc1234567",
        "authority_id": "auth-001",
        "authority_name": "Dinas Bina Marga Kota Bandung",
        "sensitivity_tier": "public_service",
        "report_context": "Jalan berlubang di Jl. Cihampelas membahayakan pengendara.",
        "message": (
            "Tim Reaksi Cepat Bidang Jalan akan melakukan penambalan aspal pada "
            "18 Desember 2026 pukul 09.00 WIB dengan PIC Kabid Pemeliharaan."
        ),
        "proof_of_action_note": "Surat tugas lapangan nomor 123/BM/2026",
        "proof_of_action_media_bob": None,
        "procedural_status": None,
        "registration_number": None,
        "requested_resolution": True,
    }
    base.update(overrides)
    return base


class TestAuditAuthorityMessage(unittest.TestCase):
    def setUp(self) -> None:
        self.cfg = _make_config()
        self.ch = MagicMock()
        self.method = SimpleNamespace(delivery_tag=99)
        self.props = SimpleNamespace()

    def test_substantive_public_service_reply_publishes_completed_result(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "has_concrete_action_plan": {"type": "noul", "noul": 0.92},
                    "has_schedule_or_timeframe": {"type": "noul", "noul": 0.88},
                    "has_responsible_unit_or_pic": {"type": "noul", "noul": 0.85},
                    "is_normative_template": {"type": "noul", "noul": 0.08},
                },
            }
        )

        body = json.dumps(_sample_request()).encode("utf-8")
        audit_authority_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            decision_client=client,
        )

        self.ch.exchange_declare.assert_called_once_with(
            exchange="core", exchange_type="direct", durable=True
        )
        self.ch.basic_publish.assert_called_once()
        pub_kwargs = self.ch.basic_publish.call_args.kwargs
        self.assertEqual(pub_kwargs["exchange"], "core")
        self.assertEqual(pub_kwargs["routing_key"], "audit_authority_message")

        result = AuditAuthorityMessageResult.model_validate_json(pub_kwargs["body"])
        self.assertEqual(result.response_id, "resp-001")
        self.assertEqual(result.audit_status, "completed")
        self.assertTrue(result.audit_is_substantive)
        self.assertEqual(result.audit_label, "Respons Substantif Lengkap")
        self.assertEqual(result.audit_missing_elements, [])
        self.assertTrue(result.requested_resolution)
        self.assertEqual(result.audit_model, "jev-1.14")
        self.ch.basic_ack.assert_called_once_with(99)

    def test_normative_boilerplate_reply_marked_non_substantive(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "has_concrete_action_plan": {"type": "noul", "noul": 0.15},
                    "has_schedule_or_timeframe": {"type": "noul", "noul": 0.10},
                    "has_responsible_unit_or_pic": {"type": "noul", "noul": 0.20},
                    "is_normative_template": {"type": "noul", "noul": 0.91},
                },
            }
        )

        body = json.dumps(
            _sample_request(
                message="Terima kasih atas laporannya, akan kami koordinasikan lebih lanjut.",
                requested_resolution=False,
            )
        ).encode("utf-8")
        outcome = process_audit_authority_message(
            body, config=self.cfg, decision_client=client
        )

        self.assertTrue(outcome.ack)
        self.assertIsNotNone(outcome.result)
        self.assertEqual(outcome.result.audit_status, "completed")
        self.assertFalse(outcome.result.audit_is_substantive)
        self.assertEqual(outcome.result.audit_label, "Respons Normatif / Template")
        self.assertEqual(len(outcome.result.audit_missing_elements), 3)

    def test_sensitive_legal_procedural_reply_uses_due_process_question(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.return_value = DecisionResponse.from_dict(
            {
                "model": "jev-1.14",
                "answers": {
                    "has_concrete_action_plan": {"type": "noul", "noul": 0.72},
                    "has_schedule_or_timeframe": {"type": "noul", "noul": 0.40},
                    "has_responsible_unit_or_pic": {"type": "noul", "noul": 0.80},
                    "is_normative_template": {"type": "noul", "noul": 0.12},
                    "has_due_process_clarity": {"type": "noul", "noul": 0.86},
                },
            }
        )

        body = json.dumps(
            _sample_request(
                authority_name="Polrestabes Bandung",
                sensitivity_tier="sensitive_legal",
                procedural_status="Penyelidikan",
                registration_number="LP/B/123/XII/2026/SPKT",
                message="Laporan telah diregistrasi oleh Satreskrim dengan nomor LP/B/123/XII/2026/SPKT dan masuk tahap penyelidikan.",
            )
        ).encode("utf-8")
        outcome = process_audit_authority_message(
            body, config=self.cfg, decision_client=client
        )

        asked_keys = set(client.evaluate.call_args.kwargs["questions"].keys())
        self.assertIn("has_due_process_clarity", asked_keys)
        self.assertTrue(outcome.ack)
        self.assertIsNotNone(outcome.result)
        self.assertTrue(outcome.result.audit_is_substantive)
        self.assertEqual(outcome.result.audit_label, "Respons Prosedural Substantif")

    def test_transient_decision_error_nacks_with_requeue(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.side_effect = DecisionAPIError("503", status_code=503, transient=True)

        body = json.dumps(_sample_request()).encode("utf-8")
        audit_authority_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            decision_client=client,
        )

        self.ch.basic_nack.assert_called_once_with(99, requeue=True)
        self.ch.basic_publish.assert_not_called()

    def test_permanent_decision_error_publishes_failed_result_and_acks(self) -> None:
        client = MagicMock(spec=DecisionClient)
        client.evaluate.side_effect = DecisionAPIError("400 bad request", status_code=400, transient=False)

        body = json.dumps(_sample_request()).encode("utf-8")
        audit_authority_callback(
            self.ch,
            self.method,
            self.props,
            body,
            config=self.cfg,
            decision_client=client,
        )

        self.ch.basic_ack.assert_called_once_with(99)
        self.ch.basic_publish.assert_called_once()
        result = AuditAuthorityMessageResult.model_validate_json(
            self.ch.basic_publish.call_args.kwargs["body"]
        )
        self.assertEqual(result.audit_status, "failed")
        self.assertIsNone(result.audit_is_substantive)

    def test_malformed_json_and_invalid_payload_ack_and_skip(self) -> None:
        client = MagicMock(spec=DecisionClient)

        out_bad = process_audit_authority_message(
            b"{invalid json", config=self.cfg, decision_client=client
        )
        self.assertTrue(out_bad.ack)
        self.assertEqual(out_bad.skipped_reason, "malformed_json")

        out_invalid = process_audit_authority_message(
            json.dumps({"response_id": "only-one-field"}).encode("utf-8"),
            config=self.cfg,
            decision_client=client,
        )
        self.assertTrue(out_invalid.ack)
        self.assertEqual(out_invalid.skipped_reason, "invalid_payload")
        client.evaluate.assert_not_called()


if __name__ == "__main__":
    unittest.main()

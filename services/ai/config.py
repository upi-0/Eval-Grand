from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Optional

from dotenv import load_dotenv

load_dotenv()


def _parse_bool(value: Optional[str], default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class RabbitMQConfig:
    host: str = "localhost"
    port: int = 5672
    heartbeat: int = 600
    connect_retries: int = 15
    retry_delay: float = 2.0
    ai_exchange: str = "ai"
    crawler_exchange: str = "crawler"
    fulfill_routing_key: str = "fulfill"
    core_exchange: str = "core"
    core_report_routing_key: str = "report"
    core_audit_result_routing_key: str = "audit_authority_message"
    audit_authority_routing_key: str = "audit_authority_message"

    @classmethod
    def from_env(cls) -> "RabbitMQConfig":
        return cls(
            host=os.getenv("RABBITMQ_HOST") or "localhost",
            port=int(os.getenv("RABBITMQ_PORT") or "5672"),
            heartbeat=int(os.getenv("RABBITMQ_HEARTBEAT") or "600"),
            connect_retries=int(os.getenv("RABBITMQ_CONNECT_RETRIES") or "15"),
            retry_delay=float(os.getenv("RABBITMQ_RETRY_DELAY") or "2.0"),
            ai_exchange=os.getenv("AI_EXCHANGE") or "ai",
            crawler_exchange=os.getenv("AI_CRAWLER_EXCHANGE") or "crawler",
            fulfill_routing_key=os.getenv("AI_CRAWLER_FULFILL_ROUTING_KEY") or "fulfill",
            core_exchange=os.getenv("AI_CORE_EXCHANGE") or "core",
            core_report_routing_key=os.getenv("AI_CORE_REPORT_ROUTING_KEY") or "report",
            core_audit_result_routing_key=(
                os.getenv("AI_CORE_AUDIT_RESULT_ROUTING_KEY") or "audit_authority_message"
            ),
            audit_authority_routing_key=(
                os.getenv("AI_AUDIT_AUTHORITY_ROUTING_KEY") or "audit_authority_message"
            ),
        )


@dataclass(frozen=True)
class DecisionConfig:
    base_url: str = "https://api.typesafe.ai"
    endpoint: str = "systemone"
    api_key: str = ""
    model: str = "jev-1.14"
    timeout: float = 30.0
    max_retries: int = 2
    retry_backoff: float = 0.5

    @classmethod
    def from_env(cls) -> "DecisionConfig":
        base_url = (os.getenv("AI_DECISION_BASEURL") or "https://api.typesafe.ai").strip()
        endpoint = (os.getenv("AI_DECISION_ENDPOINT") or "systemone").strip()
        api_key = (os.getenv("AI_DECISION_API_KEY") or "").strip()
        model = (os.getenv("AI_DECISION_MODEL") or "jev-1.14").strip()

        return cls(
            base_url=base_url,
            endpoint=endpoint,
            api_key=api_key,
            model=model,
            timeout=float(os.getenv("AI_DECISION_TIMEOUT") or "30.0"),
            max_retries=int(os.getenv("AI_DECISION_MAX_RETRIES") or "2"),
            retry_backoff=float(os.getenv("AI_DECISION_RETRY_BACKOFF") or "0.5"),
        )


@dataclass(frozen=True)
class FirstValidateCriteriaConfig:
    pilot_region: str = "Indonesia (Wilayah Percontohan)"
    min_actionable: float = 0.5
    min_thumbnail_match: float = 0.35
    min_location_context: float = 0.5
    require_location_in_caption: bool = False
    max_incident_age_days: int = 3

    @classmethod
    def from_env(cls) -> "FirstValidateCriteriaConfig":
        return cls(
            pilot_region=os.getenv("AI_PILOT_REGION") or "Indonesia (Wilayah Percontohan)",
            min_actionable=float(os.getenv("AI_FIRST_VALIDATE_MIN_ACTIONABLE") or "0.5"),
            min_thumbnail_match=float(os.getenv("AI_FIRST_VALIDATE_MIN_MATCH") or "0.45"),
            min_location_context=float(os.getenv("AI_FIRST_VALIDATE_MIN_LOCATION") or "0.5"),
            require_location_in_caption=_parse_bool(
                os.getenv("AI_FIRST_VALIDATE_REQUIRE_LOCATION"), default=False
            ),
            max_incident_age_days=max(0, int(os.getenv("AI_MAX_INCIDENT_AGE_DAYS") or "3")),
        )


@dataclass(frozen=True)
class StorageConfig:
    core_api_base_url: str = "http://localhost:3000"
    core_internal_api_key: str = ""
    core_api_timeout: float = 15.0
    core_api_max_retries: int = 2
    core_api_retry_backoff: float = 0.5
    bob_max_retries: int = 2
    bob_retry_backoff: float = 0.5

    @classmethod
    def from_env(cls) -> "StorageConfig":
        return cls(
            core_api_base_url=(
                os.getenv("CORE_API_BASE_URL") or "http://localhost:3000"
            ).strip().rstrip("/"),
            core_internal_api_key=(os.getenv("CORE_INTERNAL_API_KEY") or "").strip(),
            core_api_timeout=float(os.getenv("CORE_API_TIMEOUT") or "15.0"),
            core_api_max_retries=int(os.getenv("CORE_API_MAX_RETRIES") or "2"),
            core_api_retry_backoff=float(os.getenv("CORE_API_RETRY_BACKOFF") or "0.5"),
            bob_max_retries=int(os.getenv("AI_BOB_MAX_RETRIES") or "2"),
            bob_retry_backoff=float(os.getenv("AI_BOB_RETRY_BACKOFF") or "0.5"),
        )


@dataclass(frozen=True)
class AgyConfig:
    binary: str = "agy"
    agent: Optional[str] = "osint-extractor"
    mode: Optional[str] = "auto"
    model: Optional[str] = None
    effort: Optional[str] = None
    timeout_seconds: int = 120
    sandbox: bool = False
    cache_dir: str = "services/ai/data/cache"
    max_comments: int = 15
    media_timeout: float = 20.0

    @classmethod
    def from_env(cls) -> "AgyConfig":
        agent = (os.getenv("AI_AGY_AGENT") or "osint-extractor").strip() or None
        mode = (os.getenv("AI_AGY_MODE") or "auto").strip() or None
        model = (os.getenv("AI_AGY_MODEL") or "").strip() or None
        effort = (os.getenv("AI_AGY_EFFORT") or "").strip() or None
        return cls(
            binary=os.getenv("AI_AGY_BIN") or "agy",
            agent=agent,
            mode=mode,
            model=model,
            effort=effort,
            timeout_seconds=int(os.getenv("AI_AGY_TIMEOUT_SECONDS") or "120"),
            sandbox=_parse_bool(os.getenv("AI_AGY_SANDBOX"), default=False),
            cache_dir=os.getenv("AI_HARNESS_CACHE_DIR") or "services/ai/data/cache",
            max_comments=max(0, int(os.getenv("AI_HARNESS_MAX_COMMENTS") or "15")),
            media_timeout=float(os.getenv("AI_HARNESS_MEDIA_TIMEOUT") or "20.0"),
        )


@dataclass(frozen=True)
class AIConfig:
    rabbitmq: RabbitMQConfig
    decision: DecisionConfig
    first_validate: FirstValidateCriteriaConfig
    storage: StorageConfig
    agy: AgyConfig

    @classmethod
    def from_env(cls) -> "AIConfig":
        return cls(
            rabbitmq=RabbitMQConfig.from_env(),
            decision=DecisionConfig.from_env(),
            first_validate=FirstValidateCriteriaConfig.from_env(),
            storage=StorageConfig.from_env(),
            agy=AgyConfig.from_env(),
        )

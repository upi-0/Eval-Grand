from __future__ import annotations

import json
import re
import subprocess
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Generic, Optional, TypeVar

from pydantic import BaseModel, ValidationError

from ..config import AgyConfig

T = TypeVar("T", bound=BaseModel)

_ENVELOPE_KEYS = (
    "structured_output",
    "result",
    "response",
    "output",
    "text",
    "content",
    "message",
)


class AgyHarnessError(Exception):
    """Raised when invoking `agy -p` or parsing its structured output fails."""

    def __init__(
        self,
        message: str,
        *,
        returncode: Optional[int] = None,
        stdout: str = "",
        stderr: str = "",
    ) -> None:
        super().__init__(message)
        self.returncode = returncode
        self.stdout = stdout
        self.stderr = stderr


@dataclass(frozen=True)
class AgyRunResult(Generic[T]):
    raw_stdout: str
    data: Any
    parsed: Optional[T] = None


def _try_validate_candidate(val: Any, response_model: type[T]) -> Optional[T]:
    if isinstance(val, dict):
        try:
            return response_model.model_validate(val)
        except ValidationError:
            pass

        for key in _ENVELOPE_KEYS:
            if key not in val:
                continue
            parsed = _try_validate_candidate(val[key], response_model)
            if parsed is not None:
                return parsed
        return None

    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None

        fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", s, flags=re.DOTALL)
        if fence:
            s = fence.group(1)

        try:
            inner = json.loads(s)
            parsed = _try_validate_candidate(inner, response_model)
            if parsed is not None:
                return parsed
        except ValueError:
            pass

        decoder = json.JSONDecoder()
        idx = 0
        while True:
            pos = s.find("{", idx)
            if pos == -1:
                break
            try:
                inner, end_pos = decoder.raw_decode(s, pos)
                parsed = _try_validate_candidate(inner, response_model)
                if parsed is not None:
                    return parsed
                idx = end_pos
            except ValueError:
                idx = pos + 1
        return None

    return None


def _parse_json_stdout(raw_stdout: str) -> Any:
    text = raw_stdout.strip()
    if not text:
        raise ValueError("Empty stdout from agy")

    try:
        return json.loads(text)
    except ValueError:
        pass

    # Fallback: scan lines in reverse (handles preceding CLI log lines)
    for line in reversed(text.splitlines()):
        stripped = line.strip()
        if not stripped.startswith("{"):
            continue
        try:
            return json.loads(stripped)
        except ValueError:
            continue

    # Fallback: strip markdown code fence or scan with raw_decode
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL)
    if fence:
        try:
            return json.loads(fence.group(1))
        except ValueError:
            pass

    decoder = json.JSONDecoder()
    idx = 0
    while True:
        pos = text.find("{", idx)
        if pos == -1:
            break
        try:
            obj, _ = decoder.raw_decode(text, pos)
            return obj
        except ValueError:
            idx = pos + 1

    raise ValueError("No valid JSON object found in stdout")


class AgyHarness:
    """Reusable subprocess harness for `agy -p` (Pilar 2B)."""

    def __init__(
        self,
        config: Optional[AgyConfig] = None,
        runner: Callable[..., subprocess.CompletedProcess[str]] = subprocess.run,
    ) -> None:
        self.config = config or AgyConfig.from_env()
        self._runner = runner

    def build_command(
        self,
        prompt: str,
        *,
        json_schema: Optional[dict[str, Any] | str] = None,
        add_dirs: Optional[Sequence[str]] = None,
        agent: Optional[str] = None,
        mode: Optional[str] = None,
    ) -> list[str]:
        cmd: list[str] = [
            self.config.binary,
            "-p",
            prompt,
            "--output-format",
            "json",
            "--disable-slash-commands",
        ]

        resolved_agent = agent if agent is not None else self.config.agent
        resolved_mode = mode if mode is not None else self.config.mode

        if resolved_agent:
            cmd.extend(["--agent", resolved_agent])
        if resolved_mode:
            cmd.extend(["--mode", resolved_mode])
        if self.config.model:
            cmd.extend(["--model", self.config.model])
        if self.config.effort:
            cmd.extend(["--effort", self.config.effort])
        if self.config.timeout_seconds > 0:
            cmd.extend(["--print-timeout", f"{self.config.timeout_seconds}s"])
        if self.config.sandbox:
            cmd.append("--sandbox")
        if add_dirs:
            for directory in add_dirs:
                cmd.extend(["--add-dir", str(directory)])
        if json_schema is not None:
            schema_arg = (
                json.dumps(json_schema) if isinstance(json_schema, dict) else str(json_schema)
            )
            cmd.extend(["--json-schema", schema_arg])

        return cmd

    @staticmethod
    def _validate_model(data: Any, response_model: type[T], *, raw_stdout: str = "") -> T:
        parsed = _try_validate_candidate(data, response_model)
        if parsed is not None:
            return parsed

        if raw_stdout:
            parsed = _try_validate_candidate(raw_stdout, response_model)
            if parsed is not None:
                return parsed

        raise AgyHarnessError(
            f"agy -p JSON output did not match schema {response_model.__name__}",
            stdout=raw_stdout or (json.dumps(data) if not isinstance(data, str) else data),
        )

    def run(
        self,
        prompt: str,
        *,
        response_model: Optional[type[T]] = None,
        json_schema: Optional[dict[str, Any] | str] = None,
        add_dirs: Optional[Sequence[str]] = None,
        agent: Optional[str] = None,
        mode: Optional[str] = None,
        cwd: Optional[str | Path] = None,
    ) -> AgyRunResult[T]:
        resolved_schema = json_schema
        if response_model is not None and resolved_schema is None:
            resolved_schema = response_model.model_json_schema()

        cmd = self.build_command(
            prompt,
            json_schema=resolved_schema,
            add_dirs=add_dirs,
            agent=agent,
            mode=mode,
        )
        proc_timeout = (
            self.config.timeout_seconds + 15 if self.config.timeout_seconds > 0 else None
        )

        try:
            proc = self._runner(
                cmd,
                capture_output=True,
                text=True,
                check=False,
                cwd=cwd,
                timeout=proc_timeout,
            )
        except subprocess.TimeoutExpired as exc:
            raise AgyHarnessError(
                f"agy -p timed out after {proc_timeout}s",
                stdout=exc.stdout or "" if isinstance(exc.stdout, str) else "",
                stderr=exc.stderr or "" if isinstance(exc.stderr, str) else "",
            ) from exc
        except OSError as exc:
            raise AgyHarnessError(f"Failed to invoke agy binary '{self.config.binary}': {exc}") from exc

        if proc.returncode != 0:
            raise AgyHarnessError(
                f"agy -p exited with code {proc.returncode}",
                returncode=proc.returncode,
                stdout=proc.stdout,
                stderr=proc.stderr,
            )

        try:
            data = _parse_json_stdout(proc.stdout)
        except ValueError as exc:
            raise AgyHarnessError(
                f"agy -p returned non-JSON stdout: {exc}",
                returncode=proc.returncode,
                stdout=proc.stdout,
                stderr=proc.stderr,
            ) from exc

        parsed: Optional[T] = None
        if response_model is not None:
            parsed = self._validate_model(data, response_model, raw_stdout=proc.stdout)

        return AgyRunResult(raw_stdout=proc.stdout, data=data, parsed=parsed)

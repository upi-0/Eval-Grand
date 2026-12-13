from __future__ import annotations

import json
import subprocess
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Generic, Optional, TypeVar

from pydantic import BaseModel, ValidationError

from ..config import AgyConfig

T = TypeVar("T", bound=BaseModel)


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


class AgyHarness:
    """Reusable subprocess harness for `agy -p` (planned for Pilar 2B)."""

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
    ) -> list[str]:
        cmd: list[str] = [
            self.config.binary,
            "-p",
            prompt,
            "--output-format",
            "json",
            "--disable-slash-commands",
        ]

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
    def _validate_model(data: Any, response_model: type[T]) -> T:
        try:
            return response_model.model_validate(data)
        except ValidationError:
            pass

        if isinstance(data, dict):
            for key in ("structured_output", "result", "response"):
                if key not in data:
                    continue
                inner = data[key]
                if isinstance(inner, str):
                    try:
                        inner = json.loads(inner)
                    except ValueError:
                        continue
                try:
                    return response_model.model_validate(inner)
                except ValidationError:
                    continue

        raise AgyHarnessError(
            f"agy -p JSON output did not match schema {response_model.__name__}",
            stdout=json.dumps(data) if not isinstance(data, str) else data,
        )

    def run(
        self,
        prompt: str,
        *,
        response_model: Optional[type[T]] = None,
        json_schema: Optional[dict[str, Any] | str] = None,
        add_dirs: Optional[Sequence[str]] = None,
        cwd: Optional[str | Path] = None,
    ) -> AgyRunResult[T]:
        resolved_schema = json_schema
        if response_model is not None and resolved_schema is None:
            resolved_schema = response_model.model_json_schema()

        cmd = self.build_command(
            prompt,
            json_schema=resolved_schema,
            add_dirs=add_dirs,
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

        if proc.returncode != 0:
            raise AgyHarnessError(
                f"agy -p exited with code {proc.returncode}",
                returncode=proc.returncode,
                stdout=proc.stdout,
                stderr=proc.stderr,
            )

        try:
            data = json.loads(proc.stdout)
        except ValueError as exc:
            raise AgyHarnessError(
                f"agy -p returned non-JSON stdout: {exc}",
                returncode=proc.returncode,
                stdout=proc.stdout,
                stderr=proc.stderr,
            ) from exc

        parsed: Optional[T] = None
        if response_model is not None:
            parsed = self._validate_model(data, response_model)

        return AgyRunResult(raw_stdout=proc.stdout, data=data, parsed=parsed)

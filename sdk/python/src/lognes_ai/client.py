from __future__ import annotations

import json
import os
import threading
import time
import uuid
import urllib.error
import urllib.request
from typing import Any

from .generated import Receipt

# A line is kept only when Lognes did not answer or asked to wait. A line that
# Lognes refused, such as a bad field or a used-up limit, is never kept.
_KEEP = {"network", "rate_limited"}
_MAX_UNSENT = 10_000


class LognesError(Exception):
    def __init__(self, code: str, message: str, event_id: str | None = None):
        super().__init__(message)
        self.code = code
        # Set on a failed write, so the same line can be sent again with this id.
        self.event_id = event_id


class Lognes:
    def __init__(
        self,
        key: str,
        base_url: str = "http://localhost:8787",
        timeout: float = 3,
        retries: int = 1,
        unsent_file: str | None = "",
    ):
        self.key = key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.retries = retries
        # Lines that could not be sent are kept here and sent again on the next
        # call. Pass None to keep nothing. Default: memory, plus the file
        # .lognes-unsent.jsonl, or LOGNES_UNSENT_FILE when that is set.
        if unsent_file == "":
            unsent_file = os.environ.get("LOGNES_UNSENT_FILE", "").strip() or ".lognes-unsent.jsonl"
        self.unsent_file = unsent_file
        self._unsent: list[dict[str, Any]] = []
        self._loaded = False
        self._lock = threading.Lock()

    def log_action(self, **fields: Any) -> Receipt:
        """Writes one line. When Lognes cannot be reached, the line is kept and the call raises."""
        self.flush()
        line = {**fields, "event_id": fields.get("event_id") or str(uuid.uuid4())}
        try:
            return self._send(line)
        except LognesError as error:
            if error.code in _KEEP:
                self._keep(line)
            raise

    def verify_chain(self, log: str = "default", from_seq: int | None = None, to_seq: int | None = None) -> dict[str, Any]:
        self.flush()
        query = [f"log={log}"]
        if from_seq is not None:
            query.append(f"from_seq={from_seq}")
        if to_seq is not None:
            query.append(f"to_seq={to_seq}")
        return self._request("GET", "/v1/chain/verify?" + "&".join(query))

    def read_link(self, log: str, expires_at: str | None = None) -> dict[str, Any]:
        """A read-only link shows one log. Make one per customer log."""
        payload: dict[str, Any] = {"log": log}
        if expires_at is not None:
            payload["expires_at"] = expires_at
        return self._request("POST", "/v1/read-links", payload)

    def unsent_count(self) -> int:
        with self._lock:
            self._load()
            return len(self._unsent)

    def flush(self) -> None:
        """Sends kept lines again, oldest first. Stops at the first line that still fails."""
        with self._lock:
            self._load()
            while self._unsent:
                try:
                    self._send(self._unsent[0])
                except LognesError as error:
                    # Still unreachable or busy: keep the line for later.
                    if error.code in _KEEP:
                        return
                    # Lognes refused the kept line. Drop it so later lines can go.
                self._unsent.pop(0)
                self._save()

    def _send(self, line: dict[str, Any]) -> Receipt:
        last_error: LognesError | None = None
        for _ in range(self.retries + 1):
            try:
                return self._request("POST", "/v1/actions", line)
            except LognesError as error:
                last_error = error
                if error.code != "network":
                    break
        error = last_error or LognesError("write_failed", "The line was not written.")
        raise LognesError(error.code, str(error), line["event_id"])

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> Any:
        data = None if payload is None else json.dumps(payload).encode()
        request = urllib.request.Request(
            self.base_url + path,
            data=data,
            method=method,
            headers={"Authorization": f"Bearer {self.key}", "Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                return json.loads(response.read().decode())
        except urllib.error.HTTPError as error:
            try:
                body = json.loads(error.read().decode() or "{}")
            except ValueError:
                body = {}
            raise LognesError(body.get("code", "request_failed"), body.get("message", "The request failed.")) from error
        except Exception as error:
            raise LognesError("network", "Lognes did not answer. The line was not written.") from error

    def _keep(self, line: dict[str, Any]) -> None:
        with self._lock:
            self._load()
            if len(self._unsent) >= _MAX_UNSENT:
                return
            self._unsent.append(line)
            self._save()

    def _load(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        if not self.unsent_file:
            return
        try:
            with open(self.unsent_file, encoding="utf-8") as handle:
                kept = [json.loads(row) for row in handle.read().splitlines() if row.strip()]
        except (OSError, ValueError):
            # No file yet, or it cannot be read. Memory still holds this run's lines.
            return
        known = {line.get("event_id") for line in self._unsent}
        self._unsent = [line for line in kept if line.get("event_id") not in known] + self._unsent

    def _save(self) -> None:
        if not self.unsent_file:
            return
        temp = f"{self.unsent_file}.{os.getpid()}.{threading.get_ident()}.{time.time_ns()}.tmp"
        try:
            descriptor = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
                for line in self._unsent:
                    handle.write(json.dumps(line) + "\n")
            os.replace(temp, self.unsent_file)
        except OSError:
            # The file cannot be written, for example on a read-only disk. Memory keeps the lines.
            self.unsent_file = None
            try:
                os.remove(temp)
            except OSError:
                pass

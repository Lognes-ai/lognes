from __future__ import annotations

import json
import uuid
import urllib.error
import urllib.request
from typing import Any

from .generated import Receipt


class LognesError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class Lognes:
    def __init__(self, key: str, base_url: str = "http://localhost:8787", timeout: float = 10, retries: int = 2):
        self.key = key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.retries = retries

    def log_action(self, **fields: Any) -> Receipt:
        event_id = fields.get("event_id") or str(uuid.uuid4())
        payload = {**fields, "event_id": event_id}
        last_error: Exception | None = None
        for _ in range(self.retries + 1):
            try:
                return self._request("POST", "/v1/actions", payload)
            except LognesError as error:
                if error.code != "network":
                    raise
                last_error = error
        raise last_error or LognesError("write_failed", "The line was not written. Retry with the same event_id.")

    def verify_chain(self, log: str = "default", from_seq: int | None = None, to_seq: int | None = None) -> dict[str, Any]:
        query = [f"log={log}"]
        if from_seq is not None:
            query.append(f"from_seq={from_seq}")
        if to_seq is not None:
            query.append(f"to_seq={to_seq}")
        return self._request("GET", "/v1/chain/verify?" + "&".join(query))

    def _request(self, method: str, path: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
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
            body = json.loads(error.read().decode() or "{}")
            raise LognesError(body.get("code", "request_failed"), body.get("message", "The request failed.")) from error
        except Exception as error:
            raise LognesError("network", "The write did not succeed. Retry with the same event_id.") from error

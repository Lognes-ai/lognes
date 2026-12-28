import json
import os
import urllib.error
import urllib.request

import pytest

from lognes_ai.client import Lognes

BASE = os.environ.get("LOGNES_API_URL", "http://localhost:8787")


def api_up() -> bool:
    try:
        urllib.request.urlopen(BASE + "/openapi.json", timeout=2)
        return True
    except Exception:
        return False


@pytest.mark.skipif(not api_up(), reason="local API is not running")
def test_sandbox_log_and_verify():
    request = urllib.request.Request(BASE + "/v1/sandbox", method="POST")
    with urllib.request.urlopen(request, timeout=10) as response:
        issued = json.loads(response.read().decode())
    client = Lognes(issued["key"], base_url=BASE)
    receipt = client.log_action(
        actor_type="agent",
        actor_id="python-sdk",
        action="policy.bind",
        resource="policy_1",
        outcome="executed",
    )
    assert receipt["seq"] >= 1
    report = client.verify_chain()
    assert report["intact"] is True

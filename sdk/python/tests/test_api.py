import json
import os
import socket
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from lognes_ai.client import Lognes, LognesError

BASE = os.environ.get("LOGNES_API_URL", "http://localhost:8787")

LINE = dict(
    log="customer_184",
    actor_type="agent",
    actor_id="refund-agent",
    action="refund.approve",
    resource="refund_1",
    outcome="approved",
)


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class FakeApi(BaseHTTPRequestHandler):
    seen: list = []
    refuse = False

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("content-length", "0"))) or b"{}")
        FakeApi.seen.append((self.path, body))
        if FakeApi.refuse == "rate":
            answer, status = {"code": "rate_limited", "message": "wait"}, 429
        elif FakeApi.refuse:
            answer, status = {"code": "event_limit", "message": "limit"}, 403
        else:
            answer, status = {"event_id": body.get("event_id"), "log": body.get("log"), "seq": 1, "recorded_at": "now", "hash": "h", "sealed": False}, 200
            if self.path == "/v1/read-links":
                answer = {"id": "l1", "log": body["log"], "url": "https://lognes.ai/r/t", "token": "t", "expires_at": None}
        data = json.dumps(answer).encode()
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


@pytest.fixture
def fake_api():
    FakeApi.seen = []
    FakeApi.refuse = False
    server = ThreadingHTTPServer(("127.0.0.1", 0), FakeApi)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()


def test_gives_up_quickly_and_keeps_the_line():
    port = free_port()
    hang = socket.socket()
    hang.bind(("127.0.0.1", port))
    hang.listen(5)  # Accepts nothing, so every request waits for the timeout.
    try:
        client = Lognes("lg_test_x", base_url=f"http://127.0.0.1:{port}", timeout=0.2, retries=1, unsent_file=None)
        started = time.time()
        with pytest.raises(LognesError) as caught:
            client.log_action(**LINE)
        assert caught.value.code == "network"
        assert caught.value.event_id
        assert time.time() - started < 2
        assert client.unsent_count() == 1
    finally:
        hang.close()


def test_kept_line_survives_a_restart_and_is_sent_with_the_same_id(fake_api, tmp_path):
    unsent = str(tmp_path / "unsent.jsonl")
    port = free_port()
    hang = socket.socket()
    hang.bind(("127.0.0.1", port))
    hang.listen(5)
    try:
        before = Lognes("lg_test_x", base_url=f"http://127.0.0.1:{port}", timeout=0.2, retries=0, unsent_file=unsent)
        with pytest.raises(LognesError) as caught:
            before.log_action(**LINE)
    finally:
        hang.close()
    after = Lognes("lg_test_x", base_url=fake_api, unsent_file=unsent)
    after.flush()
    assert FakeApi.seen[0][1]["event_id"] == caught.value.event_id
    assert after.unsent_count() == 0
    assert open(unsent).read() == ""


def test_rate_limited_line_is_kept_and_sent_first_next_time(fake_api):
    FakeApi.refuse = "rate"
    client = Lognes("lg_test_x", base_url=fake_api, unsent_file=None)
    with pytest.raises(LognesError) as caught:
        client.log_action(**LINE)
    assert caught.value.code == "rate_limited"
    assert client.unsent_count() == 1
    FakeApi.refuse = False
    FakeApi.seen = []
    client.log_action(**{**LINE, "resource": "refund_2"})
    assert FakeApi.seen[0][1]["event_id"] == caught.value.event_id
    assert FakeApi.seen[1][1]["resource"] == "refund_2"
    assert client.unsent_count() == 0


def test_refused_line_is_not_kept(fake_api):
    FakeApi.refuse = True
    client = Lognes("lg_test_x", base_url=fake_api, unsent_file=None)
    with pytest.raises(LognesError) as caught:
        client.log_action(**LINE)
    assert caught.value.code == "event_limit"
    assert client.unsent_count() == 0


def test_read_link_for_one_log(fake_api):
    client = Lognes("lg_test_x", base_url=fake_api, unsent_file=None)
    assert client.read_link("customer_184")["log"] == "customer_184"
    assert FakeApi.seen[0] == ("/v1/read-links", {"log": "customer_184"})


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
    client = Lognes(issued["key"], base_url=BASE, unsent_file=None)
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

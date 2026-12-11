import asyncio
import os
from app import security, cache_budget


def request(headers, chunks=(), method="POST", delay=0):
    sent = []
    called = []
    iterator = iter(chunks)

    async def downstream(scope, receive, send):
        called.append(True)
        if method == "POST":
            event = await receive()
            assert event["type"] == "http.request"
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"OK"})

    async def receive():
        if delay:
            await asyncio.sleep(delay)
        return next(iterator, {"type": "http.request", "body": b"", "more_body": False})

    async def send(event):
        sent.append(event)

    asyncio.run(
        security.LocalSecurity(downstream)(
            {"type": "http", "path": "/api/test", "method": method, "headers": headers},
            receive,
            send,
        )
    )
    return sent[0]["status"], bool(called)


def test_malformed_authority_and_ambiguous_headers():
    for host in (
        b"evil@localhost",
        b"localhost/path",
        b"localhost?query",
        b"localhost:99999",
        b"localhost ",
    ):
        assert request([(b"host", host)]) == (400, False)
    host = [(b"host", b"localhost:8000")]
    assert request(host + [(b"host", b"localhost")]) == (400, False)
    assert request(
        host + [(b"content-length", b"0"), (b"transfer-encoding", b"chunked")]
    ) == (400, False)
    assert request(host + [(b"content-length", b"+0")]) == (400, False)
    assert request(host + [(b"content-length", b"3")]) == (400, False)
    assert request(
        host
        + [(b"origin", b"http://localhost:8000"), (b"origin", b"http://localhost:5173")]
    ) == (400, False)
    assert request(
        host + [(b"content-length", b"2")],
        [{"type": "http.request", "body": b"{}", "more_body": False}],
    ) == (200, True)
    assert request([(b"host", b"[::1]:8000")], method="GET") == (200, True)


def test_slow_body_rejected_and_slots_released(monkeypatch):
    monkeypatch.setattr(security, "BODY_SECONDS", 0.01)
    host = [(b"host", b"localhost:8000")]
    assert request(host, delay=0.05) == (408, False)
    assert request(host) == (200, True)
    for _ in range(12):
        assert security._body_slots.acquire(blocking=False)
    try:
        assert request(host) == (429, False)
    finally:
        for _ in range(12):
            security._body_slots.release()
    assert request(host) == (200, True)


def test_cache_trim_preserves_current_pair_and_unrelated_files(tmp_path):
    def pair(n):
        p = tmp_path / (f"{n:036x}-" + f"{n:064x}" + ".faiss")
        p.write_bytes(b"x" * 10)
        p.with_suffix(".json").write_text("{}")
        os.utime(p, (n, n))
        return p

    a, b, c = pair(1), pair(2), pair(3)
    unrelated = tmp_path / "backup.zip"
    unrelated.write_bytes(b"private")
    cache_budget.trim(tmp_path, keep=a, max_pairs=2, max_bytes=24)
    assert a.exists() and a.with_suffix(".json").exists() and c.exists()
    assert not b.exists() and not b.with_suffix(".json").exists()
    assert unrelated.read_bytes() == b"private"
    cache_budget.trim(tmp_path, keep=a, max_pairs=1, max_bytes=12)
    assert a.exists() and not c.exists()


def test_cache_trim_ignores_symlink(tmp_path):
    import pytest

    target = tmp_path / "source.txt"
    target.write_text("original")
    path = tmp_path / ("a" * 36 + "-" + "b" * 64 + ".faiss")
    try:
        path.symlink_to(target)
    except OSError:
        pytest.skip("Symlink creation unavailable")
    cache_budget.trim(tmp_path, max_pairs=0, max_bytes=0)
    assert path.is_symlink() and target.read_text() == "original"


def test_upload_origin_policy_on_custom_loopback_and_explicit_private_https(
    monkeypatch,
):
    host = [(b"host", b"localhost:8088"), (b"origin", b"http://localhost:8088")]
    assert request(host) == (200, True)
    assert request(
        [(b"host", b"localhost:8088"), (b"origin", b"https://evil.example")]
    ) == (403, False)
    monkeypatch.setenv("MEDAUDIT_EXTRA_HOSTS", "audit.example.internal")
    monkeypatch.setenv("MEDAUDIT_ALLOWED_ORIGINS", "https://audit.example.internal")
    assert request(
        [
            (b"host", b"audit.example.internal"),
            (b"origin", b"https://audit.example.internal"),
        ]
    ) == (200, True)
    assert request(
        [(b"host", b"audit.example.internal"), (b"origin", b"https://other.example")]
    ) == (403, False)
    assert request(
        [
            (b"host", b"audit.example.internal"),
            (b"origin", b"https://audit.example.internal"),
            (b"sec-fetch-site", b"cross-site"),
        ]
    ) == (403, False)

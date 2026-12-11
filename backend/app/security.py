"""Local browser and bounded-request security policy (no remote dependencies)."""

import asyncio, os, re, threading
from urllib.parse import urlsplit
from starlette.responses import JSONResponse

MAX_UPLOAD_BODY = 16 * 1024 * 1024
MAX_JSON_BODY = 128 * 1024
_upload_slots = threading.BoundedSemaphore(3)
_body_slots = threading.BoundedSemaphore(12)
BODY_SECONDS = 30
UPLOAD_BODY_SECONDS = 120
_SINGLETONS = {
    b"host",
    b"origin",
    b"content-length",
    b"content-type",
    b"transfer-encoding",
    b"sec-fetch-site",
}


class LocalSecurity:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        raw_headers = [(k.lower(), v) for k, v in scope["headers"]]
        headers = {k: v.decode("latin-1") for k, v in raw_headers}
        malformed = any(
            sum(k == field for k, _ in raw_headers) > 1 for field in _SINGLETONS
        )
        path = scope["path"]
        method = scope["method"]
        hosts = {"127.0.0.1", "localhost", "::1"} | {
            h.strip().lower()
            for h in os.getenv("MEDAUDIT_EXTRA_HOSTS", "").split(",")
            if h.strip()
        }
        try:
            authority = headers.get(b"host", "")
            # Reject userinfo, path, whitespace, query, fragments and invalid ports.
            if not re.fullmatch(
                r"(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[0-9]{1,5})?", authority
            ):
                raise ValueError("Invalid authority")
            parsed = urlsplit("//" + authority)
            _ = parsed.port
            host = parsed.hostname
        except ValueError:
            host = None

        async def secured_send(message):
            if message["type"] == "http.response.start":
                existing = {k.lower() for k, v in message.get("headers", [])}
                values = {
                    b"x-content-type-options": b"nosniff",
                    b"x-frame-options": b"SAMEORIGIN",
                    b"referrer-policy": b"no-referrer",
                    b"permissions-policy": b"camera=(), microphone=(), geolocation=()",
                    b"cache-control": b"no-store",
                }
                # Original documents already carry a sandbox policy; don't replace it.
                values[b"content-security-policy"] = (
                    b"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'; worker-src 'self' blob:"
                )
                message.setdefault("headers", []).extend(
                    (k, v) for k, v in values.items() if k not in existing
                )
            await send(message)

        async def reject(status, detail):
            await JSONResponse({"detail": detail}, status_code=status)(
                scope, receive, secured_send
            )

        if malformed or (
            b"content-length" in headers and b"transfer-encoding" in headers
        ):
            return await reject(400, "Ambiguous request headers")
        if host not in hosts:
            return await reject(400, "Untrusted Host header")
        if method in ("GET", "HEAD", "OPTIONS"):
            return await self.app(scope, receive, secured_send)
        origin = headers.get(b"origin")
        allowed = {
            "http://" + h + ":" + p
            for h in ("127.0.0.1", "localhost", "[::1]")
            for p in ("5173", "8000")
        }
        # Loopback deployments may use another port; remote HTTPS origins must be explicit.
        if host in ("127.0.0.1", "localhost", "::1"):
            allowed.add("http://" + authority.lower())
            allowed.add("https://" + authority.lower())
        allowed.update(
            o.strip()
            for o in os.getenv("MEDAUDIT_ALLOWED_ORIGINS", "").split(",")
            if o.strip()
        )
        if (origin and origin not in allowed) or headers.get(
            b"sec-fetch-site"
        ) == "cross-site":
            return await reject(403, "Origin rejected")
        multipart = (
            headers.get(b"content-type", "").lower().startswith("multipart/form-data")
        )
        limit = (
            MAX_UPLOAD_BODY
            if multipart and path.endswith("/documents")
            else MAX_JSON_BODY
        )
        try:
            raw_length = headers.get(b"content-length", "0")
            if not re.fullmatch(r"[0-9]{1,10}", raw_length):
                raise ValueError()
            length = int(raw_length)
        except ValueError:
            return await reject(400, "Invalid Content-Length")
        if length > limit:
            return await reject(413, "Request body exceeds limit")
        slot = multipart and path.endswith("/documents")
        if slot and not _upload_slots.acquire(blocking=False):
            return await reject(429, "Upload capacity busy; retry shortly")
        try:
            # Limit simultaneous body buffers and total body receive time.
            if not _body_slots.acquire(blocking=False):
                return await reject(429, "Request capacity busy; retry shortly")
            try:
                data = bytearray()
                deadline = asyncio.get_running_loop().time() + (
                    UPLOAD_BODY_SECONDS if slot else BODY_SECONDS
                )
                while True:
                    remaining = deadline - asyncio.get_running_loop().time()
                    if remaining <= 0:
                        return await reject(408, "Request body timed out")
                    try:
                        msg = await asyncio.wait_for(receive(), remaining)
                    except asyncio.TimeoutError:
                        return await reject(408, "Request body timed out")
                    if msg["type"] == "http.disconnect":
                        return
                    chunk = msg.get("body", b"")
                    if len(data) + len(chunk) > limit:
                        return await reject(413, "Request body exceeds limit")
                    data.extend(chunk)
                    if not msg.get("more_body"):
                        break
                if b"content-length" in headers and len(data) != length:
                    return await reject(400, "Request body length mismatch")
            finally:
                _body_slots.release()
            sent = False

            async def replay():
                nonlocal sent
                if not sent:
                    sent = True
                    return {
                        "type": "http.request",
                        "body": bytes(data),
                        "more_body": False,
                    }
                return await receive()

            await self.app(scope, replay, secured_send)
        finally:
            if slot:
                _upload_slots.release()

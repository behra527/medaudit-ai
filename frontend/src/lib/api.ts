export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const r = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    signal: method === "GET" ? AbortSignal.timeout(30000) : undefined,
    headers:
      body instanceof FormData
        ? undefined
        : body === undefined
          ? undefined
          : { "Content-Type": "application/json" },
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });
  if (!r.ok) {
    if (r.status === 401 && !path.startsWith("/auth/"))
      window.dispatchEvent(new Event("session-expired"));
    let msg = `Request failed (${r.status})`;
    try {
      const x = await r.json();
      if (typeof x.detail === "string") msg = x.detail;
      else if (Array.isArray(x.detail))
        msg = x.detail.map((e: { msg: string }) => e.msg).join("; ");
    } catch {}
    throw Error(msg);
  }
  return r.json() as Promise<T>;
}

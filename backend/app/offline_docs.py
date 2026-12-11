"""Self-contained OpenAPI reference. No CDN JavaScript, fonts, or remote assets."""

import html, json


def render(spec):
    esc = lambda x: html.escape(str(x), quote=True)
    items = []
    for path, operations in sorted(spec.get("paths", {}).items()):
        for method, operation in operations.items():
            if method not in {
                "get",
                "post",
                "put",
                "patch",
                "delete",
                "head",
                "options",
            }:
                continue
            detail = {
                k: operation[k]
                for k in ("parameters", "requestBody", "responses")
                if k in operation
            }
            items.append(
                f"<details><summary><strong>{esc(method.upper())}</strong> <code>{esc(path)}</code> <span>{esc(operation.get('summary', ''))}</span></summary><pre>{esc(json.dumps(detail, indent=2))}</pre></details>"
            )
    schemas = spec.get("components", {}).get("schemas", {})
    return (
        """<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MedAudit AI — Local API reference</title><style>body{font:15px system-ui,sans-serif;background:#f5f7ff;color:#1f1f1f;margin:0}main{max-width:1050px;margin:auto;padding:32px 20px}h1{color:#4b49ac}details{background:white;border:1px solid #e4e7ef;border-radius:7px;margin:8px 0;padding:12px}summary{cursor:pointer;overflow-wrap:anywhere}strong,a{color:#4b49ac}code{font-size:14px}span{color:#626579}pre{overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#f5f7ff;padding:14px}a{font-weight:600}</style><main><h1>MedAudit AI — Local API reference</h1><p>Offline OpenAPI reference. All requests are subject to server authentication and authorization. This reference does not execute requests.</p><p><a href="/openapi.json">Open raw OpenAPI JSON</a> · <a href="/">Return to application</a></p>"""
        + "".join(items)
        + "<h2>Schemas</h2><details><summary>Request and response schemas</summary><pre>"
        + esc(json.dumps(schemas, indent=2))
        + "</pre></details></main></html>"
    )

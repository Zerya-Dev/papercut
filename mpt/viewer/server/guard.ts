import type { IncomingMessage, ServerResponse } from "node:http"

/**
 * The server can start processes, so a page from elsewhere must not reach it. A foreign Host means DNS rebinding.
 * Returns why the request is refused.
 */
export function refusal(request: IncomingMessage, port: number): string | undefined {
  const { host, origin, "sec-fetch-site": site, "sec-fetch-mode": mode, "content-type": type } = request.headers
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return "unexpected Host header"
  if (origin !== undefined && origin !== `http://${host}`) return "request from another origin"

  const reads = request.method === "GET" || request.method === "HEAD"
  const followsLink = reads && mode === "navigate" && !request.url?.startsWith("/api/")
  if (site !== undefined && site !== "same-origin" && site !== "none" && !followsLink) return "request from another site"
  if (reads) return undefined
  if (request.method !== "POST") return "unexpected method"
  if (origin === undefined) return "a change needs an Origin header"
  if (type !== "application/json") return "a change needs a JSON body"
  return undefined
}

export function secure(response: ServerResponse) {
  response.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    // Minecraft's client, after the person agreed.
    "connect-src 'self' https://piston-meta.mojang.com https://piston-data.mojang.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; "))
  response.setHeader("X-Content-Type-Options", "nosniff")
  response.setHeader("Referrer-Policy", "no-referrer")
  response.setHeader("Cross-Origin-Resource-Policy", "same-origin")
}

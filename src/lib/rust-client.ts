import { createHmac } from "crypto"

export type RustInternalActor = {
  id: string
  username: string
  name: string
  role: string
  permissions: string[]
}

export function isRustFeatureEnabled(flagName: string): boolean {
  return process.env[flagName] === "true"
}

export function getRustBaseUrl(requestOrigin?: string): string {
  const configured = process.env.RUST_API_URL?.trim()
  if (configured) {
    return configured.replace(/\/+$/, "")
  }
  if (requestOrigin) {
    return requestOrigin.replace(/\/+$/, "")
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/+$/, "")}`
  }
  const port = process.env.RUST_PORT?.trim() || "8080"
  return `http://127.0.0.1:${port}`
}

export function buildInternalRustHeaders(actor: RustInternalActor): Record<string, string> {
  const secret =
    process.env.RUST_INTERNAL_SECRET?.trim() || process.env.AUTH_SECRET?.trim()
  if (!secret) {
    throw new Error("Missing RUST_INTERNAL_SECRET or AUTH_SECRET for Rust bridge")
  }

  const actorB64 = Buffer.from(JSON.stringify(actor), "utf8").toString("base64url")
  const timestamp = Math.floor(Date.now() / 1000).toString()
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${actorB64}`)
    .digest("hex")

  return {
    "x-internal-actor": actorB64,
    "x-internal-timestamp": timestamp,
    "x-internal-signature": signature,
  }
}

export function extractVercelPreviewCookie(
  cookieHeader?: string | null
): string | null {
  if (!cookieHeader) {
    return null
  }

  const vercelCookies = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => {
      const eqIdx = part.indexOf("=")
      if (eqIdx <= 0) return false
      const name = part.slice(0, eqIdx).trim()
      return name.startsWith("_vercel_")
    })

  return vercelCookies.length > 0 ? vercelCookies.join("; ") : null
}

export async function fetchRustApi(
  path: string,
  options?: {
    actor?: RustInternalActor
    method?: string
    body?: unknown
    requestOrigin?: string
    incomingCookie?: string | null
    timeoutMs?: number
  }
): Promise<Response> {
  const baseUrl = getRustBaseUrl(options?.requestOrigin)
  const normalizedPath = path.startsWith("/") ? path : `/${path}`
  const targetUrl = `${baseUrl}${normalizedPath}`

  const headers: Record<string, string> = {}
  if (options?.actor) {
    Object.assign(headers, buildInternalRustHeaders(options.actor))
  }

  const vercelCookie = extractVercelPreviewCookie(options?.incomingCookie)
  if (vercelCookie) {
    headers["cookie"] = vercelCookie
  }

  const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim()
  if (bypassSecret) {
    headers["x-vercel-protection-bypass"] = bypassSecret
  }

  let body: string | undefined
  if (options?.body !== undefined) {
    headers["Content-Type"] = "application/json"
    body = JSON.stringify(options.body)
  }

  return fetch(targetUrl, {
    method: options?.method ?? "GET",
    headers,
    body,
    cache: "no-store",
    signal: AbortSignal.timeout(options?.timeoutMs ?? 10000),
  })
}


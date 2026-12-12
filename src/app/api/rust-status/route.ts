import { NextResponse } from "next/server"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { fetchRustApi, getRustBaseUrl, isRustFeatureEnabled } from "@/lib/rust-client"

export async function GET(req: Request) {
  const user = await getLiveSessionUser()
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Unauthorized" },
      { status: 401 }
    )
  }

  if (user.role !== "SUPER_ADMIN") {
    return NextResponse.json(
      { success: false, message: "Forbidden: SUPER_ADMIN only" },
      { status: 403 }
    )
  }

  const requestOrigin = new URL(req.url).origin
  const baseUrl = getRustBaseUrl(requestOrigin)

  let health: unknown = null
  let whoami: unknown = null
  let error: string | null = null

  try {
    const [healthRes, whoamiRes] = await Promise.all([
      fetchRustApi("/api/rust/health", { requestOrigin, timeoutMs: 8000 }),
      fetchRustApi("/api/rust/whoami", {
        requestOrigin,
        timeoutMs: 8000,
        actor: {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          permissions: user.permissions,
        },
      }),
    ])

    health = await healthRes.json().catch(() => ({ status: healthRes.status }))
    whoami = await whoamiRes.json().catch(() => ({ status: whoamiRes.status }))
  } catch (err) {
    error = err instanceof Error ? err.message : "Failed to reach Rust API"
  }

  const ok =
    !error &&
    typeof health === "object" &&
    health !== null &&
    "ok" in health &&
    Boolean((health as { ok?: boolean }).ok)

  return NextResponse.json({
    ok,
    baseUrl,
    health,
    whoami,
    error,
    featureFlags: {
      USE_RUST_EXPORT: isRustFeatureEnabled("USE_RUST_EXPORT"),
    },
  })
}


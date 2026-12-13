import { NextResponse } from "next/server"
import { requirePermission } from "@/lib/auth-guard"
import prisma from "@/lib/prisma"
import { fetchRustApi, isRustFeatureEnabled } from "@/lib/rust-client"

export async function GET(req: Request, { params }: { params: Promise<{ type: string }> }) {
  try {
    const guard = await requirePermission("VIEW_REPORTS")
    if (!guard.ok) {
      return NextResponse.json({ success: false, message: guard.message }, { status: 403 })
    }

    const { type } = await params
    let engineHeader = "prisma"

    if (isRustFeatureEnabled("USE_RUST_EXPORT")) {
      try {
        const rustRes = await fetchRustApi(
          `/api/rust/export/${encodeURIComponent(type)}`,
          {
            actor: {
              id: guard.user.id,
              username: guard.user.username,
              name: guard.user.name,
              role: guard.user.role,
              permissions: guard.user.permissions,
            },
            requestOrigin: new URL(req.url).origin,
            incomingCookie: req.headers.get("cookie"),
            timeoutMs: 15000,
          }
        )

        if (rustRes.ok) {
          const csvBody = await rustRes.text()
          const headers = new Headers()
          headers.set("Content-Type", rustRes.headers.get("content-type") || "text/csv")
          const contentDisp = rustRes.headers.get("content-disposition")
          if (contentDisp) {
            headers.set("Content-Disposition", contentDisp)
          }
          headers.set("X-Backend-Engine", "rust-axum")
          return new NextResponse(csvBody, { status: 200, headers })
        }

        if (rustRes.status === 400 || rustRes.status === 403) {
          const errJson = await rustRes.json().catch(() => ({
            success: false,
            message: "Request rejected by Rust export service",
          }))
          return NextResponse.json(errJson, { status: rustRes.status })
        }

        console.warn(
          `[export] Rust backend returned ${rustRes.status}, falling back to Prisma`
        )
        engineHeader = "prisma-fallback"
      } catch (rustError) {
        console.warn("[export] Rust backend unreachable, falling back to Prisma:", rustError)
        engineHeader = "prisma-fallback"
      }
    }

    let csvStr = ""
    const filename = `${type}_export_${new Date().toISOString().slice(0, 10)}.csv`

    if (type === "inventory") {
      const data = await prisma.outsole.findMany({ where: { isActive: true } })
      csvStr = "ID,QR_CODE,MODEL,COLOR,SIZE,STOCK,UPDATED_AT\n" + data.map(d => 
        `"${d.id}","${d.qrCode}","${d.model}","${d.color}",${d.size},${d.stock},"${d.updatedAt.toISOString()}"`
      ).join("\n")
    } else if (type === "transactions") {
      const data = await prisma.transaction.findMany({ include: { outsole: true, user: true } })
      csvStr = "ID,DATE,TYPE,USER,OUTSOLE_MODEL,OUTSOLE_SIZE,QTY,NOTES\n" + data.map(d => 
        `"${d.id}","${d.createdAt.toISOString()}","${d.type}","${d.user.email}","${d.outsole.model}",${d.outsole.size},${d.qty},"${d.notes || ""}"`
      ).join("\n")
    } else if (type === "audit") {
      const data = await prisma.auditLog.findMany({ include: { user: true } })
      csvStr = "ID,DATE,USER,ACTION,ENTITY,ENTITY_ID\n" + data.map(d => 
        `"${d.id}","${d.createdAt.toISOString()}","${d.user.email}","${d.action}","${d.entityName}","${d.entityId}"`
      ).join("\n")
    } else {
      return NextResponse.json({ success: false, message: "Invalid export type" }, { status: 400 })
    }

    const headers = new Headers()
    headers.set("Content-Type", "text/csv")
    headers.set("Content-Disposition", `attachment; filename="${filename}"`)
    headers.set("X-Backend-Engine", engineHeader)

    return new NextResponse(csvStr, {
      status: 200,
      headers
    })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ success: false, message: "Error generating export" }, { status: 500 })
  }
}

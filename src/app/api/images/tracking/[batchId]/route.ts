import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { parseBase64ImageDataUri } from "@/lib/tracking-image"

export async function GET(
  req: Request,
  { params }: { params: Promise<{ batchId: string }> }
) {
  try {
    const resolved = await params
    const batchId = resolved.batchId?.trim()

    if (!batchId || batchId.length > 128) {
      return new NextResponse(null, { status: 400 })
    }

    const row = await prisma.purchaseTracking.findFirst({
      where: {
        batchId,
        AND: [{ imageUrl: { not: null } }, { imageUrl: { not: "" } }],
      },
      orderBy: { updatedAt: "desc" },
      select: { imageUrl: true },
    })

    if (!row?.imageUrl) {
      return new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "public, max-age=60" },
      })
    }

    if (
      row.imageUrl.startsWith("http://") ||
      row.imageUrl.startsWith("https://")
    ) {
      return NextResponse.redirect(row.imageUrl, 302)
    }

    const parsed = parseBase64ImageDataUri(row.imageUrl)
    if (!parsed) {
      return new NextResponse(null, {
        status: 404,
        headers: { "Cache-Control": "public, max-age=60" },
      })
    }

    const hasVersion = Boolean(new URL(req.url).searchParams.get("v"))
    const cacheControl = hasVersion
      ? "public, max-age=86400, s-maxage=604800, immutable"
      : "public, max-age=300, s-maxage=300, stale-while-revalidate=600"

    return new NextResponse(new Uint8Array(parsed.buffer), {
      status: 200,
      headers: {
        "Content-Type": parsed.mimeType,
        "Content-Length": String(parsed.buffer.length),
        "Cache-Control": cacheControl,
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    console.error("Tracking image route error:", error)
    return new NextResponse(null, { status: 500 })
  }
}


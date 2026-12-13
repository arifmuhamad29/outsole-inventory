import { NextResponse } from "next/server"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasPermission } from "@/lib/permissions"
import { outboundSchema } from "@/schemas/inventory"
import { InventoryService } from "@/services/inventory.service"

export async function POST(req: Request) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
    }
    if (!hasPermission(liveUser.role, liveUser.permissions, "MANAGE_OUTBOUND")) {
      return NextResponse.json({ success: false, message: "Forbidden: Anda tidak memiliki izin Kelola Outbound" }, { status: 403 })
    }
    const body = await req.json()
    const parsed = outboundSchema.safeParse(body)
    
    if (!parsed.success) {
      return NextResponse.json({ 
        success: false, 
        message: "Invalid input data", 
        errors: parsed.error.flatten().fieldErrors 
      }, { status: 400 })
    }

    const result = await InventoryService.processOutbound(parsed.data, liveUser.id)
    
    return NextResponse.json({
      success: true,
      message: "Outbound successful",
      data: result
    })
    
  } catch (error) {
    console.error("Scanner API Error:", error)
    return NextResponse.json({
      success: false,
      message: error instanceof Error ? error.message : "Internal server error"
    }, { status: 500 })
  }
}

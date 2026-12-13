import { NextResponse } from "next/server"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { processAiInventoryChat, ChatMessage } from "@/services/ai.service"

export async function POST(req: Request) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser) {
      return NextResponse.json(
        { success: false, message: "Unauthorized. Silakan login terlebih dahulu." },
        { status: 401 }
      )
    }

    const body = await req.json()
    const { message, history, customApiKey, selectedModel, currentPath } = body

    if (!message || typeof message !== "string" || message.trim() === "") {
      return NextResponse.json(
        { success: false, message: "Pesan tidak boleh kosong." },
        { status: 400 }
      )
    }

    const chatHistory: ChatMessage[] = Array.isArray(history) ? history : []

    // If SUPER_ADMIN provides an explicit override (e.g. testing), allow it;
    // otherwise processAiInventoryChat automatically uses the centralized database config.
    const isSuperAdmin = liveUser.role === "SUPER_ADMIN"
    const apiKeyOverride =
      isSuperAdmin && typeof customApiKey === "string" && customApiKey.trim()
        ? customApiKey.trim()
        : undefined

    const modelOverride =
      typeof selectedModel === "string" && selectedModel.trim()
        ? selectedModel.trim()
        : undefined

    const safeCurrentPath =
      typeof currentPath === "string" && currentPath.startsWith("/")
        ? currentPath.slice(0, 120)
        : undefined

    const result = await processAiInventoryChat(
      message.trim(),
      chatHistory,
      apiKeyOverride,
      modelOverride,
      {
        id: liveUser.id,
        name: liveUser.name,
        role: liveUser.role,
        permissions: liveUser.permissions,
      },
      safeCurrentPath
    )

    return NextResponse.json({
      success: true,
      reply: result.reply,
      toolsUsed: result.toolsUsed,
      modelUsed: result.modelUsed,
      fallbackFrom: result.fallbackFrom,
    })
  } catch (error) {
    console.error("AI Chat API Error:", error)
    const errorMsg =
      error instanceof Error ? error.message : "Terjadi kesalahan internal pada layanan AI."
    return NextResponse.json(
      {
        success: false,
        message: errorMsg,
      },
      { status: 500 }
    )
  }
}


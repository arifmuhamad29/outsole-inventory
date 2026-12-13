"use server"

import prisma from "@/lib/prisma"
import { Prisma } from "@prisma/client"
import { requirePermission } from "@/lib/auth-guard"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import { revalidatePath } from "next/cache"

export async function createOpnameSessionAction(formData: FormData) {
  try {
    const guard = await requirePermission("MANAGE_STOCK_OPNAME")
    if (!guard.ok) return { success: false, message: guard.message }

    const name = formData.get("name") as string
    if (!name) return { success: false, message: "Name is required" }

    const opnameSession = await prisma.stockOpnameSession.create({
      data: {
        sessionName: name,
        createdById: guard.user.id,
      }
    })

    revalidatePath("/opname")
    return { success: true, sessionId: opnameSession.id }
  } catch (error) {
    console.error("Opname Error:", error)
    return { success: false, message: error instanceof Error ? error.message : "Failed to create session" }
  }
}

export async function getOutsoleByQrCodeAction(qrCode: string) {
  try {
    const guard = await requirePermission("MANAGE_STOCK_OPNAME")
    if (!guard.ok) return { success: false, message: guard.message }

    const outsole = await prisma.outsole.findUnique({ where: { qrCode } })
    if (!outsole) return { success: false, message: "Outsole not found" }

    return { success: true, data: outsole }
  } catch {
    return { success: false, message: "Failed to fetch item details" }
  }
}

export async function submitOpnameItemAction(sessionId: string, qrCode: string, physicalStock: number) {
  try {
    const guard = await requirePermission("MANAGE_STOCK_OPNAME")
    if (!guard.ok) return { success: false, message: guard.message }

    const outsole = await prisma.outsole.findUnique({ where: { qrCode } })
    if (!outsole) return { success: false, message: "Outsole not found" }

    const opnameSession = await prisma.stockOpnameSession.findUnique({ where: { id: sessionId } })
    if (!opnameSession) {
      return { success: false, message: "Invalid session" }
    }

    const difference = physicalStock - outsole.stock

    const existingItem = await prisma.stockOpnameItem.findFirst({
      where: {
        sessionId,
        outsoleId: outsole.id
      }
    })

    if (existingItem) {
      await prisma.stockOpnameItem.update({
        where: { id: existingItem.id },
        data: {
          physicalStock,
          difference
        }
      })
    } else {
      await prisma.stockOpnameItem.create({
        data: {
          sessionId,
          outsoleId: outsole.id,
          systemStock: outsole.stock,
          physicalStock,
          difference
        }
      })
    }

    revalidatePath(`/opname/${sessionId}`)
    return { success: true, message: "Saved" }
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Error" }
  }
}

export async function deleteStockOpnameSessionAction(id: string, password?: string) {
  try {
    if (!password) return { success: false, message: "Password is required" }

    const guard = await requirePermission("MANAGE_STOCK_OPNAME")
    if (!guard.ok) return { success: false, message: guard.message }

    const user = await prisma.user.findUnique({ where: { id: guard.user.id } })
    if (!user || !user.passwordHash) return { success: false, message: "Unauthorized" }

    const bcrypt = await import("bcryptjs")
    const isValid = await bcrypt.compare(password, user.passwordHash)
    if (!isValid) return { success: false, message: "Invalid password" }

    await prisma.$transaction(async (tx) => {
      const opname = await tx.stockOpnameSession.findUnique({ where: { id } })
      if (!opname) throw new Error("Session not found")

      // Cascade delete child records
      await tx.stockOpnameItem.deleteMany({ where: { sessionId: id } })
      
      // Delete parent
      await tx.stockOpnameSession.delete({ where: { id } })

      // Audit log
      await tx.auditLog.create({
        data: {
          userId: guard.user.id,
          action: "DELETE",
          entityName: "StockOpnameSession",
          entityId: id,
          beforeData: opname as unknown as Prisma.InputJsonValue,
          afterData: Prisma.DbNull
        }
      })
    })

    invalidateCacheTags(CACHE_TAGS.DASHBOARD, CACHE_TAGS.INVENTORY)
    revalidatePath("/opname")
    revalidatePath("/") // update dashboard transaction counts

    return { success: true, message: "Session permanently deleted" }
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "Failed to delete" }
  }
}

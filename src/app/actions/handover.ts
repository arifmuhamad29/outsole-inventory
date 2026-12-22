"use server"

import prisma from "@/lib/prisma"
import crypto from "crypto"
import { revalidatePath, unstable_cache } from "next/cache"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import { getCachedHandovers } from "@/lib/handover-cache"
import { requirePermission } from "@/lib/auth-guard"
import { createNotification } from "./notification"

export async function getRealTimeStock(
  codeLast: string | null,
  modelName: string | null,
  toolName: string,
  type: string,
  size: string
): Promise<number> {
  if ((!codeLast && !modelName) || !toolName || !size) return 0

  const isCodeLastTool = ["BPM", "VAMP PRESS", "UNIVERSAL PAD", "SHOE LAST", "LASTE"].includes(toolName.trim().toUpperCase())

  try {
    if (toolName.trim().toUpperCase() === "SHOE LAST" || toolName.trim().toUpperCase() === "LASTE") {
      const shoeLast = await prisma.shoeLast.findUnique({
        where: { code: codeLast?.trim() || "" }
      })
      if (!shoeLast) return 0
      const sizes = shoeLast.sizes as Record<string, number>
      return sizes[size.trim()] || sizes[size.trim().toUpperCase()] || 0
    }

    const stockRecord = await prisma.bpmTfmStock.findFirst({
      where: {
        toolName: toolName.trim().toUpperCase(),
        type: type.trim().toUpperCase(),
        size: size.trim().toUpperCase(),
        codeLast: isCodeLastTool ? (codeLast?.trim() || "-") : "-",
        modelName: !isCodeLastTool ? (modelName?.trim() || "-") : "-",
      },
      select: {
        devStock: true,
      },
    })
    
    return stockRecord ? stockRecord.devStock : 0
  } catch (error) {
    console.error("Error fetching real-time stock:", error)
    return 0
  }
}

export async function getAvailableSizesAction(
  codeLast: string | null,
  modelName: string | null,
  toolName: string,
  type: string | null
): Promise<string[]> {
  if ((!codeLast && !modelName) || !toolName) return []

  const isCodeLastTool = ["BPM", "VAMP PRESS", "UNIVERSAL PAD", "SHOE LAST", "LASTE"].includes(toolName.trim().toUpperCase())

  try {
    if (toolName.trim().toUpperCase() === "SHOE LAST" || toolName.trim().toUpperCase() === "LASTE") {
      const shoeLast = await prisma.shoeLast.findUnique({
        where: { code: codeLast?.trim() || "" }
      })
      if (!shoeLast) return []
      return Object.keys(shoeLast.sizes as Record<string, number>).sort()
    }

    const records = await prisma.bpmTfmStock.findMany({
      where: {
        toolName: toolName.trim().toUpperCase(),
        codeLast: isCodeLastTool ? (codeLast?.trim() || "-") : "-",
        modelName: !isCodeLastTool ? (modelName?.trim() || "-") : "-",
        ...(type ? { type: type.trim().toUpperCase() } : {}),
      },
      select: {
        size: true,
      },
      distinct: ["size"],
      orderBy: {
        size: "asc",
      },
    })
    
    return records.map((r) => r.size)
  } catch (error) {
    console.error("Error fetching available sizes:", error)
    return []
  }
}

const getCachedHandoverShoeModels = unstable_cache(
  async () => {
    const models = await prisma.shoeModel.findMany({
      select: { name: true },
      orderBy: { name: "asc" },
    })
    return models.map((m) => m.name)
  },
  ["handover-shoe-models-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.TOOLING],
  }
)

export async function getShoeModels(): Promise<string[]> {
  try {
    return await getCachedHandoverShoeModels()
  } catch (error) {
    console.error("Error fetching shoe models:", error)
    return []
  }
}

const getCachedHandoverCodeLasts = unstable_cache(
  async (forShoeLast: boolean) => {
    if (forShoeLast) {
      const shoeLasts = await prisma.shoeLast.findMany({
        select: { code: true },
        distinct: ["code"],
        orderBy: { code: "asc" },
      })
      return shoeLasts.map((b) => b.code)
    }

    const bpmStocks = await prisma.bpmTfmStock.findMany({
      select: { codeLast: true },
      distinct: ["codeLast"],
      orderBy: { codeLast: "asc" },
    })

    return bpmStocks.map((b) => b.codeLast)
  },
  ["handover-code-lasts-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.SHOE_LAST, CACHE_TAGS.BPM_TFM],
  }
)

export async function getUniqueCodeLasts(forShoeLast: boolean = false): Promise<string[]> {
  try {
    return await getCachedHandoverCodeLasts(forShoeLast)
  } catch (error) {
    console.error("Error fetching code lasts:", error)
    return []
  }
}

type HandoverItemPayload = {
  toolName: string
  type?: string
  size?: string
  satuan?: string
  qtyHandover: number
  remark?: string
}

type HandoverPayload = {
  date: string
  recipient: string
  giver?: string
  modelName?: string
  codeLast?: string
  items: HandoverItemPayload[]
}

export async function submitHandoverAction(data: HandoverPayload): Promise<{ success: boolean; message: string }> {
  try {
    const guard = await requirePermission("CREATE_HANDOVER")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    const actualGiver = guard.user.name || guard.user.username || "SYSTEM"
    const { date, recipient, modelName, codeLast, items } = data

    await prisma.$transaction(async (tx) => {
      // Generate unique unforgeable ID: HO-XXXXXX
      const randomString = crypto.randomBytes(3).toString('hex').toUpperCase();
      const customId = `HO-${randomString}`;

      // 1. Create the master Handover record
      const handover = await tx.handover.create({
        data: {
          id: customId,
          date: new Date(date),
          recipient,
          giver: actualGiver,
          modelName: modelName || null,
          codeLast: codeLast || null,
        }
      })

      // 2. Loop through items
      for (const item of items) {
        // Create HandoverItem
        await tx.handoverItem.create({
          data: {
            handoverId: handover.id,
            toolName: item.toolName,
            type: item.type || "",
            size: item.size || "",
            satuan: item.satuan || "SET",
            qty: item.qtyHandover,
            remark: item.remark || null,
          }
        })

        // 3. Stock Deduction for tracked tools
        const isStockTracked = true // All tools are tracked now
        const isCodeLastTool = ["BPM", "VAMP PRESS", "UNIVERSAL PAD", "SHOE LAST", "LASTE"].includes(item.toolName.trim().toUpperCase())
        
        if (item.size) {
          if (item.toolName.trim().toUpperCase() === "SHOE LAST" || item.toolName.trim().toUpperCase() === "LASTE") {
             const shoeLast = await tx.shoeLast.findUnique({
                where: { code: codeLast?.trim() || "" }
             })
             if (!shoeLast) throw new Error(`Stock SHOE LAST dengan Code Last ${codeLast} tidak ditemukan.`)
             const sizes = shoeLast.sizes as Record<string, number>
             const currentStock = sizes[item.size.trim()] || sizes[item.size.trim().toUpperCase()] || 0
             if (currentStock < item.qtyHandover) {
                throw new Error(`Stok SHOE LAST ${codeLast} ukuran ${item.size} tidak mencukupi (Tersedia: ${currentStock}).`)
             }
             sizes[item.size.trim()] = currentStock - item.qtyHandover
             await tx.shoeLast.update({
                where: { code: codeLast?.trim() || "" },
                data: { sizes }
             })
          } else {
            // Check if stock exists and is sufficient
            const stockRecord = await tx.bpmTfmStock.findFirst({
              where: {
                toolName: item.toolName.trim().toUpperCase(),
                type: (item.type || "").trim().toUpperCase(),
                size: item.size.trim().toUpperCase(),
                codeLast: isCodeLastTool ? (codeLast?.trim() || "-") : "-",
                modelName: !isCodeLastTool ? (modelName?.trim() || "-") : "-",
              }
            })

            if (!stockRecord || stockRecord.devStock < item.qtyHandover) {
              throw new Error(`Stok tidak mencukupi untuk ${item.toolName} ukuran ${item.size}`)
            }

            // Deduct stock manually
            const deduction = Number(item.qtyHandover) || 0
            const updatedStock = stockRecord.devStock - deduction

            await tx.bpmTfmStock.update({
              where: { id: stockRecord.id },
              data: { devStock: updatedStock }
            })
          }
        }
      }
    }, { timeout: 60000, maxWait: 10000 })
    invalidateCacheTags(
      CACHE_TAGS.DASHBOARD,
      CACHE_TAGS.HANDOVER,
      CACHE_TAGS.BPM_TFM,
      CACHE_TAGS.SHOE_LAST
    )
    revalidatePath("/handover")
    revalidatePath("/(dashboard)/handover")
    revalidatePath("/(dashboard)/bpm-tfm")

    await createNotification(
      "Handover Baru",
      `Handover ke ${data.recipient} (${data.items.length} item) berhasil dilakukan oleh ${guard.user.name || "System"}.`,
      "success"
    );
    
    return { success: true, message: "Handover berhasil disimpan" }
  } catch (error: unknown) {
    console.error("Submit handover error:", error)
    return { success: false, message: error instanceof Error ? error.message : "Terjadi kesalahan saat menyimpan handover" }
  }
}

export async function getHandoversAction() {
  try {
    const guard = await requirePermission(["VIEW_HANDOVER", "CREATE_HANDOVER", "DELETE_HANDOVER"])
    if (!guard.ok) return []

    return await getCachedHandovers("createdAt")
  } catch (error) {
    console.error("Error fetching handovers:", error)
    return []
  }
}

export async function deleteHandoverAction(id: string): Promise<{ success: boolean; message: string }> {
  try {
    const guard = await requirePermission("DELETE_HANDOVER")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    await prisma.$transaction(async (tx) => {
      // 1. Get the handover with items
      const handover = await tx.handover.findUnique({
        where: { id },
        include: { items: true },
      })

      if (!handover) {
        throw new Error("Handover tidak ditemukan")
      }

      // 2. Revert stock
      for (const item of handover.items) {
        const isStockTracked = true
        const isCodeLastTool = ["BPM", "VAMP PRESS", "UNIVERSAL PAD", "SHOE LAST", "LASTE"].includes(item.toolName.trim().toUpperCase())
        
        if (item.size) {
          if (item.toolName.trim().toUpperCase() === "SHOE LAST" || item.toolName.trim().toUpperCase() === "LASTE") {
             const shoeLast = await tx.shoeLast.findUnique({
                where: { code: handover.codeLast?.trim() || "" }
             })
             if (shoeLast) {
               const sizes = shoeLast.sizes as Record<string, number>
               const currentStock = sizes[item.size.trim()] || sizes[item.size.trim().toUpperCase()] || 0
               sizes[item.size.trim()] = currentStock + (Number(item.qty) || 0)
               await tx.shoeLast.update({
                  where: { code: handover.codeLast?.trim() || "" },
                  data: { sizes }
               })
             }
          } else if (item.toolName.trim().toUpperCase() === "OUTSOLE") {
            const typeMatch = item.type.match(/^(.*?) - (.*?) \((.*)\)$/)
            const sizeMatch = item.size.match(/^Sz:\s*(.*?)(?:\s*\||$)/)
            
            if (typeMatch && sizeMatch) {
               const model = typeMatch[1].trim()
               const article = typeMatch[2].trim()
               const color = typeMatch[3].trim()
               const sizeStr = sizeMatch[1].trim()

               const outsole = await tx.outsole.findFirst({
                 where: {
                   model: model,
                   article: article,
                   color: color,
                   size: sizeStr
                 }
               })
               
               if (outsole) {
                 await tx.outsole.update({
                   where: { id: outsole.id },
                   data: { stock: outsole.stock + (Number(item.qty) || 0) }
                 })
                 
                  await tx.transaction.create({
                    data: {
                      outsoleId: outsole.id,
                      userId: guard.user.id,
                      type: "INBOUND",
                      qty: Number(item.qty) || 0,
                      notes: `Pengembalian stok (Handover dihapus)`
                    }
                  })
               }
            }
          } else {
            // Find the exact existing stock record
            const existingStock = await tx.bpmTfmStock.findFirst({
              where: {
                toolName: item.toolName.trim().toUpperCase(),
                type: (item.type || "").trim().toUpperCase(),
                size: item.size.trim().toUpperCase(),
                codeLast: isCodeLastTool ? (handover.codeLast?.trim() || "-") : "-",
                modelName: !isCodeLastTool ? (handover.modelName?.trim() || "-") : "-",
              }
            })

            if (existingStock) {
              const addition = Number(item.qty) || 0
              const updatedStock = existingStock.devStock + addition

              await tx.bpmTfmStock.update({
                where: { id: existingStock.id },
                data: { devStock: updatedStock }
              })
            }
          }
        }
      }

      // 3. Delete handover
      await tx.handover.delete({
        where: { id }
      })
    }, { timeout: 60000, maxWait: 10000 })
    invalidateCacheTags(
      CACHE_TAGS.DASHBOARD,
      CACHE_TAGS.HANDOVER,
      CACHE_TAGS.INVENTORY,
      CACHE_TAGS.BPM_TFM,
      CACHE_TAGS.SHOE_LAST
    )
    revalidatePath("/handover")
    revalidatePath("/(dashboard)/handover")
    revalidatePath("/(dashboard)/bpm-tfm")

    await createNotification(
      "Handover Dihapus",
      `Handover "${id}" telah dihapus dan stok dikembalikan.`,
      "warning"
    );
    
    return { success: true, message: "Handover berhasil dihapus dan stok dikembalikan" }
  } catch (error: unknown) {
    console.error("Delete handover error:", error)
    return { success: false, message: error instanceof Error ? error.message : "Terjadi kesalahan saat menghapus handover" }
  }
}


export type ScannedHandoverItem = {
  outsoleId: string
  qrCode: string
  model: string
  article: string
  color: string
  size: string
  qty: number
  stage: string
  remark?: string
}

export type OutsoleHandoverScannerPayload = {
  date: string
  recipient: string
  giver?: string
  items: ScannedHandoverItem[]
}

export async function submitOutsoleHandoverAction(data: OutsoleHandoverScannerPayload): Promise<{ success: boolean; message: string }> {
  try {
    const guard = await requirePermission("CREATE_HANDOVER")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    const actualGiver = guard.user.name || guard.user.username || "SYSTEM"
    const { date, recipient, items } = data

    await prisma.$transaction(async (tx) => {
      // Generate unique unforgeable ID: HO-XXXXXX
      const randomString = crypto.randomBytes(3).toString('hex').toUpperCase();
      const customId = `HO-${randomString}`;

      // 1. Create Handover
      const handover = await tx.handover.create({
        data: {
          id: customId,
          date: new Date(date),
          recipient,
          giver: actualGiver,
          modelName: "Outsole Handover",
          codeLast: "-",
        }
      })

      // 2. Loop through Outsole items
      for (const item of items) {
        // Verify stock
        const stockRecord = await tx.outsole.findUnique({
          where: { id: item.outsoleId }
        })

        if (!stockRecord || stockRecord.stock < item.qty) {
          throw new Error(`Stok tidak mencukupi untuk ${item.model} Sz: ${item.size}`)
        }

        // Deduct stock
        await tx.outsole.update({
          where: { id: item.outsoleId },
          data: { stock: stockRecord.stock - item.qty }
        })

        // Create transaction history
        await tx.transaction.create({
          data: {
            outsoleId: item.outsoleId,
            userId: guard.user.id,
            type: "OUTBOUND",
            qty: item.qty,
            notes: `Handover ke ${recipient}${item.remark ? ' - ' + item.remark : ''}`
          }
        })

        // Create handover item
        const itemType = `${item.model} - ${item.article} (${item.color})`;
        const itemSize = `Sz: ${item.size} | Stage: ${item.stage}`;

        await tx.handoverItem.create({
          data: {
            handoverId: handover.id,
            toolName: "Outsole",
            type: itemType,
            size: itemSize,
            satuan: "PRS",
            qty: item.qty,
            remark: item.remark || null,
          }
        })
      }
    }, { timeout: 60000, maxWait: 10000 });
    invalidateCacheTags(CACHE_TAGS.DASHBOARD, CACHE_TAGS.HANDOVER, CACHE_TAGS.INVENTORY)
    revalidatePath("/handover");
    revalidatePath("/inventory");

    await createNotification(
      "Handover Outsole Berhasil",
      `${items.length} jenis outsole telah diserahterimakan kepada ${recipient} oleh ${actualGiver}.`,
      "success"
    );

    return { success: true, message: "Handover Outsole berhasil disimpan." };
  } catch (error) {
    console.error("Handover error:", error);
    return {
      success: false,
      message: error instanceof Error ? error.message : "Terjadi kesalahan internal",
    };
  }
}

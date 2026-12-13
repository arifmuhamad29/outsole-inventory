"use server"

import prisma from "@/lib/prisma"
import { revalidatePath, unstable_cache } from "next/cache"
import { requirePermission } from "@/lib/auth-guard"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import { createNotification } from "./notification"

const getCachedBpmTfmStocksRaw = unstable_cache(
  async () => {
    const data = await prisma.bpmTfmStock.findMany({
      orderBy: [
        { modelName: "asc" },
        { codeLast: "asc" },
        { toolName: "asc" },
        { type: "asc" },
        { size: "asc" },
      ],
    })
    return data.map((row) => ({
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    }))
  },
  ["bpm-tfm-stocks-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.BPM_TFM],
  }
)

export async function getBpmTfmStocks() {
  const data = await getCachedBpmTfmStocksRaw()
  return data.map((row) => ({
    ...row,
    updatedAt: new Date(row.updatedAt),
  }))
}

export async function importBpmTfmFlatCSVAction(
  rows: Record<string, string>[]
) {
  try {
    const guard = await requirePermission("EDIT_INVENTORY")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    const validRecords: { codeLast: string; toolName: string; type: string; size: string; devStock: number }[] = []

    for (const row of rows) {
      const codeLast = row["Code Last"]?.trim()
      const toolName = row["Tool Name"]?.trim().toUpperCase()
      const type = row["Type"]?.trim().toUpperCase() || ""
      const size = row["Size"]?.trim().toUpperCase()
      const rawStock = row["Dev Stock"]?.trim()

      if (!codeLast || !toolName || !size) continue

      if (rawStock !== "" && rawStock !== undefined && !isNaN(Number(rawStock))) {
        validRecords.push({
          codeLast,
          toolName,
          type,
          size,
          devStock: parseInt(rawStock, 10),
        })
      }
    }

    if (validRecords.length === 0) {
      return { success: false, message: "Tidak ada data valid yang dapat diimpor (pastikan Dev Stock diisi angka valid, termasuk 0)." }
    }

    await prisma.$transaction(async (tx) => {
      for (const record of validRecords) {
        await tx.bpmTfmStock.upsert({
          where: {
            codeLast_toolName_type_size_modelName_gender: {
              codeLast: record.codeLast,
              toolName: record.toolName,
              type: record.type,
              size: record.size,
              modelName: "-",
              gender: "-",
            },
          },
          update: {
            devStock: record.devStock,
          },
          create: {
            codeLast: record.codeLast,
            toolName: record.toolName,
            type: record.type,
            size: record.size,
            devStock: record.devStock,
            modelName: "-",
            gender: "-",
          },
        })
      }
    }, {
      timeout: 60000,
    })

    invalidateCacheTags(CACHE_TAGS.BPM_TFM, CACHE_TAGS.DASHBOARD)
    revalidatePath("/dashboard/bpm-tfm")

    await createNotification(
      "Import Stok BPM/TFM",
      `${validRecords.length} data stok BPM/TFM berhasil diimpor via CSV.`,
      "success"
    );

    return { success: true, message: `Berhasil mengimpor ${validRecords.length} data stok!` }
  } catch (error) {
    console.error("BPM/TFM CSV Import Error:", error)
    return { success: false, message: String(error) }
  }
}

export async function deleteBpmTfmStockAction(id: string) {
  try {
    const guard = await requirePermission("EDIT_INVENTORY")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    await prisma.bpmTfmStock.delete({ where: { id } })
    invalidateCacheTags(CACHE_TAGS.BPM_TFM, CACHE_TAGS.DASHBOARD)
    revalidatePath("/bpm-tfm")
    return { success: true }
  } catch (error) {
    console.error("Delete BPM/TFM stock error:", error)
    return { success: false, message: String(error) }
  }
}

export async function addBpmTfmBatchAction(
  codeLast: string,
  items: { toolName: string; type: string; size: string; devStock: number; modelName?: string; gender?: string; satuan?: string; remark?: string }[]
) {
  try {
    const guard = await requirePermission("EDIT_INVENTORY")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    // Filter out rows with no stock data
    const validItems = items.filter((item) => item.devStock > 0 && item.size.trim() !== "")

    if (validItems.length === 0) {
      return { success: false, message: "Tidak ada data yang valid untuk disimpan. Pastikan minimal satu baris memiliki Size dan Dev Stock > 0." }
    }

    await prisma.$transaction(async (tx) => {
      for (const item of validItems) {
        await tx.bpmTfmStock.upsert({
          where: {
            codeLast_toolName_type_size_modelName_gender: {
              codeLast: codeLast.trim() || "-",
              toolName: item.toolName.trim().toUpperCase(),
              type: item.type.trim().toUpperCase(),
              size: item.size.trim().toUpperCase(),
              modelName: item.modelName?.trim() || "-",
              gender: item.gender?.trim() || "-",
            },
          },
          update: {
            devStock: item.devStock,
            satuan: item.satuan || "SET",
            remark: item.remark || null,
          },
          create: {
            codeLast: codeLast.trim() || "-",
            toolName: item.toolName.trim().toUpperCase(),
            type: item.type.trim().toUpperCase(),
            size: item.size.trim().toUpperCase(),
            devStock: item.devStock,
            modelName: item.modelName?.trim() || "-",
            gender: item.gender?.trim() || "-",
            satuan: item.satuan || "SET",
            remark: item.remark || null,
          },
        })
      }
    }, {
      timeout: 30000,
    })

    invalidateCacheTags(CACHE_TAGS.BPM_TFM, CACHE_TAGS.DASHBOARD)
    revalidatePath("/bpm-tfm")

    await createNotification(
      "BPM/TFM Ditambahkan",
      `${validItems.length} tool untuk Code Last ${codeLast} berhasil disimpan.`,
      "success"
    );

    return { success: true, message: `Berhasil menyimpan ${validItems.length} tool untuk Code Last ${codeLast}.` }
  } catch (error) {
    console.error("Add BPM/TFM Batch Error:", error)
    return { success: false, message: String(error) }
  }
}

export async function updateBpmTfmStockAction(id: string, devStock: number) {
  try {
    const guard = await requirePermission("EDIT_INVENTORY")
    if (!guard.ok) {
      return { success: false, message: guard.message }
    }

    await prisma.bpmTfmStock.update({
      where: { id },
      data: { devStock },
    })
    invalidateCacheTags(CACHE_TAGS.BPM_TFM, CACHE_TAGS.DASHBOARD)
    revalidatePath("/bpm-tfm")
    return { success: true }
  } catch (error) {
    console.error("Update BPM/TFM stock error:", error)
    return { success: false, message: String(error) }
  }
}


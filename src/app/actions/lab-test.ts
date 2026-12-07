"use server"

import { auth } from "@/lib/auth"
import prisma from "@/lib/prisma"
import { revalidatePath } from "next/cache"

export type LabStage = "MST" | "EXTREME" | "FSR" | "OTHER"

export type LabTestHistoryRecord = {
  id: string
  labTestId: string
  round: number
  action: string
  previousStatus: string | null
  newStatus: string | null
  previousNote: string | null
  newNote: string | null
  actorId: string | null
  actorName: string
  actorUsername: string
  actorRole: string
  createdAt: string
  model?: string
  size?: string
  stage?: string
}

export type LabTestRecord = {
  id: string
  model: string
  size: string
  qty: number
  stage: string
  currentRound: number
  handoverStatus: string
  resultStatus: string
  resultNote: string | null
  submittedAt: string | null
  submittedById: string | null
  submittedByName: string | null
  handoverNote: string | null
  resultAt: string | null
  resultById: string | null
  resultByName: string | null
  createdById: string | null
  createdByName: string | null
  createdAt: string
  updatedAt: string
  hasRevisedResult: boolean
  histories: LabTestHistoryRecord[]
}

export type LabTestActorCapabilities = {
  isSuperAdmin: boolean
  canView: boolean
  canManage: boolean
  canUpdateResult: boolean
  actorName: string
  actorUsername: string
  actorRole: string
}

const ALLOWED_STAGES: readonly LabStage[] = ["MST", "EXTREME", "FSR", "OTHER"]

function toWibYyyyMmDd(d: Date): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })
}

function formatWibDateOnly(d: Date): string {
  return d.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

function resolveHandoverDate(
  handoverDate?: string,
  now = new Date()
): { date: Date; isCustomDate: boolean; formattedDate: string; error?: string } {
  const todayWib = toWibYyyyMmDd(now)
  const trimmed = (handoverDate || "").trim()

  if (!trimmed) {
    return {
      date: now,
      isCustomDate: false,
      formattedDate: formatWibDateOnly(now),
    }
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return {
      date: now,
      isCustomDate: false,
      formattedDate: formatWibDateOnly(now),
      error: "Format tanggal penyerahan tidak valid.",
    }
  }

  if (trimmed === todayWib) {
    return {
      date: now,
      isCustomDate: false,
      formattedDate: formatWibDateOnly(now),
    }
  }

  const parsed = new Date(`${trimmed}T12:00:00+07:00`)
  if (isNaN(parsed.getTime()) || toWibYyyyMmDd(parsed) !== trimmed) {
    return {
      date: now,
      isCustomDate: false,
      formattedDate: formatWibDateOnly(now),
      error: "Tanggal penyerahan tidak valid.",
    }
  }

  return {
    date: parsed,
    isCustomDate: true,
    formattedDate: formatWibDateOnly(parsed),
  }
}

function composeHandoverHistoryNote(
  cleanNote: string | null,
  isCustomDate: boolean,
  formattedDate: string
): string | null {
  if (!isCustomDate) return cleanNote
  const prefix = `[Tgl Serah: ${formattedDate}]`
  return cleanNote ? `${prefix} ${cleanNote}` : prefix
}

async function getAuthenticatedActor() {
  const session = await auth()
  if (!session?.user?.id) {
    return null
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      username: true,
      role: true,
      permissions: true,
      isDeleted: true,
    },
  })

  if (!user || user.isDeleted) {
    return null
  }

  const perms = user.permissions || []
  const isSuperAdmin = user.role === "SUPER_ADMIN"
  const canManage = isSuperAdmin || perms.includes("MANAGE_LAB_TEST")
  const canUpdateResult = isSuperAdmin || perms.includes("UPDATE_LAB_TEST_RESULT")
  const canView =
    isSuperAdmin ||
    user.role === "ADMIN" ||
    perms.includes("VIEW_LAB_TEST") ||
    canManage ||
    canUpdateResult

  return {
    user,
    capabilities: {
      isSuperAdmin,
      canView,
      canManage,
      canUpdateResult,
      actorName: user.name,
      actorUsername: user.username,
      actorRole: user.role,
    } satisfies LabTestActorCapabilities,
  }
}

function normalizeStage(stage: string): LabStage | null {
  const upper = stage.trim().toUpperCase()
  if (ALLOWED_STAGES.includes(upper as LabStage)) {
    return upper as LabStage
  }
  return null
}

function serializeHistory(
  h: {
    id: string
    labTestId: string
    round: number
    action: string
    previousStatus: string | null
    newStatus: string | null
    previousNote: string | null
    newNote: string | null
    actorId: string | null
    actorName: string
    actorUsername: string
    actorRole: string
    createdAt: Date
    labTest?: { model: string; size: string; stage: string }
  }
): LabTestHistoryRecord {
  return {
    id: h.id,
    labTestId: h.labTestId,
    round: h.round,
    action: h.action,
    previousStatus: h.previousStatus,
    newStatus: h.newStatus,
    previousNote: h.previousNote,
    newNote: h.newNote,
    actorId: h.actorId,
    actorName: h.actorName,
    actorUsername: h.actorUsername,
    actorRole: h.actorRole,
    createdAt: h.createdAt.toISOString(),
    model: h.labTest?.model,
    size: h.labTest?.size,
    stage: h.labTest?.stage,
  }
}

export async function getLabTestDataAction(): Promise<{
  success: boolean
  message?: string
  items: LabTestRecord[]
  globalHistories: LabTestHistoryRecord[]
  modelSuggestions: string[]
  capabilities: LabTestActorCapabilities | null
}> {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return {
        success: false,
        message: "Sesi tidak valid. Silakan login kembali.",
        items: [],
        globalHistories: [],
        modelSuggestions: [],
        capabilities: null,
      }
    }

    if (!authCtx.capabilities.canView) {
      return {
        success: false,
        message: "Akses ditolak: Anda tidak memiliki izin untuk melihat Lab Test.",
        items: [],
        globalHistories: [],
        modelSuggestions: [],
        capabilities: authCtx.capabilities,
      }
    }

    const [rawItems, rawGlobalHistories, shoeModels, outsoleModels] = await Promise.all([
      prisma.labTest.findMany({
        include: {
          histories: {
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: [{ updatedAt: "desc" }],
      }),
      prisma.labTestHistory.findMany({
        include: {
          labTest: {
            select: { model: true, size: true, stage: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.shoeModel.findMany({
        select: { name: true },
        orderBy: { name: "asc" },
      }),
      prisma.outsole.findMany({
        where: { isActive: true },
        select: { model: true },
        distinct: ["model"],
      }),
    ])

    const items: LabTestRecord[] = rawItems.map((item) => ({
      id: item.id,
      model: item.model,
      size: item.size,
      qty: item.qty,
      stage: item.stage,
      currentRound: item.currentRound,
      handoverStatus: item.handoverStatus,
      resultStatus: item.resultStatus,
      resultNote: item.resultNote,
      submittedAt: item.submittedAt ? item.submittedAt.toISOString() : null,
      submittedById: item.submittedById,
      submittedByName: item.submittedByName,
      handoverNote: item.handoverNote,
      resultAt: item.resultAt ? item.resultAt.toISOString() : null,
      resultById: item.resultById,
      resultByName: item.resultByName,
      createdById: item.createdById,
      createdByName: item.createdByName,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      hasRevisedResult: item.histories.some((h) => h.action === "RESULT_REVISED"),
      histories: item.histories.map((h) =>
        serializeHistory({
          ...h,
          labTest: { model: item.model, size: item.size, stage: item.stage },
        })
      ),
    }))

    const globalHistories = rawGlobalHistories.map((h) => serializeHistory(h))

    const suggestionSet = new Set<string>()
    for (const s of shoeModels) {
      if (s.name?.trim()) suggestionSet.add(s.name.trim().toUpperCase())
    }
    for (const o of outsoleModels) {
      if (o.model?.trim()) suggestionSet.add(o.model.trim().toUpperCase())
    }
    for (const i of rawItems) {
      if (i.model?.trim()) suggestionSet.add(i.model.trim().toUpperCase())
    }

    return {
      success: true,
      items,
      globalHistories,
      modelSuggestions: Array.from(suggestionSet).sort(),
      capabilities: authCtx.capabilities,
    }
  } catch (error) {
    console.error("Get Lab Test Data Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal memuat data Lab Test.",
      items: [],
      globalHistories: [],
      modelSuggestions: [],
      capabilities: null,
    }
  }
}

export async function createLabTestAction(input: {
  model: string
  stage: string
  entries: { size: string; qty: number }[]
  handoverImmediately?: boolean
  handoverDate?: string
  handoverNote?: string
}) {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return { success: false, message: "Unauthorized. Silakan login kembali." }
    }
    if (!authCtx.capabilities.canManage) {
      return {
        success: false,
        message: "Akses ditolak: Hanya Team Bottom / Admin pengelola yang dapat menambah data Lab Test.",
      }
    }

    const cleanModel = (input.model || "").trim().toUpperCase()
    if (!cleanModel) {
      return { success: false, message: "Nama Model wajib diisi." }
    }

    const cleanStage = normalizeStage(input.stage || "")
    if (!cleanStage) {
      return { success: false, message: "Stage tidak valid. Pilih MST, EXTREME, FSR, atau OTHER." }
    }

    const rawEntries = Array.isArray(input.entries) ? input.entries : []
    if (rawEntries.length === 0) {
      return { success: false, message: "Minimal 1 baris Size & Jumlah wajib diisi." }
    }

    const cleanEntries: { size: string; qty: number }[] = []
    const seenSizes = new Set<string>()
    const dupInputSizes = new Set<string>()

    for (const entry of rawEntries) {
      const sz = (entry.size || "").trim().toUpperCase()
      const q = Math.floor(Number(entry.qty))

      if (!sz) {
        return { success: false, message: "Semua kolom Size wajib diisi." }
      }
      if (!Number.isInteger(q) || q < 1) {
        return {
          success: false,
          message: `Jumlah (Qty) untuk size ${sz} harus berupa angka minimal 1.`,
        }
      }

      if (seenSizes.has(sz)) {
        dupInputSizes.add(sz)
      } else {
        seenSizes.add(sz)
        cleanEntries.push({ size: sz, qty: q })
      }
    }

    if (dupInputSizes.size > 0) {
      return {
        success: false,
        message: `Terdapat size duplikat pada input: ${Array.from(dupInputSizes).join(", ")}.`,
      }
    }

    const cleanSizes = cleanEntries.map((e) => e.size)

    // Strict stage rule enforcement
    if (cleanStage === "MST" || cleanStage === "FSR") {
      if (cleanEntries.length !== 1) {
        return {
          success: false,
          message: `Stage ${cleanStage} hanya diperbolehkan menyerahkan 1 size saja.`,
        }
      }

      const existingSameStage = await prisma.labTest.findFirst({
        where: { model: cleanModel, stage: cleanStage },
        select: { size: true },
      })

      if (existingSameStage) {
        return {
          success: false,
          message: `Model ${cleanModel} pada stage ${cleanStage} sudah terdaftar dengan size ${existingSameStage.size}. Stage ${cleanStage} hanya diperbolehkan 1 size.`,
        }
      }
    } else {
      // EXTREME & OTHER: allow multiple sizes, check duplicates per (model, stage, size)
      const existingDuplicates = await prisma.labTest.findMany({
        where: {
          model: cleanModel,
          stage: cleanStage,
          size: { in: cleanSizes },
        },
        select: { size: true },
      })

      if (existingDuplicates.length > 0) {
        const dupList = existingDuplicates.map((d) => d.size).join(", ")
        return {
          success: false,
          message: `Size berikut sudah terdaftar untuk ${cleanModel} (${cleanStage}): ${dupList}.`,
        }
      }
    }

    const handoverNow = Boolean(input.handoverImmediately)
    const cleanNote = input.handoverNote?.trim() || null
    const now = new Date()
    const resolvedHandover = handoverNow ? resolveHandoverDate(input.handoverDate, now) : null
    if (resolvedHandover?.error) {
      return { success: false, message: resolvedHandover.error }
    }

    const historyHandoverNote = resolvedHandover
      ? composeHandoverHistoryNote(cleanNote, resolvedHandover.isCustomDate, resolvedHandover.formattedDate)
      : null
    const { user } = authCtx

    await prisma.$transaction(async (tx) => {
      for (const entry of cleanEntries) {
        const created = await tx.labTest.create({
          data: {
            model: cleanModel,
            stage: cleanStage,
            size: entry.size,
            qty: entry.qty,
            currentRound: 1,
            handoverStatus: handoverNow ? "SUBMITTED" : "PENDING",
            resultStatus: handoverNow ? "ON_TEST" : "PENDING",
            submittedAt: resolvedHandover ? resolvedHandover.date : null,
            submittedById: handoverNow ? user.id : null,
            submittedByName: handoverNow ? user.name : null,
            handoverNote: handoverNow ? cleanNote : null,
            createdById: user.id,
            createdByName: user.name,
          },
        })

        const createdNote =
          !handoverNow && cleanNote
            ? `Qty: ${entry.qty} — ${cleanNote}`
            : `Qty: ${entry.qty}`

        await tx.labTestHistory.create({
          data: {
            labTestId: created.id,
            round: 1,
            action: "CREATED",
            previousStatus: null,
            newStatus: "PENDING",
            previousNote: null,
            newNote: createdNote,
            actorId: user.id,
            actorName: user.name,
            actorUsername: user.username,
            actorRole: user.role,
            createdAt: now,
          },
        })

        if (handoverNow) {
          await tx.labTestHistory.create({
            data: {
              labTestId: created.id,
              round: 1,
              action: "HANDED_OVER",
              previousStatus: "PENDING",
              newStatus: "ON_TEST",
              previousNote: null,
              newNote: historyHandoverNote,
              actorId: user.id,
              actorName: user.name,
              actorUsername: user.username,
              actorRole: user.role,
              createdAt: new Date(now.getTime() + 1),
            },
          })
        }
      }
    })

    revalidatePath("/lab-test")
    return {
      success: true,
      message: `${cleanEntries.length} data Lab Test (${cleanModel} - ${cleanStage}) berhasil ditambahkan.`,
    }
  } catch (error) {
    console.error("Create Lab Test Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal menyimpan data Lab Test.",
    }
  }
}

export async function handoverToLabAction(input: {
  labTestIds: string[]
  handoverDate?: string
  handoverNote?: string
}) {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return { success: false, message: "Unauthorized. Silakan login kembali." }
    }
    if (!authCtx.capabilities.canManage) {
      return {
        success: false,
        message: "Akses ditolak: Hanya Team Bottom / Admin pengelola yang dapat menyerahkan outsole ke Lab.",
      }
    }

    const uniqueIds = Array.from(new Set((input.labTestIds || []).filter(Boolean)))
    if (uniqueIds.length === 0) {
      return { success: false, message: "Pilih minimal 1 data untuk diserahkan ke Lab." }
    }

    const items = await prisma.labTest.findMany({
      where: { id: { in: uniqueIds } },
    })

    if (items.length !== uniqueIds.length) {
      return { success: false, message: "Sebagian data tidak ditemukan di database." }
    }

    for (const item of items) {
      const isEligible = item.handoverStatus === "PENDING" || item.resultStatus === "RETEST"
      if (!isEligible) {
        return {
          success: false,
          message: `Item ${item.model} (${item.stage} Size ${item.size}) saat ini berstatus ${item.resultStatus} dan tidak dalam antrean penyerahan / retest.`,
        }
      }
    }

    const cleanNote = input.handoverNote?.trim() || null
    const now = new Date()
    const resolvedHandover = resolveHandoverDate(input.handoverDate, now)
    if (resolvedHandover.error) {
      return { success: false, message: resolvedHandover.error }
    }
    const historyHandoverNote = composeHandoverHistoryNote(
      cleanNote,
      resolvedHandover.isCustomDate,
      resolvedHandover.formattedDate
    )
    const { user } = authCtx

    await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const isRetestRound = item.resultStatus === "RETEST"
        const nextRound = isRetestRound ? item.currentRound + 1 : item.currentRound
        const previousStatus = isRetestRound ? "RETEST" : "PENDING"

        await tx.labTest.update({
          where: { id: item.id },
          data: {
            currentRound: nextRound,
            handoverStatus: "SUBMITTED",
            resultStatus: "ON_TEST",
            submittedAt: resolvedHandover.date,
            submittedById: user.id,
            submittedByName: user.name,
            handoverNote: cleanNote,
            resultAt: null,
            resultById: null,
            resultByName: null,
            resultNote: null,
          },
        })

        await tx.labTestHistory.create({
          data: {
            labTestId: item.id,
            round: nextRound,
            action: "HANDED_OVER",
            previousStatus,
            newStatus: "ON_TEST",
            previousNote: item.resultNote,
            newNote: historyHandoverNote,
            actorId: user.id,
            actorName: user.name,
            actorUsername: user.username,
            actorRole: user.role,
            createdAt: now,
          },
        })
      }
    })

    revalidatePath("/lab-test")
    return {
      success: true,
      message: `${items.length} sampel outsole berhasil ditandai Sudah Diserahkan ke Lab.`,
    }
  } catch (error) {
    console.error("Handover To Lab Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal memperbarui status penyerahan.",
    }
  }
}

export async function updateLabTestResultAction(input: {
  labTestId: string
  result: "PASS" | "RETEST"
  note?: string
}) {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return { success: false, message: "Unauthorized. Silakan login kembali." }
    }
    if (!authCtx.capabilities.canUpdateResult) {
      return {
        success: false,
        message: "Akses ditolak: Akun Anda tidak memiliki izin untuk menginput/mengubah hasil Lab Test.",
      }
    }

    if (input.result !== "PASS" && input.result !== "RETEST") {
      return { success: false, message: "Hasil tes hanya boleh PASS atau RETEST." }
    }

    const labTest = await prisma.labTest.findUnique({
      where: { id: input.labTestId },
    })

    if (!labTest) {
      return { success: false, message: "Data Lab Test tidak ditemukan." }
    }

    if (labTest.handoverStatus !== "SUBMITTED") {
      return {
        success: false,
        message: "Tidak dapat mengisi hasil: Team Bottom belum menyerahkan outsole ke Lab.",
      }
    }

    const trimmedNote = (input.note || "").trim()
    const isRevision = labTest.resultStatus === "PASS" || labTest.resultStatus === "RETEST"

    if (isRevision && labTest.resultStatus === input.result && (labTest.resultNote || "") === trimmedNote) {
      return {
        success: false,
        message: "Tidak ada perubahan status maupun catatan untuk disimpan.",
      }
    }

    if (input.result === "RETEST" && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat memilih hasil RETEST agar alasan tes ulang jelas.",
      }
    }

    if (isRevision && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat melakukan revisi hasil Lab Test demi jejak audit.",
      }
    }

    const now = new Date()
    const { user } = authCtx
    const actionName = isRevision
      ? "RESULT_REVISED"
      : input.result === "PASS"
        ? "RESULT_PASS"
        : "RESULT_RETEST"

    await prisma.$transaction(async (tx) => {
      await tx.labTest.update({
        where: { id: labTest.id },
        data: {
          resultStatus: input.result,
          resultNote: trimmedNote || null,
          resultAt: now,
          resultById: user.id,
          resultByName: user.name,
        },
      })

      await tx.labTestHistory.create({
        data: {
          labTestId: labTest.id,
          round: labTest.currentRound,
          action: actionName,
          previousStatus: labTest.resultStatus,
          newStatus: input.result,
          previousNote: labTest.resultNote,
          newNote: trimmedNote || null,
          actorId: user.id,
          actorName: user.name,
          actorUsername: user.username,
          actorRole: user.role,
          createdAt: now,
        },
      })
    })

    revalidatePath("/lab-test")
    return {
      success: true,
      message: isRevision
        ? `Revisi hasil (${input.result}) tercatat di audit log.`
        : `Hasil Lab (${input.result}) berhasil disimpan.`,
    }
  } catch (error) {
    console.error("Update Lab Result Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal menyimpan hasil Lab Test.",
    }
  }
}

export async function updateLabTestMetadataAction(input: {
  labTestId: string
  model: string
  size: string
  qty: number
  stage: string
  handoverDate?: string
}) {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return { success: false, message: "Unauthorized. Silakan login kembali." }
    }
    if (!authCtx.capabilities.canManage) {
      return {
        success: false,
        message: "Akses ditolak: Hanya Team Bottom / Admin pengelola yang dapat mengedit Model, Size, atau Stage.",
      }
    }

    const existing = await prisma.labTest.findUnique({
      where: { id: input.labTestId },
    })

    if (!existing) {
      return { success: false, message: "Data Lab Test tidak ditemukan." }
    }

    const cleanModel = (input.model || "").trim().toUpperCase()
    const cleanSize = (input.size || "").trim().toUpperCase()
    const cleanQty = Math.floor(Number(input.qty))
    const cleanStage = normalizeStage(input.stage || "")

    if (!cleanModel || !cleanSize || !cleanStage) {
      return { success: false, message: "Model, Stage, dan Size wajib diisi dengan valid." }
    }

    if (!Number.isInteger(cleanQty) || cleanQty < 1) {
      return { success: false, message: "Jumlah (Qty) minimal 1." }
    }

    const now = new Date()
    let updatedSubmittedAt: Date | undefined
    let handoverDateChanged = false
    let oldHandoverLabel = ""
    let newHandoverLabel = ""

    if (existing.handoverStatus === "SUBMITTED" && input.handoverDate?.trim()) {
      const resolved = resolveHandoverDate(input.handoverDate, now)
      if (resolved.error) {
        return { success: false, message: resolved.error }
      }
      const existingWibDate = existing.submittedAt ? toWibYyyyMmDd(existing.submittedAt) : ""
      if (input.handoverDate.trim() !== existingWibDate) {
        handoverDateChanged = true
        updatedSubmittedAt = resolved.date
        oldHandoverLabel = existing.submittedAt ? formatWibDateOnly(existing.submittedAt) : "-"
        newHandoverLabel = resolved.formattedDate
      }
    }

    const metadataChanged =
      existing.model !== cleanModel ||
      existing.size !== cleanSize ||
      existing.qty !== cleanQty ||
      existing.stage !== cleanStage

    if (!metadataChanged && !handoverDateChanged) {
      return { success: false, message: "Tidak ada perubahan data." }
    }

    if (cleanStage === "MST" || cleanStage === "FSR") {
      const stageConflict = await prisma.labTest.findFirst({
        where: {
          model: cleanModel,
          stage: cleanStage,
          id: { not: existing.id },
        },
        select: { size: true },
      })

      if (stageConflict) {
        return {
          success: false,
          message: `Model ${cleanModel} pada stage ${cleanStage} sudah memiliki size ${stageConflict.size}. Stage ${cleanStage} hanya diperbolehkan 1 size.`,
        }
      }
    } else {
      const dupConflict = await prisma.labTest.findFirst({
        where: {
          model: cleanModel,
          stage: cleanStage,
          size: cleanSize,
          id: { not: existing.id },
        },
      })

      if (dupConflict) {
        return {
          success: false,
          message: `Kombinasi ${cleanModel} (${cleanStage} Size ${cleanSize}) sudah ada.`,
        }
      }
    }

    const { user } = authCtx
    const oldParts = [
      `Model: ${existing.model}`,
      `Stage: ${existing.stage}`,
      `Size: ${existing.size}`,
      `Qty: ${existing.qty}`,
    ]
    const newParts = [
      `Model: ${cleanModel}`,
      `Stage: ${cleanStage}`,
      `Size: ${cleanSize}`,
      `Qty: ${cleanQty}`,
    ]
    if (handoverDateChanged) {
      oldParts.push(`Tgl Serah: ${oldHandoverLabel}`)
      newParts.push(`Tgl Serah: ${newHandoverLabel}`)
    }
    const oldInfo = oldParts.join(" | ")
    const newInfo = newParts.join(" | ")

    await prisma.$transaction(async (tx) => {
      await tx.labTest.update({
        where: { id: existing.id },
        data: {
          model: cleanModel,
          stage: cleanStage,
          size: cleanSize,
          qty: cleanQty,
          ...(updatedSubmittedAt ? { submittedAt: updatedSubmittedAt } : {}),
        },
      })

      await tx.labTestHistory.create({
        data: {
          labTestId: existing.id,
          round: existing.currentRound,
          action: "INFO_UPDATED",
          previousStatus: existing.resultStatus,
          newStatus: existing.resultStatus,
          previousNote: oldInfo,
          newNote: newInfo,
          actorId: user.id,
          actorName: user.name,
          actorUsername: user.username,
          actorRole: user.role,
          createdAt: now,
        },
      })
    })

    revalidatePath("/lab-test")
    return { success: true, message: "Informasi item berhasil diperbarui dan dicatat di audit log." }
  } catch (error) {
    console.error("Update Lab Test Metadata Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal memperbarui data item.",
    }
  }
}

export async function deleteLabTestAction(labTestId: string) {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx) {
      return { success: false, message: "Unauthorized. Silakan login kembali." }
    }
    if (!authCtx.capabilities.isSuperAdmin) {
      return {
        success: false,
        message: "Akses ditolak: Demi keamanan audit history, hanya SUPER_ADMIN yang dapat menghapus data Lab Test.",
      }
    }

    await prisma.labTest.delete({
      where: { id: labTestId },
    })

    revalidatePath("/lab-test")
    return { success: true, message: "Data Lab Test berhasil dihapus permanen." }
  } catch (error) {
    console.error("Delete Lab Test Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal menghapus data Lab Test.",
    }
  }
}


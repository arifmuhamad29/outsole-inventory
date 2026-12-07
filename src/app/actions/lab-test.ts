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
  recipient: string | null
  handoverNote: string | null
  labSubmittedAt: string | null
  labSubmittedById: string | null
  labSubmittedByName: string | null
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
  formattedDate: string,
  recipient?: string | null
): string | null {
  const tags: string[] = []
  if (isCustomDate) tags.push(`[Tgl Serah: ${formattedDate}]`)
  if (recipient) tags.push(`[Penerima: ${recipient}]`)
  if (tags.length === 0) return cleanNote
  const prefix = tags.join(" ")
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
  recipientSuggestions: string[]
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
        recipientSuggestions: [],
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
        recipientSuggestions: [],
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
      recipient: item.recipient,
      handoverNote: item.handoverNote,
      labSubmittedAt: item.labSubmittedAt ? item.labSubmittedAt.toISOString() : null,
      labSubmittedById: item.labSubmittedById,
      labSubmittedByName: item.labSubmittedByName,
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
    const recipientSet = new Set<string>()
    for (const i of rawItems) {
      if (i.model?.trim()) suggestionSet.add(i.model.trim().toUpperCase())
      if (i.recipient?.trim()) recipientSet.add(i.recipient.trim())
    }

    return {
      success: true,
      items,
      globalHistories,
      modelSuggestions: Array.from(suggestionSet).sort(),
      recipientSuggestions: Array.from(recipientSet).sort(),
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
      recipientSuggestions: [],
      capabilities: null,
    }
  }
}

export async function createLabTestAction(input: {
  model: string
  stage: string
  entries: { size: string; qty: number }[]
  handoverDate?: string
  recipient?: string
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

    const cleanNote = input.handoverNote?.trim() || null
    const cleanRecipient = input.recipient?.trim() || null
    const now = new Date()
    const resolvedDate = resolveHandoverDate(input.handoverDate, now)
    if (resolvedDate.error) {
      return { success: false, message: resolvedDate.error }
    }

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
            handoverStatus: "AT_CE",
            resultStatus: "PENDING",
            submittedAt: resolvedDate.date,
            submittedById: user.id,
            submittedByName: user.name,
            recipient: cleanRecipient,
            handoverNote: cleanNote,
            labSubmittedAt: null,
            labSubmittedById: null,
            labSubmittedByName: null,
            createdById: user.id,
            createdByName: user.name,
          },
        })

        const createdTags: string[] = []
        if (resolvedDate.isCustomDate) {
          createdTags.push(`[Tgl ke CE: ${resolvedDate.formattedDate}]`)
        }
        if (cleanRecipient) {
          createdTags.push(`[Penerima CE: ${cleanRecipient}]`)
        }
        const prefix = createdTags.length > 0 ? `${createdTags.join(" ")} ` : ""
        const createdNote = cleanNote
          ? `${prefix}Qty: ${entry.qty} — ${cleanNote}`
          : `${prefix}Qty: ${entry.qty}`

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
      }
    })

    revalidatePath("/lab-test")
    return {
      success: true,
      message: `${cleanEntries.length} data Lab Test (${cleanModel} - ${cleanStage}) berhasil dicatat (Diberikan ke CE).`,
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
  recipient?: string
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
      if (item.resultStatus !== "RETEST") {
        return {
          success: false,
          message: `Item ${item.model} (${item.stage} Size ${item.size}) saat ini berstatus ${item.resultStatus}. Hanya item berstatus RETEST yang dapat diserahkan ulang ke CE.`,
        }
      }
    }

    const cleanNote = input.handoverNote?.trim() || null
    const cleanRecipient = input.recipient?.trim() || null
    const now = new Date()
    const resolvedHandover = resolveHandoverDate(input.handoverDate, now)
    if (resolvedHandover.error) {
      return { success: false, message: resolvedHandover.error }
    }
    const { user } = authCtx

    await prisma.$transaction(async (tx) => {
      for (const item of items) {
        const nextRound = item.currentRound + 1
        const finalRecipient = cleanRecipient ?? item.recipient
        const perItemHistoryNote = composeHandoverHistoryNote(
          cleanNote,
          resolvedHandover.isCustomDate,
          resolvedHandover.formattedDate,
          finalRecipient
        )

        await tx.labTest.update({
          where: { id: item.id },
          data: {
            currentRound: nextRound,
            handoverStatus: "AT_CE",
            resultStatus: "PENDING",
            submittedAt: resolvedHandover.date,
            submittedById: user.id,
            submittedByName: user.name,
            recipient: finalRecipient,
            handoverNote: cleanNote,
            labSubmittedAt: null,
            labSubmittedById: null,
            labSubmittedByName: null,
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
            previousStatus: "RETEST",
            newStatus: "PENDING",
            previousNote: item.resultNote,
            newNote: perItemHistoryNote,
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
      message: `${items.length} sampel outsole Retest berhasil diserahkan ulang ke pihak CE.`,
    }
  } catch (error) {
    console.error("Handover To CE Error:", error)
    return {
      success: false,
      message: error instanceof Error ? error.message : "Gagal memperbarui status penyerahan retest.",
    }
  }
}

export async function updateLabTestResultAction(input: {
  labTestId: string
  labSubmittedDate: string
  result: "ON_TEST" | "PASS" | "RETEST"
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
        message: "Akses ditolak: Akun Anda tidak memiliki izin untuk menginput/mengubah data Lab Test.",
      }
    }

    if (input.result !== "ON_TEST" && input.result !== "PASS" && input.result !== "RETEST") {
      return { success: false, message: "Status Lab hanya boleh ON_TEST, PASS, atau RETEST." }
    }

    const cleanLabDate = (input.labSubmittedDate || "").trim()
    if (!cleanLabDate) {
      return { success: false, message: "Tanggal diserahkan ke Lab wajib diisi." }
    }

    const now = new Date()
    const resolvedLabDate = resolveHandoverDate(cleanLabDate, now)
    if (resolvedLabDate.error) {
      return { success: false, message: resolvedLabDate.error }
    }

    const labTest = await prisma.labTest.findUnique({
      where: { id: input.labTestId },
    })

    if (!labTest) {
      return { success: false, message: "Data Lab Test tidak ditemukan." }
    }

    const trimmedNote = (input.note || "").trim()
    const existingLabDateStr = labTest.labSubmittedAt ? toWibYyyyMmDd(labTest.labSubmittedAt) : ""
    const labDateChanged = Boolean(existingLabDateStr) && existingLabDateStr !== cleanLabDate
    const hadFinalResult = labTest.resultStatus === "PASS" || labTest.resultStatus === "RETEST"

    if (
      existingLabDateStr === cleanLabDate &&
      labTest.resultStatus === input.result &&
      (labTest.resultNote || "") === trimmedNote
    ) {
      return {
        success: false,
        message: "Tidak ada perubahan tanggal masuk Lab, status, maupun catatan untuk disimpan.",
      }
    }

    const isRevision = hadFinalResult || labDateChanged

    if (input.result === "RETEST" && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat memilih hasil RETEST agar alasan tes ulang jelas.",
      }
    }

    if (isRevision && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat merevisi tanggal masuk Lab atau hasil tes demi jejak audit.",
      }
    }

    const { user } = authCtx
    const actionName = isRevision
      ? "RESULT_REVISED"
      : input.result === "ON_TEST"
        ? "SUBMITTED_TO_LAB"
        : input.result === "PASS"
          ? "RESULT_PASS"
          : "RESULT_RETEST"

    const oldLabDateLabel = labTest.labSubmittedAt ? formatWibDateOnly(labTest.labSubmittedAt) : null
    const historyPreviousNote = labDateChanged && oldLabDateLabel
      ? labTest.resultNote
        ? `[Tgl ke Lab: ${oldLabDateLabel}] ${labTest.resultNote}`
        : `[Tgl ke Lab: ${oldLabDateLabel}]`
      : labTest.resultNote
    const historyNewNote = labDateChanged
      ? `[Tgl ke Lab: ${oldLabDateLabel} → ${resolvedLabDate.formattedDate}] ${trimmedNote}`.trim()
      : !existingLabDateStr
        ? trimmedNote
          ? `[Tgl ke Lab: ${resolvedLabDate.formattedDate}] ${trimmedNote}`
          : `[Tgl ke Lab: ${resolvedLabDate.formattedDate}]`
        : trimmedNote || null

    const isFinalResult = input.result === "PASS" || input.result === "RETEST"

    await prisma.$transaction(async (tx) => {
      await tx.labTest.update({
        where: { id: labTest.id },
        data: {
          handoverStatus: "AT_LAB",
          labSubmittedAt: resolvedLabDate.date,
          labSubmittedById: user.id,
          labSubmittedByName: user.name,
          resultStatus: input.result,
          resultNote: trimmedNote || null,
          resultAt: isFinalResult ? now : null,
          resultById: isFinalResult ? user.id : null,
          resultByName: isFinalResult ? user.name : null,
        },
      })

      await tx.labTestHistory.create({
        data: {
          labTestId: labTest.id,
          round: labTest.currentRound,
          action: actionName,
          previousStatus: labTest.resultStatus,
          newStatus: input.result,
          previousNote: historyPreviousNote,
          newNote: historyNewNote,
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
        ? `Revisi data Lab (${input.result}) tercatat di audit log.`
        : input.result === "ON_TEST"
          ? "Tanggal diserahkan ke Lab berhasil dicatat (On Test)."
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
  recipient?: string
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
    const cleanRecipient = input.recipient?.trim() || null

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

    if (input.handoverDate?.trim()) {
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

    const recipientChanged = (existing.recipient || null) !== cleanRecipient
    const metadataChanged =
      existing.model !== cleanModel ||
      existing.size !== cleanSize ||
      existing.qty !== cleanQty ||
      existing.stage !== cleanStage ||
      recipientChanged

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
    if (recipientChanged) {
      oldParts.push(`Penerima: ${existing.recipient || "-"}`)
      newParts.push(`Penerima: ${cleanRecipient || "-"}`)
    }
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
          recipient: cleanRecipient,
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


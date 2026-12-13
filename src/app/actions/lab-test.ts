"use server"

import { randomUUID } from "crypto"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import prisma from "@/lib/prisma"
import type { LabTest, Prisma } from "@prisma/client"
import { revalidatePath, unstable_cache } from "next/cache"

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

function composeCeHandoverHistoryNote(params: {
  qty: number
  formattedDate: string
  recipient?: string | null
  note?: string | null
}): string {
  const tags: string[] = [`[Tgl ke CE: ${params.formattedDate}]`]
  if (params.recipient) tags.push(`[Penerima CE: ${params.recipient}]`)
  tags.push(`[Qty: ${params.qty}]`)
  const prefix = tags.join(" ")
  return params.note ? `${prefix} ${params.note}` : prefix
}

function buildRetestHandoverOperation(params: {
  existing: LabTest
  qty: number
  handoverDate: Date
  formattedDate: string
  recipient: string | null
  handoverNote: string | null
  actor: { id: string; name: string; username: string; role: string }
  now: Date
}): Prisma.PrismaPromise<unknown> {
  const { existing, qty, handoverDate, formattedDate, recipient, handoverNote, actor, now } =
    params
  const nextRound = existing.currentRound + 1
  const finalRecipient = recipient ?? existing.recipient

  return prisma.labTest.update({
    where: { id: existing.id },
    data: {
      qty,
      currentRound: nextRound,
      handoverStatus: "AT_CE",
      resultStatus: "PENDING",
      submittedAt: handoverDate,
      submittedById: actor.id,
      submittedByName: actor.name,
      recipient: finalRecipient,
      handoverNote,
      labSubmittedAt: null,
      labSubmittedById: null,
      labSubmittedByName: null,
      resultAt: null,
      resultById: null,
      resultByName: null,
      resultNote: null,
      histories: {
        create: {
          round: nextRound,
          action: "HANDED_OVER",
          previousStatus: "RETEST",
          newStatus: "PENDING",
          previousNote: existing.resultNote,
          newNote: composeCeHandoverHistoryNote({
            qty,
            formattedDate,
            recipient: finalRecipient,
            note: handoverNote,
          }),
          actorId: actor.id,
          actorName: actor.name,
          actorUsername: actor.username,
          actorRole: actor.role,
          createdAt: now,
        },
      },
    },
  })
}

export type LabTestInitialData = {
  success: boolean
  message?: string
  items: LabTestRecord[]
  globalHistories: LabTestHistoryRecord[]
  modelSuggestions: string[]
  recipientSuggestions: string[]
  capabilities: LabTestActorCapabilities | null
}

async function getAuthenticatedActor() {
  const user = await getLiveSessionUser()
  if (!user) {
    return null
  }

  const perms = user.permissions || []
  const isSuperAdmin = user.role === "SUPER_ADMIN"
  const canManage = isSuperAdmin || perms.includes("MANAGE_LAB_TEST")
  const canUpdateResult = isSuperAdmin || perms.includes("UPDATE_LAB_TEST_RESULT")
  const canView =
    isSuperAdmin ||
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

const getCachedLabTestPayload = unstable_cache(
  async () => {
    const rawItems = await prisma.labTest.findMany({
      include: {
        histories: {
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: [{ submittedAt: "desc" }, { updatedAt: "desc" }],
    })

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

    const globalHistories = items
      .flatMap((i) => i.histories)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 300)

    const suggestionSet = new Set<string>()
    const recipientSet = new Set<string>()
    for (const i of rawItems) {
      if (i.model?.trim()) suggestionSet.add(i.model.trim().toUpperCase())
      if (i.recipient?.trim()) recipientSet.add(i.recipient.trim())
    }

    return {
      items,
      globalHistories,
      modelSuggestions: Array.from(suggestionSet).sort(),
      recipientSuggestions: Array.from(recipientSet).sort(),
    }
  },
  ["lab-test-payload-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.LAB_TEST],
  }
)

const getCachedLabTestModelSuggestions = unstable_cache(
  async () => {
    const [shoeModels, outsoleModels] = await Promise.all([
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

    const suggestionSet = new Set<string>()
    for (const s of shoeModels) {
      if (s.name?.trim()) suggestionSet.add(s.name.trim().toUpperCase())
    }
    for (const o of outsoleModels) {
      if (o.model?.trim()) suggestionSet.add(o.model.trim().toUpperCase())
    }

    return Array.from(suggestionSet).sort()
  },
  ["lab-test-model-suggestions-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.TOOLING, CACHE_TAGS.INVENTORY],
  }
)

export async function getLabTestDataAction(): Promise<LabTestInitialData> {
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

    const payload = await getCachedLabTestPayload()

    return {
      success: true,
      ...payload,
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

export async function getLabTestModelSuggestionsAction(): Promise<string[]> {
  try {
    const authCtx = await getAuthenticatedActor()
    if (!authCtx || !authCtx.capabilities.canView) {
      return []
    }

    return await getCachedLabTestModelSuggestions()
  } catch (error) {
    console.error("Get Lab Test Model Suggestions Error:", error)
    return []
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
    const entriesToCreate: { size: string; qty: number }[] = []
    const entriesToRetest: { existing: LabTest; qty: number }[] = []

    // Strict stage rule enforcement with Retest re-handover support
    if (cleanStage === "MST" || cleanStage === "FSR") {
      if (cleanEntries.length !== 1) {
        return {
          success: false,
          message: `Stage ${cleanStage} hanya diperbolehkan menyerahkan 1 size saja.`,
        }
      }

      const entry = cleanEntries[0]
      const existingSameStage = await prisma.labTest.findFirst({
        where: { model: cleanModel, stage: cleanStage },
      })

      if (!existingSameStage) {
        entriesToCreate.push(entry)
      } else if (
        existingSameStage.resultStatus === "RETEST" &&
        existingSameStage.size === entry.size
      ) {
        entriesToRetest.push({ existing: existingSameStage, qty: entry.qty })
      } else if (existingSameStage.resultStatus === "RETEST") {
        return {
          success: false,
          message: `Model ${cleanModel} pada stage ${cleanStage} sedang berstatus RETEST untuk size ${existingSameStage.size}. Untuk handover ulang (Retest), gunakan size ${existingSameStage.size} atau tombol "Handover Retest" pada baris tersebut.`,
        }
      } else if (existingSameStage.size === entry.size) {
        return {
          success: false,
          message: `Model ${cleanModel} (${cleanStage} Size ${existingSameStage.size}) sudah terdaftar dengan status ${existingSameStage.resultStatus}. Handover ulang hanya diperbolehkan jika hasil Lab berstatus RETEST.`,
        }
      } else {
        return {
          success: false,
          message: `Model ${cleanModel} pada stage ${cleanStage} sudah terdaftar dengan size ${existingSameStage.size}. Stage ${cleanStage} hanya diperbolehkan 1 size.`,
        }
      }
    } else {
      // EXTREME & OTHER: allow multiple sizes; existing RETEST items become Retest re-handover
      const existingMatches = await prisma.labTest.findMany({
        where: {
          model: cleanModel,
          stage: cleanStage,
          size: { in: cleanSizes },
        },
      })

      const existingBySize = new Map(existingMatches.map((m) => [m.size, m]))
      const blockedDuplicates: LabTest[] = []

      for (const entry of cleanEntries) {
        const match = existingBySize.get(entry.size)
        if (!match) {
          entriesToCreate.push(entry)
        } else if (match.resultStatus === "RETEST") {
          entriesToRetest.push({ existing: match, qty: entry.qty })
        } else {
          blockedDuplicates.push(match)
        }
      }

      if (blockedDuplicates.length > 0) {
        const dupList = blockedDuplicates
          .map((d) => `${d.size} (${d.resultStatus})`)
          .join(", ")
        return {
          success: false,
          message: `Size berikut sudah terdaftar untuk ${cleanModel} (${cleanStage}) dan tidak berstatus RETEST: ${dupList}. Handover ulang hanya diperbolehkan jika hasil Lab berstatus RETEST.`,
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

    const operations: Prisma.PrismaPromise<unknown>[] = []

    if (entriesToCreate.length > 0) {
      const labTestRows: Prisma.LabTestCreateManyInput[] = []
      const historyRows: Prisma.LabTestHistoryCreateManyInput[] = []

      for (const entry of entriesToCreate) {
        const labTestId = randomUUID()
        labTestRows.push({
          id: labTestId,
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
        })

        const createdNote = composeCeHandoverHistoryNote({
          qty: entry.qty,
          formattedDate: resolvedDate.formattedDate,
          recipient: cleanRecipient,
          note: cleanNote,
        })

        historyRows.push({
          labTestId,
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
        })
      }

      operations.push(prisma.labTest.createMany({ data: labTestRows }))
      operations.push(prisma.labTestHistory.createMany({ data: historyRows }))
    }

    for (const retestItem of entriesToRetest) {
      operations.push(
        buildRetestHandoverOperation({
          existing: retestItem.existing,
          qty: retestItem.qty,
          handoverDate: resolvedDate.date,
          formattedDate: resolvedDate.formattedDate,
          recipient: cleanRecipient,
          handoverNote: cleanNote,
          actor: user,
          now,
        })
      )
    }

    if (operations.length > 0) {
      await prisma.$transaction(operations)
    }

    invalidateCacheTags(CACHE_TAGS.LAB_TEST)
    revalidatePath("/lab-test")

    let successMessage: string
    if (entriesToCreate.length > 0 && entriesToRetest.length > 0) {
      successMessage = `${entriesToCreate.length} data baru & ${entriesToRetest.length} handover Retest (${cleanModel} - ${cleanStage}) berhasil dicatat ke pihak CE.`
    } else if (entriesToRetest.length > 0) {
      successMessage = `${entriesToRetest.length} sampel Retest (${cleanModel} - ${cleanStage}) berhasil di-handover ulang ke pihak CE.`
    } else {
      successMessage = `${entriesToCreate.length} data Lab Test (${cleanModel} - ${cleanStage}) berhasil dicatat (Diberikan ke CE).`
    }

    return {
      success: true,
      message: successMessage,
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
  items: { labTestId: string; qty: number }[]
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

    const rawItems = Array.isArray(input.items) ? input.items : []
    if (rawItems.length === 0) {
      return { success: false, message: "Pilih minimal 1 data untuk diserahkan ulang ke CE." }
    }

    const qtyById = new Map<string, number>()
    for (const entry of rawItems) {
      const id = (entry.labTestId || "").trim()
      const q = Math.floor(Number(entry.qty))
      if (!id) {
        return { success: false, message: "ID item Lab Test tidak valid." }
      }
      if (!Number.isInteger(q) || q < 1) {
        return { success: false, message: "Jumlah (Qty) handover retest minimal 1." }
      }
      qtyById.set(id, q)
    }

    const uniqueIds = Array.from(qtyById.keys())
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

    const operations = items.map((item) => {
      const reqQty = qtyById.get(item.id) || item.qty || 1
      return buildRetestHandoverOperation({
        existing: item,
        qty: reqQty,
        handoverDate: resolvedHandover.date,
        formattedDate: resolvedHandover.formattedDate,
        recipient: cleanRecipient,
        handoverNote: cleanNote,
        actor: user,
        now,
      })
    })

    await prisma.$transaction(operations)

    invalidateCacheTags(CACHE_TAGS.LAB_TEST)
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
  result: "ON_TEST" | "PASS" | "RETEST"
  labSubmittedDate?: string
  resultDate?: string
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

    const labTest = await prisma.labTest.findUnique({
      where: { id: input.labTestId },
    })

    if (!labTest) {
      return { success: false, message: "Data Lab Test tidak ditemukan." }
    }

    if (labTest.resultStatus === "RETEST" && !authCtx.capabilities.isSuperAdmin) {
      return {
        success: false,
        message:
          "Status item sedang RETEST dan menunggu penyerahan part pengganti dari Development. Anda hanya dapat melihat history hingga part baru diserahkan.",
      }
    }

    const now = new Date()
    const existingLabDateStr = labTest.labSubmittedAt ? toWibYyyyMmDd(labTest.labSubmittedAt) : ""
    const effectiveLabDateStr = (input.labSubmittedDate || "").trim() || existingLabDateStr
    if (!effectiveLabDateStr) {
      return { success: false, message: "Tanggal masuk Lab wajib diisi." }
    }

    const resolvedLabDate = resolveHandoverDate(effectiveLabDateStr, now)
    if (resolvedLabDate.error) {
      return { success: false, message: resolvedLabDate.error }
    }

    const labDateChanged = Boolean(existingLabDateStr) && existingLabDateStr !== effectiveLabDateStr
    const shouldUpdateLabSubmit = !labTest.labSubmittedAt || labDateChanged

    const isFinalResult = input.result === "PASS" || input.result === "RETEST"
    const existingResultDateStr = labTest.resultAt ? toWibYyyyMmDd(labTest.resultAt) : ""
    let cleanResultDate = ""
    let resultDateChanged = false
    let finalResultAt: Date | null = null
    let resolvedResultDateFormatted = ""

    if (isFinalResult) {
      cleanResultDate = (input.resultDate || "").trim()
      if (!cleanResultDate) {
        return {
          success: false,
          message: `Tanggal keluar hasil (${input.result}) wajib diisi.`,
        }
      }
      const resolvedResultDate = resolveHandoverDate(cleanResultDate, now)
      if (resolvedResultDate.error) {
        return { success: false, message: resolvedResultDate.error }
      }
      resultDateChanged = Boolean(existingResultDateStr) && existingResultDateStr !== cleanResultDate
      finalResultAt = !resultDateChanged && labTest.resultAt ? labTest.resultAt : resolvedResultDate.date
      resolvedResultDateFormatted = resolvedResultDate.formattedDate
    }

    const trimmedNote = (input.note || "").trim()
    if (
      existingLabDateStr === effectiveLabDateStr &&
      (!isFinalResult ? !labTest.resultAt : existingResultDateStr === cleanResultDate) &&
      labTest.resultStatus === input.result &&
      (labTest.resultNote || "") === trimmedNote
    ) {
      return {
        success: false,
        message: "Tidak ada perubahan status, tanggal, maupun catatan untuk disimpan.",
      }
    }

    const hadFinalResult = labTest.resultStatus === "PASS" || labTest.resultStatus === "RETEST"
    const isRevision = hadFinalResult || labDateChanged || resultDateChanged

    if (input.result === "RETEST" && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat memilih hasil RETEST agar alasan tes ulang jelas.",
      }
    }

    if (isRevision && !trimmedNote) {
      return {
        success: false,
        message: "Catatan (Note) wajib diisi saat merevisi tanggal atau hasil tes demi jejak audit.",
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
    const oldResultDateLabel = labTest.resultAt ? formatWibDateOnly(labTest.resultAt) : null

    const prevTags: string[] = []
    if (labDateChanged && oldLabDateLabel) {
      prevTags.push(`[Tgl Masuk Lab: ${oldLabDateLabel}]`)
    }
    if (resultDateChanged && oldResultDateLabel) {
      prevTags.push(`[Tgl Hasil: ${oldResultDateLabel}]`)
    }
    const historyPreviousNote =
      prevTags.length > 0
        ? labTest.resultNote
          ? `${prevTags.join(" ")} ${labTest.resultNote}`
          : prevTags.join(" ")
        : labTest.resultNote

    const newTags: string[] = []
    if (labDateChanged && oldLabDateLabel) {
      newTags.push(`[Tgl Masuk Lab: ${oldLabDateLabel} → ${resolvedLabDate.formattedDate}]`)
    } else if (!existingLabDateStr) {
      newTags.push(`[Tgl Masuk Lab: ${resolvedLabDate.formattedDate}]`)
    }
    if (isFinalResult) {
      if (resultDateChanged && oldResultDateLabel) {
        newTags.push(`[Tgl Hasil: ${oldResultDateLabel} → ${resolvedResultDateFormatted}]`)
      } else {
        newTags.push(`[Tgl Hasil: ${resolvedResultDateFormatted}]`)
      }
    }
    const historyNewNote =
      newTags.length > 0
        ? trimmedNote
          ? `${newTags.join(" ")} ${trimmedNote}`
          : newTags.join(" ")
        : trimmedNote || null

    await prisma.labTest.update({
      where: { id: labTest.id },
      data: {
        handoverStatus: "AT_LAB",
        ...(shouldUpdateLabSubmit
          ? {
              labSubmittedAt: resolvedLabDate.date,
              labSubmittedById: user.id,
              labSubmittedByName: user.name,
            }
          : {}),
        resultStatus: input.result,
        resultNote: trimmedNote || null,
        resultAt: finalResultAt,
        resultById: isFinalResult ? user.id : null,
        resultByName: isFinalResult ? user.name : null,
        histories: {
          create: {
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
        },
      },
    })

    invalidateCacheTags(CACHE_TAGS.LAB_TEST)
    revalidatePath("/lab-test")
    return {
      success: true,
      message: isRevision
        ? `Revisi data Lab (${input.result}) tercatat di audit log.`
        : input.result === "ON_TEST"
          ? "Tanggal masuk Lab berhasil dicatat (On Test)."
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

    await prisma.labTest.update({
      where: { id: existing.id },
      data: {
        model: cleanModel,
        stage: cleanStage,
        size: cleanSize,
        qty: cleanQty,
        recipient: cleanRecipient,
        ...(updatedSubmittedAt ? { submittedAt: updatedSubmittedAt } : {}),
        histories: {
          create: {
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
        },
      },
    })

    invalidateCacheTags(CACHE_TAGS.LAB_TEST)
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

    invalidateCacheTags(CACHE_TAGS.LAB_TEST)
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


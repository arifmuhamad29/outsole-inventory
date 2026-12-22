"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import {
  FlaskConical,
  Plus,
  Search,
  Send,
  CheckCircle2,
  RotateCcw,
  Clock,
  History,
  ShieldCheck,
  ShieldAlert,
  Pencil,
  Trash2,
  Loader2,
  RefreshCw,
  FileSpreadsheet,
  ArrowRight,
  X,
  AlertTriangle,
  Calendar,
  User,
  ArrowUpDown,
  Printer,
} from "lucide-react"
import { PrintableLabTestHandover } from "@/components/lab-test/printable-lab-test-handover"
import {
  getLabTestDataAction,
  getLabTestModelSuggestionsAction,
  createLabTestAction,
  handoverToLabAction,
  updateLabTestResultAction,
  updateLabTestMetadataAction,
  deleteLabTestAction,
  LabStage,
  LabTestActorCapabilities,
  LabTestHistoryRecord,
  LabTestInitialData,
  LabTestRecord,
} from "@/app/actions/lab-test"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

const STAGES: LabStage[] = ["MST", "EXTREME", "FSR", "OTHER"]

const STAGE_FILTER_LABELS: Record<string, string> = {
  ALL: "Semua Stage",
  MST: "MST (1 Size)",
  EXTREME: "EXTREME (Multi)",
  FSR: "FSR (1 Size)",
  OTHER: "OTHER (Special Case)",
}

const STATUS_FILTER_LABELS: Record<string, string> = {
  ALL: "Semua Status",
  PENDING: "Di CE (Belum ke Lab)",
  ON_TEST: "On Test (Di Lab)",
  RETEST: "Perlu Retest",
  PASS: "PASS",
}

const HISTORY_ACTION_FILTER_LABELS: Record<string, string> = {
  ALL: "Semua Aktivitas",
  CREATED: "Diberikan ke CE",
  HANDED_OVER: "Retest ke CE",
  SUBMITTED_TO_LAB: "Diserahkan ke Lab",
  RESULT_PASS: "Hasil PASS",
  RESULT_RETEST: "Hasil RETEST",
  RESULT_REVISED: "Revisi Lab / Hasil",
  INFO_UPDATED: "Edit Data Item",
}

type LabSortOption =
  | "SUBMITTED_DESC"
  | "SUBMITTED_ASC"
  | "LAB_DATE_DESC"
  | "RESULT_DATE_DESC"
  | "MODEL_ASC"
  | "UPDATED_DESC"

const SORT_BY_LABELS: Record<LabSortOption, string> = {
  SUBMITTED_DESC: "Tgl Serah Terbaru",
  SUBMITTED_ASC: "Tgl Serah Terlama",
  LAB_DATE_DESC: "Tgl Masuk Lab Terbaru",
  RESULT_DATE_DESC: "Tgl Hasil Terbaru",
  MODEL_ASC: "Model (A–Z)",
  UPDATED_DESC: "Terakhir Diupdate",
}

function toTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = new Date(iso).getTime()
  return isNaN(t) ? 0 : t
}

function toWibDayKey(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ""
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })
}

function compareSubmittedDesc(a: LabTestRecord, b: LabTestRecord): number {
  const dayA = toWibDayKey(a.submittedAt || a.createdAt)
  const dayB = toWibDayKey(b.submittedAt || b.createdAt)
  if (dayA !== dayB) return dayB.localeCompare(dayA)
  return toTimestamp(b.updatedAt) - toTimestamp(a.updatedAt)
}

function sortLabTestItems(
  list: LabTestRecord[],
  sortBy: LabSortOption
): LabTestRecord[] {
  return [...list].sort((a, b) => {
    switch (sortBy) {
      case "SUBMITTED_DESC":
        return compareSubmittedDesc(a, b)
      case "SUBMITTED_ASC": {
        const dayA = toWibDayKey(a.submittedAt || a.createdAt)
        const dayB = toWibDayKey(b.submittedAt || b.createdAt)
        if (dayA !== dayB) return dayA.localeCompare(dayB)
        return toTimestamp(a.updatedAt) - toTimestamp(b.updatedAt)
      }
      case "LAB_DATE_DESC": {
        const labA = toWibDayKey(a.labSubmittedAt)
        const labB = toWibDayKey(b.labSubmittedAt)
        if (Boolean(labA) !== Boolean(labB)) return labB ? 1 : -1
        if (labA !== labB) return labB.localeCompare(labA)
        return compareSubmittedDesc(a, b)
      }
      case "RESULT_DATE_DESC": {
        const resA = toWibDayKey(a.resultAt)
        const resB = toWibDayKey(b.resultAt)
        if (Boolean(resA) !== Boolean(resB)) return resB ? 1 : -1
        if (resA !== resB) return resB.localeCompare(resA)
        return compareSubmittedDesc(a, b)
      }
      case "MODEL_ASC": {
        const modelCmp = a.model.localeCompare(b.model)
        if (modelCmp !== 0) return modelCmp
        const stageCmp = a.stage.localeCompare(b.stage)
        if (stageCmp !== 0) return stageCmp
        return a.size.localeCompare(b.size)
      }
      case "UPDATED_DESC":
        return toTimestamp(b.updatedAt) - toTimestamp(a.updatedAt)
    }
  })
}

function getRowAccentClass(resultStatus: string): string {
  switch (resultStatus) {
    case "PASS":
      return "border-l-[3px] border-l-emerald-500 hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20"
    case "RETEST":
      return "border-l-[3px] border-l-rose-500 bg-rose-50/20 dark:bg-rose-950/15 hover:bg-rose-50/40 dark:hover:bg-rose-950/25"
    case "ON_TEST":
      return "border-l-[3px] border-l-blue-500 hover:bg-blue-50/20 dark:hover:bg-blue-950/20"
    default:
      return "border-l-[3px] border-l-amber-400 hover:bg-slate-50/80 dark:hover:bg-slate-800/60"
  }
}

function renderHistoryNoteContent(h: LabTestHistoryRecord) {
  const noteChanged = h.previousNote && h.previousNote !== h.newNote
  if (h.action === "HANDED_OVER" && h.previousNote) {
    return (
      <div className="space-y-1">
        <div className="text-rose-700 bg-rose-50/70 px-1.5 py-0.5 rounded break-words">
          Alasan Retest Sebelumnya: {h.previousNote}
        </div>
        <div className="font-medium text-indigo-900 bg-indigo-50/70 px-1.5 py-0.5 rounded break-words">
          Detail Handover Baru: {h.newNote || "-"}
        </div>
      </div>
    )
  }
  if (noteChanged) {
    return (
      <div className="space-y-1">
        <div className="line-through text-slate-400 break-words">
          Lama: {h.previousNote}
        </div>
        <div className="font-medium text-amber-900 bg-amber-100/70 px-1.5 py-0.5 rounded break-words">
          Baru: {h.newNote || "-"}
        </div>
      </div>
    )
  }
  return (
    <span className="text-slate-700 dark:text-slate-300 break-words leading-relaxed">
      {h.newNote || "-"}
    </span>
  )
}

const STAGE_BADGE_MAP: Record<string, string> = {
  MST: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800",
  EXTREME:
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800",
  FSR: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800",
  OTHER:
    "bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800",
}

const ACTION_CONFIG: Record<string, { label: string; badgeClass: string }> = {
  CREATED: {
    label: "DIBERIKAN KE CE",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  HANDED_OVER: {
    label: "RETEST KE CE",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  SUBMITTED_TO_LAB: {
    label: "DISERAHKAN KE LAB",
    badgeClass: "bg-blue-50 text-blue-700 border-blue-200",
  },
  RESULT_PASS: {
    label: "HASIL: PASS",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  RESULT_RETEST: {
    label: "HASIL: RETEST",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
  RESULT_REVISED: {
    label: "REVISI LAB / HASIL",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-300 font-semibold",
  },
  INFO_UPDATED: {
    label: "EDIT DATA",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
  },
}

function formatWibDateTime(isoString: string | null | undefined): string {
  if (!isoString) return "-"
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return "-"
  return `${d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  })} WIB`
}

function formatWibDateTimeShort(isoString: string | null | undefined): string {
  if (!isoString) return "-"
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return "-"
  return `${d.toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })} WIB`
}

function formatWibDate(isoString: string | null | undefined): string {
  if (!isoString) return "-"
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return "-"
  return d.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

function getTodayWibInputValue(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })
}

function toWibInputDate(isoString: string | null | undefined): string {
  if (!isoString) return getTodayWibInputValue()
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return getTodayWibInputValue()
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })
}

function getRoundLabel(round: number): string {
  if (round <= 1) return "Test #1"
  return `Retest #${round - 1}`
}

function getStatusDisplay(status: string | null | undefined): string {
  switch (status) {
    case "PENDING":
      return "Di CE (Belum ke Lab)"
    case "ON_TEST":
      return "On Test (Di Lab)"
    case "PASS":
      return "PASS"
    case "RETEST":
      return "RETEST"
    default:
      return status || "-"
  }
}

function stripLabDatePrefix(note: string | null | undefined): string {
  if (!note) return ""
  return note
    .replace(/^(?:\[(?:Tgl ke Lab|Tgl Masuk Lab|Tgl Hasil):[^\]]+\]\s*)+/i, "")
    .trim()
}

function getPreviousRoundSummary(item: LabTestRecord): {
  round: number
  retestNote: string
  retestAt: string
} | null {
  if (item.currentRound <= 1) return null
  const prevRetest = item.histories.find(
    (h) =>
      h.round < item.currentRound &&
      (h.action === "RESULT_RETEST" ||
        (h.action === "RESULT_REVISED" && h.newStatus === "RETEST"))
  )
  if (prevRetest) {
    return {
      round: prevRetest.round,
      retestNote: stripLabDatePrefix(prevRetest.newNote),
      retestAt: prevRetest.createdAt,
    }
  }
  const lastHandover = item.histories.find((h) => h.action === "HANDED_OVER")
  if (lastHandover) {
    return {
      round: Math.max(1, lastHandover.round - 1),
      retestNote: stripLabDatePrefix(lastHandover.previousNote),
      retestAt: lastHandover.createdAt,
    }
  }
  return null
}

export function LabTestClient({ initialData }: { initialData: LabTestInitialData }) {
  const [items, setItems] = useState<LabTestRecord[]>(initialData.items)
  const [globalHistories, setGlobalHistories] = useState<LabTestHistoryRecord[]>(
    initialData.globalHistories
  )
  const [modelSuggestions, setModelSuggestions] = useState<string[]>(initialData.modelSuggestions)
  const [recipientSuggestions, setRecipientSuggestions] = useState<string[]>(
    initialData.recipientSuggestions
  )
  const [capabilities, setCapabilities] = useState<LabTestActorCapabilities | null>(
    initialData.capabilities
  )
  const [loading, setLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(
    initialData.success ? null : initialData.message || "Gagal memuat data Lab Test."
  )
  const extraSuggestionsLoadedRef = useRef(false)
  const [isPending, startTransition] = useTransition()

  // Main UI Tabs & Filters
  const [activeTab, setActiveTab] = useState("tracking")
  const [searchQuery, setSearchQuery] = useState("")
  const [stageFilter, setStageFilter] = useState("ALL")
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [sortBy, setSortBy] = useState<LabSortOption>("SUBMITTED_DESC")

  // History Tab Filters
  const [historySearch, setHistorySearch] = useState("")
  const [historyActionFilter, setHistoryActionFilter] = useState("ALL")

  // Bulk Selection for Print Nota & Retest Handover
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [mounted, setMounted] = useState(false)

  // Print Nota Serah Terima Preview Modal State
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState(false)
  const [printDocNumber, setPrintDocNumber] = useState("")
  const [printGiver, setPrintGiver] = useState("")
  const [printRecipient, setPrintRecipient] = useState("")
  const [printGeneralNote, setPrintGeneralNote] = useState("")

  useEffect(() => {
    setMounted(true)
  }, [])

  // Create Dialog State
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [createModel, setCreateModel] = useState("")
  const [createStage, setCreateStage] = useState<LabStage>("MST")
  const [sizeRows, setSizeRows] = useState<{ id: string; size: string; qty: string }[]>([
    { id: "row-1", size: "", qty: "1" },
  ])
  const [createHandoverDate, setCreateHandoverDate] = useState(getTodayWibInputValue)
  const [createRecipient, setCreateRecipient] = useState("")
  const [createNote, setCreateNote] = useState("")

  // Handover Dialog State (Retest to CE)
  const [handoverTargets, setHandoverTargets] = useState<LabTestRecord[]>([])
  const [handoverQtyMap, setHandoverQtyMap] = useState<Record<string, string>>({})
  const [handoverDate, setHandoverDate] = useState(getTodayWibInputValue)
  const [handoverRecipient, setHandoverRecipient] = useState("")
  const [handoverNote, setHandoverNote] = useState("")

  // Update / Revise Result Dialog State (Lab Account)
  const [resultTarget, setResultTarget] = useState<LabTestRecord | null>(null)
  const [resultLabDate, setResultLabDate] = useState(getTodayWibInputValue)
  const [resultDate, setResultDate] = useState(getTodayWibInputValue)
  const [showEditLabDateInResult, setShowEditLabDateInResult] = useState(false)
  const [resultChoice, setResultChoice] = useState<"ON_TEST" | "PASS" | "RETEST">("ON_TEST")
  const [resultNoteInput, setResultNoteInput] = useState("")

  // Item History Timeline Modal
  const [historyTarget, setHistoryTarget] = useState<LabTestRecord | null>(null)

  // Edit Metadata Modal
  const [editTarget, setEditTarget] = useState<LabTestRecord | null>(null)
  const [editModel, setEditModel] = useState("")
  const [editStage, setEditStage] = useState<LabStage>("MST")
  const [editSize, setEditSize] = useState("")
  const [editQty, setEditQty] = useState("1")
  const [editRecipient, setEditRecipient] = useState("")
  const [editHandoverDate, setEditHandoverDate] = useState("")

  // Delete AlertDialog (SUPER_ADMIN only)
  const [deleteTarget, setDeleteTarget] = useState<LabTestRecord | null>(null)

  const ensureModelSuggestionsLoaded = useCallback(async () => {
    if (extraSuggestionsLoadedRef.current) return
    extraSuggestionsLoadedRef.current = true
    try {
      const extraModels = await getLabTestModelSuggestionsAction()
      if (extraModels.length > 0) {
        setModelSuggestions((prev) => Array.from(new Set([...prev, ...extraModels])).sort())
      }
    } catch {
      extraSuggestionsLoadedRef.current = false
    }
  }, [])

  const loadData = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true)
    try {
      const res = await getLabTestDataAction()
      if (!res.success) {
        setErrorMessage(res.message || "Gagal memuat data Lab Test.")
      } else {
        setErrorMessage(null)
        setItems(res.items)
        setGlobalHistories(res.globalHistories)
        setModelSuggestions((prev) =>
          Array.from(new Set([...prev, ...res.modelSuggestions])).sort()
        )
        setRecipientSuggestions(res.recipientSuggestions)
        setCapabilities(res.capabilities)
        setHistoryTarget((prev) => (prev ? res.items.find((i) => i.id === prev.id) || prev : null))
        setSelectedIds((prev) => prev.filter((id) => res.items.some((i) => i.id === id)))
      }
    } catch {
      setErrorMessage("Terjadi kesalahan saat menghubungi server.")
    } finally {
      setLoading(false)
    }
  }, [])

  // KPI metrics
  const kpi = useMemo(() => {
    const total = items.length
    const atCe = items.filter((i) => i.resultStatus === "PENDING").length
    const onTest = items.filter((i) => i.resultStatus === "ON_TEST").length
    const retest = items.filter((i) => i.resultStatus === "RETEST").length
    const pass = items.filter((i) => i.resultStatus === "PASS").length
    return { total, atCe, onTest, retest, pass }
  }, [items])

  // Filtered & Sorted Tracking Items
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const filtered = items.filter((item) => {
      if (stageFilter !== "ALL" && item.stage !== stageFilter) return false
      if (statusFilter === "PENDING" && item.resultStatus !== "PENDING") return false
      if (statusFilter === "ON_TEST" && item.resultStatus !== "ON_TEST") return false
      if (statusFilter === "RETEST" && item.resultStatus !== "RETEST") return false
      if (statusFilter === "PASS" && item.resultStatus !== "PASS") return false

      if (!q) return true
      return (
        item.model.toLowerCase().includes(q) ||
        item.size.toLowerCase().includes(q) ||
        item.stage.toLowerCase().includes(q) ||
        (item.resultNote || "").toLowerCase().includes(q) ||
        (item.handoverNote || "").toLowerCase().includes(q) ||
        (item.submittedByName || "").toLowerCase().includes(q) ||
        (item.recipient || "").toLowerCase().includes(q) ||
        (item.labSubmittedByName || "").toLowerCase().includes(q) ||
        (item.resultByName || "").toLowerCase().includes(q)
      )
    })
    return sortLabTestItems(filtered, sortBy)
  }, [items, searchQuery, stageFilter, statusFilter, sortBy])

  const canManage = Boolean(capabilities?.canManage)
  const canUpdateResult = Boolean(capabilities?.canUpdateResult)
  const isSuperAdmin = Boolean(capabilities?.isSuperAdmin)
  const canPrintNota = isSuperAdmin

  // Selection helpers: SUPER_ADMIN can check any row for Print Nota;
  // Development (canManage) can only check RETEST rows for bulk handover.
  const filteredIds = useMemo(
    () => filteredItems.map((i) => i.id),
    [filteredItems]
  )

  const eligibleRetestIds = useMemo(
    () =>
      filteredItems
        .filter((i) => i.resultStatus === "RETEST")
        .map((i) => i.id),
    [filteredItems]
  )

  const showSelectionCol = canPrintNota || (canManage && eligibleRetestIds.length > 0)
  const selectableFilteredIds = canPrintNota ? filteredIds : eligibleRetestIds

  const selectedItems = useMemo(
    () => items.filter((i) => selectedIds.includes(i.id)),
    [items, selectedIds]
  )

  const selectedRetestItems = useMemo(
    () => selectedItems.filter((i) => i.resultStatus === "RETEST"),
    [selectedItems]
  )

  const allFilteredSelected =
    selectableFilteredIds.length > 0 &&
    selectableFilteredIds.every((id) => selectedIds.includes(id))

  const toggleSelectItem = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) {
        return prev.includes(id) ? prev : [...prev, id]
      }
      return prev.filter((itemId) => itemId !== id)
    })
  }

  const toggleSelectAllFiltered = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) {
        for (const id of selectableFilteredIds) next.add(id)
      } else {
        for (const id of selectableFilteredIds) next.delete(id)
      }
      return Array.from(next)
    })
  }

  const openPrintNotaModal = () => {
    if (!canPrintNota) return
    if (selectedItems.length === 0) {
      toast.info("Pilih minimal 1 data dengan mencentang kotak di sebelah kiri terlebih dahulu.")
      return
    }
    const now = new Date()
    const wibDateCompact = now
      .toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" })
      .replace(/-/g, "")
    const wibTimeCompact = now
      .toLocaleTimeString("en-GB", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
      .replace(":", "")
    setPrintDocNumber(`NST-LAB-${wibDateCompact}-${wibTimeCompact}`)

    const uniqueGivers = Array.from(
      new Set(selectedItems.map((i) => (i.submittedByName || "").trim()).filter(Boolean))
    )
    setPrintGiver(
      uniqueGivers.length > 0 ? uniqueGivers.join(", ") : capabilities?.actorName || ""
    )

    const uniqueRecipients = Array.from(
      new Set(selectedItems.map((i) => (i.recipient || "").trim()).filter(Boolean))
    )
    setPrintRecipient(uniqueRecipients.join(", "))
    setPrintGeneralNote("")
    setIsPrintPreviewOpen(true)
  }

  const handleTriggerPrint = () => {
    if (typeof window !== "undefined") {
      window.print()
    }
  }

  // Filtered Global History
  const filteredHistories = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    return globalHistories.filter((h) => {
      if (historyActionFilter !== "ALL" && h.action !== historyActionFilter) return false
      if (!q) return true
      return (
        (h.model || "").toLowerCase().includes(q) ||
        (h.size || "").toLowerCase().includes(q) ||
        (h.stage || "").toLowerCase().includes(q) ||
        h.actorName.toLowerCase().includes(q) ||
        h.actorUsername.toLowerCase().includes(q) ||
        (h.newNote || "").toLowerCase().includes(q) ||
        (h.previousNote || "").toLowerCase().includes(q)
      )
    })
  }, [globalHistories, historySearch, historyActionFilter])

  // Live Retest detection for Create / Re-Handover Dialog
  type RowMatchStatus =
    | { status: "NEW" }
    | { status: "RETEST_MATCH"; existing: LabTestRecord }
    | { status: "STAGE_RETEST_DIFF_SIZE"; existing: LabTestRecord }
    | { status: "BLOCKED"; existing: LabTestRecord }

  const createMatchAnalysis = useMemo(() => {
    const cleanModel = createModel.trim().toUpperCase()
    const sameModelStageItems = cleanModel
      ? items.filter((i) => i.model === cleanModel && i.stage === createStage)
      : []
    const retestCandidates = sameModelStageItems.filter((i) => i.resultStatus === "RETEST")
    const isSingleSizeStage = createStage === "MST" || createStage === "FSR"
    const activeRows = isSingleSizeStage ? sizeRows.slice(0, 1) : sizeRows
    const rowStatuses: Record<string, RowMatchStatus> = {}

    let retestCount = 0
    let newCount = 0
    let blockedCount = 0

    for (const row of activeRows) {
      const cleanSz = row.size.trim().toUpperCase()
      let matchResult: RowMatchStatus = { status: "NEW" }

      if (cleanModel) {
        if (isSingleSizeStage) {
          const existingSameStage = sameModelStageItems[0]
          if (existingSameStage) {
            if (existingSameStage.resultStatus === "RETEST") {
              if (!cleanSz || existingSameStage.size === cleanSz) {
                matchResult =
                  cleanSz === existingSameStage.size
                    ? { status: "RETEST_MATCH", existing: existingSameStage }
                    : { status: "NEW" }
              } else {
                matchResult = {
                  status: "STAGE_RETEST_DIFF_SIZE",
                  existing: existingSameStage,
                }
              }
            } else {
              matchResult = { status: "BLOCKED", existing: existingSameStage }
            }
          }
        } else if (cleanSz) {
          const exactMatch = sameModelStageItems.find((i) => i.size === cleanSz)
          if (exactMatch) {
            if (exactMatch.resultStatus === "RETEST") {
              matchResult = { status: "RETEST_MATCH", existing: exactMatch }
            } else {
              matchResult = { status: "BLOCKED", existing: exactMatch }
            }
          }
        }
      }

      rowStatuses[row.id] = matchResult
      if (matchResult.status === "RETEST_MATCH") {
        retestCount++
      } else if (
        matchResult.status === "BLOCKED" ||
        matchResult.status === "STAGE_RETEST_DIFF_SIZE"
      ) {
        blockedCount++
      } else {
        newCount++
      }
    }

    return {
      retestCandidates,
      rowStatuses,
      retestCount,
      newCount,
      blockedCount,
    }
  }, [createModel, createStage, sizeRows, items])

  const applyRetestCandidate = (cand: LabTestRecord) => {
    const isSingleSizeStage = createStage === "MST" || createStage === "FSR"
    if (isSingleSizeStage) {
      setSizeRows((prev) => [
        {
          id: prev[0]?.id || "row-1",
          size: cand.size,
          qty: String(cand.qty || 1),
        },
      ])
    } else {
      setSizeRows((prev) => {
        const existingIdx = prev.findIndex(
          (r) => r.size.trim().toUpperCase() === cand.size
        )
        if (existingIdx !== -1) return prev
        if (prev.length === 1 && !prev[0].size.trim()) {
          return [{ id: prev[0].id, size: cand.size, qty: String(cand.qty || 1) }]
        }
        return [
          ...prev,
          {
            id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            size: cand.size,
            qty: String(cand.qty || 1),
          },
        ]
      })
    }
    if (!createRecipient.trim() && cand.recipient) {
      setCreateRecipient(cand.recipient)
    }
  }

  // Helpers for Size & Jumlah rows
  const addSizeRow = () => {
    setSizeRows((prev) => [
      ...prev,
      { id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, size: "", qty: "1" },
    ])
  }

  const updateSizeRow = (id: string, field: "size" | "qty", value: string) => {
    setSizeRows((prev) =>
      prev.map((row) =>
        row.id === id
          ? { ...row, [field]: field === "size" ? value.toUpperCase() : value }
          : row
      )
    )
  }

  const removeSizeRow = (id: string) => {
    setSizeRows((prev) => (prev.length > 1 ? prev.filter((row) => row.id !== id) : prev))
  }

  const resetCreateModal = () => {
    setCreateModel("")
    setCreateStage("MST")
    setSizeRows([{ id: "row-1", size: "", qty: "1" }])
    setCreateHandoverDate(getTodayWibInputValue())
    setCreateRecipient("")
    setCreateNote("")
  }

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    const activeRows =
      createStage === "MST" || createStage === "FSR" ? sizeRows.slice(0, 1) : sizeRows

    const entries: { size: string; qty: number }[] = []
    const seenSizes = new Set<string>()

    for (const row of activeRows) {
      const cleanSz = row.size.trim().toUpperCase()
      const parsedQty = Math.floor(Number(row.qty))

      if (!cleanSz) {
        toast.error("Semua kolom Size wajib diisi.")
        return
      }
      if (!Number.isInteger(parsedQty) || parsedQty < 1) {
        toast.error(`Jumlah untuk size ${cleanSz} minimal 1.`)
        return
      }
      if (seenSizes.has(cleanSz)) {
        toast.error(`Size ${cleanSz} tidak boleh duplikat dalam satu penginputan.`)
        return
      }
      seenSizes.add(cleanSz)
      entries.push({ size: cleanSz, qty: parsedQty })
    }

    startTransition(async () => {
      const res = await createLabTestAction({
        model: createModel,
        stage: createStage,
        entries,
        handoverDate: createHandoverDate,
        recipient: createRecipient,
        handoverNote: createNote,
      })
      if (res.success) {
        toast.success("Berhasil", { description: res.message })
        setIsCreateOpen(false)
        resetCreateModal()
        await loadData()
      } else {
        toast.error("Gagal Menambah Data", { description: res.message })
      }
    })
  }

  const openHandoverModal = (targets: LabTestRecord[]) => {
    setHandoverTargets(targets)
    const qtyMap: Record<string, string> = {}
    for (const t of targets) {
      qtyMap[t.id] = String(t.qty || 1)
    }
    setHandoverQtyMap(qtyMap)
    setHandoverDate(getTodayWibInputValue())
    const uniqueRecipients = Array.from(
      new Set(targets.map((t) => (t.recipient || "").trim()).filter(Boolean))
    )
    setHandoverRecipient(uniqueRecipients.length === 1 ? uniqueRecipients[0] : "")
    setHandoverNote("")
  }

  const handleConfirmHandover = (e: React.FormEvent) => {
    e.preventDefault()
    if (handoverTargets.length === 0) return

    const payloadItems: { labTestId: string; qty: number }[] = []
    for (const target of handoverTargets) {
      const parsedQty = Math.floor(Number(handoverQtyMap[target.id] ?? target.qty))
      if (!Number.isInteger(parsedQty) || parsedQty < 1) {
        toast.error(`Jumlah (Qty) untuk ${target.model} Size ${target.size} minimal 1.`)
        return
      }
      payloadItems.push({ labTestId: target.id, qty: parsedQty })
    }

    startTransition(async () => {
      const res = await handoverToLabAction({
        items: payloadItems,
        handoverDate,
        recipient: handoverRecipient,
        handoverNote,
      })
      if (res.success) {
        toast.success("Berhasil Diserahkan", { description: res.message })
        setHandoverTargets([])
        setHandoverQtyMap({})
        setHandoverNote("")
        setSelectedIds([])
        await loadData()
      } else {
        toast.error("Gagal Menyerahkan", { description: res.message })
      }
    })
  }

  const openResultModal = (item: LabTestRecord) => {
    if (item.resultStatus === "RETEST" && !capabilities?.isSuperAdmin) {
      toast.info("Menunggu Part dari Development", {
        description:
          "Item berstatus RETEST tidak dapat diedit sampai Development menyerahkan part pengganti.",
      })
      return
    }
    setResultTarget(item)
    setResultLabDate(
      item.labSubmittedAt ? toWibInputDate(item.labSubmittedAt) : getTodayWibInputValue()
    )
    setResultDate(
      item.resultAt ? toWibInputDate(item.resultAt) : getTodayWibInputValue()
    )
    setShowEditLabDateInResult(false)
    if (item.resultStatus === "PASS" || item.resultStatus === "ON_TEST") {
      setResultChoice("PASS")
    } else if (item.resultStatus === "RETEST") {
      setResultChoice("RETEST")
    } else {
      setResultChoice("ON_TEST")
    }
    setResultNoteInput(item.resultNote || "")
  }

  const handleConfirmResult = (e: React.FormEvent) => {
    e.preventDefault()
    if (!resultTarget) return

    startTransition(async () => {
      const res = await updateLabTestResultAction({
        labTestId: resultTarget.id,
        result: resultChoice,
        labSubmittedDate: resultLabDate,
        resultDate: resultChoice === "ON_TEST" ? undefined : resultDate,
        note: resultNoteInput,
      })
      if (res.success) {
        toast.success("Data Lab Disimpan", { description: res.message })
        setResultTarget(null)
        setResultNoteInput("")
        await loadData()
      } else {
        toast.error("Gagal Menyimpan Data Lab", { description: res.message })
      }
    })
  }

  const openEditModal = (item: LabTestRecord) => {
    void ensureModelSuggestionsLoaded()
    setEditTarget(item)
    setEditModel(item.model)
    setEditStage((item.stage as LabStage) || "MST")
    setEditSize(item.size)
    setEditQty(String(item.qty || 1))
    setEditRecipient(item.recipient || "")
    setEditHandoverDate(toWibInputDate(item.submittedAt || item.createdAt))
  }

  const handleConfirmEdit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTarget) return

    const parsedQty = Math.floor(Number(editQty))
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      toast.error("Jumlah (Qty) minimal 1.")
      return
    }

    startTransition(async () => {
      const res = await updateLabTestMetadataAction({
        labTestId: editTarget.id,
        model: editModel,
        stage: editStage,
        size: editSize,
        qty: parsedQty,
        recipient: editRecipient,
        handoverDate: editHandoverDate,
      })
      if (res.success) {
        toast.success("Data Diperbarui", { description: res.message })
        setEditTarget(null)
        await loadData()
      } else {
        toast.error("Gagal Memperbarui", { description: res.message })
      }
    })
  }

  const handleConfirmDelete = () => {
    if (!deleteTarget) return
    startTransition(async () => {
      const res = await deleteLabTestAction(deleteTarget.id)
      if (res.success) {
        toast.success("Terhapus", { description: res.message })
        setDeleteTarget(null)
        await loadData()
      } else {
        toast.error("Gagal Menghapus", { description: res.message })
      }
    })
  }

  const handleExportExcel = async () => {
    if (items.length === 0) {
      toast.error("Belum ada data untuk diekspor.")
      return
    }

    const XLSX = await import("xlsx")

    const trackingRows = sortLabTestItems(items, sortBy).map((item) => {
      const prev = getPreviousRoundSummary(item)
      return {
        Model: item.model,
        Stage: item.stage,
        Size: item.size,
        Qty: item.qty,
        Ronde: getRoundLabel(item.currentRound),
        "Total Handover": item.currentRound,
        "Catatan Retest Sebelumnya": prev?.retestNote || "-",
        "Status Alur":
          item.resultStatus === "PASS"
            ? "PASS"
            : item.resultStatus === "RETEST"
              ? "RETEST"
              : item.resultStatus === "ON_TEST"
                ? "Sedang Dites di Lab"
                : "Sudah Diberikan ke CE",
        "Diserahkan Dev Oleh": item.submittedByName || "-",
        "Penerima (CE)": item.recipient || "-",
        "Tgl Diberikan ke CE (WIB)": formatWibDate(item.submittedAt || item.createdAt),
        "Catatan ke CE": item.handoverNote || "-",
        "Tgl Masuk Lab (WIB)": formatWibDate(item.labSubmittedAt),
        "Dicatat Masuk Lab Oleh": item.labSubmittedByName || "-",
        "Hasil Lab": getStatusDisplay(item.resultStatus),
        "Tgl Keluar Hasil (WIB)": formatWibDate(item.resultAt),
        "Diperiksa Oleh (Lab)": item.resultByName || "-",
        "Catatan Hasil Lab (Note)": item.resultNote || "-",
        "Pernah Direvisi": item.hasRevisedResult ? "Ya" : "Tidak",
      }
    })

    const historyRows = globalHistories.map((h) => ({
      "Waktu Server (WIB)": formatWibDateTime(h.createdAt),
      Model: h.model || "-",
      Stage: h.stage || "-",
      Size: h.size || "-",
      Ronde: getRoundLabel(h.round),
      Aksi: ACTION_CONFIG[h.action]?.label || h.action,
      "Status Sebelum": getStatusDisplay(h.previousStatus),
      "Status Sesudah": getStatusDisplay(h.newStatus),
      "Note Sebelum": h.previousNote || "-",
      "Note Sesudah": h.newNote || "-",
      PIC: h.actorName,
      Username: h.actorUsername,
      Role: h.actorRole,
    }))

    const wb = XLSX.utils.book_new()
    const wsTracking = XLSX.utils.json_to_sheet(trackingRows)
    const wsHistory = XLSX.utils.json_to_sheet(historyRows)
    XLSX.utils.book_append_sheet(wb, wsTracking, "Tracking Lab Test")
    XLSX.utils.book_append_sheet(wb, wsHistory, "Audit History Log")
    const dateStamp = new Date().toISOString().split("T")[0]
    XLSX.writeFile(wb, `Lab_Test_Tracking_${dateStamp}.xlsx`)
    toast.success("File Excel berhasil diunduh.")
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[55vh] gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Memuat data tracking Lab Test...</p>
      </div>
    )
  }

  if (errorMessage) {
    return (
      <div className="p-6 max-w-xl mx-auto mt-10">
        <Card className="border-red-200 bg-red-50/50">
          <CardContent className="pt-6 text-center space-y-3">
            <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
            <h2 className="text-lg font-semibold text-red-900">Akses / Muat Data Gagal</h2>
            <p className="text-sm text-red-700">{errorMessage}</p>
            <Button variant="outline" onClick={() => loadData(true)}>
              Coba Lagi
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const totalFilteredQty = filteredItems.reduce((sum, i) => sum + (i.qty || 1), 0)

  return (
    <div className="flex flex-col space-y-6 p-4 md:p-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2.5">
              <FlaskConical className="w-7 h-7 md:w-8 md:h-8 text-indigo-600" />
              Lab Test Tracking
            </h1>
            {isSuperAdmin ? (
              <Badge className="bg-indigo-600 text-white">Super Admin</Badge>
            ) : canUpdateResult && !canManage ? (
              <Badge className="bg-emerald-600 text-white gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                Mode Akun Lab (Tgl Masuk Lab &amp; Pass / Retest)
              </Badge>
            ) : canManage && !canUpdateResult ? (
              <Badge className="bg-blue-600 text-white">
                Mode Development (Serah ke CE)
              </Badge>
            ) : canManage && canUpdateResult ? (
              <Badge className="bg-slate-700 text-white">Akses Penuh</Badge>
            ) : (
              <Badge variant="outline">Read-Only (Lihat Saja)</Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Pelacakan alur sampel: Development serahkan ke CE → CE teruskan ke Lab → Lab input tanggal masuk Lab &amp; hasil tes (MST &amp; FSR: 1 size; EXTREME &amp; OTHER: multi-size).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            className="gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            Export Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => loadData(false)}
            disabled={isPending}
            className="gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 ${isPending ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {canManage && (
            <Button
              size="sm"
              onClick={() => {
                resetCreateModal()
                void ensureModelSuggestionsLoaded()
                setIsCreateOpen(true)
              }}
              className="gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              <Plus className="w-4 h-4" />
              Tambah Lab Test
            </Button>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Card
          onClick={() => {
            setActiveTab("tracking")
            setStatusFilter("ALL")
          }}
          className={`cursor-pointer transition-all hover:shadow-md ${
            statusFilter === "ALL" ? "ring-2 ring-slate-400" : ""
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Total Tracking</p>
            <p className="text-2xl font-bold mt-1">{kpi.total}</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setActiveTab("tracking")
            setStatusFilter("PENDING")
          }}
          className={`cursor-pointer transition-all hover:shadow-md border-amber-200 bg-amber-50/40 ${
            statusFilter === "PENDING" ? "ring-2 ring-amber-500" : ""
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-amber-700">Di CE (Belum ke Lab)</p>
            <p className="text-2xl font-bold text-amber-800 mt-1">{kpi.atCe}</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setActiveTab("tracking")
            setStatusFilter("ON_TEST")
          }}
          className={`cursor-pointer transition-all hover:shadow-md border-blue-200 bg-blue-50/40 ${
            statusFilter === "ON_TEST" ? "ring-2 ring-blue-500" : ""
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-blue-700">On Test (Di Lab)</p>
            <p className="text-2xl font-bold text-blue-800 mt-1">{kpi.onTest}</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setActiveTab("tracking")
            setStatusFilter("RETEST")
          }}
          className={`cursor-pointer transition-all hover:shadow-md border-rose-200 bg-rose-50/40 ${
            statusFilter === "RETEST" ? "ring-2 ring-rose-500" : ""
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-rose-700">Perlu Retest</p>
            <p className="text-2xl font-bold text-rose-800 mt-1">{kpi.retest}</p>
          </CardContent>
        </Card>

        <Card
          onClick={() => {
            setActiveTab("tracking")
            setStatusFilter("PASS")
          }}
          className={`cursor-pointer transition-all hover:shadow-md border-emerald-200 bg-emerald-50/40 col-span-2 md:col-span-1 ${
            statusFilter === "PASS" ? "ring-2 ring-emerald-500" : ""
          }`}
        >
          <CardContent className="p-4">
            <p className="text-xs font-medium text-emerald-700">Hasil PASS</p>
            <p className="text-2xl font-bold text-emerald-800 mt-1">{kpi.pass}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs: Tracking vs Global Immutable Audit History */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2 h-auto p-1">
          <TabsTrigger value="tracking" className="text-xs sm:text-sm py-2 px-2 gap-1.5">
            <FlaskConical className="w-4 h-4 shrink-0" />
            <span className="truncate">Tracking Lab Test ({items.length})</span>
          </TabsTrigger>
          <TabsTrigger value="history" className="text-xs sm:text-sm py-2 px-2 gap-1.5">
            <History className="w-4 h-4 shrink-0" />
            <span className="truncate">Audit History Global ({globalHistories.length})</span>
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: TRACKING TABLE */}
        <TabsContent value="tracking" className="space-y-4 mt-0">
          {/* Toolbar Filters */}
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between bg-white dark:bg-gray-800 p-3.5 rounded-lg border shadow-2xs">
            <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <Input
                  placeholder="Cari model, size, catatan, atau nama..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>

              <Select
                value={stageFilter}
                onValueChange={(val) => {
                  if (val) setStageFilter(val)
                }}
              >
                <SelectTrigger className="h-9 w-full sm:w-[165px]">
                  <SelectValue placeholder="Stage">
                    {STAGE_FILTER_LABELS[stageFilter] || stageFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Stage</SelectItem>
                  <SelectItem value="MST">MST (1 Size)</SelectItem>
                  <SelectItem value="EXTREME">EXTREME (Multi)</SelectItem>
                  <SelectItem value="FSR">FSR (1 Size)</SelectItem>
                  <SelectItem value="OTHER">OTHER (Special Case)</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  if (val) setStatusFilter(val)
                }}
              >
                <SelectTrigger className="h-9 w-full sm:w-[195px]">
                  <SelectValue placeholder="Filter Status">
                    {STATUS_FILTER_LABELS[statusFilter] || statusFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Semua Status</SelectItem>
                  <SelectItem value="PENDING">Di CE (Belum ke Lab)</SelectItem>
                  <SelectItem value="ON_TEST">On Test (Di Lab)</SelectItem>
                  <SelectItem value="RETEST">Perlu Retest</SelectItem>
                  <SelectItem value="PASS">PASS</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={sortBy}
                onValueChange={(val) => {
                  if (val && val in SORT_BY_LABELS) {
                    setSortBy(val as LabSortOption)
                  }
                }}
              >
                <SelectTrigger className="h-9 w-full sm:w-[205px]">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-1" />
                  <SelectValue placeholder="Urutkan">
                    {SORT_BY_LABELS[sortBy]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SUBMITTED_DESC">Tgl Serah Terbaru</SelectItem>
                  <SelectItem value="SUBMITTED_ASC">Tgl Serah Terlama</SelectItem>
                  <SelectItem value="LAB_DATE_DESC">Tgl Masuk Lab Terbaru</SelectItem>
                  <SelectItem value="RESULT_DATE_DESC">Tgl Hasil Terbaru</SelectItem>
                  <SelectItem value="MODEL_ASC">Model (A–Z)</SelectItem>
                  <SelectItem value="UPDATED_DESC">Terakhir Diupdate</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(canPrintNota || (canManage && selectedRetestItems.length > 0)) && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {((canPrintNota && selectedItems.length > 0) ||
                  (canManage && selectedRetestItems.length > 0)) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds([])}
                    className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
                    title="Batalkan semua centang"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reset Pilihan
                  </Button>
                )}
                {canPrintNota && (
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedItems.length > 0 ? "default" : "outline"}
                    onClick={openPrintNotaModal}
                    className={`h-9 gap-1.5 shrink-0 ${
                      selectedItems.length > 0
                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                        : ""
                    }`}
                  >
                    <Printer className="w-4 h-4" />
                    {selectedItems.length > 0
                      ? `Print Nota (${selectedItems.length})`
                      : "Print Nota"}
                  </Button>
                )}
                {canManage && selectedRetestItems.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openHandoverModal(selectedRetestItems)}
                    className="h-9 gap-1.5 bg-blue-600 hover:bg-blue-700 text-white shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    Serahkan Retest ke CE ({selectedRetestItems.length})
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Tracking Table (Mobile Card View + Desktop Table) */}
          <div className="rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-gray-800 shadow-xs overflow-hidden">
            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {showSelectionCol && selectableFilteredIds.length > 0 && (
                <div className="px-3.5 py-2.5 bg-slate-50/90 dark:bg-gray-900/60 flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={(checked) => toggleSelectAllFiltered(Boolean(checked))}
                      aria-label="Pilih semua data yang tampil"
                    />
                    <span>Pilih semua ({selectableFilteredIds.length})</span>
                  </label>
                  {selectedItems.length > 0 && (
                    <span className="font-semibold text-indigo-700 dark:text-indigo-300">
                      {selectedItems.length} dipilih
                    </span>
                  )}
                </div>
              )}
              {filteredItems.length === 0 ? (
                <div className="p-8 text-center flex flex-col items-center justify-center gap-2 text-muted-foreground">
                  <FlaskConical className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                    Belum ada data Lab Test yang cocok dengan filter.
                  </p>
                  <p className="text-xs text-slate-400">
                    Ubah filter pencarian atau tambahkan data penyerahan baru.
                  </p>
                </div>
              ) : (
                filteredItems.map((item) => {
                  const isEligibleForHandover = item.resultStatus === "RETEST"
                  const canEditResultForItem =
                    canUpdateResult && (item.resultStatus !== "RETEST" || isSuperAdmin)
                  const isChecked = selectedIds.includes(item.id)
                  const prevSummary = getPreviousRoundSummary(item)
                  const rowAccentClass = getRowAccentClass(item.resultStatus)

                  return (
                    <div
                      key={`m-${item.id}`}
                      className={`p-3.5 space-y-3 ${rowAccentClass} ${
                        isChecked ? "bg-indigo-50/40 dark:bg-indigo-950/25" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {(canPrintNota || (canManage && isEligibleForHandover)) && (
                            <Checkbox
                              checked={isChecked}
                              onCheckedChange={(checked) =>
                                toggleSelectItem(item.id, Boolean(checked))
                              }
                              aria-label={`Pilih ${item.model} ${item.size}`}
                              className="mt-1 shrink-0"
                            />
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase break-words">
                                {item.model}
                              </span>
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-semibold px-1.5 py-0 h-5 ${STAGE_BADGE_MAP[item.stage] || ""}`}
                              >
                                {item.stage}
                              </Badge>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                              <span>
                                Size{" "}
                                <span className="bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 px-1.5 py-0.5 rounded font-mono font-bold">
                                  {item.size}
                                </span>
                              </span>
                              <span className="text-slate-300">&bull;</span>
                              <span>
                                Qty <strong className="font-mono text-slate-900 dark:text-slate-100">{item.qty}</strong>
                              </span>
                              <span className="text-slate-300">&bull;</span>
                              <span className="font-mono text-[11px]">{getRoundLabel(item.currentRound)}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {item.resultStatus === "PASS" ? (
                            <Badge className="bg-emerald-600 text-white rounded-full px-2.5 py-0.5 text-[11px] font-semibold gap-1">
                              <CheckCircle2 className="w-3 h-3" />
                              PASS
                            </Badge>
                          ) : item.resultStatus === "RETEST" ? (
                            <Badge className="bg-rose-600 text-white rounded-full px-2.5 py-0.5 text-[11px] font-semibold gap-1">
                              <RotateCcw className="w-3 h-3" />
                              RETEST
                            </Badge>
                          ) : item.resultStatus === "ON_TEST" ? (
                            <Badge
                              variant="outline"
                              className="bg-blue-50 text-blue-700 border-blue-200 rounded-full px-2.5 py-0.5 text-[11px] font-semibold gap-1"
                            >
                              <FlaskConical className="w-3 h-3" />
                              On Test
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-amber-50 text-amber-800 border-amber-200 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                            >
                              Menunggu ke Lab
                            </Badge>
                          )}
                          {item.hasRevisedResult && (
                            <button
                              type="button"
                              onClick={() => setHistoryTarget(item)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-medium"
                            >
                              <AlertTriangle className="w-2.5 h-2.5" />
                              Direvisi
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 bg-slate-50/90 dark:bg-gray-900/50 rounded-lg p-2.5 text-xs">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Serah ke CE
                          </div>
                          <div className="font-semibold text-slate-800 dark:text-slate-100">
                            {formatWibDate(item.submittedAt || item.createdAt)}
                          </div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words">
                            Penerima: <strong className="text-slate-800 dark:text-slate-100">{item.recipient || "-"}</strong>
                          </div>
                          <div className="text-[10px] text-slate-400 break-words">
                            Oleh {item.submittedByName || "-"}
                          </div>
                        </div>

                        <div className="space-y-0.5 min-w-0">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Masuk Lab &amp; Hasil
                          </div>
                          <div className="font-semibold text-blue-700 dark:text-blue-400">
                            {item.labSubmittedAt ? formatWibDate(item.labSubmittedAt) : "Belum Masuk Lab"}
                          </div>
                          {item.resultAt && (
                            <div className="text-[11px] text-slate-700 dark:text-slate-200">
                              Hasil: <strong>{formatWibDate(item.resultAt)}</strong>
                            </div>
                          )}
                          {(item.resultByName || item.labSubmittedByName) && (
                            <div className="text-[10px] text-slate-400 break-words">
                              Lab: {item.resultByName || item.labSubmittedByName}
                            </div>
                          )}
                        </div>
                      </div>

                      {(item.handoverNote || item.resultNote || (prevSummary && (item.resultStatus === "PENDING" || item.resultStatus === "ON_TEST"))) && (
                        <div className="space-y-1.5 text-xs">
                          {item.handoverNote && (
                            <p className="border-l-2 border-slate-300 pl-2 text-slate-600 dark:text-slate-300 italic break-words">
                              Dev: &ldquo;{item.handoverNote}&rdquo;
                            </p>
                          )}
                          {item.resultNote && (
                            <p
                              className={`border-l-2 pl-2 break-words ${
                                item.resultStatus === "RETEST"
                                  ? "border-rose-400 text-rose-800 font-medium"
                                  : item.resultStatus === "PASS"
                                    ? "border-emerald-300 text-slate-700 dark:text-slate-200"
                                    : "border-slate-300 text-slate-700 dark:text-slate-200"
                              }`}
                            >
                              Lab: {item.resultNote}
                            </p>
                          )}
                          {prevSummary &&
                            (item.resultStatus === "PENDING" || item.resultStatus === "ON_TEST") && (
                              <div className="border-l-2 border-rose-300 pl-2 text-[11px] text-rose-700 break-words">
                                <strong>Retest dari {getRoundLabel(prevSummary.round)}:</strong>{" "}
                                {prevSummary.retestNote ? `"${prevSummary.retestNote}"` : "Lihat History"}
                              </div>
                            )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {canManage && isEligibleForHandover && (
                          <Button
                            size="sm"
                            onClick={() => openHandoverModal([item])}
                            className="h-8 gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                          >
                            <Send className="w-3.5 h-3.5" />
                            Handover Retest
                          </Button>
                        )}
                        {canEditResultForItem && (
                          <Button
                            size="sm"
                            variant={
                              item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                                ? "outline"
                                : "default"
                            }
                            onClick={() => openResultModal(item)}
                            className={`h-8 gap-1.5 text-xs ${
                              item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                : item.resultStatus === "ON_TEST"
                                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                  : "bg-blue-600 hover:bg-blue-700 text-white"
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                              ? "Revisi Hasil"
                              : item.resultStatus === "ON_TEST"
                                ? "Input Hasil"
                                : "Tgl ke Lab"}
                          </Button>
                        )}
                        {canUpdateResult && !canEditResultForItem && (
                          <span className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-xs font-medium">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            Menunggu Part Dev
                          </span>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setHistoryTarget(item)}
                          className="h-8 gap-1 text-xs"
                        >
                          <History className="w-3.5 h-3.5" />
                          History ({item.histories.length})
                        </Button>
                        {canManage && (
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => openEditModal(item)}
                            className="h-8 w-8 text-slate-500"
                            title="Edit Model / Stage / Size"
                          >
                            <Pencil className="w-4 h-4" />
                          </Button>
                        )}
                        {isSuperAdmin && (
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setDeleteTarget(item)}
                            className="h-8 w-8 text-red-500"
                            title="Hapus Item (Super Admin)"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/90 dark:bg-gray-900/70 border-b border-slate-200 dark:border-slate-700">
                  <TableRow className="hover:bg-transparent">
                    {showSelectionCol && (
                      <TableHead className="w-[44px] text-center py-3 px-3">
                        <Checkbox
                          checked={allFilteredSelected}
                          disabled={selectableFilteredIds.length === 0}
                          onCheckedChange={(checked) =>
                            toggleSelectAllFiltered(Boolean(checked))
                          }
                          aria-label="Pilih semua data yang tampil"
                        />
                      </TableHead>
                    )}
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Model &amp; Sampel
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Serah ke CE (Dev)
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Masuk Lab
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Status &amp; Hasil Lab
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4 text-right">
                      Aksi
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredItems.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={showSelectionCol ? 6 : 5}
                        className="h-40 text-center whitespace-normal"
                      >
                        <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                          <FlaskConical className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                            Belum ada data Lab Test yang cocok dengan filter.
                          </p>
                          <p className="text-xs text-slate-400">
                            Ubah filter pencarian atau tambahkan data penyerahan baru.
                          </p>
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredItems.map((item) => {
                      const isEligibleForHandover = item.resultStatus === "RETEST"
                      const canEditResultForItem =
                        canUpdateResult && (item.resultStatus !== "RETEST" || isSuperAdmin)
                      const isChecked = selectedIds.includes(item.id)
                      const prevSummary = getPreviousRoundSummary(item)
                      const rowAccentClass = getRowAccentClass(item.resultStatus)

                      return (
                        <TableRow
                          key={item.id}
                          className={`transition-colors ${rowAccentClass} ${
                            isChecked ? "bg-indigo-50/40 dark:bg-indigo-950/25" : ""
                          }`}
                        >
                          {showSelectionCol && (
                            <TableCell className="align-top text-center py-3.5 px-3">
                              {canPrintNota || isEligibleForHandover ? (
                                <Checkbox
                                  checked={isChecked}
                                  onCheckedChange={(checked) =>
                                    toggleSelectItem(item.id, Boolean(checked))
                                  }
                                  aria-label={`Pilih ${item.model} ${item.size}`}
                                />
                              ) : (
                                <span className="text-slate-300 dark:text-slate-600">-</span>
                              )}
                            </TableCell>
                          )}

                          {/* COL 1: MODEL & SAMPEL */}
                          <TableCell className="align-top py-3.5 px-4 min-w-[215px] whitespace-normal break-words">
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight uppercase">
                                  {item.model}
                                </span>
                                <Badge
                                  variant="outline"
                                  className={`text-[10px] font-semibold px-1.5 py-0 h-5 ${STAGE_BADGE_MAP[item.stage] || ""}`}
                                >
                                  {item.stage}
                                </Badge>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                                <span>
                                  Size{" "}
                                  <span className="inline-block bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 px-1.5 py-0.5 rounded font-mono text-xs font-bold">
                                    {item.size}
                                  </span>
                                </span>
                                <span className="text-slate-300 dark:text-slate-600">&bull;</span>
                                <span>
                                  Qty{" "}
                                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                                    {item.qty}
                                  </strong>
                                </span>
                                <span className="text-slate-300 dark:text-slate-600">&bull;</span>
                                {item.currentRound > 1 ? (
                                  <span className="inline-flex items-center gap-1.5">
                                    <Badge
                                      variant="outline"
                                      className="font-mono text-[10px] px-1.5 py-0 h-5 bg-indigo-50 text-indigo-700 border-indigo-200 font-semibold"
                                    >
                                      {getRoundLabel(item.currentRound)}
                                    </Badge>
                                    <button
                                      type="button"
                                      onClick={() => setHistoryTarget(item)}
                                      className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                                    >
                                      {item.currentRound}x serah
                                    </button>
                                  </span>
                                ) : (
                                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    {getRoundLabel(item.currentRound)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          {/* COL 2: SERAH KE CE (DEV) */}
                          <TableCell className="align-top py-3.5 px-4 min-w-[215px] max-w-[260px] whitespace-normal break-words">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>{formatWibDate(item.submittedAt || item.createdAt)}</span>
                              </div>

                              <div className="flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                                <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span>
                                  Penerima:{" "}
                                  <strong className="font-semibold text-slate-900 dark:text-slate-100">
                                    {item.recipient || "-"}
                                  </strong>
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-5">
                                Oleh {item.submittedByName || "-"}
                              </div>

                              {item.handoverNote && (
                                <p className="border-l-2 border-slate-300 dark:border-slate-600 pl-2 text-xs text-slate-600 dark:text-slate-300 italic mt-1.5 leading-snug break-words">
                                  &ldquo;{item.handoverNote}&rdquo;
                                </p>
                              )}

                              {item.resultStatus === "RETEST" && (
                                <div className="pt-1">
                                  <Badge
                                    variant="outline"
                                    className="bg-orange-50 text-orange-700 border-orange-200 text-[11px] gap-1"
                                  >
                                    <Clock className="w-3 h-3" />
                                    Menunggu Retest ke CE
                                  </Badge>
                                </div>
                              )}
                            </div>
                          </TableCell>

                          {/* COL 3: MASUK LAB */}
                          <TableCell className="align-top py-3.5 px-4 min-w-[165px] whitespace-normal break-words">
                            {item.labSubmittedAt ? (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                                  <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                  <span>{formatWibDate(item.labSubmittedAt)}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 pl-5">
                                  Dicatat: {item.labSubmittedByName || "-"}
                                </div>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded-full whitespace-nowrap">
                                <Clock className="w-3 h-3" />
                                Belum Masuk Lab
                              </span>
                            )}
                          </TableCell>

                          {/* COL 4: STATUS & HASIL LAB */}
                          <TableCell className="align-top py-3.5 px-4 min-w-[250px] max-w-[320px] whitespace-normal break-words">
                            {item.resultStatus === "PASS" ? (
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge className="bg-emerald-600 text-white rounded-full px-2.5 py-0.5 text-xs font-semibold gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    PASS
                                  </Badge>
                                  {item.hasRevisedResult && (
                                    <button
                                      type="button"
                                      onClick={() => setHistoryTarget(item)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-medium hover:bg-amber-100"
                                      title="Lihat riwayat revisi"
                                    >
                                      <AlertTriangle className="w-3 h-3" />
                                      Direvisi
                                    </button>
                                  )}
                                </div>
                                {item.resultNote && (
                                  <p className="border-l-2 border-emerald-300 dark:border-emerald-700 pl-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {item.resultNote}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>
                                    Tgl Hasil:{" "}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {formatWibDate(item.resultAt)}
                                    </strong>
                                  </span>
                                  <span>&bull;</span>
                                  <span>Oleh {item.resultByName || "-"}</span>
                                </div>
                              </div>
                            ) : item.resultStatus === "RETEST" ? (
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge className="bg-rose-600 text-white rounded-full px-2.5 py-0.5 text-xs font-semibold gap-1">
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    RETEST
                                  </Badge>
                                  {item.hasRevisedResult && (
                                    <button
                                      type="button"
                                      onClick={() => setHistoryTarget(item)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-medium hover:bg-amber-100"
                                      title="Lihat riwayat revisi"
                                    >
                                      <AlertTriangle className="w-3 h-3" />
                                      Direvisi
                                    </button>
                                  )}
                                </div>
                                {item.resultNote && (
                                  <p className="border-l-2 border-rose-400 pl-2 text-xs text-rose-800 dark:text-rose-200 leading-relaxed font-medium">
                                    {item.resultNote}
                                  </p>
                                )}
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>
                                    Tgl Hasil:{" "}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {formatWibDate(item.resultAt)}
                                    </strong>
                                  </span>
                                  <span>&bull;</span>
                                  <span>Oleh {item.resultByName || "-"}</span>
                                </div>
                              </div>
                            ) : item.resultStatus === "ON_TEST" ? (
                              <div className="space-y-1.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className="bg-blue-50 text-blue-700 border-blue-200 rounded-full px-2.5 py-0.5 text-xs font-semibold gap-1"
                                  >
                                    <FlaskConical className="w-3.5 h-3.5" />
                                    On Test
                                  </Badge>
                                  {item.hasRevisedResult && (
                                    <button
                                      type="button"
                                      onClick={() => setHistoryTarget(item)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-300 text-[10px] font-medium hover:bg-amber-100"
                                      title="Lihat riwayat revisi"
                                    >
                                      <AlertTriangle className="w-3 h-3" />
                                      Direvisi
                                    </button>
                                  )}
                                </div>
                                {item.resultNote && (
                                  <p className="border-l-2 border-slate-300 pl-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {item.resultNote}
                                  </p>
                                )}
                                {prevSummary && (
                                  <div className="border-l-2 border-rose-300 pl-2 text-[11px] text-rose-700 dark:text-rose-300 leading-snug">
                                    <span className="font-semibold">
                                      Retest dari {getRoundLabel(prevSummary.round)}:
                                    </span>{" "}
                                    {prevSummary.retestNote
                                      ? `"${prevSummary.retestNote}"`
                                      : "Lihat History"}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <Badge
                                  variant="outline"
                                  className="bg-amber-50 text-amber-800 border-amber-200 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                                >
                                  Menunggu ke Lab
                                </Badge>
                                {prevSummary && (
                                  <div className="border-l-2 border-rose-300 pl-2 text-[11px] text-rose-700 dark:text-rose-300 leading-snug">
                                    <span className="font-semibold">
                                      Retest dari {getRoundLabel(prevSummary.round)}:
                                    </span>{" "}
                                    {prevSummary.retestNote
                                      ? `"${prevSummary.retestNote}"`
                                      : "Lihat History"}
                                  </div>
                                )}
                              </div>
                            )}
                          </TableCell>

                          {/* COL 5: AKSI */}
                          <TableCell className="align-top py-3.5 px-4 w-[1%] whitespace-nowrap text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Development Retest Handover to CE Button */}
                              {canManage && isEligibleForHandover && (
                                <Button
                                  size="sm"
                                  onClick={() => openHandoverModal([item])}
                                  className="h-8 gap-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  Handover Retest
                                </Button>
                              )}

                              {/* Akun Lab: Set/Edit Lab Date & Result (locked while RETEST for non-SuperAdmin) */}
                              {canEditResultForItem && (
                                <Button
                                  size="sm"
                                  variant={
                                    item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                                      ? "outline"
                                      : "default"
                                  }
                                  onClick={() => openResultModal(item)}
                                  className={`h-8 gap-1.5 text-xs ${
                                    item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 hover:text-amber-900"
                                      : item.resultStatus === "ON_TEST"
                                        ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                        : "bg-blue-600 hover:bg-blue-700 text-white"
                                  }`}
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  {item.resultStatus === "PASS" || item.resultStatus === "RETEST"
                                    ? "Revisi Hasil"
                                    : item.resultStatus === "ON_TEST"
                                      ? "Input Hasil"
                                      : "Tgl ke Lab"}
                                </Button>
                              )}
                              {canUpdateResult && !canEditResultForItem && (
                                <span className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200 text-xs font-medium">
                                  <Clock className="w-3.5 h-3.5 shrink-0" />
                                  Menunggu Part Dev
                                </span>
                              )}

                              {((canManage && isEligibleForHandover) || canUpdateResult) && (
                                <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-0.5" />
                              )}

                              {/* Item History Button (All Viewers) */}
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setHistoryTarget(item)}
                                className="h-8 gap-1.5 text-xs text-slate-700 dark:text-slate-200"
                                title="Lihat Timeline History Perubahan"
                              >
                                <History className="w-3.5 h-3.5" />
                                History ({item.histories.length})
                              </Button>

                              {/* Edit Metadata (Team Bottom / Admin) */}
                              {canManage && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => openEditModal(item)}
                                  className="h-8 w-8 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
                                  title="Edit Model / Stage / Size"
                                >
                                  <Pencil className="w-4 h-4" />
                                </Button>
                              )}

                              {/* Delete (SUPER_ADMIN Only) */}
                              {isSuperAdmin && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => setDeleteTarget(item)}
                                  className="h-8 w-8 text-red-500 hover:text-red-700 hover:bg-red-50"
                                  title="Hapus Item (Super Admin)"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-gray-900/50 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Menampilkan{" "}
                <strong className="text-slate-700 dark:text-slate-200">
                  {filteredItems.length}
                </strong>{" "}
                dari{" "}
                <strong className="text-slate-700 dark:text-slate-200">{items.length}</strong> item
              </span>
              <span>
                Total Sampel:{" "}
                <strong className="text-slate-700 dark:text-slate-200 font-mono">
                  {totalFilteredQty} pcs
                </strong>
              </span>
            </div>
          </div>
        </TabsContent>

        {/* TAB 2: GLOBAL IMMUTABLE AUDIT HISTORY */}
        <TabsContent value="history" className="space-y-4 mt-0">
          {/* History Filter Bar */}
          <div className="flex flex-col sm:flex-row gap-2.5 bg-white dark:bg-gray-800 p-3.5 rounded-lg border shadow-2xs">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <Input
                placeholder="Cari model, size, PIC, atau isi catatan..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="pl-9 h-9"
              />
            </div>

            <Select
              value={historyActionFilter}
              onValueChange={(val) => {
                if (val) setHistoryActionFilter(val)
              }}
            >
              <SelectTrigger className="h-9 w-full sm:w-[220px]">
                <SelectValue placeholder="Filter Jenis Aksi">
                  {HISTORY_ACTION_FILTER_LABELS[historyActionFilter] || historyActionFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Aktivitas</SelectItem>
                <SelectItem value="CREATED">Diberikan ke CE</SelectItem>
                <SelectItem value="HANDED_OVER">Retest ke CE</SelectItem>
                <SelectItem value="SUBMITTED_TO_LAB">Diserahkan ke Lab</SelectItem>
                <SelectItem value="RESULT_PASS">Hasil PASS</SelectItem>
                <SelectItem value="RESULT_RETEST">Hasil RETEST</SelectItem>
                <SelectItem value="RESULT_REVISED">Revisi Lab / Hasil</SelectItem>
                <SelectItem value="INFO_UPDATED">Edit Data Item</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* History Table (Mobile Card View + Desktop Table) */}
          <div className="rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-gray-800 shadow-xs overflow-hidden">
            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredHistories.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  Belum ada catatan audit log yang sesuai.
                </div>
              ) : (
                filteredHistories.map((h) => {
                  const actionCfg = ACTION_CONFIG[h.action] || {
                    label: h.action,
                    badgeClass: "bg-slate-100 text-slate-700",
                  }

                  return (
                    <div
                      key={`mh-${h.id}`}
                      className={`p-3.5 space-y-2.5 ${
                        h.action === "RESULT_REVISED" ? "bg-amber-50/40" : ""
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className={`text-[10px] gap-1 ${actionCfg.badgeClass}`}>
                            {h.action === "RESULT_REVISED" && <ShieldAlert className="w-3 h-3" />}
                            {actionCfg.label}
                          </Badge>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {getRoundLabel(h.round)}
                          </Badge>
                        </div>
                        <span className="text-[11px] font-mono text-slate-500">
                          {formatWibDateTimeShort(h.createdAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-sm uppercase text-slate-900 dark:text-slate-100">
                          {h.model || "-"}
                        </span>
                        {h.stage && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] px-1.5 py-0 h-5 ${STAGE_BADGE_MAP[h.stage] || ""}`}
                          >
                            {h.stage}
                          </Badge>
                        )}
                        {h.size && (
                          <span className="bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 px-1.5 py-0.5 rounded font-mono text-[11px] font-semibold">
                            Sz {h.size}
                          </span>
                        )}
                      </div>

                      <div className="text-xs flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-400">Status:</span>
                        {h.previousStatus ? (
                          <span className="inline-flex flex-wrap items-center gap-1.5">
                            <span className="text-slate-500">{getStatusDisplay(h.previousStatus)}</span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {getStatusDisplay(h.newStatus)}
                            </span>
                          </span>
                        ) : (
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {getStatusDisplay(h.newStatus)}
                          </span>
                        )}
                      </div>

                      <div className="text-xs bg-slate-50/90 dark:bg-gray-900/50 rounded-lg p-2.5 border border-slate-100 dark:border-slate-700 break-words">
                        {renderHistoryNoteContent(h)}
                      </div>

                      <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-1.5 break-words">
                        <span className="font-semibold text-slate-500 uppercase text-[10px] tracking-wider">
                          PIC:
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {h.actorName}
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          @{h.actorUsername} ({h.actorRole})
                        </span>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/90 dark:bg-gray-900/70 border-b border-slate-200 dark:border-slate-700">
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Waktu (WIB)
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Item &amp; Ronde
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Aksi
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Perubahan Status
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      Catatan / Detail
                    </TableHead>
                    <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 h-10 px-4">
                      PIC
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredHistories.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={6} className="h-36 text-center text-muted-foreground whitespace-normal">
                        Belum ada catatan audit log yang sesuai.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredHistories.map((h) => {
                      const actionCfg = ACTION_CONFIG[h.action] || {
                        label: h.action,
                        badgeClass: "bg-slate-100 text-slate-700",
                      }

                      return (
                        <TableRow
                          key={h.id}
                          className={
                            h.action === "RESULT_REVISED"
                              ? "bg-amber-50/40 hover:bg-amber-50/70"
                              : "hover:bg-slate-50/60 dark:hover:bg-slate-800/50"
                          }
                        >
                          <TableCell className="align-top py-3 px-4 text-xs font-mono whitespace-nowrap text-slate-600 dark:text-slate-300">
                            {formatWibDateTimeShort(h.createdAt)}
                          </TableCell>

                          <TableCell className="align-top py-3 px-4 whitespace-nowrap">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-sm uppercase text-slate-900 dark:text-slate-100">
                                  {h.model || "-"}
                                </span>
                                {h.stage && (
                                  <Badge
                                    variant="outline"
                                    className={`text-[10px] px-1.5 py-0 h-5 ${STAGE_BADGE_MAP[h.stage] || ""}`}
                                  >
                                    {h.stage}
                                  </Badge>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                {h.size && (
                                  <span className="bg-slate-100 dark:bg-slate-700 text-slate-800 dark:text-slate-100 px-1.5 py-0.5 rounded font-mono font-semibold">
                                    Sz {h.size}
                                  </span>
                                )}
                                <span className="font-mono">{getRoundLabel(h.round)}</span>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="align-top py-3 px-4 whitespace-nowrap">
                            <Badge variant="outline" className={`gap-1 ${actionCfg.badgeClass}`}>
                              {h.action === "RESULT_REVISED" && (
                                <ShieldAlert className="w-3 h-3" />
                              )}
                              {actionCfg.label}
                            </Badge>
                          </TableCell>

                          <TableCell className="align-top py-3 px-4 text-xs whitespace-nowrap">
                            {h.previousStatus ? (
                              <span className="inline-flex items-center gap-1.5">
                                <span className="text-slate-500">
                                  {getStatusDisplay(h.previousStatus)}
                                </span>
                                <ArrowRight className="w-3 h-3 text-slate-400" />
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {getStatusDisplay(h.newStatus)}
                                </span>
                              </span>
                            ) : (
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {getStatusDisplay(h.newStatus)}
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="align-top py-3 px-4 text-xs min-w-[240px] max-w-[340px] whitespace-normal break-words">
                            {renderHistoryNoteContent(h)}
                          </TableCell>

                          <TableCell className="align-top py-3 px-4 min-w-[170px] whitespace-normal break-words">
                            <div className="text-xs">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {h.actorName}
                              </div>
                              <div className="text-muted-foreground font-mono text-[11px] break-all">
                                @{h.actorUsername} ({h.actorRole})
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-gray-900/50 border-t border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
              Menampilkan{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {filteredHistories.length}
              </strong>{" "}
              dari{" "}
              <strong className="text-slate-700 dark:text-slate-200">
                {globalHistories.length}
              </strong>{" "}
              log audit
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* DIALOG 1: CREATE LAB TEST */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FlaskConical className="w-5 h-5 text-indigo-600" />
              Tambah Data Lab Test Baru
            </DialogTitle>
            <DialogDescription>
              Catat tanggal pemberian sampel dari Development ke pihak CE beserta Model, Stage, dan Size/Qty. Pihak Lab akan menginput tanggal masuk Lab dan hasil tesnya.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label
                  htmlFor="create-handover-date"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                >
                  Tanggal Diberikan (ke CE)
                </Label>
                <Input
                  id="create-handover-date"
                  type="date"
                  value={createHandoverDate}
                  onChange={(e) => setCreateHandoverDate(e.target.value)}
                  className="h-10 bg-white dark:bg-gray-800"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label
                  htmlFor="create-recipient"
                  className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                >
                  Penerima (Pihak CE)
                </Label>
                <Input
                  id="create-recipient"
                  list="lab-recipient-suggestions"
                  placeholder="Contoh: Pak Rohmani..."
                  value={createRecipient}
                  onChange={(e) => setCreateRecipient(e.target.value)}
                  className="h-10 bg-white dark:bg-gray-800"
                />
                <datalist id="lab-recipient-suggestions">
                  {recipientSuggestions.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="lab-model">Model Sepatu</Label>
              <Input
                id="lab-model"
                list="lab-model-suggestions"
                placeholder="Contoh: G 603V1, M410, LITE RACER..."
                value={createModel}
                onChange={(e) => setCreateModel(e.target.value.toUpperCase())}
                className="uppercase"
                required
              />
              <datalist id="lab-model-suggestions">
                {modelSuggestions.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1.5">
              <Label>Stage</Label>
              <Select
                value={createStage}
                onValueChange={(val) => {
                  if (val && STAGES.includes(val as LabStage)) {
                    const nextStage = val as LabStage
                    setCreateStage(nextStage)
                    if (nextStage === "MST" || nextStage === "FSR") {
                      setSizeRows((prev) => [prev[0] || { id: "row-1", size: "", qty: "1" }])
                    }
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MST">MST (Wajib 1 Size)</SelectItem>
                  <SelectItem value="EXTREME">EXTREME (Bisa Multi Size)</SelectItem>
                  <SelectItem value="FSR">FSR (Wajib 1 Size)</SelectItem>
                  <SelectItem value="OTHER">OTHER (Special Case)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Quick-Fill Chips when Model + Stage already has RETEST items */}
            {createMatchAnalysis.retestCandidates.length > 0 && (
              <div className="rounded-md border border-indigo-200 bg-indigo-50/70 p-2.5 space-y-1.5">
                <div className="text-[11px] font-semibold text-indigo-900 flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-indigo-600" />
                  Tersedia item berstatus RETEST untuk {createModel.trim().toUpperCase()} ({createStage}) — klik untuk handover ulang:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {createMatchAnalysis.retestCandidates.map((cand) => (
                    <Button
                      key={cand.id}
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => applyRetestCandidate(cand)}
                      className="h-7 px-2 text-[11px] bg-white border-indigo-300 text-indigo-800 hover:bg-indigo-100 gap-1"
                    >
                      <span>Size {cand.size}</span>
                      <span className="text-muted-foreground">• Qty {cand.qty}</span>
                      <span className="font-semibold text-indigo-700">
                        → {getRoundLabel(cand.currentRound + 1)}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Dynamic Size & Jumlah Rows */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>
                  {createStage === "MST" || createStage === "FSR"
                    ? "Size & Jumlah (Khusus 1 Size)"
                    : "Size & Jumlah"}
                </Label>
                {(createStage === "EXTREME" || createStage === "OTHER") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={addSizeRow}
                    className="h-7 px-2.5 text-xs gap-1 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
                    title="Tambah baris size & jumlah"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Size
                  </Button>
                )}
              </div>

              <div className="space-y-2">
                {sizeRows.map((row, idx) => {
                  const rowMatch = createMatchAnalysis.rowStatuses[row.id]
                  return (
                    <div key={row.id} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <div className="flex-1">
                          <Input
                            placeholder={
                              idx === 0 ? "Size (Contoh: 8 atau 9T)" : `Size #${idx + 1}`
                            }
                            value={row.size}
                            onChange={(e) => updateSizeRow(row.id, "size", e.target.value)}
                            className="uppercase font-mono h-9"
                            required
                          />
                        </div>
                        <div className="w-24">
                          <Input
                            type="number"
                            min={1}
                            step={1}
                            placeholder="Jumlah"
                            value={row.qty}
                            onChange={(e) => updateSizeRow(row.id, "qty", e.target.value)}
                            className="font-mono h-9 text-center"
                            title="Jumlah pasang / pcs"
                            required
                          />
                        </div>
                        {(createStage === "EXTREME" || createStage === "OTHER") &&
                          sizeRows.length > 1 && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              onClick={() => removeSizeRow(row.id)}
                              className="h-9 w-9 text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                              title="Hapus baris ini"
                            >
                              <X className="w-4 h-4" />
                            </Button>
                          )}
                      </div>

                      {rowMatch?.status === "RETEST_MATCH" && (
                        <div className="text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded px-2 py-1">
                          <strong>
                            Handover Ulang → {getRoundLabel(rowMatch.existing.currentRound + 1)}
                          </strong>{" "}
                          (Sebelumnya Qty {rowMatch.existing.qty}
                          {rowMatch.existing.resultNote
                            ? ` • Note Lab: "${rowMatch.existing.resultNote}"`
                            : ""}
                          )
                        </div>
                      )}

                      {rowMatch?.status === "STAGE_RETEST_DIFF_SIZE" && (
                        <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1 flex items-center justify-between gap-2">
                          <span>
                            Stage {createStage} model ini berstatus <strong>RETEST</strong> di size{" "}
                            <strong>{rowMatch.existing.size}</strong>.
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => applyRetestCandidate(rowMatch.existing)}
                            className="h-6 px-2 text-[10px] bg-white border-amber-300 text-amber-900 hover:bg-amber-100 shrink-0"
                          >
                            Gunakan Size {rowMatch.existing.size}
                          </Button>
                        </div>
                      )}

                      {rowMatch?.status === "BLOCKED" && (
                        <div className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded px-2 py-1">
                          Sudah terdaftar (Size <strong>{rowMatch.existing.size}</strong> • Status:{" "}
                          <strong>{getStatusDisplay(rowMatch.existing.resultStatus)}</strong>).
                          Handover ulang hanya diizinkan jika hasil Lab berstatus{" "}
                          <strong>RETEST</strong>.
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              {createStage === "MST" || createStage === "FSR" ? (
                <p className="text-[11px] text-sky-700 bg-sky-50 border border-sky-200 rounded px-2.5 py-1.5">
                  Aturan Stage <strong>{createStage}</strong>: hanya diperbolehkan menyerahkan{" "}
                  <strong>1 size</strong> per model (beserta jumlah sampelnya).
                </p>
              ) : (
                <p
                  className={`text-[11px] rounded px-2.5 py-1.5 border ${
                    createStage === "OTHER"
                      ? "text-orange-800 bg-orange-50 border-orange-200"
                      : "text-purple-700 bg-purple-50 border-purple-200"
                  }`}
                >
                  Aturan Stage{" "}
                  <strong>{createStage === "OTHER" ? "OTHER (Special Case)" : "EXTREME"}</strong>:
                  klik tombol <strong>+ Tambah Size</strong> untuk menambahkan size dan jumlahnya masing-masing.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="create-note">Catatan (Opsional)</Label>
              <Textarea
                id="create-note"
                placeholder="Contoh: Diserahkan ke CE untuk diproses ke Lab..."
                value={createNote}
                onChange={(e) => setCreateNote(e.target.value)}
                rows={2}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsCreateOpen(false)}
                disabled={isPending}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isPending}
                className="bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                {createMatchAnalysis.retestCount > 0 && createMatchAnalysis.newCount > 0
                  ? "Simpan Lab Test & Retest"
                  : createMatchAnalysis.retestCount > 0
                    ? "Simpan Handover Retest"
                    : "Simpan Lab Test"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 2: HANDOVER TO LAB (SINGLE OR BULK) */}
      <Dialog
        open={handoverTargets.length > 0}
        onOpenChange={(open) => {
          if (!open) setHandoverTargets([])
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Send className="w-5 h-5 text-blue-600" />
              Serahkan Sampel Retest ke Pihak CE
            </DialogTitle>
            <DialogDescription>
              Catat tanggal penyerahan ulang sampel pengganti dari Development ke pihak CE untuk proses retest berikutnya.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmHandover} className="space-y-4">
            <div className="max-h-56 overflow-y-auto rounded-md border bg-slate-50 p-2.5 space-y-2">
              {handoverTargets.map((item) => {
                const nextRound = item.currentRound + 1
                const qtyVal = handoverQtyMap[item.id] ?? String(item.qty || 1)
                return (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 text-xs bg-white p-2.5 rounded border"
                  >
                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{item.model}</span>
                        <span className="text-muted-foreground">
                          ({item.stage} • Size {item.size})
                        </span>
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] bg-indigo-50 text-indigo-700 border-indigo-200"
                        >
                          {getRoundLabel(nextRound)}
                        </Badge>
                      </div>
                      {item.resultNote && (
                        <div className="text-[11px] text-rose-700 bg-rose-50/70 border border-rose-200 rounded px-2 py-0.5 leading-snug">
                          Note Lab: &ldquo;{item.resultNote}&rdquo;
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-0.5 shrink-0">
                      <Label
                        htmlFor={`handover-qty-${item.id}`}
                        className="text-[10px] font-medium text-muted-foreground"
                      >
                        Qty
                      </Label>
                      <Input
                        id={`handover-qty-${item.id}`}
                        type="number"
                        min={1}
                        step={1}
                        value={qtyVal}
                        onChange={(e) =>
                          setHandoverQtyMap((prev) => ({
                            ...prev,
                            [item.id]: e.target.value,
                          }))
                        }
                        className="w-20 h-8 font-mono text-center text-xs"
                        required
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="handover-date" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Tanggal Diberikan ke CE
              </Label>
              <Input
                id="handover-date"
                type="date"
                value={handoverDate}
                onChange={(e) => setHandoverDate(e.target.value)}
                className="h-10 bg-white dark:bg-gray-800"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="handover-recipient" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Penerima (Pihak CE)
              </Label>
              <Input
                id="handover-recipient"
                list="lab-recipient-suggestions"
                placeholder="Nama penerima pihak CE..."
                value={handoverRecipient}
                onChange={(e) => setHandoverRecipient(e.target.value)}
                className="h-10 bg-white dark:bg-gray-800"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="handover-note">Catatan (Opsional)</Label>
              <Textarea
                id="handover-note"
                placeholder="Misal: Sampel perbaikan diserahkan ke CE..."
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
                rows={3}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setHandoverTargets([])}
                disabled={isPending}
              >
                Batal
              </Button>
              <Button
                type="submit"
                disabled={isPending}
                className="bg-blue-600 hover:bg-blue-700 text-white"
              >
                {isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                Konfirmasi Serah Retest
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG 3: UPDATE / REVISE LAB RESULT (PASS OR RETEST + NOTE) */}
      <Dialog
        open={Boolean(resultTarget)}
        onOpenChange={(open) => {
          if (!open) setResultTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              {resultTarget &&
              (resultTarget.resultStatus === "PASS" ||
                resultTarget.resultStatus === "RETEST")
                ? "Update / Revisi Status & Tanggal Lab"
                : "Input Status & Tanggal Lab"}
            </DialogTitle>
            <DialogDescription>
              Pilih status terlebih dahulu (On Test / Pass / Retest), lalu isi tanggal sesuai tahapnya agar tercatat jelas di laporan.
            </DialogDescription>
          </DialogHeader>

          {resultTarget &&
            (() => {
              const existingLabStr = resultTarget.labSubmittedAt
                ? toWibInputDate(resultTarget.labSubmittedAt)
                : ""
              const existingResStr = resultTarget.resultAt
                ? toWibInputDate(resultTarget.resultAt)
                : ""
              const isLabDateEdited =
                Boolean(existingLabStr) && resultLabDate !== existingLabStr
              const isResultDateEdited =
                Boolean(existingResStr) &&
                (resultChoice === "PASS" || resultChoice === "RETEST") &&
                resultDate !== existingResStr
              const isResultRevision =
                resultTarget.resultStatus === "PASS" ||
                resultTarget.resultStatus === "RETEST" ||
                isLabDateEdited ||
                isResultDateEdited
              const prev = getPreviousRoundSummary(resultTarget)

              return (
                <form onSubmit={handleConfirmResult} className="space-y-4">
                  <div className="p-3 rounded-md border bg-slate-50 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-sm">{resultTarget.model}</span>
                      <Badge variant="outline" className="font-mono">
                        {getRoundLabel(resultTarget.currentRound)}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground">
                      Stage: <strong>{resultTarget.stage}</strong> &bull; Size:{" "}
                      <strong>{resultTarget.size}</strong> &bull; Qty:{" "}
                      <strong>{resultTarget.qty}</strong>
                    </div>
                    <div className="text-muted-foreground">
                      Diberikan Dev ke CE: {resultTarget.submittedByName || "-"} (Tgl:{" "}
                      {formatWibDate(resultTarget.submittedAt || resultTarget.createdAt)})
                    </div>
                    <div className="text-muted-foreground">
                      Penerima (CE): <strong>{resultTarget.recipient || "-"}</strong>
                    </div>
                    {resultTarget.labSubmittedAt && (
                      <div className="text-muted-foreground">
                        Tgl Masuk Lab:{" "}
                        <strong className="text-blue-700">
                          {formatWibDate(resultTarget.labSubmittedAt)}
                        </strong>
                      </div>
                    )}
                    {resultTarget.resultAt && (
                      <div className="text-muted-foreground">
                        Tgl Keluar Hasil:{" "}
                        <strong className="text-slate-900">
                          {formatWibDate(resultTarget.resultAt)}
                        </strong>
                      </div>
                    )}
                    {prev && (
                      <div className="text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1 mt-1">
                        <strong>
                          Catatan Retest sebelumnya ({getRoundLabel(prev.round)}):
                        </strong>{" "}
                        {prev.retestNote ? `"${prev.retestNote}"` : "-"}
                      </div>
                    )}
                  </div>

                  {isResultRevision && (
                    <div className="p-2.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-xs flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>Peringatan Audit:</strong> Mengubah tanggal atau hasil yang sudah tercatat akan menambah baris{" "}
                        <strong>REVISI LAB / HASIL</strong> permanen yang memperlihatkan data lama vs baru.
                      </span>
                    </div>
                  )}

                  {/* 1. PILIH STATUS TERLEBIH DAHULU */}
                  <div className="space-y-1.5">
                    <Label>1. Status / Hasil Lab</Label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setResultChoice("ON_TEST")}
                        className={`p-2.5 rounded-lg border-2 text-left transition-all flex flex-col gap-1 ${
                          resultChoice === "ON_TEST"
                            ? "border-blue-600 bg-blue-50 text-blue-900"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <FlaskConical
                          className={`w-4 h-4 ${
                            resultChoice === "ON_TEST" ? "text-blue-600" : "text-slate-400"
                          }`}
                        />
                        <div className="font-bold text-xs">ON TEST</div>
                        <div className="text-[10px] text-muted-foreground leading-tight">Masuk Lab</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setResultChoice("PASS")}
                        className={`p-2.5 rounded-lg border-2 text-left transition-all flex flex-col gap-1 ${
                          resultChoice === "PASS"
                            ? "border-emerald-600 bg-emerald-50 text-emerald-900"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            resultChoice === "PASS" ? "text-emerald-600" : "text-slate-400"
                          }`}
                        />
                        <div className="font-bold text-xs">PASS</div>
                        <div className="text-[10px] text-muted-foreground leading-tight">Lolos uji</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setResultChoice("RETEST")}
                        className={`p-2.5 rounded-lg border-2 text-left transition-all flex flex-col gap-1 ${
                          resultChoice === "RETEST"
                            ? "border-rose-600 bg-rose-50 text-rose-900"
                            : "border-slate-200 hover:border-slate-300"
                        }`}
                      >
                        <RotateCcw
                          className={`w-4 h-4 ${
                            resultChoice === "RETEST" ? "text-rose-600" : "text-slate-400"
                          }`}
                        />
                        <div className="font-bold text-xs">RETEST</div>
                        <div className="text-[10px] text-muted-foreground leading-tight">Tes ulang</div>
                      </button>
                    </div>
                  </div>

                  {/* 2. KOLOM TANGGAL MENYESUAIKAN STATUS */}
                  {resultChoice === "ON_TEST" ? (
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="lab-submitted-date"
                        className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                      >
                        2. Tanggal Masuk Lab
                      </Label>
                      <Input
                        id="lab-submitted-date"
                        type="date"
                        value={resultLabDate}
                        onChange={(e) => setResultLabDate(e.target.value)}
                        className="h-10 bg-white dark:bg-gray-800"
                        required
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Tanggal sampel diserahkan CE ke Lab untuk mulai dites.
                      </p>
                    </div>
                  ) : !resultTarget.labSubmittedAt || showEditLabDateInResult ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="lab-submitted-date"
                          className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                        >
                          2a. Tanggal Masuk Lab
                        </Label>
                        <Input
                          id="lab-submitted-date"
                          type="date"
                          value={resultLabDate}
                          onChange={(e) => setResultLabDate(e.target.value)}
                          className="h-10 bg-white dark:bg-gray-800"
                          required
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label
                          htmlFor="lab-result-date"
                          className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                        >
                          2b. Tanggal Keluar Hasil ({resultChoice})
                        </Label>
                        <Input
                          id="lab-result-date"
                          type="date"
                          value={resultDate}
                          onChange={(e) => setResultDate(e.target.value)}
                          className="h-10 bg-white dark:bg-gray-800"
                          required
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="lab-result-date"
                        className="text-sm font-semibold text-slate-700 dark:text-slate-300"
                      >
                        2. Tanggal Keluar Hasil ({resultChoice})
                      </Label>
                      <Input
                        id="lab-result-date"
                        type="date"
                        value={resultDate}
                        onChange={(e) => setResultDate(e.target.value)}
                        className="h-10 bg-white dark:bg-gray-800"
                        required
                      />
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>
                          Tgl Masuk Lab tercatat:{" "}
                          <strong className="text-slate-700 dark:text-slate-200">
                            {formatWibDate(resultTarget.labSubmittedAt)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowEditLabDateInResult(true)}
                          className="text-indigo-600 hover:underline font-medium"
                        >
                          Ubah Tgl Masuk Lab
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 3. CATATAN */}
                  <div className="space-y-1.5">
                    <Label htmlFor="lab-result-note">
                      3. Catatan / Note Lab{" "}
                      {(resultChoice === "RETEST" || isResultRevision) && (
                        <span className="text-rose-600">* (Wajib diisi)</span>
                      )}
                    </Label>
                    <Textarea
                      id="lab-result-note"
                      placeholder={
                        resultChoice === "RETEST"
                          ? "Tuliskan detail alasan retest, misal: Bonding peel strength di area toe di bawah standar..."
                          : resultChoice === "ON_TEST"
                            ? "Catatan opsional saat sampel masuk ke Lab..."
                            : "Catatan hasil tes (wajib diisi jika melakukan revisi)..."
                      }
                      value={resultNoteInput}
                      onChange={(e) => setResultNoteInput(e.target.value)}
                      rows={3}
                      required={resultChoice === "RETEST" || isResultRevision}
                    />
                  </div>

                  <DialogFooter>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setResultTarget(null)}
                      disabled={isPending}
                    >
                      Batal
                    </Button>
                    <Button
                      type="submit"
                      disabled={isPending}
                      className={
                        resultChoice === "PASS"
                          ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                          : resultChoice === "RETEST"
                            ? "bg-rose-600 hover:bg-rose-700 text-white"
                            : "bg-blue-600 hover:bg-blue-700 text-white"
                      }
                    >
                      {isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                      Simpan ({resultChoice === "ON_TEST" ? "Masuk Lab" : resultChoice})
                    </Button>
                  </DialogFooter>
                </form>
              )
            })()}
        </DialogContent>
      </Dialog>

      {/* DIALOG 4: ITEM TIMELINE HISTORY MODAL */}
      <Dialog
        open={Boolean(historyTarget)}
        onOpenChange={(open) => {
          if (!open) setHistoryTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <History className="w-5 h-5 text-indigo-600" />
              Timeline Audit History
            </DialogTitle>
            {historyTarget && (
              <DialogDescription>
                Riwayat permanen untuk <strong>{historyTarget.model}</strong> • Stage{" "}
                <strong>{historyTarget.stage}</strong> • Size{" "}
                <strong>{historyTarget.size}</strong> • Qty{" "}
                <strong>{historyTarget.qty}</strong>
              </DialogDescription>
            )}
          </DialogHeader>

          {historyTarget && (
            <div className="flex-1 overflow-y-auto pr-1 space-y-3 py-2">
              {historyTarget.histories.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-6">
                  Belum ada log history.
                </p>
              ) : (
                historyTarget.histories.map((h) => {
                  const cfg = ACTION_CONFIG[h.action] || {
                    label: h.action,
                    badgeClass: "bg-slate-100 text-slate-700",
                  }
                  const hasNoteDiff =
                    h.previousNote && h.previousNote !== h.newNote

                  return (
                    <div
                      key={h.id}
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        h.action === "RESULT_REVISED"
                          ? "border-amber-300 bg-amber-50/50"
                          : "bg-slate-50/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {getRoundLabel(h.round)}
                          </Badge>
                          <Badge variant="outline" className={cfg.badgeClass}>
                            {cfg.label}
                          </Badge>
                        </div>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {formatWibDateTime(h.createdAt)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-slate-700">
                        <span className="text-muted-foreground">Status:</span>
                        {h.previousStatus ? (
                          <>
                            <span>{getStatusDisplay(h.previousStatus)}</span>
                            <ArrowRight className="w-3 h-3 text-slate-400" />
                            <strong className="text-slate-900">
                              {getStatusDisplay(h.newStatus)}
                            </strong>
                          </>
                        ) : (
                          <strong className="text-slate-900">
                            {getStatusDisplay(h.newStatus)}
                          </strong>
                        )}
                      </div>

                      {(h.newNote || h.previousNote) && (
                        <div className="bg-white p-2 rounded border space-y-1">
                          {h.action === "HANDED_OVER" && h.previousNote ? (
                            <>
                              <div className="text-rose-700 bg-rose-50/70 px-2 py-1 rounded">
                                <span className="font-medium">Alasan Retest Sebelumnya:</span>{" "}
                                {h.previousNote}
                              </div>
                              <div className="text-indigo-900 bg-indigo-50/70 px-2 py-1 rounded">
                                <span className="font-medium">Detail Handover Baru:</span>{" "}
                                {h.newNote || "-"}
                              </div>
                            </>
                          ) : (
                            <>
                              {hasNoteDiff && (
                                <div className="line-through text-slate-400">
                                  Catatan Lama: {h.previousNote}
                                </div>
                              )}
                              <div className="text-slate-800">
                                <span className="font-medium">Catatan:</span> {h.newNote || "-"}
                              </div>
                            </>
                          )}
                        </div>
                      )}

                      <div className="text-[11px] text-muted-foreground pt-0.5">
                        PIC: <strong className="text-slate-700">{h.actorName}</strong> (
                        <span className="font-mono">@{h.actorUsername}</span> &bull; {h.actorRole})
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryTarget(null)}>
              Tutup
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG 5: EDIT METADATA */}
      <Dialog
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Informasi Lab Test</DialogTitle>
            <DialogDescription>
              Perubahan Model, Stage, atau Size tetap dicatat di Audit History Log.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleConfirmEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-model">Model</Label>
              <Input
                id="edit-model"
                value={editModel}
                onChange={(e) => setEditModel(e.target.value.toUpperCase())}
                className="uppercase"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label>Stage</Label>
              <Select
                value={editStage}
                onValueChange={(val) => {
                  if (val && STAGES.includes(val as LabStage)) {
                    setEditStage(val as LabStage)
                  }
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MST">MST (1 Size)</SelectItem>
                  <SelectItem value="EXTREME">EXTREME (Multi Size)</SelectItem>
                  <SelectItem value="FSR">FSR (1 Size)</SelectItem>
                  <SelectItem value="OTHER">OTHER (Special Case)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="edit-size">Size</Label>
                <Input
                  id="edit-size"
                  value={editSize}
                  onChange={(e) => setEditSize(e.target.value.toUpperCase())}
                  className="uppercase font-mono"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-qty">Jumlah (Qty)</Label>
                <Input
                  id="edit-qty"
                  type="number"
                  min={1}
                  step={1}
                  value={editQty}
                  onChange={(e) => setEditQty(e.target.value)}
                  className="font-mono"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-recipient" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Penerima (Pihak CE)
              </Label>
              <Input
                id="edit-recipient"
                list="lab-recipient-suggestions"
                placeholder="Nama penerima pihak CE..."
                value={editRecipient}
                onChange={(e) => setEditRecipient(e.target.value)}
                className="h-10 bg-white dark:bg-gray-800"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-handover-date" className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Tanggal Diberikan ke CE
              </Label>
              <Input
                id="edit-handover-date"
                type="date"
                value={editHandoverDate}
                onChange={(e) => setEditHandoverDate(e.target.value)}
                className="h-10 bg-white dark:bg-gray-800"
                required
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditTarget(null)}
                disabled={isPending}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
                Simpan Perubahan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ALERT DIALOG 6: DELETE CONFIRMATION (SUPER_ADMIN) */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Data Lab Test?</AlertDialogTitle>
            <AlertDialogDescription>
              Anda yakin ingin menghapus tracking{" "}
              <strong>
                {deleteTarget?.model} ({deleteTarget?.stage} Size {deleteTarget?.size})
              </strong>{" "}
              beserta seluruh riwayatnya? Tindakan ini tidak dapat dibatalkan.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isPending}>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isPending}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {isPending && <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />}
              Hapus Permanen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* DIALOG 7: PREVIEW & PRINT NOTA SERAH TERIMA (SUPER_ADMIN ONLY) */}
      <Dialog
        open={canPrintNota && isPrintPreviewOpen}
        onOpenChange={setIsPrintPreviewOpen}
      >
        <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Printer className="w-5 h-5 text-emerald-600" />
              Preview Nota Serah Terima Lab Test ({selectedItems.length} Item)
            </DialogTitle>
            <DialogDescription>
              Periksa atau sesuaikan nama pemberi, penerima, dan catatan tambahan sebelum mencetak. Hanya item yang dicentang yang akan ikut tercetak.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg border bg-slate-50/70 dark:bg-gray-900/50">
            <div className="space-y-1">
              <Label htmlFor="print-giver" className="text-xs font-semibold">
                Pemberi (Development)
              </Label>
              <Input
                id="print-giver"
                value={printGiver}
                onChange={(e) => setPrintGiver(e.target.value)}
                placeholder="Nama pemberi..."
                className="h-9 bg-white dark:bg-gray-800 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="print-recipient" className="text-xs font-semibold">
                Penerima (CE)
              </Label>
              <Input
                id="print-recipient"
                value={printRecipient}
                onChange={(e) => setPrintRecipient(e.target.value)}
                placeholder="Nama penerima (CE)..."
                className="h-9 bg-white dark:bg-gray-800 text-sm"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="print-note" className="text-xs font-semibold">
                Catatan Tambahan Nota (Opsional)
              </Label>
              <Textarea
                id="print-note"
                value={printGeneralNote}
                onChange={(e) => setPrintGeneralNote(e.target.value)}
                placeholder="Contoh: Mohon segera diproses uji lab sesuai jadwal..."
                rows={2}
                className="bg-white dark:bg-gray-800 text-sm"
              />
            </div>
          </div>

          <div className="border rounded-lg bg-white overflow-x-auto shadow-inner">
            <PrintableLabTestHandover
              items={selectedItems}
              docNumber={printDocNumber}
              giverName={printGiver}
              recipientName={printRecipient}
              receiptNote={printGeneralNote}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsPrintPreviewOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="button"
              onClick={handleTriggerPrint}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Printer className="w-4 h-4" />
              Cetak / Print Nota ({selectedItems.length} Item)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canPrintNota &&
        mounted &&
        isPrintPreviewOpen &&
        selectedItems.length > 0 &&
        createPortal(
          <div className="print-container hidden print:flex flex-col items-center justify-start w-full bg-white">
            <PrintableLabTestHandover
              items={selectedItems}
              docNumber={printDocNumber}
              giverName={printGiver}
              recipientName={printRecipient}
              receiptNote={printGeneralNote}
            />
          </div>,
          document.body
        )}
    </div>
  )
}


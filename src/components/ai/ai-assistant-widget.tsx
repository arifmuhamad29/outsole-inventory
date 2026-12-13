"use client"

import { useState, useRef, useEffect, useCallback, useMemo } from "react"
import { usePathname } from "next/navigation"
import { useSession } from "next-auth/react"
import { hasAnyPermission } from "@/lib/permissions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Sparkles,
  X,
  Send,
  RotateCcw,
  KeyRound,
  Bot,
  User,
  Database,
  ExternalLink,
  ChevronDown,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Cpu,
  Copy,
  Check,
} from "lucide-react"

interface Message {
  id: string
  role: "user" | "assistant"
  content: string
  toolsUsed?: string[]
  modelUsed?: string
  fallbackFrom?: string
  isError?: boolean
  retryPrompt?: string
  timestamp: string
}

interface GeminiModelItem {
  id: string
  name: string
  displayName: string
  description?: string
}

export function AiAssistantWidget({ isSuperAdmin: propIsSuperAdmin }: { isSuperAdmin?: boolean }) {
  const { data: session } = useSession()
  const pathname = usePathname()
  const isSuperAdmin =
    typeof propIsSuperAdmin === "boolean"
      ? propIsSuperAdmin
      : session?.user?.role === "SUPER_ADMIN"

  const storageKey = `ai_chat_history_${session?.user?.id || "anon"}`
  const hasHydratedStorageRef = useRef<string | null>(null)

  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [inputValue, setInputValue] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)

  // Central System AI Configuration State
  const [isAiConfigured, setIsAiConfigured] = useState(false)
  const [isLoadingStatus, setIsLoadingStatus] = useState(true)
  const [maskedKey, setMaskedKey] = useState<string | null>(null)
  const [savedModel, setSavedModel] = useState<string>("gemini-2.5-flash")

  // Settings Drawer (Super Admin only)
  const [showSettings, setShowSettings] = useState(false)
  const [customKey, setCustomKey] = useState("")
  const [isSaving, setIsSaving] = useState(false)

  // Model pulling state
  const [modelsList, setModelsList] = useState<GeminiModelItem[]>([])
  const [selectedModel, setSelectedModel] = useState<string>("gemini-2.5-flash")
  const [isPullingModels, setIsPullingModels] = useState(false)
  const [pullStatus, setPullStatus] = useState<{
    type: "success" | "error"
    message: string
  } | null>(null)

  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Load AI configuration from central server
  const loadAiSettings = useCallback(async () => {
    try {
      setIsLoadingStatus(true)
      const res = await fetch("/api/ai/settings")
      const data = await res.json()
      if (data.success) {
        setIsAiConfigured(Boolean(data.isConfigured))
        if (data.activeModel) {
          setSavedModel(data.activeModel)
          setSelectedModel(data.activeModel)
        }
        if (data.maskedKey) {
          setMaskedKey(data.maskedKey)
        }
      }
    } catch (err) {
      console.error("Failed to fetch AI settings status:", err)
    } finally {
      setIsLoadingStatus(false)
    }
  }, [])

  useEffect(() => {
    loadAiSettings()

    // If Super Admin previously typed a key in localStorage, pre-fill it for seamless migration
    try {
      const storedKey = localStorage.getItem("GEMINI_USER_API_KEY")
      if (storedKey) {
        setCustomKey(storedKey)
      }
    } catch {
      // Ignore localStorage access errors
    }
  }, [loadAiSettings])

  // Hydrate chat messages from sessionStorage when user session/key is ready
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) {
          setMessages(parsed.slice(-30))
        }
      } else {
        setMessages([])
      }
    } catch {
      // Ignore storage access errors
    } finally {
      hasHydratedStorageRef.current = storageKey
    }
  }, [storageKey])

  // Persist chat messages in sessionStorage (survives page navigation & refresh)
  useEffect(() => {
    if (hasHydratedStorageRef.current !== storageKey) return
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(messages.slice(-30)))
    } catch {
      // Ignore storage quota errors
    }
  }, [messages, storageKey])

  // Auto-scroll to bottom of messages
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" })
  }

  useEffect(() => {
    if (isOpen) {
      scrollToBottom()
      setTimeout(() => inputRef.current?.focus(), 150)
    }
  }, [isOpen, messages, isLoading])

  // Suggested prompt pills (permission-aware across active modules)
  const samplePrompts = useMemo(() => {
    const role = session?.user?.role
    const permissions = session?.user?.permissions || []
    const canLabTest = hasAnyPermission(role, permissions, [
      "VIEW_LAB_TEST",
      "MANAGE_LAB_TEST",
      "UPDATE_LAB_TEST_RESULT",
    ])
    const canTracking = hasAnyPermission(role, permissions, [
      "VIEW_TRACKING",
      "MANAGE_TRACKING",
    ])

    const prompts: string[] = []
    if (canLabTest) {
      prompts.push("Ada berapa article yang belum pass lab test?")
    }
    prompts.push("Tampilkan outsole yang low stock hari ini")
    prompts.push("Berapa total SKU dan total stok saat ini?")
    if (canTracking) {
      prompts.push("Cek status color conform terbaru")
    } else {
      prompts.push("Cari artikel 9DJ")
    }
    return prompts
  }, [session?.user?.role, session?.user?.permissions])

  // Step 1: Pull Models from Google using the entered API key or existing saved key
  const handlePullModels = async () => {
    const keyToTest = customKey.trim()
    if (!keyToTest && !isAiConfigured) {
      setPullStatus({
        type: "error",
        message: "Silakan masukkan Kunci API Gemini Anda terlebih dahulu.",
      })
      return
    }

    setIsPullingModels(true)
    setPullStatus(null)

    try {
      const res = await fetch("/api/ai/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: keyToTest || undefined }),
      })

      const data = await res.json()

      if (!res.ok || !data.success) {
        setPullStatus({
          type: "error",
          message: data.message || "Gagal menarik daftar model. Periksa kembali API Key.",
        })
        return
      }

      const models: GeminiModelItem[] = data.models || []
      setModelsList(models)

      if (models.length > 0) {
        // Automatically select the active model or preferred modern flash model
        const preferred =
          models.find((m) => m.id === savedModel) ||
          models.find((m) => m.id.includes("2.5-flash") && !m.id.includes("lite")) ||
          models.find((m) => m.id.includes("2.5-flash-lite")) ||
          models.find((m) => m.id.includes("2.0-flash")) ||
          models.find((m) => m.id.includes("1.5-flash")) ||
          models[0]

        setSelectedModel(preferred.id)
        setPullStatus({
          type: "success",
          message: `Berhasil terhubung! Ditemukan ${models.length} model aktif dari Google AI.`,
        })
      } else {
        setPullStatus({
          type: "error",
          message: "Tidak ditemukan model yang mendukung generateContent untuk kunci ini.",
        })
      }
    } catch {
      setPullStatus({
        type: "error",
        message: "Tidak dapat menghubungi server untuk menarik model. Cek koneksi Anda.",
      })
    } finally {
      setIsPullingModels(false)
    }
  }

  // Step 2: Save verified key & model centrally into the database for all users
  const handleSaveConfiguration = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!customKey.trim() && !isAiConfigured) {
      setPullStatus({
        type: "error",
        message: "API Key belum diisi. Masukkan API Key terlebih dahulu.",
      })
      return
    }

    setIsSaving(true)
    setPullStatus(null)

    try {
      const res = await fetch("/api/ai/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          apiKey: customKey.trim() || undefined,
          model: selectedModel,
        }),
      })

      const data = await res.json()

      if (!res.ok || !data.success) {
        setPullStatus({
          type: "error",
          message: data.message || "Gagal menyimpan konfigurasi AI ke database.",
        })
        return
      }

      setIsAiConfigured(true)
      setSavedModel(data.model || selectedModel)
      setCustomKey("") // Clear raw key input after saving to DB
      await loadAiSettings()

      // Clean legacy localStorage
      try {
        localStorage.removeItem("GEMINI_USER_API_KEY")
        localStorage.removeItem("GEMINI_SELECTED_MODEL")
      } catch {
        // Ignore
      }

      setPullStatus({
        type: "success",
        message:
          "Berhasil disimpan di sistem! Sekarang seluruh akun pengguna dapat menggunakan Asisten AI.",
      })

      setTimeout(() => {
        setShowSettings(false)
        setPullStatus(null)
      }, 1500)
    } catch {
      setPullStatus({
        type: "error",
        message: "Terjadi kesalahan saat menyimpan konfigurasi ke server.",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputValue).trim()
    if (!text || isLoading) return

    const userMessage: Message = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
    }

    setMessages((prev) => [...prev, userMessage])
    setInputValue("")
    setIsLoading(true)

    // Build history for multi-turn context (exclude error bubbles)
    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-8)
      .map((m) => ({
        role: m.role === "user" ? ("user" as const) : ("model" as const),
        parts: [{ text: m.content }],
      }))

    try {
      // Chat endpoint utilizes the centralized key saved by Administrator on the server
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history: historyPayload,
          currentPath: pathname,
        }),
      })

      const data = await res.json()

      if (!res.ok || !data.success) {
        // If error indicates unconfigured key, prompt Super Admin to open settings
        if (
          data.message &&
          (data.message.includes("GEMINI_API_KEY") ||
            data.message.includes("dikonfigurasi oleh Administrator") ||
            data.message.includes("Kunci API"))
        ) {
          if (isSuperAdmin) {
            setShowSettings(true)
          }
        }

        const errorMessage: Message = {
          id: `assistant-err-${Date.now()}`,
          role: "assistant",
          content: `⚠️ **Pemberitahuan:** ${data.message || "Terjadi kesalahan saat memproses pertanyaan."}`,
          isError: true,
          retryPrompt: text,
          timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
        }
        setMessages((prev) => [...prev, errorMessage])
        return
      }

      const assistantMessage: Message = {
        id: `assistant-${Date.now()}`,
        role: "assistant",
        content: data.reply,
        toolsUsed: data.toolsUsed,
        modelUsed: data.modelUsed,
        fallbackFrom: data.fallbackFrom,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      }

      setMessages((prev) => [...prev, assistantMessage])
    } catch {
      const errorMessage: Message = {
        id: `assistant-err-${Date.now()}`,
        role: "assistant",
        content: "⚠️ **Koneksi Terputus:** Tidak dapat menghubungi server asisten AI.",
        isError: true,
        retryPrompt: text,
        timestamp: new Date().toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }),
      }
      setMessages((prev) => [...prev, errorMessage])
    } finally {
      setIsLoading(false)
    }
  }

  const handleClearChat = () => {
    setMessages([])
    try {
      sessionStorage.removeItem(storageKey)
    } catch {
      // Ignore storage errors
    }
  }

  const handleCopyMessage = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedMsgId(msgId)
      setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev))
      }, 2000)
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  }

  // Inline markdown formatter: **bold**, `code`, and *italic*
  const formatInlineText = (text: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g)
    return parts.map((part, pIdx) => {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        return (
          <strong key={pIdx} className="font-semibold text-foreground">
            {part.slice(2, -2)}
          </strong>
        )
      }
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        return (
          <code
            key={pIdx}
            className="px-1 py-0.5 rounded bg-muted text-xs font-mono font-medium"
          >
            {part.slice(1, -1)}
          </code>
        )
      }
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        return (
          <em key={pIdx} className="italic">
            {part.slice(1, -1)}
          </em>
        )
      }
      return part
    })
  }

  // Formatter for assistant markdown text (supports tables, headings, lists, bold, italic, code)
  const renderFormattedContent = (content: string) => {
    const lines = content.split("\n")
    const elements: React.ReactNode[] = []

    const isTableLine = (raw: string) => {
      const t = raw.trim()
      return t.includes("|") && (t.startsWith("|") || /[^\s|]\s*\|\s*[^\s|]/.test(t))
    }

    const isTableSeparator = (raw: string) => {
      const t = raw.trim().replace(/^\|/, "").replace(/\|$/, "")
      return /^[\s:-]+(?:\|[\s:-]+)+$/.test(t) || /^:?-{2,}:?$/.test(t)
    }

    const parseTableCells = (raw: string) => {
      const cleaned = raw.trim().replace(/^\|/, "").replace(/\|$/, "")
      return cleaned.split("|").map((cell) => cell.trim())
    }

    let i = 0
    while (i < lines.length) {
      const line = lines[i]
      const trimmed = line.trim()

      // Group consecutive markdown table lines
      if (isTableLine(trimmed) && i + 1 < lines.length && isTableLine(lines[i + 1])) {
        const tableRows: string[] = []
        while (i < lines.length && isTableLine(lines[i])) {
          tableRows.push(lines[i])
          i++
        }

        const headerCells = parseTableCells(tableRows[0])
        const bodyRows = tableRows
          .slice(1)
          .filter((r) => !isTableSeparator(r))
          .map(parseTableCells)

        elements.push(
          <div
            key={`tbl-${i}`}
            className="overflow-x-auto my-1.5 rounded-lg border border-slate-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900/50"
          >
            <table className="w-full text-left border-collapse text-[11px] sm:text-xs">
              <thead className="bg-slate-100/90 dark:bg-gray-800 border-b border-slate-200 dark:border-gray-700">
                <tr>
                  {headerCells.map((cell, cIdx) => (
                    <th
                      key={cIdx}
                      className="px-2.5 py-1.5 font-semibold text-foreground whitespace-nowrap"
                    >
                      {formatInlineText(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-gray-700/70">
                {bodyRows.map((rowCells, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-100/50 dark:hover:bg-gray-800/40">
                    {headerCells.map((_, cIdx) => (
                      <td key={cIdx} className="px-2.5 py-1.5 align-top">
                        {formatInlineText(rowCells[cIdx] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
        continue
      }

      if (trimmed === "") {
        elements.push(<div key={`sp-${i}`} className="h-1.5" />)
        i++
        continue
      }

      const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
      if (headingMatch) {
        elements.push(
          <p key={`hd-${i}`} className="text-xs sm:text-sm font-bold text-foreground pt-1">
            {formatInlineText(headingMatch[2])}
          </p>
        )
        i++
        continue
      }

      const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed)
      if (bulletMatch) {
        elements.push(
          <li key={`li-${i}`} className="ml-4 list-disc text-xs sm:text-sm leading-relaxed">
            {formatInlineText(bulletMatch[1])}
          </li>
        )
        i++
        continue
      }

      const numberedMatch = /^(\d+)\.\s+(.+)$/.exec(trimmed)
      if (numberedMatch) {
        elements.push(
          <div key={`ol-${i}`} className="flex gap-1.5 ml-1 text-xs sm:text-sm leading-relaxed">
            <span className="font-semibold text-muted-foreground shrink-0">
              {numberedMatch[1]}.
            </span>
            <span>{formatInlineText(numberedMatch[2])}</span>
          </div>
        )
        i++
        continue
      }

      elements.push(
        <p key={`p-${i}`} className="text-xs sm:text-sm leading-relaxed">
          {formatInlineText(line)}
        </p>
      )
      i++
    }

    return elements
  }

  return (
    <div className="print:hidden">
      {/* Floating Action Button */}
      {!isOpen && (
        <Button
          onClick={() => setIsOpen(true)}
          className="fixed bottom-5 right-5 z-40 h-12 px-4 rounded-full shadow-2xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white font-medium flex items-center gap-2 border border-white/20 transition-all transform hover:scale-105 active:scale-95"
          title="Buka Asisten AI Gudang"
        >
          <Sparkles className="w-5 h-5 animate-pulse text-amber-300" />
          <span className="text-sm font-semibold tracking-wide">Tanya AI</span>
          {isAiConfigured && (
            <Badge
              variant="secondary"
              className="ml-1 text-[10px] h-4.5 px-1.5 py-0 bg-white/20 text-white border-0 font-mono font-bold"
            >
              {savedModel.replace("gemini-", "").replace("-preview", "")}
            </Badge>
          )}
        </Button>
      )}

      {/* Chat Window Panel */}
      {isOpen && (
        <div className="fixed bottom-4 right-4 z-50 w-[94vw] sm:w-[440px] md:w-[480px] h-[600px] max-h-[88vh] bg-white dark:bg-gray-900 border border-slate-200 dark:border-gray-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in-0 zoom-in-95 duration-200">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white border-b border-indigo-900/50">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-500 to-purple-500 flex items-center justify-center shadow-md">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm leading-none">Asisten Gudang AI</span>
                  {isAiConfigured ? (
                    <span className="flex h-2 w-2 relative" title="Terhubung ke Database">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </span>
                  ) : (
                    <span className="flex h-2 w-2 relative" title="Belum Dikonfigurasi">
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400"></span>
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <Badge
                    variant="outline"
                    className={`text-[9px] px-1.5 py-0 h-4 font-mono ${
                      isAiConfigured
                        ? "border-indigo-400/40 text-indigo-300"
                        : "border-amber-400/40 text-amber-300"
                    }`}
                  >
                    {isAiConfigured ? savedModel : "Belum Aktif"}
                  </Badge>
                  <span className="text-[10px] text-slate-400">
                    {isAiConfigured ? "• Database Connected" : "• Menunggu Super Admin"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* Settings button is exclusively shown to SUPER_ADMIN */}
              {isSuperAdmin && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowSettings(!showSettings)}
                  className={`h-7 w-7 text-slate-400 hover:text-white hover:bg-white/10 ${
                    showSettings ? "bg-white/15 text-white" : ""
                  }`}
                  title="Pengaturan API Key & Model Terpusat (Super Admin)"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={handleClearChat}
                className="h-7 w-7 text-slate-400 hover:text-white hover:bg-white/10"
                title="Hapus Percakapan"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setIsOpen(false)}
                className="h-7 w-7 text-slate-400 hover:text-white hover:bg-white/10"
                title="Tutup Asisten"
              >
                <X className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* Settings Drawer (Super Admin only - saves centrally to DB for all users) */}
          {showSettings && isSuperAdmin && (
            <div className="p-3.5 bg-slate-50 dark:bg-gray-800/90 border-b border-slate-200 dark:border-gray-700 text-xs space-y-3 animate-in slide-in-from-top-2">
              <div className="flex items-center justify-between font-semibold text-foreground">
                <div className="flex items-center gap-1.5 text-xs">
                  <KeyRound className="w-4 h-4 text-primary" />
                  <span>Pengaturan API Key Terpusat</span>
                  <Badge variant="destructive" className="text-[8px] px-1.5 py-0 h-3.5 font-bold">
                    SUPER ADMIN
                  </Badge>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-2 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-800/50 rounded text-[11px] text-blue-900 dark:text-blue-300 leading-relaxed">
                💡 <strong>Kunci Sistem Terpusat:</strong> Kunci API yang Anda simpan di sini akan tersimpan di database dan otomatis digunakan oleh <strong>semua akun pengguna (Admin & Operator)</strong> tanpa perlu mereka memasukkan API key masing-masing.
              </div>

              {maskedKey && (
                <div className="flex items-center justify-between px-2 py-1.5 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/50 rounded text-[11px] text-emerald-800 dark:text-emerald-300">
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    Kunci Aktif Saat Ini:
                  </span>
                  <span className="font-mono font-medium">{maskedKey}</span>
                </div>
              )}

              {/* Step 1: Input API Key & Tarik Model */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-muted-foreground flex items-center justify-between">
                  <span>{maskedKey ? "Ganti / Masukkan API Key Gemini:" : "1. Masukkan API Key Gemini:"}</span>
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                  >
                    Dapatkan Kunci Gratis <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </label>
                <div className="flex gap-2">
                  <Input
                    type="password"
                    placeholder={maskedKey ? "Kosongkan jika tetap memakai kunci aktif..." : "AIzaSy..."}
                    value={customKey}
                    onChange={(e) => setCustomKey(e.target.value)}
                    className="h-8 text-xs bg-white dark:bg-gray-900 font-mono"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={handlePullModels}
                    disabled={isPullingModels || (!customKey.trim() && !isAiConfigured)}
                    className="h-8 text-xs px-3 shrink-0 whitespace-nowrap bg-primary"
                  >
                    {isPullingModels ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                        Menarik...
                      </>
                    ) : (
                      <>
                        <Cpu className="w-3.5 h-3.5 mr-1" />
                        Tarik Model
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {/* Status Banner */}
              {pullStatus && (
                <div
                  className={`p-2 rounded-md text-[11px] flex items-start gap-1.5 ${
                    pullStatus.type === "success"
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                      : "bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800"
                  }`}
                >
                  {pullStatus.type === "success" ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
                  )}
                  <span>{pullStatus.message}</span>
                </div>
              )}

              {/* Step 2: Choose from Pulled Models */}
              {modelsList.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-gray-700">
                  <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                    <span>2. Pilih Model yang Akan Digunakan:</span>
                    <Badge variant="outline" className="text-[9px] px-1 py-0">
                      {modelsList.length} Model Tersedia
                    </Badge>
                  </label>
                  <Select value={selectedModel} onValueChange={(val) => val && setSelectedModel(val)}>
                    <SelectTrigger className="h-8 text-xs bg-white dark:bg-gray-900 w-full">
                      <SelectValue placeholder="Pilih model Gemini..." />
                    </SelectTrigger>
                    <SelectContent className="max-h-60">
                      {modelsList.map((m) => (
                        <SelectItem key={m.id} value={m.id} className="text-xs">
                          <div className="flex flex-col">
                            <span className="font-semibold">{m.displayName || m.id}</span>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {m.id}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div className="pt-2 flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleSaveConfiguration}
                      disabled={isSaving}
                      className="h-8 text-xs px-4"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                          Menyimpan ke Server...
                        </>
                      ) : (
                        "Simpan Konfigurasi untuk Semua Pengguna"
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-gray-950/40">
            {/* Initial Welcome or Unconfigured notice if empty */}
            {messages.length === 0 && (
              <div className="space-y-4 pt-2">
                {!isAiConfigured && !isLoadingStatus ? (
                  <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 space-y-2">
                    <div className="flex items-center gap-2 font-semibold text-xs sm:text-sm">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>Layanan AI Belum Dikonfigurasi</span>
                    </div>
                    <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-300">
                      {isSuperAdmin
                        ? "Sebagai Super Administrator, silakan masukkan Kunci API Gemini pada pengaturan sistem (klik ikon kunci di atas). Setelah disimpan, seluruh akun (Admin & Operator) dapat langsung menggunakan Asisten AI ini."
                        : "Asisten AI saat ini sedang menunggu konfigurasi Kunci API dari Super Administrator. Anda tidak perlu memasukkan API key sendiri; begitu Administrator mengaktifkannya, Anda bisa langsung bertanya di sini."}
                    </p>
                    {isSuperAdmin && (
                      <div className="pt-1">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setShowSettings(true)}
                          className="text-xs h-7 px-3 bg-amber-600 hover:bg-amber-700 text-white"
                        >
                          <KeyRound className="w-3 h-3 mr-1" />
                          Atur Kunci API Sekarang
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-start gap-2.5 bg-white dark:bg-gray-800 p-3.5 rounded-xl border border-slate-200 dark:border-gray-700 shadow-sm">
                      <div className="w-7 h-7 rounded-md bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Bot className="w-4 h-4" />
                      </div>
                      <div className="space-y-1 text-xs sm:text-sm">
                        <p className="font-semibold text-foreground">
                          Halo! Saya Asisten Inventaris Anda. 👋
                        </p>
                        <p className="text-muted-foreground text-xs leading-relaxed">
                          Saya terhubung langsung ke database untuk menjawab kueri stok outsole,
                          Lab Test, Purchase Tracking, Color Conform, Tooling, Handover, dan Shoe Last secara akurat.
                        </p>
                      </div>
                    </div>

                    {/* Suggested prompt chips */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                        Coba tanyakan:
                      </span>
                      <div className="flex flex-col gap-1.5">
                        {samplePrompts.map((prompt, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSendMessage(prompt)}
                            disabled={!isAiConfigured && !isSuperAdmin}
                            className="text-left text-xs px-3 py-2 rounded-lg bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 text-slate-700 dark:text-slate-300 hover:border-primary hover:text-primary transition-all flex items-center justify-between group shadow-2xs disabled:opacity-50"
                          >
                            <span>{prompt}</span>
                            <ChevronDown className="w-3.5 h-3.5 -rotate-90 opacity-40 group-hover:opacity-100 transition-opacity" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Render Chat Messages */}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                {msg.role === "assistant" && (
                  <div className="w-7 h-7 rounded-md bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm shadow-2xs ${
                    msg.role === "user"
                      ? "bg-primary text-primary-foreground rounded-br-xs"
                      : "bg-white dark:bg-gray-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-gray-700 rounded-bl-xs"
                  }`}
                >
                  <div className="space-y-1">
                    {msg.role === "assistant"
                      ? renderFormattedContent(msg.content)
                      : msg.content}
                  </div>

                  {/* Tools used & fallback model pill badges */}
                  {( (msg.toolsUsed && msg.toolsUsed.length > 0) || (msg.fallbackFrom && msg.modelUsed) || (msg.isError && msg.retryPrompt) ) && (
                    <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-gray-700/60 flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-muted-foreground">
                      <div className="flex flex-wrap items-center gap-1">
                        {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                          <>
                            <Database className="w-3 h-3 text-primary" />
                            <span>Data:</span>
                            {msg.toolsUsed.map((tool) => (
                              <span
                                key={tool}
                                className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-gray-700 font-mono text-[9px] text-slate-700 dark:text-slate-300"
                              >
                                {tool}
                              </span>
                            ))}
                          </>
                        )}
                        {msg.fallbackFrom && msg.modelUsed && (
                          <span className="px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-mono text-[9px]">
                            Fallback: {msg.modelUsed}
                          </span>
                        )}
                      </div>
                      {msg.isError && msg.retryPrompt && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isLoading}
                          onClick={() => handleSendMessage(msg.retryPrompt)}
                          className="h-6 px-2 text-[10px] gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Coba Lagi
                        </Button>
                      )}
                    </div>
                  )}

                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    {msg.role === "assistant" && !msg.isError ? (
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors"
                        title="Salin jawaban"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-600 font-medium">Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    ) : (
                      <span />
                    )}
                    <span
                      className={`text-[9px] ${
                        msg.role === "user" ? "text-primary-foreground/70" : "text-muted-foreground"
                      }`}
                    >
                      {msg.timestamp}
                    </span>
                  </div>
                </div>

                {msg.role === "user" && (
                  <div className="w-7 h-7 rounded-md bg-slate-200 dark:bg-gray-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            ))}

            {/* Loading indicator */}
            {isLoading && (
              <div className="flex gap-2.5 items-start">
                <div className="w-7 h-7 rounded-md bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                  <Bot className="w-4 h-4" />
                </div>
                <div className="bg-white dark:bg-gray-800 border border-slate-200 dark:border-gray-700 rounded-2xl rounded-bl-xs px-4 py-3 shadow-2xs flex items-center gap-2 text-xs text-muted-foreground">
                  <div className="flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-primary animate-bounce [animation-delay:-0.3s]"></span>
                    <span className="w-2 h-2 rounded-full bg-primary animate-bounce [animation-delay:-0.15s]"></span>
                    <span className="w-2 h-2 rounded-full bg-primary animate-bounce"></span>
                  </div>
                  <span className="ml-1 text-[11px]">Memeriksa database inventaris...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {/* Input Footer */}
          <div className="p-3 bg-white dark:bg-gray-900 border-t border-slate-200 dark:border-gray-800">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleSendMessage()
              }}
              className="flex items-center gap-2"
            >
              <Input
                ref={inputRef}
                placeholder={
                  !isAiConfigured && !isSuperAdmin
                    ? "Menunggu konfigurasi Kunci API oleh Super Admin..."
                    : "Tanyakan stok, lab test, tracking PO, conform, atau tooling..."
                }
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                disabled={isLoading || (!isAiConfigured && !isSuperAdmin)}
                className="h-10 text-xs sm:text-sm bg-slate-50 dark:bg-gray-950 border-slate-200 dark:border-gray-800"
              />
              <Button
                type="submit"
                size="icon"
                disabled={isLoading || !inputValue.trim() || (!isAiConfigured && !isSuperAdmin)}
                className="h-10 w-10 shrink-0 bg-primary hover:bg-primary/90"
              >
                <Send className="w-4 h-4" />
              </Button>
            </form>
            <div className="text-[10px] text-center text-muted-foreground mt-1.5 flex items-center justify-center gap-2">
              <span>Model: <strong className="font-mono text-foreground">{savedModel}</strong></span>
              <span>•</span>
              <span>Akses database aman (read-only)</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

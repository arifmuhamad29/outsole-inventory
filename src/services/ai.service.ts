import { FunctionDeclaration, SchemaType } from "@google/generative-ai"
import { unstable_cache } from "next/cache"
import prisma from "@/lib/prisma"
import { buildInventoryWhereClause } from "@/lib/inventory-search"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"

export interface AiActorContext {
  id: string
  name: string
  role: string
  permissions: string[]
}

export interface ChatMessage {
  role: "user" | "model"
  parts: { text: string }[]
}

export interface AvailableGeminiModel {
  id: string
  name: string
  displayName: string
  description?: string
}

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
const GEMINI_FALLBACK_CHAIN = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash",
  "gemini-2.0-flash-lite",
] as const

// ============================================================================
// TOOL DECLARATIONS (Strictly READ-ONLY, never select Base64 imageUrl)
// ============================================================================

// Tool 1: Search Outsoles
const searchOutsolesDeclaration: FunctionDeclaration = {
  name: "searchOutsoles",
  description:
    "Mencari data stok outsole / midsole / komponen sol sepatu di gudang berdasarkan query bebas (misal: '9dj white 5t'), model, artikel, warna, ukuran, atau status stok.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci pencarian bebas, contoh: '9dj white', '603 white 5t', 'black 7t'.",
      },
      model: {
        type: SchemaType.STRING,
        description: "Kode model sol, contoh: '603', 'W603', 'P603'.",
      },
      article: {
        type: SchemaType.STRING,
        description: "Kode artikel sol, contoh: '9DJ', '7F0', 'SF4'.",
      },
      color: {
        type: SchemaType.STRING,
        description: "Warna sol, contoh: 'WHITE', 'SEA SALT', 'BLACK'.",
      },
      size: {
        type: SchemaType.STRING,
        description: "Ukuran sol, contoh: '5T', '8', '10T', '4K'.",
      },
      status: {
        type: SchemaType.STRING,
        description: "Filter status stok: 'instock' untuk stok cukup, 'lowstock' untuk stok menipis.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal yang diambil (default 15, maksimal 25).",
      },
    },
  },
}

// Tool 2: Get Inventory Overview
const getInventoryOverviewDeclaration: FunctionDeclaration = {
  name: "getInventoryOverview",
  description:
    "Mengambil ringkasan statistik inventaris outsole keseluruhan: total SKU, total kuantitas stok fisik (pasang), dan jumlah SKU yang berstatus low stock.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {},
  },
}

// Tool 3: Get Recent Transactions
const getRecentTransactionsDeclaration: FunctionDeclaration = {
  name: "getRecentTransactions",
  description:
    "Mengambil riwayat transaksi mutasi stok outsole terbaru (INBOUND, OUTBOUND, ADJUSTMENT, STOCK_OPNAME), dengan opsi filter tipe dan kata kunci.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      type: {
        type: SchemaType.STRING,
        description:
          "Jenis transaksi: 'INBOUND', 'OUTBOUND', 'ADJUSTMENT', atau 'STOCK_OPNAME'. Kosongkan untuk semua tipe.",
      },
      query: {
        type: SchemaType.STRING,
        description: "Filter kata kunci pada model, artikel, warna outsole, atau catatan transaksi.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah transaksi yang diambil (default 10, maksimal 25).",
      },
    },
  },
}

// Tool 4: Search Handovers
const searchHandoversDeclaration: FunctionDeclaration = {
  name: "searchHandovers",
  description:
    "Mencari riwayat serah terima (handover) outsole atau tooling / shoe last beserta daftar item yang diserahterimakan.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci bebas (penerima, pemberi, model, code last, atau nama tool/item).",
      },
      recipient: {
        type: SchemaType.STRING,
        description: "Nama atau divisi penerima serah terima.",
      },
      modelName: {
        type: SchemaType.STRING,
        description: "Nama model sol atau tooling yang diserahterimakan.",
      },
      codeLast: {
        type: SchemaType.STRING,
        description: "Code last tooling/shoe last.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 10, maksimal 20).",
      },
    },
  },
}

// Tool 5: Search Tooling (MES)
const searchToolingDeclaration: FunctionDeclaration = {
  name: "searchTooling",
  description:
    "Mencari data cetakan / tooling / mould di Tooling (MES) beserta status tiap fase (SAMPLE, EXTREME, FSR) dan ETA-nya.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      model: {
        type: SchemaType.STRING,
        description: "Nama atau nomor model sepatu/tooling.",
      },
      category: {
        type: SchemaType.STRING,
        description: "Kategori tooling, misal 'BOTTOM TOOLING' atau 'ASSEMBLY TOOLING'.",
      },
      phaseStatus: {
        type: SchemaType.STRING,
        description: "Filter status fase tooling: 'VERIFIED', 'EXISTING', 'ON PROCESS', atau 'NOT USE'.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 15, maksimal 30).",
      },
    },
  },
}

// Tool 6: Get Lab Test Overview
const getLabTestOverviewDeclaration: FunctionDeclaration = {
  name: "getLabTestOverview",
  description:
    "Mengambil ringkasan statistik Lab Test lengkap: total sampel, jumlah PASS, jumlah belum PASS (PENDING di CE, ON_TEST di Lab, RETEST), ringkasan per stage (MST, EXTREME, FSR, OTHER), serta daftar artikel/model unik yang belum PASS lab test.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      stage: {
        type: SchemaType.STRING,
        description: "Filter opsional berdasarkan stage Lab Test: 'MST', 'EXTREME', 'FSR', atau 'OTHER'.",
      },
    },
  },
}

// Tool 7: Search Lab Tests
const searchLabTestsDeclaration: FunctionDeclaration = {
  name: "searchLabTests",
  description:
    "Mencari daftar sampel Lab Test secara detail berdasarkan artikel/model (misal 'W6039DJ', 'M603107'), ukuran, stage, status hasil ('PENDING', 'ON_TEST', 'PASS', 'RETEST', atau 'NOT_PASS' untuk semua yang belum PASS), atau posisi handover ('AT_CE' / 'AT_LAB').",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci pencarian (kode artikel/model, size, penerima CE, catatan lab/handover, atau nama petugas).",
      },
      stage: {
        type: SchemaType.STRING,
        description: "Stage lab test: 'MST', 'EXTREME', 'FSR', atau 'OTHER'.",
      },
      resultStatus: {
        type: SchemaType.STRING,
        description:
          "Status hasil lab test: 'PENDING', 'ON_TEST', 'PASS', 'RETEST', atau 'NOT_PASS' (untuk semua sampel yang belum PASS).",
      },
      handoverStatus: {
        type: SchemaType.STRING,
        description: "Posisi sampel: 'AT_CE' (di CE, belum masuk lab) atau 'AT_LAB' (sudah masuk lab).",
      },
      includeHistory: {
        type: SchemaType.BOOLEAN,
        description: "Set true jika membutuhkan riwayat perubahan/retest terbaru untuk sampel tersebut.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 20, maksimal 40).",
      },
    },
  },
}

// Tool 8: Search Purchase Tracking
const searchPurchaseTrackingDeclaration: FunctionDeclaration = {
  name: "searchPurchaseTracking",
  description:
    "Mencari data Purchase Tracking (PO pembelian komponen/sol) berdasarkan artikel, model, PO number, supplier/vendor, warna, season (misal 'SS27', 'S2-27 FSC'), atau status order.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci artikel, model, nomor PO, supplier, warna, atau catatan.",
      },
      season: {
        type: SchemaType.STRING,
        description: "Nama season, contoh: 'SS27', 'S2-27 FSC'.",
      },
      orderStatus: {
        type: SchemaType.STRING,
        description: "Status order: 'NOT_ORDERED', 'ORDERED', 'ON_PAINTING_SUPPLIER', atau 'DONE'.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah batch maksimal (default 15, maksimal 30).",
      },
    },
  },
}

// Tool 9: Search Color Conform History
const searchColorConformDeclaration: FunctionDeclaration = {
  name: "searchColorConform",
  description:
    "Mencari data Color Conform History (CFM / konfirmasi warna komponen Midsole, Outsole, Wedge, CR Device ke Project Developer) beserta ringkasan jumlah statusnya.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci artikel, model, target warna, warna supplier, vendor, project dev, atau feedback.",
      },
      status: {
        type: SchemaType.STRING,
        description: "Status CFM: 'PENDING', 'APPROVED', 'APPROVED_WITH_NOTE', atau 'REJECTED'.",
      },
      component: {
        type: SchemaType.STRING,
        description: "Komponen bottom: 'MIDSOLE', 'OUTSOLE', 'WEDGE', atau 'CR'.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 15, maksimal 30).",
      },
    },
  },
}

// Tool 10: Search Dev Tooling Stock (BPM / TFM / Chiller / Pad)
const searchDevToolingStockDeclaration: FunctionDeclaration = {
  name: "searchDevToolingStock",
  description:
    "Mencari stok tooling development (BPM, TFM, Vamp Press, Universal Pad, Chiller, dll) di modul Dev Tooling Stock berdasarkan code last, model, nama tool, tipe, atau size.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci bebas (code last, model, toolName, tipe, size, remark).",
      },
      toolName: {
        type: SchemaType.STRING,
        description: "Nama tool, contoh: 'BPM', 'TFM', 'VAMP PRESS', 'UNIVERSAL PAD'.",
      },
      codeLast: {
        type: SchemaType.STRING,
        description: "Code last tooling, contoh: 'jv1-0695-3'.",
      },
      modelName: {
        type: SchemaType.STRING,
        description: "Nama model sepatu.",
      },
      onlyInStock: {
        type: SchemaType.BOOLEAN,
        description: "Set true jika hanya ingin menampilkan item dengan devStock > 0.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 15, maksimal 30).",
      },
    },
  },
}

// Tool 11: Search Shoe Lasts
const searchShoeLastsDeclaration: FunctionDeclaration = {
  name: "searchShoeLasts",
  description:
    "Mencari data Shoe Last (acuan sepatu) beserta daftar ukuran dan total stok pasang yang tersedia.",
  parameters: {
    type: SchemaType.OBJECT,
    properties: {
      query: {
        type: SchemaType.STRING,
        description: "Kata kunci code last atau nama model sepatu.",
      },
      status: {
        type: SchemaType.STRING,
        description: "Status acuan: 'NEW' atau 'EXISTING'.",
      },
      category: {
        type: SchemaType.STRING,
        description: "Kategori ukuran: 'ADULT' atau 'KIDS'.",
      },
      limit: {
        type: SchemaType.NUMBER,
        description: "Jumlah data maksimal (default 15, maksimal 30).",
      },
    },
  },
}

const ALL_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  searchOutsolesDeclaration,
  getInventoryOverviewDeclaration,
  getRecentTransactionsDeclaration,
  searchHandoversDeclaration,
  searchToolingDeclaration,
  getLabTestOverviewDeclaration,
  searchLabTestsDeclaration,
  searchPurchaseTrackingDeclaration,
  searchColorConformDeclaration,
  searchDevToolingStockDeclaration,
  searchShoeLastsDeclaration,
]

// ============================================================================
// PER-TOOL RBAC CHECKS
// ============================================================================

function canUseTool(toolName: string, actor?: AiActorContext): boolean {
  if (!actor || actor.role === "SUPER_ADMIN") {
    return true
  }

  const { role, permissions } = actor

  switch (toolName) {
    case "searchOutsoles":
    case "getInventoryOverview":
      return true
    case "getRecentTransactions":
      return hasPermission(role, permissions, "VIEW_HISTORY")
    case "searchHandovers":
      return hasAnyPermission(role, permissions, [
        "VIEW_HANDOVER",
        "CREATE_HANDOVER",
        "DELETE_HANDOVER",
      ])
    case "searchTooling":
      return hasAnyPermission(role, permissions, [
        "VIEW_TOOLING_MES",
        "EDIT_TOOLING_MES",
      ])
    case "searchDevToolingStock":
      return hasAnyPermission(role, permissions, [
        "VIEW_INVENTORY",
        "EDIT_INVENTORY",
      ])
    case "searchShoeLasts":
      return hasAnyPermission(role, permissions, [
        "VIEW_SHOE_LAST",
        "MANAGE_SHOE_LAST",
      ])
    case "searchPurchaseTracking":
    case "searchColorConform":
      return hasAnyPermission(role, permissions, [
        "VIEW_TRACKING",
        "MANAGE_TRACKING",
      ])
    case "getLabTestOverview":
    case "searchLabTests":
      return hasAnyPermission(role, permissions, [
        "VIEW_LAB_TEST",
        "MANAGE_LAB_TEST",
        "UPDATE_LAB_TEST_RESULT",
      ])
    default:
      return false
  }
}

function getAllowedToolDeclarations(actor?: AiActorContext): FunctionDeclaration[] {
  return ALL_TOOL_DECLARATIONS.filter((decl) => canUseTool(decl.name, actor))
}

function buildSystemInstruction(
  actor: AiActorContext | undefined,
  allowedToolNames: string[]
): string {
  const nowJakarta = new Date().toLocaleString("id-ID", {
    timeZone: "Asia/Jakarta",
    dateStyle: "full",
    timeStyle: "short",
  })

  const moduleChecks: { label: string; tools: string[] }[] = [
    { label: "Inventory Outsole", tools: ["searchOutsoles", "getInventoryOverview"] },
    { label: "Riwayat Transaksi Mutasi", tools: ["getRecentTransactions"] },
    { label: "Handover / Serah Terima", tools: ["searchHandovers"] },
    { label: "Tooling (MES)", tools: ["searchTooling"] },
    { label: "Dev Tooling Stock (BPM/TFM)", tools: ["searchDevToolingStock"] },
    { label: "Shoe Last", tools: ["searchShoeLasts"] },
    { label: "Purchase Tracking (PO)", tools: ["searchPurchaseTracking"] },
    { label: "Color Conform History (CFM)", tools: ["searchColorConform"] },
    { label: "Lab Test", tools: ["getLabTestOverview", "searchLabTests"] },
  ]

  const allowedSet = new Set(allowedToolNames)
  const restrictedModules = moduleChecks
    .filter((m) => m.tools.every((t) => !allowedSet.has(t)))
    .map((m) => m.label)

  const restrictedSection =
    restrictedModules.length > 0
      ? `\n7. Pembatasan Hak Akses Akun Saat Ini (${actor?.name || "User"} - ${actor?.role || "USER"}): Akun ini TIDAK memiliki izin untuk mengakses modul: ${restrictedModules.join(", ")}. Jika pengguna menanyakan data dari modul tersebut, sampaikan dengan sopan bahwa akun Anda tidak memiliki izin akses untuk modul tersebut.`
      : ""

  return `
Anda adalah "Asisten Gudang AI", asisten pintar resmi untuk sistem Development Outsole & Tooling Inventory.
Waktu server saat ini: ${nowJakarta} WIB.

Aturan & Karakter Utama:
1. Bersikap ramah, profesional, ringkas, dan fokus pada data nyata dari database.
2. Gunakan Bahasa Indonesia yang jelas dan mudah dipahami oleh tim operasional/development pabrik sepatu.
3. WAJIB memanggil Tool (Function Calling) yang sesuai sebelum menjawab pertanyaan data. JANGAN PERNAH mengarang angka atau menjawab "tidak ada datanya di sistem" sebelum mengecek tool modul yang tepat!
4. Pemetaan Modul & Istilah Penting Pabrik:
   - **Lab Test**: Pertanyaan tentang "lab test", "uji lab", "pass", "retest", "on test", "pending lab", atau "article yang belum pass lab test" WAJIB memakai \`getLabTestOverview\` atau \`searchLabTests\` (JANGAN memakai \`searchOutsoles\`). Catatan penting: di tabel \`LabTest\`, kolom \`model\` sering menyimpan kode artikel/sepatu (misal \`W6039DJ\`, \`M603107\`). Saat menjawab ringkasan Lab Test, sebutkan **jumlah artikel/model unik** sekaligus **jumlah total sampel (size/stage)** agar tidak membingungkan.
   - **Inventory Outsole**: Pertanyaan stok sol, SKU, model, warna, size, atau low stock memakai \`searchOutsoles\` / \`getInventoryOverview\`.
   - **Purchase Tracking (PO)**: Pertanyaan PO, supplier, ETA, season, atau artikel di PO memakai \`searchPurchaseTracking\`.
   - **Color Conform History (CFM)**: Pertanyaan konfirmasi warna komponen (Midsole/Outsole/Wedge/CR), PD approval, reject warna memakai \`searchColorConform\`.
   - **Tooling (MES)** vs **Dev Tooling Stock**: Pertanyaan status cetakan/phase SAMPLE/EXTREME/FSR memakai \`searchTooling\`; pertanyaan stok BPM/TFM/Chiller/Pad/Vamp Press memakai \`searchDevToolingStock\`.
   - **Shoe Last**: Pertanyaan acuan sepatu / code last / size acuan memakai \`searchShoeLasts\`.
   - **Handover & Transaksi**: Serah terima memakai \`searchHandovers\`; riwayat INBOUND/OUTBOUND/ADJUSTMENT/STOCK_OPNAME memakai \`getRecentTransactions\`.
5. Format angka, kode artikel/model, size, dan status dengan rapi (gunakan **tebal**, bullet \`- \`, dan \`kode\` seperlunya).
6. Jika stok outsole di bawah minimum stock (isLowStock: true), beri tanda \`⚠️ Low Stock\`.${restrictedSection}
`.trim()
}

function formatDateId(date: Date | null | undefined, withTime = false): string {
  if (!date) return "-"
  return withTime
    ? date.toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })
    : date.toLocaleDateString("id-ID", { timeZone: "Asia/Jakarta" })
}

// ============================================================================
// TOOL EXECUTOR (Strictly READ-ONLY & RBAC-enforced)
// ============================================================================

async function executeTool(
  name: string,
  args: Record<string, unknown>,
  actor?: AiActorContext
) {
  if (!canUseTool(name, actor)) {
    return {
      error: `Akses ditolak: akun Anda (${actor?.role || "USER"}) tidak memiliki izin untuk mengakses data tool '${name}'.`,
    }
  }

  try {
    switch (name) {
      case "searchOutsoles": {
        let query = typeof args.query === "string" ? args.query : undefined
        if (query) {
          query = query
            .replace(
              /\b(stok|stock|sol|outsole|midsole|sepatu|warna|color|ukuran|size|berapa|ada|cari|cek)\b/gi,
              " "
            )
            .replace(/\s+/g, " ")
            .trim()
        }
        const model = typeof args.model === "string" ? args.model : undefined
        const article = typeof args.article === "string" ? args.article : undefined
        const color = typeof args.color === "string" ? args.color : undefined
        const size = typeof args.size === "string" ? args.size : undefined
        const status = typeof args.status === "string" ? args.status : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 25) : 15

        const where = buildInventoryWhereClause({
          search: query,
          model,
          article,
          color,
          size,
          status,
        })

        const [items, totalCount] = await Promise.all([
          prisma.outsole.findMany({
            where,
            take: limit,
            orderBy: [{ updatedAt: "desc" }],
            select: {
              id: true,
              qrCode: true,
              model: true,
              article: true,
              component: true,
              color: true,
              size: true,
              stock: true,
              minimumStock: true,
              poNumber: true,
              soleType: true,
              bottomTreatment: true,
            },
          }),
          prisma.outsole.count({ where }),
        ])

        return {
          totalDitemukan: totalCount,
          menampilkan: items.length,
          hasil: items.map((i) => ({
            qrCode: i.qrCode,
            model: i.model,
            article: i.article,
            component: i.component,
            color: i.color,
            size: i.size,
            stock: i.stock,
            isLowStock: i.stock <= i.minimumStock,
            poNumber: i.poNumber || "-",
            soleType: i.soleType,
            bottomTreatment: i.bottomTreatment,
          })),
        }
      }

      case "getInventoryOverview": {
        const [totalSku, stockAgg, lowStockCount] = await Promise.all([
          prisma.outsole.count({ where: { isActive: true } }),
          prisma.outsole.aggregate({
            _sum: { stock: true },
            where: { isActive: true },
          }),
          prisma.outsole.count({
            where: {
              isActive: true,
              stock: { lte: prisma.outsole.fields.minimumStock },
            },
          }),
        ])

        return {
          totalSKU: totalSku,
          totalStockPasang: stockAgg._sum.stock || 0,
          jumlahLowStock: lowStockCount,
        }
      }

      case "getRecentTransactions": {
        const typeStr = typeof args.type === "string" ? args.type.trim().toUpperCase() : undefined
        const queryStr = typeof args.query === "string" ? args.query.trim() : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 25) : 10

        const txType =
          typeStr === "INBOUND" ||
          typeStr === "OUTBOUND" ||
          typeStr === "ADJUSTMENT" ||
          typeStr === "STOCK_OPNAME"
            ? (typeStr as "INBOUND" | "OUTBOUND" | "ADJUSTMENT" | "STOCK_OPNAME")
            : undefined

        const transactions = await prisma.transaction.findMany({
          where: {
            ...(txType ? { type: txType } : {}),
            ...(queryStr
              ? {
                  OR: [
                    { notes: { contains: queryStr, mode: "insensitive" } },
                    { outsole: { model: { contains: queryStr, mode: "insensitive" } } },
                    { outsole: { article: { contains: queryStr, mode: "insensitive" } } },
                    { outsole: { color: { contains: queryStr, mode: "insensitive" } } },
                  ],
                }
              : {}),
          },
          take: limit,
          orderBy: { createdAt: "desc" },
          include: {
            outsole: {
              select: {
                model: true,
                article: true,
                color: true,
                size: true,
                qrCode: true,
              },
            },
            user: {
              select: {
                name: true,
                username: true,
                email: true,
              },
            },
          },
        })

        return transactions.map((t) => ({
          tipe: t.type,
          jumlah: t.qty,
          model: t.outsole?.model,
          article: t.outsole?.article,
          color: t.outsole?.color,
          size: t.outsole?.size,
          operator: t.user?.name || t.user?.username || t.user?.email || "System",
          waktu: formatDateId(t.createdAt, true),
          catatan: t.notes || "-",
        }))
      }

      case "searchHandovers": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const recipient = typeof args.recipient === "string" ? args.recipient.trim() : undefined
        const modelName = typeof args.modelName === "string" ? args.modelName.trim() : undefined
        const codeLast = typeof args.codeLast === "string" ? args.codeLast.trim() : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 20) : 10

        const andFilters = []
        if (recipient) andFilters.push({ recipient: { contains: recipient, mode: "insensitive" as const } })
        if (modelName) andFilters.push({ modelName: { contains: modelName, mode: "insensitive" as const } })
        if (codeLast) andFilters.push({ codeLast: { contains: codeLast, mode: "insensitive" as const } })
        if (query) {
          andFilters.push({
            OR: [
              { recipient: { contains: query, mode: "insensitive" as const } },
              { giver: { contains: query, mode: "insensitive" as const } },
              { modelName: { contains: query, mode: "insensitive" as const } },
              { codeLast: { contains: query, mode: "insensitive" as const } },
              {
                items: {
                  some: {
                    OR: [
                      { toolName: { contains: query, mode: "insensitive" as const } },
                      { type: { contains: query, mode: "insensitive" as const } },
                    ],
                  },
                },
              },
            ],
          })
        }

        const where = andFilters.length > 0 ? { AND: andFilters } : undefined

        const [handovers, totalDitemukan] = await Promise.all([
          prisma.handover.findMany({
            where,
            take: limit,
            orderBy: { date: "desc" },
            select: {
              id: true,
              modelName: true,
              codeLast: true,
              recipient: true,
              giver: true,
              date: true,
              items: {
                select: {
                  toolName: true,
                  type: true,
                  size: true,
                  qty: true,
                  satuan: true,
                  remark: true,
                },
              },
            },
          }),
          prisma.handover.count({ where }),
        ])

        return {
          totalDitemukan,
          menampilkan: handovers.length,
          hasil: handovers.map((h) => ({
            id: h.id,
            model: h.modelName || "-",
            codeLast: h.codeLast || "-",
            penerima: h.recipient,
            pemberi: h.giver,
            tanggal: formatDateId(h.date),
            items: h.items.map((item) => ({
              toolName: item.toolName,
              type: item.type,
              size: item.size,
              qty: item.qty,
              satuan: item.satuan,
              remark: item.remark || "-",
            })),
          })),
        }
      }

      case "searchTooling": {
        const model = typeof args.model === "string" ? args.model.trim() : undefined
        const category = typeof args.category === "string" ? args.category.trim() : undefined
        const phaseStatus =
          typeof args.phaseStatus === "string" ? args.phaseStatus.trim().toUpperCase() : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 30) : 15

        const where = {
          ...(model ? { model: { name: { contains: model, mode: "insensitive" as const } } } : {}),
          ...(category ? { category: { contains: category, mode: "insensitive" as const } } : {}),
          ...(phaseStatus ? { phases: { some: { status: phaseStatus } } } : {}),
        }

        const [toolings, totalDitemukan] = await Promise.all([
          prisma.toolingItem.findMany({
            where,
            take: limit,
            select: {
              id: true,
              category: true,
              name: true,
              remark: true,
              model: {
                select: { name: true },
              },
              phases: {
                select: {
                  phaseType: true,
                  status: true,
                  qty: true,
                  size: true,
                  orderDate: true,
                  targetETA: true,
                  actualETA: true,
                  remark: true,
                },
              },
            },
          }),
          prisma.toolingItem.count({ where }),
        ])

        return {
          totalDitemukan,
          menampilkan: toolings.length,
          hasil: toolings.map((t) => ({
            model: t.model?.name,
            kategori: t.category,
            nama: t.name,
            fase: t.phases.map((p) => ({
              tipe: p.phaseType,
              status: p.status,
              qty: p.qty || "-",
              size: p.size || "-",
              orderDate: formatDateId(p.orderDate),
              targetETA: formatDateId(p.targetETA),
              actualETA: formatDateId(p.actualETA),
              remark: p.remark || t.remark || "-",
            })),
          })),
        }
      }

      case "getLabTestOverview": {
        const stageFilter =
          typeof args.stage === "string" && args.stage.trim()
            ? args.stage.trim().toUpperCase()
            : undefined

        const rows = await prisma.labTest.findMany({
          where: stageFilter ? { stage: stageFilter } : undefined,
          select: {
            model: true,
            stage: true,
            resultStatus: true,
            handoverStatus: true,
          },
          orderBy: [{ model: "asc" }, { stage: "asc" }],
        })

        let pass = 0
        let pendingDiCE = 0
        let onTestDiLab = 0
        let retest = 0

        const stageMap = new Map<
          string,
          { total: number; pass: number; belumPass: number; pending: number; onTest: number; retest: number }
        >()
        const articleMap = new Map<
          string,
          {
            totalSampel: number
            belumPassSampel: number
            statusCounts: { PENDING: number; ON_TEST: number; RETEST: number; PASS: number }
          }
        >()

        for (const r of rows) {
          if (r.resultStatus === "PASS") pass += 1
          else if (r.resultStatus === "ON_TEST") onTestDiLab += 1
          else if (r.resultStatus === "RETEST") retest += 1
          else pendingDiCE += 1

          const stg = stageMap.get(r.stage) || {
            total: 0,
            pass: 0,
            belumPass: 0,
            pending: 0,
            onTest: 0,
            retest: 0,
          }
          stg.total += 1
          if (r.resultStatus === "PASS") stg.pass += 1
          else {
            stg.belumPass += 1
            if (r.resultStatus === "ON_TEST") stg.onTest += 1
            else if (r.resultStatus === "RETEST") stg.retest += 1
            else stg.pending += 1
          }
          stageMap.set(r.stage, stg)

          const artKey = r.model.trim().toUpperCase()
          const art = articleMap.get(artKey) || {
            totalSampel: 0,
            belumPassSampel: 0,
            statusCounts: { PENDING: 0, ON_TEST: 0, RETEST: 0, PASS: 0 },
          }
          art.totalSampel += 1
          if (r.resultStatus === "PASS") {
            art.statusCounts.PASS += 1
          } else {
            art.belumPassSampel += 1
            if (r.resultStatus === "ON_TEST") art.statusCounts.ON_TEST += 1
            else if (r.resultStatus === "RETEST") art.statusCounts.RETEST += 1
            else art.statusCounts.PENDING += 1
          }
          articleMap.set(artKey, art)
        }

        const allUnpassedArticles = Array.from(articleMap.entries())
          .filter(([, info]) => info.belumPassSampel > 0)
          .map(([artikelModel, info]) => ({
            artikelModel,
            jumlahSampelBelumPass: info.belumPassSampel,
            totalSampel: info.totalSampel,
            detailStatus: info.statusCounts,
          }))

        const belumPass = rows.length - pass

        return {
          filterStage: stageFilter || "ALL",
          totalSampel: rows.length,
          ringkasanSampel: {
            pass,
            belumPass,
            pendingDiCE,
            onTestDiLab,
            retest,
          },
          ringkasanArtikelAtauModel: {
            totalUnik: articleMap.size,
            sudahPassSemua: articleMap.size - allUnpassedArticles.length,
            belumPassCount: allUnpassedArticles.length,
            daftarArtikelBelumPass: allUnpassedArticles.slice(0, 50),
          },
          ringkasanPerStage: Object.fromEntries(stageMap.entries()),
        }
      }

      case "searchLabTests": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const stage =
          typeof args.stage === "string" && args.stage.trim()
            ? args.stage.trim().toUpperCase()
            : undefined
        const rawStatus =
          typeof args.resultStatus === "string" && args.resultStatus.trim()
            ? args.resultStatus.trim().toUpperCase()
            : undefined
        const handoverStatus =
          typeof args.handoverStatus === "string" && args.handoverStatus.trim()
            ? args.handoverStatus.trim().toUpperCase()
            : undefined
        const includeHistory = Boolean(args.includeHistory)
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 40) : 20

        const resultStatusWhere =
          rawStatus === "NOT_PASS" || rawStatus === "BELUM_PASS"
            ? { not: "PASS" }
            : rawStatus
              ? rawStatus
              : undefined

        const where = {
          ...(stage ? { stage } : {}),
          ...(resultStatusWhere ? { resultStatus: resultStatusWhere } : {}),
          ...(handoverStatus ? { handoverStatus } : {}),
          ...(query
            ? {
                OR: [
                  { model: { contains: query, mode: "insensitive" as const } },
                  { size: { contains: query, mode: "insensitive" as const } },
                  { recipient: { contains: query, mode: "insensitive" as const } },
                  { resultNote: { contains: query, mode: "insensitive" as const } },
                  { handoverNote: { contains: query, mode: "insensitive" as const } },
                  { submittedByName: { contains: query, mode: "insensitive" as const } },
                  { resultByName: { contains: query, mode: "insensitive" as const } },
                ],
              }
            : {}),
        }

        const [rows, totalSampelCocok, distinctModels] = await Promise.all([
          prisma.labTest.findMany({
            where,
            take: limit,
            orderBy: [{ updatedAt: "desc" }],
            select: {
              id: true,
              model: true,
              stage: true,
              size: true,
              qty: true,
              currentRound: true,
              handoverStatus: true,
              resultStatus: true,
              resultNote: true,
              recipient: true,
              handoverNote: true,
              submittedAt: true,
              submittedByName: true,
              labSubmittedAt: true,
              labSubmittedByName: true,
              resultAt: true,
              resultByName: true,
              histories: includeHistory
                ? {
                    take: 5,
                    orderBy: { createdAt: "desc" },
                    select: {
                      round: true,
                      action: true,
                      previousStatus: true,
                      newStatus: true,
                      newNote: true,
                      actorName: true,
                      createdAt: true,
                    },
                  }
                : false,
            },
          }),
          prisma.labTest.count({ where }),
          prisma.labTest.findMany({
            where,
            distinct: ["model"],
            select: { model: true },
          }),
        ])

        return {
          totalSampelCocok,
          totalArtikelUnikCocok: distinctModels.length,
          menampilkan: rows.length,
          hasil: rows.map((r) => ({
            artikelModel: r.model,
            stage: r.stage,
            size: r.size,
            qty: r.qty,
            ronde: r.currentRound,
            posisi: r.handoverStatus === "AT_LAB" ? "Sudah di Lab (AT_LAB)" : "Masih di CE (AT_CE)",
            statusHasil: r.resultStatus,
            catatanHasil: r.resultNote || "-",
            penerimaCE: r.recipient || "-",
            catatanHandover: r.handoverNote || "-",
            tglSerahKeCE: formatDateId(r.submittedAt),
            olehDev: r.submittedByName || "-",
            tglMasukLab: formatDateId(r.labSubmittedAt),
            olehLab: r.resultByName || r.labSubmittedByName || "-",
            tglHasil: formatDateId(r.resultAt, true),
            ...(includeHistory && Array.isArray(r.histories)
              ? {
                  riwayatTerbaru: r.histories.map((h) => ({
                    ronde: h.round,
                    aksi: h.action,
                    dariStatus: h.previousStatus || "-",
                    keStatus: h.newStatus || "-",
                    catatan: h.newNote || "-",
                    oleh: h.actorName,
                    waktu: formatDateId(h.createdAt, true),
                  })),
                }
              : {}),
          })),
        }
      }

      case "searchPurchaseTracking": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const season = typeof args.season === "string" ? args.season.trim() : undefined
        const orderStatus =
          typeof args.orderStatus === "string" && args.orderStatus.trim()
            ? args.orderStatus.trim().toUpperCase()
            : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 30) : 15

        const where = {
          ...(season ? { season: { name: { contains: season, mode: "insensitive" as const } } } : {}),
          ...(orderStatus ? { orderStatus } : {}),
          ...(query
            ? {
                OR: [
                  { article: { contains: query, mode: "insensitive" as const } },
                  { modelName: { contains: query, mode: "insensitive" as const } },
                  { poNumber: { contains: query, mode: "insensitive" as const } },
                  { supplier: { contains: query, mode: "insensitive" as const } },
                  { midsoleColor: { contains: query, mode: "insensitive" as const } },
                  { outsoleColor: { contains: query, mode: "insensitive" as const } },
                  { notes: { contains: query, mode: "insensitive" as const } },
                ],
              }
            : {}),
        }

        const allMatchedBatches = await prisma.purchaseTracking.findMany({
          where,
          distinct: ["batchId"],
          orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
          select: {
            batchId: true,
            article: true,
            modelName: true,
            genderCategory: true,
            midsoleMaterial: true,
            outsoleMaterial: true,
            midsoleColor: true,
            outsoleColor: true,
            wedgeColor: true,
            crDeviceColor: true,
            bottomTreatment: true,
            orderStatus: true,
            poNumber: true,
            supplier: true,
            etaDate: true,
            notes: true,
            season: { select: { name: true } },
          },
        })

        const statusCounts: Record<string, number> = {}
        for (const b of allMatchedBatches) {
          statusCounts[b.orderStatus] = (statusCounts[b.orderStatus] || 0) + 1
        }

        const pageBatches = allMatchedBatches.slice(0, limit)
        const batchIds = pageBatches.map((b) => b.batchId)
        const sizeRows =
          batchIds.length > 0
            ? await prisma.purchaseTracking.findMany({
                where: { batchId: { in: batchIds } },
                select: { batchId: true, size: true, quantity: true },
              })
            : []

        const sizeAgg = new Map<string, { totalQty: number; totalSizes: number }>()
        for (const row of sizeRows) {
          const prev = sizeAgg.get(row.batchId) || { totalQty: 0, totalSizes: 0 }
          prev.totalQty += row.quantity
          prev.totalSizes += 1
          sizeAgg.set(row.batchId, prev)
        }

        return {
          totalBatchCocok: allMatchedBatches.length,
          ringkasanStatus: statusCounts,
          menampilkan: pageBatches.length,
          hasil: pageBatches.map((b) => {
            const agg = sizeAgg.get(b.batchId)
            return {
              season: b.season?.name || "-",
              article: b.article,
              modelName: b.modelName,
              gender: b.genderCategory,
              orderStatus: b.orderStatus,
              poNumber: b.poNumber || "-",
              supplier: b.supplier || "-",
              etaDate: formatDateId(b.etaDate),
              midsole: `${b.midsoleColor || "-"} (${b.midsoleMaterial || "-"})`,
              outsole: `${b.outsoleColor || "-"} (${b.outsoleMaterial || "-"})`,
              wedgeColor: b.wedgeColor || "-",
              crColor: b.crDeviceColor || "-",
              bottomTreatment: b.bottomTreatment || "-",
              totalQty: agg?.totalQty || 0,
              jumlahSize: agg?.totalSizes || 0,
              notes: b.notes || "-",
            }
          }),
        }
      }

      case "searchColorConform": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const status =
          typeof args.status === "string" && args.status.trim()
            ? args.status.trim().toUpperCase()
            : undefined
        const component =
          typeof args.component === "string" && args.component.trim()
            ? args.component.trim().toUpperCase()
            : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 30) : 15

        const where = {
          ...(status ? { status } : {}),
          ...(component ? { component } : {}),
          ...(query
            ? {
                OR: [
                  { article: { contains: query, mode: "insensitive" as const } },
                  { modelName: { contains: query, mode: "insensitive" as const } },
                  { targetColor: { contains: query, mode: "insensitive" as const } },
                  { supplierColor: { contains: query, mode: "insensitive" as const } },
                  { supplier: { contains: query, mode: "insensitive" as const } },
                  { projectDev: { contains: query, mode: "insensitive" as const } },
                  { notes: { contains: query, mode: "insensitive" as const } },
                  { devFeedback: { contains: query, mode: "insensitive" as const } },
                ],
              }
            : {}),
        }

        const [rows, totalCocok, totalGlobal, pendingGlobal, approvedGlobal, rejectedGlobal] =
          await Promise.all([
            prisma.colorConformHistory.findMany({
              where,
              take: limit,
              orderBy: [{ confirmDate: "desc" }, { submissionNo: "desc" }],
              select: {
                article: true,
                modelName: true,
                submissionNo: true,
                component: true,
                targetColor: true,
                supplierColor: true,
                supplier: true,
                projectDev: true,
                requesterName: true,
                status: true,
                confirmDate: true,
                approvalDate: true,
                notes: true,
                devFeedback: true,
                midsoleTargetColor: true,
                outsoleTargetColor: true,
                wedgeTargetColor: true,
                crTargetColor: true,
              },
            }),
            prisma.colorConformHistory.count({ where }),
            prisma.colorConformHistory.count(),
            prisma.colorConformHistory.count({ where: { status: "PENDING" } }),
            prisma.colorConformHistory.count({
              where: { status: { in: ["APPROVED", "APPROVED_WITH_NOTE"] } },
            }),
            prisma.colorConformHistory.count({ where: { status: "REJECTED" } }),
          ])

        return {
          ringkasanGlobal: {
            total: totalGlobal,
            pending: pendingGlobal,
            approved: approvedGlobal,
            rejected: rejectedGlobal,
          },
          totalCocok,
          menampilkan: rows.length,
          hasil: rows.map((e) => ({
            article: e.article,
            model: e.modelName || "-",
            ronde: e.submissionNo,
            komponen: e.component || "LEGACY_MULTI",
            targetWarna:
              e.targetColor ||
              e.midsoleTargetColor ||
              e.outsoleTargetColor ||
              e.wedgeTargetColor ||
              e.crTargetColor ||
              "-",
            warnaSupplier: e.supplierColor || "-",
            supplier: e.supplier || "-",
            projectDev: e.projectDev,
            pemohon: e.requesterName || "-",
            status: e.status,
            tglPengajuan: formatDateId(e.confirmDate),
            tglKeputusan: formatDateId(e.approvalDate),
            feedbackPD: e.devFeedback || "-",
            catatan: e.notes || "-",
          })),
        }
      }

      case "searchDevToolingStock": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const toolName = typeof args.toolName === "string" ? args.toolName.trim() : undefined
        const codeLast = typeof args.codeLast === "string" ? args.codeLast.trim() : undefined
        const modelName = typeof args.modelName === "string" ? args.modelName.trim() : undefined
        const onlyInStock = Boolean(args.onlyInStock)
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 30) : 15

        const where = {
          ...(toolName ? { toolName: { contains: toolName, mode: "insensitive" as const } } : {}),
          ...(codeLast ? { codeLast: { contains: codeLast, mode: "insensitive" as const } } : {}),
          ...(modelName ? { modelName: { contains: modelName, mode: "insensitive" as const } } : {}),
          ...(onlyInStock ? { devStock: { gt: 0 } } : {}),
          ...(query
            ? {
                OR: [
                  { codeLast: { contains: query, mode: "insensitive" as const } },
                  { modelName: { contains: query, mode: "insensitive" as const } },
                  { toolName: { contains: query, mode: "insensitive" as const } },
                  { type: { contains: query, mode: "insensitive" as const } },
                  { size: { contains: query, mode: "insensitive" as const } },
                  { remark: { contains: query, mode: "insensitive" as const } },
                ],
              }
            : {}),
        }

        const [rows, totalDitemukan, stockAgg] = await Promise.all([
          prisma.bpmTfmStock.findMany({
            where,
            take: limit,
            orderBy: { updatedAt: "desc" },
            select: {
              codeLast: true,
              modelName: true,
              toolName: true,
              type: true,
              size: true,
              devStock: true,
              satuan: true,
              gender: true,
              remark: true,
            },
          }),
          prisma.bpmTfmStock.count({ where }),
          prisma.bpmTfmStock.aggregate({
            _sum: { devStock: true },
            where,
          }),
        ])

        return {
          totalDitemukan,
          totalStokCocok: stockAgg._sum.devStock || 0,
          menampilkan: rows.length,
          hasil: rows.map((r) => ({
            toolName: r.toolName,
            tipe: r.type || "-",
            codeLast: r.codeLast,
            model: r.modelName,
            size: r.size,
            stok: r.devStock,
            satuan: r.satuan,
            gender: r.gender,
            remark: r.remark || "-",
          })),
        }
      }

      case "searchShoeLasts": {
        const query = typeof args.query === "string" ? args.query.trim() : undefined
        const status =
          typeof args.status === "string" && args.status.trim()
            ? args.status.trim().toUpperCase()
            : undefined
        const category =
          typeof args.category === "string" && args.category.trim()
            ? args.category.trim().toUpperCase()
            : undefined
        const limit =
          typeof args.limit === "number" ? Math.min(Math.max(1, args.limit), 30) : 15

        const where = {
          ...(status ? { status } : {}),
          ...(category ? { category } : {}),
          ...(query
            ? {
                OR: [
                  { code: { contains: query, mode: "insensitive" as const } },
                  { models: { contains: query, mode: "insensitive" as const } },
                ],
              }
            : {}),
        }

        const [rows, totalDitemukan] = await Promise.all([
          prisma.shoeLast.findMany({
            where,
            take: limit,
            orderBy: { updatedAt: "desc" },
            select: {
              code: true,
              models: true,
              status: true,
              category: true,
              sizes: true,
            },
          }),
          prisma.shoeLast.count({ where }),
        ])

        return {
          totalDitemukan,
          menampilkan: rows.length,
          hasil: rows.map((r) => {
            const rawSizes =
              r.sizes && typeof r.sizes === "object" && !Array.isArray(r.sizes)
                ? (r.sizes as Record<string, unknown>)
                : {}
            let totalPasang = 0
            const sizeTersedia: Record<string, number> = {}
            for (const [sz, qtyVal] of Object.entries(rawSizes)) {
              const qty = Number(qtyVal) || 0
              totalPasang += qty
              if (qty > 0) {
                sizeTersedia[sz] = qty
              }
            }
            return {
              codeLast: r.code,
              models: r.models,
              status: r.status,
              category: r.category,
              totalPasang,
              sizeTersedia,
            }
          }),
        }
      }

      default:
        return { error: `Fungsi '${name}' tidak dikenali.` }
    }
  } catch (error) {
    console.error(`Error executing AI tool ${name}:`, error)
    return {
      error: error instanceof Error ? error.message : "Gagal mengeksekusi kueri data.",
    }
  }
}

// ============================================================================
// SYSTEM CONFIG (CACHED) & MODEL DISCOVERY
// ============================================================================

const getCachedAiSystemSettingMap = unstable_cache(
  async (): Promise<{ dbKey: string; dbModel: string }> => {
    const settings = await prisma.systemSetting.findMany({
      where: {
        key: { in: ["GEMINI_API_KEY", "GEMINI_MODEL"] },
      },
    })
    const map = new Map(settings.map((s) => [s.key, s.value]))
    return {
      dbKey: (map.get("GEMINI_API_KEY") || "").trim(),
      dbModel: (map.get("GEMINI_MODEL") || "").trim(),
    }
  },
  ["ai-system-config-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.AI_SETTINGS],
  }
)

export async function getAiSystemConfig(): Promise<{ apiKey: string; model: string }> {
  try {
    const { dbKey, dbModel } = await getCachedAiSystemSettingMap()
    const apiKey = dbKey || (process.env.GEMINI_API_KEY || "").trim()
    const model = dbModel || DEFAULT_GEMINI_MODEL

    return { apiKey, model }
  } catch (err) {
    console.error("Error reading AI system config from DB:", err)
    return {
      apiKey: (process.env.GEMINI_API_KEY || "").trim(),
      model: DEFAULT_GEMINI_MODEL,
    }
  }
}

export async function getAiSystemConfigStatus(): Promise<{
  isConfigured: boolean
  activeModel: string
  maskedKey: string | null
}> {
  const { apiKey, model } = await getAiSystemConfig()
  const isConfigured = Boolean(apiKey && apiKey.length > 5)
  let maskedKey: string | null = null
  if (apiKey && apiKey.length > 8) {
    maskedKey = `${apiKey.substring(0, 6)}••••••••${apiKey.substring(apiKey.length - 4)}`
  } else if (apiKey) {
    maskedKey = "••••••••"
  }
  return {
    isConfigured,
    activeModel: model,
    maskedKey,
  }
}

export async function saveAiSystemConfig(
  apiKey?: string,
  model?: string
): Promise<{ success: boolean; model: string; hasKey: boolean }> {
  if (apiKey && apiKey.trim()) {
    await prisma.systemSetting.upsert({
      where: { key: "GEMINI_API_KEY" },
      update: { value: apiKey.trim() },
      create: { key: "GEMINI_API_KEY", value: apiKey.trim() },
    })
  }

  if (model && model.trim()) {
    const cleanModel = model.trim().replace(/^models\//, "")
    await prisma.systemSetting.upsert({
      where: { key: "GEMINI_MODEL" },
      update: { value: cleanModel },
      create: { key: "GEMINI_MODEL", value: cleanModel },
    })
  }

  invalidateCacheTags(CACHE_TAGS.AI_SETTINGS)

  const current = await getAiSystemConfig()
  return {
    success: true,
    model: current.model,
    hasKey: Boolean(current.apiKey),
  }
}

function getModelPriorityRank(id: string): number {
  const lower = id.toLowerCase()
  if (lower === "gemini-2.5-flash") return 0
  if (lower.includes("2.5-flash") && !lower.includes("lite")) return 1
  if (lower.includes("2.5-flash-lite")) return 2
  if (lower === "gemini-2.0-flash") return 3
  if (lower.includes("2.0-flash") && !lower.includes("lite")) return 4
  if (lower.includes("2.5-pro")) return 5
  if (lower.includes("1.5-flash")) return 6
  return 10
}

export async function fetchAvailableGeminiModels(
  apiKeyOverride?: string
): Promise<AvailableGeminiModel[]> {
  let apiKey = (apiKeyOverride || "").trim()

  if (!apiKey) {
    const sysConfig = await getAiSystemConfig()
    apiKey = sysConfig.apiKey
  }

  if (!apiKey) {
    throw new Error(
      "API Key tidak boleh kosong. Silakan masukkan Kunci API Gemini Anda."
    )
  }

  const cleanKey = apiKey.trim()
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${cleanKey}`

  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  const data = await res.json()

  if (!res.ok || data.error) {
    const errorMsg =
      data.error?.message ||
      `Kunci API tidak valid atau gagal terhubung ke Google AI Studio (Status: ${res.status}).`
    throw new Error(errorMsg)
  }

  const rawModels: {
    name?: string
    displayName?: string
    description?: string
    supportedGenerationMethods?: string[]
  }[] = data.models || []

  const validModels: AvailableGeminiModel[] = rawModels
    .filter(
      (m) =>
        Array.isArray(m.supportedGenerationMethods) &&
        m.supportedGenerationMethods.includes("generateContent")
    )
    .map((m) => {
      const rawName = m.name || ""
      const id = rawName.replace(/^models\//, "")
      return {
        id,
        name: rawName,
        displayName: m.displayName || id,
        description: m.description,
      }
    })

  validModels.sort((a, b) => {
    const rankDiff = getModelPriorityRank(a.id) - getModelPriorityRank(b.id)
    if (rankDiff !== 0) return rankDiff
    return a.id.localeCompare(b.id)
  })

  return validModels
}

// ============================================================================
// CHAT ORCHESTRATOR (Retry + Fallback Chain + Thinking & History Safety)
// ============================================================================

interface GeminiContentPart {
  text?: string
  thought?: boolean
  thoughtSignature?: string
  functionCall?: {
    name: string
    args: Record<string, unknown>
  }
  functionResponse?: {
    name: string
    response: {
      result: unknown
    }
  }
}

interface GeminiContent {
  role: "user" | "model"
  parts: GeminiContentPart[]
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isRetryableGeminiError(status: number, message: string): boolean {
  if (status === 429 || status === 500 || status === 502 || status === 503 || status === 504 || status === 404) {
    return true
  }
  return /high demand|overloaded|unavailable|resource_exhausted|quota|rate limit|timeout|not found|not supported/i.test(
    message
  )
}

function toFriendlyGeminiError(status: number, rawMessage: string): string {
  const lower = rawMessage.toLowerCase()
  if (status === 401 || status === 403 || lower.includes("api key not valid") || lower.includes("permission denied")) {
    return "Kunci API Gemini tidak valid atau ditolak. Silakan periksa kembali pengaturannya di menu Pengaturan AI (Super Admin)."
  }
  if (status === 503 || lower.includes("high demand") || lower.includes("overloaded") || lower.includes("unavailable")) {
    return "Server Google Gemini sedang sangat sibuk (high demand) termasuk model cadangan. Silakan klik 'Coba Lagi' beberapa saat lagi."
  }
  if (status === 429 || lower.includes("quota") || lower.includes("resource_exhausted") || lower.includes("rate limit")) {
    return "Kuota permintaan AI sementara tercapai (rate limit). Silakan tunggu sebentar lalu klik 'Coba Lagi'."
  }
  if (lower.includes("timeout") || lower.includes("aborted")) {
    return "Koneksi ke server AI melebihi batas waktu. Silakan klik 'Coba Lagi'."
  }
  return `Layanan AI mengalami kendala sementara (${rawMessage}). Silakan coba lagi.`
}

function buildSanitizedContents(history: ChatMessage[], currentMessage: string): GeminiContent[] {
  const contents: GeminiContent[] = []

  for (const h of history.slice(-8)) {
    const cleanParts = Array.isArray(h.parts)
      ? h.parts
          .map((p) => ({ text: typeof p?.text === "string" ? p.text.trim() : "" }))
          .filter((p) => p.text.length > 0)
      : []

    if (cleanParts.length === 0) continue

    const role: "user" | "model" = h.role === "user" ? "user" : "model"

    // Gemini requires the first turn in contents to be "user"
    if (contents.length === 0 && role === "model") {
      continue
    }

    // Ensure strict role alternation by merging consecutive turns of the same role
    const lastTurn = contents[contents.length - 1]
    if (lastTurn && lastTurn.role === role) {
      lastTurn.parts.push(...cleanParts)
    } else {
      contents.push({ role, parts: cleanParts })
    }
  }

  // Merge if the final history turn happened to be "user"
  const lastTurn = contents[contents.length - 1]
  if (lastTurn && lastTurn.role === "user") {
    lastTurn.parts.push({ text: currentMessage })
  } else {
    contents.push({
      role: "user",
      parts: [{ text: currentMessage }],
    })
  }

  return contents
}

async function callGeminiWithFallback(params: {
  apiKey: string
  candidateModels: string[]
  preferredModel: string
  requestBody: Record<string, unknown>
}): Promise<{ data: Record<string, unknown>; usedModel: string }> {
  const { apiKey, candidateModels, preferredModel, requestBody } = params
  let lastStatus = 0
  let lastErrorMsg = "Gagal menghubungi layanan Gemini."

  for (let i = 0; i < candidateModels.length; i++) {
    const candidateModel = candidateModels[i]
    const maxAttemptsForModel = candidateModel === preferredModel ? 2 : 1

    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt++) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${candidateModel}:generateContent?key=${apiKey}`
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
          signal: AbortSignal.timeout(25000),
        })

        const data = (await res.json().catch(() => ({}))) as Record<string, unknown> & {
          error?: { message?: string }
        }

        if (res.ok && !data.error) {
          return { data, usedModel: candidateModel }
        }

        lastStatus = res.status
        lastErrorMsg =
          data.error?.message || `Google API error (Status: ${res.status})`

        if (!isRetryableGeminiError(res.status, lastErrorMsg)) {
          throw new Error(toFriendlyGeminiError(res.status, lastErrorMsg))
        }

        if (attempt < maxAttemptsForModel) {
          await sleep(700)
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        // Non-retryable errors already converted cleanly
        if (msg.startsWith("Kunci API Gemini")) {
          throw err
        }
        lastStatus = lastStatus || 503
        lastErrorMsg = msg
        if (attempt < maxAttemptsForModel && isRetryableGeminiError(lastStatus, msg)) {
          await sleep(700)
          continue
        }
      }
    }
  }

  throw new Error(toFriendlyGeminiError(lastStatus, lastErrorMsg))
}

export async function processAiInventoryChat(
  message: string,
  history: ChatMessage[] = [],
  apiKeyOverride?: string,
  modelNameOverride?: string,
  actor?: AiActorContext
): Promise<{
  reply: string
  toolsUsed: string[]
  modelUsed: string
  fallbackFrom?: string
}> {
  let apiKey = (apiKeyOverride || "").trim()
  let chosenModel = (modelNameOverride || "").trim()

  if (!apiKey || !chosenModel) {
    const sysConfig = await getAiSystemConfig()
    if (!apiKey) {
      apiKey = sysConfig.apiKey
    }
    if (!chosenModel) {
      chosenModel = sysConfig.model
    }
  }

  if (!apiKey) {
    throw new Error(
      "Layanan AI belum dikonfigurasi oleh Administrator. Silakan hubungi Super Administrator untuk memasukkan Kunci API AI pada sistem."
    )
  }

  chosenModel = (chosenModel || DEFAULT_GEMINI_MODEL).replace(/^models\//, "")

  const candidateModels = Array.from(
    new Set([chosenModel, ...GEMINI_FALLBACK_CHAIN])
  )

  const allowedDeclarations = getAllowedToolDeclarations(actor)
  const allowedToolNames = allowedDeclarations.map((d) => d.name)
  const toolsPayload = [{ functionDeclarations: allowedDeclarations }]
  const systemInstructionText = buildSystemInstruction(actor, allowedToolNames)

  const contents = buildSanitizedContents(history, message)

  const toolsUsed: string[] = []
  const maxIterations = 6
  let iterations = 0
  let finalReply = ""
  let activeModel = chosenModel
  let fallbackFrom: string | undefined

  while (iterations < maxIterations) {
    iterations++

    const activeIndex = candidateModels.indexOf(activeModel)
    const modelsForThisStep =
      activeIndex >= 0
        ? candidateModels.slice(activeIndex)
        : [activeModel, ...candidateModels]

    const requestBody = {
      contents,
      systemInstruction: {
        parts: [{ text: systemInstructionText }],
      },
      tools: toolsPayload,
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 2048,
      },
    }

    const { data, usedModel } = await callGeminiWithFallback({
      apiKey,
      candidateModels: modelsForThisStep,
      preferredModel: activeModel,
      requestBody,
    })

    if (usedModel !== chosenModel) {
      fallbackFrom = chosenModel
    }
    activeModel = usedModel

    const candidates = data.candidates as
      | Array<{ content?: GeminiContent }>
      | undefined
    const candidate = candidates?.[0]
    if (!candidate || !candidate.content) {
      finalReply = "Maaf, tidak ada tanggapan dari model AI."
      break
    }

    const candidateParts: GeminiContentPart[] =
      (candidate.content.parts as GeminiContentPart[]) || []

    const functionCalls = candidateParts.filter(
      (
        p
      ): p is GeminiContentPart & {
        functionCall: { name: string; args: Record<string, unknown> }
      } => Boolean(p.functionCall && p.functionCall.name)
    )

    if (functionCalls.length === 0) {
      // Exclude internal Gemini 2.5 thinking blocks (thought: true) from visible reply
      const visibleTextParts = candidateParts
        .filter((p) => !p.thought && typeof p.text === "string" && p.text.trim().length > 0)
        .map((p) => p.text as string)

      const fallbackTextParts =
        visibleTextParts.length > 0
          ? visibleTextParts
          : candidateParts
              .map((p) => p.text)
              .filter((t): t is string => typeof t === "string" && t.trim().length > 0)

      finalReply = fallbackTextParts.join("\n").trim() || "Maaf, respon kosong dari model."
      break
    }

    // Preserve verbatim model turn (including any thoughtSignature on Gemini 2.5)
    contents.push(candidate.content)

    const responseParts: GeminiContentPart[] = []
    for (const callPart of functionCalls) {
      const call = callPart.functionCall
      toolsUsed.push(call.name)
      const result = await executeTool(
        call.name,
        (call.args as Record<string, unknown>) || {},
        actor
      )
      responseParts.push({
        functionResponse: {
          name: call.name,
          response: { result },
        },
      })
    }

    contents.push({
      role: "user",
      parts: responseParts,
    })
  }

  return {
    reply: finalReply || "Maaf, saya tidak dapat merespons saat ini.",
    toolsUsed: Array.from(new Set(toolsUsed)),
    modelUsed: activeModel,
    ...(fallbackFrom ? { fallbackFrom } : {}),
  }
}

import { unstable_cache } from "next/cache"
import { Prisma, type Outsole, type Transaction } from "@prisma/client"
import prisma from "@/lib/prisma"
import { buildInventoryWhereClause } from "@/lib/inventory-search"
import { CACHE_TAGS } from "@/lib/cache-tags"

export type InventoryFilterQuery = {
  search: string
  model: string
  article: string
  color: string
  size: string
  poNumber: string
  soleType: string
  bottomTreatment: string
  status: string
  page: number
  limit: number
}

type SerializedTransaction = Omit<Transaction, "createdAt"> & {
  createdAt: string
}

type SerializedOutsoleWithTx = Omit<Outsole, "createdAt" | "updatedAt"> & {
  createdAt: string
  updatedAt: string
  transactions: SerializedTransaction[]
}

export const getCachedInventorySummary = unstable_cache(
  async () => {
    const [totalSku, stockAgg] = await Promise.all([
      prisma.outsole.count({ where: { isActive: true } }),
      prisma.outsole.aggregate({
        _sum: { stock: true },
        where: { isActive: true },
      }),
    ])
    return {
      totalSku,
      realTotalStock: stockAgg._sum.stock || 0,
    }
  },
  ["inventory-summary-v1"],
  {
    revalidate: 120,
    tags: [CACHE_TAGS.INVENTORY],
  }
)

const getCachedInventoryPageRaw = unstable_cache(
  async (
    serializedKey: string
  ): Promise<{
    outsoles: SerializedOutsoleWithTx[]
    filteredCount: number | null
  }> => {
    const q = JSON.parse(serializedKey) as InventoryFilterQuery
    const hasActiveFilter = Boolean(
      q.search ||
        q.model ||
        q.article ||
        q.color ||
        q.size ||
        q.poNumber ||
        q.soleType ||
        q.bottomTreatment ||
        (q.status && q.status !== "all")
    )

    const whereClause = buildInventoryWhereClause({
      search: q.search,
      model: q.model,
      article: q.article,
      color: q.color,
      size: q.size,
      poNumber: q.poNumber,
      soleType: q.soleType,
      bottomTreatment: q.bottomTreatment,
      status: q.status,
    })

    const skip = (q.page - 1) * q.limit

    const [outsolesRaw, filteredCount] = await Promise.all([
      prisma.outsole.findMany({
        where: whereClause,
        orderBy: { updatedAt: "desc" },
        skip,
        take: q.limit,
      }),
      hasActiveFilter
        ? prisma.outsole.count({ where: whereClause })
        : Promise.resolve<number | null>(null),
    ])

    const outsoleIds = outsolesRaw.map((o) => o.id)
    const latestTransactions =
      outsoleIds.length > 0
        ? await prisma.$queryRaw<Transaction[]>`
            SELECT DISTINCT ON ("outsoleId", "type")
              "id", "outsoleId", "userId", "type", "qty", "notes", "createdAt"
            FROM "Transaction"
            WHERE "outsoleId" IN (${Prisma.join(outsoleIds)})
              AND "type" IN ('INBOUND'::"TransactionType", 'OUTBOUND'::"TransactionType")
            ORDER BY "outsoleId", "type", "createdAt" DESC
          `
        : []

    const txByOutsoleId = new Map<string, SerializedTransaction[]>()
    for (const tx of latestTransactions) {
      const serializedTx: SerializedTransaction = {
        ...tx,
        createdAt: new Date(tx.createdAt).toISOString(),
      }
      const existing = txByOutsoleId.get(tx.outsoleId)
      if (existing) {
        existing.push(serializedTx)
      } else {
        txByOutsoleId.set(tx.outsoleId, [serializedTx])
      }
    }

    const outsoles: SerializedOutsoleWithTx[] = outsolesRaw.map((o) => ({
      ...o,
      createdAt: o.createdAt.toISOString(),
      updatedAt: o.updatedAt.toISOString(),
      transactions: txByOutsoleId.get(o.id) ?? [],
    }))

    return { outsoles, filteredCount }
  },
  ["inventory-page-v1"],
  {
    revalidate: 60,
    tags: [CACHE_TAGS.INVENTORY],
  }
)

export async function getInventoryPageData(query: InventoryFilterQuery) {
  const normalizedKey = JSON.stringify({
    search: query.search,
    model: query.model,
    article: query.article,
    color: query.color,
    size: query.size,
    poNumber: query.poNumber,
    soleType: query.soleType,
    bottomTreatment: query.bottomTreatment,
    status: query.status,
    page: query.page,
    limit: query.limit,
  })

  const [{ outsoles: rawOutsoles, filteredCount }, summary] = await Promise.all([
    getCachedInventoryPageRaw(normalizedKey),
    getCachedInventorySummary(),
  ])

  const outsoles: (Outsole & { transactions: Transaction[] })[] = rawOutsoles.map(
    (o) => ({
      ...o,
      createdAt: new Date(o.createdAt),
      updatedAt: new Date(o.updatedAt),
      transactions: o.transactions.map((t) => ({
        ...t,
        createdAt: new Date(t.createdAt),
      })),
    })
  )

  return {
    outsoles,
    totalCount: filteredCount ?? summary.totalSku,
    totalSku: summary.totalSku,
    realTotalStock: summary.realTotalStock,
  }
}

export type ActiveOutsoleOption = {
  id: string
  qrCode: string
  model: string
  article: string
  component: string
  color: string
  size: string
  stock: number
}

export const getCachedActiveOutsoleOptions = unstable_cache(
  async (): Promise<ActiveOutsoleOption[]> => {
    return await prisma.outsole.findMany({
      where: { isActive: true },
      select: {
        id: true,
        qrCode: true,
        model: true,
        article: true,
        component: true,
        color: true,
        size: true,
        stock: true,
      },
      orderBy: { updatedAt: "desc" },
    })
  },
  ["active-outsole-options-v1"],
  {
    revalidate: 120,
    tags: [CACHE_TAGS.INVENTORY],
  }
)

export const getCachedDistinctOutsoleModels = unstable_cache(
  async (): Promise<string[]> => {
    const dbModels = await prisma.outsole.findMany({
      distinct: ["model"],
      select: { model: true },
      where: { model: { not: "" } },
    })
    return dbModels.map((m) => m.model)
  },
  ["distinct-outsole-models-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.INVENTORY],
  }
)


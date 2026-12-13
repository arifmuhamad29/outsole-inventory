import { unstable_cache } from "next/cache"
import prisma from "@/lib/prisma"
import { CACHE_TAGS } from "@/lib/cache-tags"

const getCachedHandoversRaw = unstable_cache(
  async () => {
    const handovers = await prisma.handover.findMany({
      include: {
        items: true,
      },
      orderBy: {
        date: "desc",
      },
    })

    return handovers.map((h) => ({
      ...h,
      date: h.date.toISOString(),
      createdAt: h.createdAt.toISOString(),
      updatedAt: h.updatedAt.toISOString(),
      items: h.items.map((item) => ({
        ...item,
        createdAt: item.createdAt.toISOString(),
        updatedAt: item.updatedAt.toISOString(),
      })),
    }))
  },
  ["handovers-list-v1"],
  {
    revalidate: 120,
    tags: [CACHE_TAGS.HANDOVER],
  }
)

export async function getCachedHandovers(orderBy: "date" | "createdAt" = "date") {
  const rows = await getCachedHandoversRaw()
  const hydrated = rows.map((h) => ({
    ...h,
    date: new Date(h.date),
    createdAt: new Date(h.createdAt),
    updatedAt: new Date(h.updatedAt),
    items: h.items.map((item) => ({
      ...item,
      createdAt: new Date(item.createdAt),
      updatedAt: new Date(item.updatedAt),
    })),
  }))

  if (orderBy === "createdAt") {
    hydrated.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  }

  return hydrated
}


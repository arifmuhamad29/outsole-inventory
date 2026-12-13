"use server"

import { unstable_cache } from "next/cache"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { CACHE_TAGS } from "@/lib/cache-tags"
import prisma from "@/lib/prisma"

const getCachedToolingModelsRaw = unstable_cache(
  async () => {
    const models = await prisma.shoeModel.findMany({
      include: {
        toolingItems: {
          include: {
            phases: true,
          },
          orderBy: {
            sortOrder: "asc",
          },
        },
      },
      orderBy: {
        name: "asc",
      },
    })

    return models.map((m) => ({
      ...m,
      lastUpdated: m.lastUpdated.toISOString(),
      toolingItems: m.toolingItems.map((item) => ({
        ...item,
        phases: item.phases.map((p) => ({
          ...p,
          orderDate: p.orderDate ? p.orderDate.toISOString() : null,
          targetETA: p.targetETA ? p.targetETA.toISOString() : null,
          actualETA: p.actualETA ? p.actualETA.toISOString() : null,
        })),
      })),
    }))
  },
  ["tooling-models-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.TOOLING],
  }
)

export async function getToolingModels() {
  const user = await getLiveSessionUser()
  if (!user) {
    throw new Error("Unauthorized")
  }

  const models = await getCachedToolingModelsRaw()
  return models.map((m) => ({
    ...m,
    lastUpdated: new Date(m.lastUpdated),
    toolingItems: m.toolingItems.map((item) => ({
      ...item,
      phases: item.phases.map((p) => ({
        ...p,
        orderDate: p.orderDate ? new Date(p.orderDate) : null,
        targetETA: p.targetETA ? new Date(p.targetETA) : null,
        actualETA: p.actualETA ? new Date(p.actualETA) : null,
      })),
    })),
  }))
}

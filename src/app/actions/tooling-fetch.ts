"use server"

import { getLiveSessionUser } from "@/lib/auth-guard"
import prisma from "@/lib/prisma"

export async function getToolingModels() {
  const user = await getLiveSessionUser()
  if (!user) {
    throw new Error("Unauthorized")
  }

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

  return models
}

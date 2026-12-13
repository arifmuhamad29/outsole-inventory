import { cache } from "react"
import { unstable_cache } from "next/cache"
import { auth } from "@/lib/auth"
import prisma from "@/lib/prisma"
import { CACHE_TAGS } from "@/lib/cache-tags"
import { hasAnyPermission, hasPermission, type PermissionId } from "@/lib/permissions"

export type LiveSessionUser = {
  id: string
  name: string
  username: string
  role: string
  permissions: string[]
  sessionVersion: number
}

export type CachedUserAuthRecord = LiveSessionUser & {
  isDeleted: boolean
}

export const getCachedUserAuthRecord = unstable_cache(
  async (userId: string): Promise<CachedUserAuthRecord | null> => {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        username: true,
        role: true,
        permissions: true,
        isDeleted: true,
        sessionVersion: true,
      },
    })

    if (!user) {
      return null
    }

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      role: user.role,
      permissions: user.permissions || [],
      isDeleted: user.isDeleted,
      sessionVersion: user.sessionVersion,
    }
  },
  ["auth-live-user-v1"],
  {
    revalidate: 60,
    tags: [CACHE_TAGS.USERS],
  }
)

export const getLiveSessionUser = cache(async (): Promise<LiveSessionUser | null> => {
  const session = await auth()
  if (!session?.user?.id) {
    return null
  }

  const user = await getCachedUserAuthRecord(session.user.id)

  if (!user || user.isDeleted) {
    return null
  }

  if (
    session.user.sessionVersion !== undefined &&
    user.sessionVersion !== session.user.sessionVersion
  ) {
    return null
  }

  return {
    id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    permissions: user.permissions,
    sessionVersion: user.sessionVersion,
  }
})

export async function requirePermission(
  required: PermissionId | readonly PermissionId[]
): Promise<{ ok: true; user: LiveSessionUser } | { ok: false; message: string }> {
  const user = await getLiveSessionUser()
  if (!user) {
    return {
      ok: false,
      message: "Unauthorized. Sesi tidak valid atau telah berakhir, silakan login kembali.",
    }
  }

  const allowed = Array.isArray(required)
    ? hasAnyPermission(user.role, user.permissions, required)
    : hasPermission(user.role, user.permissions, required as PermissionId)

  if (!allowed) {
    return {
      ok: false,
      message: "Forbidden: Anda tidak memiliki izin untuk mengakses fitur ini.",
    }
  }

  return { ok: true, user }
}

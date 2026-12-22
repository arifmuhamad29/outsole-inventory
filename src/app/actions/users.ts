"use server"

import prisma from "@/lib/prisma"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags"
import bcrypt from "bcryptjs"
import { revalidatePath, unstable_cache } from "next/cache"
import { z } from "zod"

const userSchema = z.object({
  name: z.string().min(2, "Nama minimal 2 karakter"),
  username: z.string().min(3, "Username minimal 3 karakter"),
  password: z.string().min(6, "Password minimal 6 karakter"),
  role: z.enum(["SUPER_ADMIN", "ADMIN", "OPERATOR"]),
  permissions: z.array(z.string()),
})

const getCachedUsersRaw = unstable_cache(
  async () => {
    const users = await prisma.user.findMany({
      where: { isDeleted: false },
      select: {
        id: true,
        name: true,
        username: true,
        email: true,
        role: true,
        permissions: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    })
    return users.map((u) => ({
      ...u,
      createdAt: u.createdAt.toISOString(),
    }))
  },
  ["users-list-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.USERS],
  }
)

export async function getUsersAction() {
  try {
    const user = await getLiveSessionUser()
    if (!user || user.role !== "SUPER_ADMIN") {
      throw new Error("Unauthorized Access")
    }

    const users = await getCachedUsersRaw()
    return users.map((u) => ({
      ...u,
      createdAt: new Date(u.createdAt),
    }))
  } catch (error) {
    console.error("Error fetching users:", error)
    return []
  }
}

export async function createUserAction(data: z.infer<typeof userSchema>) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      return { success: false, message: "Unauthorized Access" }
    }

    const validatedFields = userSchema.safeParse(data)

    if (!validatedFields.success) {
      return { success: false, message: validatedFields.error.issues[0].message }
    }

    const { name, username, password, role, permissions } = validatedFields.data

    const existingUser = await prisma.user.findUnique({ where: { username } })
    if (existingUser) {
      return { success: false, message: "Username sudah digunakan" }
    }

    const passwordHash = await bcrypt.hash(password, 10)

    await prisma.user.create({
      data: {
        name,
        username,
        passwordHash,
        role,
        permissions,
      }
    })

    invalidateCacheTags(CACHE_TAGS.USERS)
    revalidatePath("/account-control")
    return { success: true, message: "User berhasil dibuat" }
  } catch (error) {
    console.error("Error creating user:", error)
    return { success: false, message: "Terjadi kesalahan server" }
  }
}

export async function deleteUserAction(id: string) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      return { success: false, message: "Unauthorized Access" }
    }

    if (liveUser.id === id) {
      return { success: false, message: "Tidak dapat menghapus akun Anda sendiri!" }
    }

    const userToDel = await prisma.user.findUnique({ where: { id } })
    if (userToDel) {
      await prisma.user.update({ 
        where: { id },
        data: { 
          isDeleted: true,
          username: `${userToDel.username}_del_${Date.now()}`
        }
      })
    }
    invalidateCacheTags(CACHE_TAGS.USERS)
    revalidatePath("/account-control")
    return { success: true, message: "User berhasil dihapus" }
  } catch (error) {
    console.error("Error deleting user:", error)
    return { success: false, message: "Terjadi kesalahan server" }
  }
}

export async function updateUserRoleAction(id: string, role: "SUPER_ADMIN" | "ADMIN" | "OPERATOR") {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      return { success: false, message: "Unauthorized Access" }
    }

    if (liveUser.id === id) {
      return { success: false, message: "Tidak dapat mengubah role akun Anda sendiri!" }
    }

    await prisma.user.update({
      where: { id },
      data: {
        role,
        sessionVersion: { increment: 1 },
      },
    })
    
    invalidateCacheTags(CACHE_TAGS.USERS)
    revalidatePath("/account-control")
    return { success: true, message: "Role berhasil diubah" }
  } catch (error) {
    console.error("Error updating user role:", error)
    return { success: false, message: "Terjadi kesalahan server" }
  }
}

export async function updateUserPermissionsAction(id: string, permissions: string[]) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      return { success: false, message: "Unauthorized Access" }
    }

    if (liveUser.id === id) {
      return { success: false, message: "Tidak dapat mengubah izin akun Anda sendiri!" }
    }

    await prisma.user.update({
      where: { id },
      data: {
        permissions,
        sessionVersion: { increment: 1 },
      },
    })
    
    invalidateCacheTags(CACHE_TAGS.USERS)
    revalidatePath("/account-control")
    return { success: true, message: "Permissions berhasil diubah" }
  } catch (error) {
    console.error("Error updating user permissions:", error)
    return { success: false, message: "Terjadi kesalahan server" }
  }
}

export async function updateUserCredentialsAction(
  id: string,
  username?: string,
  password?: string,
  name?: string
) {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      return { success: false, message: "Unauthorized Access" }
    }

    const dataToUpdate: Record<string, string> = {}

    if (name !== undefined) {
      const trimmedName = name.trim()
      if (trimmedName.length < 2) {
        return { success: false, message: "Nama minimal 2 karakter" }
      }
      dataToUpdate.name = trimmedName
    }

    if (username) {
      if (username.length < 3) return { success: false, message: "Username minimal 3 karakter" }
      const existingUser = await prisma.user.findUnique({ where: { username } })
      if (existingUser && existingUser.id !== id) {
        return { success: false, message: "Username sudah digunakan oleh akun lain" }
      }
      dataToUpdate.username = username
    }

    if (password) {
      if (password.length < 6) return { success: false, message: "Password minimal 6 karakter" }
      dataToUpdate.passwordHash = await bcrypt.hash(password, 10)
    }

    if (Object.keys(dataToUpdate).length === 0) {
      return { success: false, message: "Tidak ada data yang diubah" }
    }

    await prisma.user.update({
      where: { id },
      data: dataToUpdate
    })
    
    invalidateCacheTags(CACHE_TAGS.USERS)
    revalidatePath("/account-control")
    revalidatePath("/")
    return { success: true, message: "Profil & kredensial berhasil diperbarui" }
  } catch (error) {
    console.error("Error updating user credentials:", error)
    return { success: false, message: "Terjadi kesalahan server" }
  }
}

export async function forceRelogAllUsers() {
  try {
    const liveUser = await getLiveSessionUser()
    if (!liveUser || liveUser.role !== "SUPER_ADMIN") {
      throw new Error("Unauthorized Access")
    }

    // Increment sessionVersion for all users to invalidate their JWTs
    await prisma.user.updateMany({
      data: {
        sessionVersion: { increment: 1 }
      }
    })

    invalidateCacheTags(CACHE_TAGS.USERS)
    return { success: true, message: "Semua sesi pengguna telah direfresh. Mereka harus login ulang." }
  } catch (error: unknown) {
    console.error("Error force relogging users:", error)
    throw new Error(error instanceof Error ? error.message : "Gagal menghapus sesi.")
  }
}

export const dynamic = "force-dynamic"

import { getUsersAction } from "@/app/actions/users"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { AccountControlClient, type UserItem } from "./account-control-client"

export default async function AccountControlPage() {
  const liveUser = await getLiveSessionUser()
  const isSuperAdmin = liveUser?.role === "SUPER_ADMIN"
  const initialUsers: UserItem[] = isSuperAdmin ? await getUsersAction() : []

  return (
    <AccountControlClient
      initialUsers={initialUsers}
      initialIsSuperAdmin={isSuperAdmin}
    />
  )
}

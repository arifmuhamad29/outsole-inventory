export const dynamic = "force-dynamic"

import { getToolingModels } from "@/app/actions/tooling-fetch"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"
import { ToolingClient, type ShoeModelWithTooling } from "./tooling-client"

export default async function ToolingPage() {
  const liveUser = await getLiveSessionUser()
  const canView = hasAnyPermission(liveUser?.role, liveUser?.permissions, [
    "VIEW_TOOLING_MES",
    "EDIT_TOOLING_MES",
  ])
  const canEdit = hasPermission(
    liveUser?.role,
    liveUser?.permissions,
    "EDIT_TOOLING_MES"
  )

  const initialModels = canView
    ? ((await getToolingModels()) as ShoeModelWithTooling[])
    : []

  return (
    <ToolingClient
      initialModels={initialModels}
      initialCanView={canView}
      initialCanEdit={canEdit}
    />
  )
}

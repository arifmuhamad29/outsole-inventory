export const dynamic = "force-dynamic"

import { getBpmTfmStocks } from "@/app/actions/bpm-tfm"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"
import { BpmTfmClient } from "./bpm-tfm-client"

export default async function BpmTfmPage() {
  const liveUser = await getLiveSessionUser()
  const canView = hasAnyPermission(liveUser?.role, liveUser?.permissions, [
    "VIEW_INVENTORY",
    "EDIT_INVENTORY",
  ])
  const canEdit = hasPermission(
    liveUser?.role,
    liveUser?.permissions,
    "EDIT_INVENTORY"
  )

  const initialStocks = canView ? await getBpmTfmStocks() : []

  return (
    <BpmTfmClient
      initialStocks={initialStocks}
      initialCanView={canView}
      initialCanEdit={canEdit}
    />
  )
}

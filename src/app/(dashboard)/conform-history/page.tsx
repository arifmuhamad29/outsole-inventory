export const dynamic = "force-dynamic"

import { getGroupedComponentColorSummaries } from "@/app/actions/conform"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"
import {
  ConformHistoryClient,
  type ConformComponentInitialData,
} from "./conform-history-client"

export default async function ConformHistoryPage(props: {
  searchParams?: Promise<{ article?: string | string[] }>
}) {
  const resolvedParams = props.searchParams ? await props.searchParams : {}
  const initialArticle =
    typeof resolvedParams.article === "string" ? resolvedParams.article : ""

  const liveUser = await getLiveSessionUser()
  const canView = hasAnyPermission(liveUser?.role, liveUser?.permissions, [
    "VIEW_TRACKING",
    "MANAGE_TRACKING",
  ])
  const canManage = hasPermission(
    liveUser?.role,
    liveUser?.permissions,
    "MANAGE_TRACKING"
  )

  const initialCompRes: ConformComponentInitialData | null =
    canView && !initialArticle
      ? await getGroupedComponentColorSummaries({
          search: "",
          statusFilter: "ALL",
          componentFilter: "ALL",
        })
      : null

  return (
    <ConformHistoryClient
      initialArticle={initialArticle}
      initialCompRes={initialCompRes}
      initialCanView={canView}
      initialCanManage={canManage}
    />
  )
}

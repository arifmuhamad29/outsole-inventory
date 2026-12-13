export const dynamic = "force-dynamic"

import {
  getModelNamesFromTooling,
  getSeasons,
  getTrackingEntries,
} from "@/app/actions/tracking"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { redirect } from "next/navigation"
import {
  TrackingClient,
  type TrackingEntryGrouped,
  type TrackingSeasonItem,
} from "./tracking-client"

export default async function TrackingPage() {
  const liveUser = await getLiveSessionUser()
  const role = liveUser?.role
  const permissions = liveUser?.permissions || []
  const isSuperAdmin = role === "SUPER_ADMIN"
  const canManage = isSuperAdmin || permissions.includes("MANAGE_TRACKING")
  const canView =
    isSuperAdmin ||
    permissions.includes("VIEW_TRACKING") ||
    permissions.includes("MANAGE_TRACKING")

  if (!canView) {
    redirect("/")
  }

  const [seasonsRaw, initialModelNames] = await Promise.all([
    getSeasons(),
    getModelNamesFromTooling(),
  ])

  const initialSeasons: TrackingSeasonItem[] = seasonsRaw.map((s) => ({
    id: s.id,
    name: s.name,
  }))
  const defaultSeason =
    initialSeasons.find((s) => s.name === "SS27") || initialSeasons[0] || null
  const initialSeasonId = defaultSeason?.id ?? null

  const initialEntries = initialSeasonId
    ? ((await getTrackingEntries({ seasonId: initialSeasonId }))
        .entries as unknown as TrackingEntryGrouped[])
    : []

  return (
    <TrackingClient
      initialSeasons={initialSeasons}
      initialSeasonId={initialSeasonId}
      initialEntries={initialEntries}
      initialModelNames={initialModelNames}
      initialCanView={canView}
      initialCanManage={canManage}
    />
  )
}

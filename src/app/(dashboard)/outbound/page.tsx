import { OutboundClient } from "./components/outbound-client"
import { getCachedActiveOutsoleOptions } from "@/lib/inventory-cache"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasPermission } from "@/lib/permissions"
import { redirect } from "next/navigation"

export const dynamic = 'force-dynamic'

export default async function OutboundPage() {
  const liveUser = await getLiveSessionUser()
  if (!liveUser || !hasPermission(liveUser.role, liveUser.permissions, "MANAGE_OUTBOUND")) {
    redirect("/")
  }

  const outsoles = await getCachedActiveOutsoleOptions()

  return <OutboundClient outsoles={outsoles} />
}

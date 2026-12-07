import { InboundForm } from "@/components/features/inbound-form"
import { BulkInbound } from "@/components/features/bulk-inbound"
import prisma from "@/lib/prisma"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { hasPermission } from "@/lib/permissions"
import { redirect } from "next/navigation"

export default async function InboundPage() {
  const liveUser = await getLiveSessionUser()
  if (!liveUser || !hasPermission(liveUser.role, liveUser.permissions, "MANAGE_INBOUND")) {
    redirect("/")
  }
  const dbModels = await prisma.outsole.findMany({
    distinct: ['model'],
    select: { model: true },
    where: { model: { not: '' } }
  });
  const dynamicModels = dbModels.map(m => m.model);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Inbound</h1>
          <p className="text-muted-foreground mt-2">
            Add new stock to the inventory or create new outsole models.
          </p>
        </div>
        <BulkInbound />
      </div>
      
      <InboundForm dynamicModels={dynamicModels} />
    </div>
  )
}

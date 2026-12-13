"use client"

import { useState } from "react"
import { useSession } from "next-auth/react"
import { getBpmTfmStocks } from "@/app/actions/bpm-tfm"
import { BpmTfmStock } from "@prisma/client"
import { Layers, Loader2 } from "lucide-react"
import { BpmTfmCsvImporter } from "@/components/bpm-tfm/csv-importer"
import { ManualEntryModal } from "@/components/bpm-tfm/manual-entry-modal"
import { BpmTfmTable } from "@/components/bpm-tfm/bpm-tfm-table"
import { hasAnyPermission, hasPermission } from "@/lib/permissions"

export function BpmTfmClient({
  initialStocks,
  initialCanView,
  initialCanEdit,
}: {
  initialStocks: BpmTfmStock[]
  initialCanView: boolean
  initialCanEdit: boolean
}) {
  const { data: session, status } = useSession()
  const canView =
    initialCanView ||
    hasAnyPermission(session?.user?.role, session?.user?.permissions, [
      "VIEW_INVENTORY",
      "EDIT_INVENTORY",
    ])
  const canEdit =
    initialCanEdit ||
    hasPermission(
      session?.user?.role,
      session?.user?.permissions,
      "EDIT_INVENTORY"
    )
  const [stocks, setStocks] = useState<BpmTfmStock[]>(initialStocks)
  const [loading, setLoading] = useState(false)

  const fetchData = async () => {
    try {
      const data = await getBpmTfmStocks()
      setStocks(data)
    } catch (error) {
      console.error("Failed to load BPM/TFM stocks", error)
    } finally {
      setLoading(false)
    }
  }

  if (status !== "loading" && session && !canView) {
    return (
      <div className="flex flex-col items-center justify-center h-[70vh] space-y-4">
        <h2 className="text-2xl font-bold text-red-600">Akses Ditolak</h2>
        <p className="text-slate-600">Anda tidak memiliki izin untuk melihat Stok BPM / TFM.</p>
        <p className="text-sm text-slate-500">Hubungi Super Admin jika Anda membutuhkan akses (Permission: VIEW_INVENTORY / EDIT_INVENTORY).</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex flex-col space-y-6 p-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2">
            <Layers className="w-8 h-8" />
            DEVELOPMENT TOOLING STOCK
          </h1>
          <p className="text-muted-foreground mt-1">
            Master Data for Development Tooling Stock.
          </p>
        </div>
        {/* We moved the actions here if we want them separate from the table, but BpmTfmTable accepts actions prop. Let's pass them into the table to keep search and actions aligned. */}
      </div>

      <BpmTfmTable
        data={stocks}
        isReadOnly={!canEdit}
        onRefresh={fetchData}
        actions={
          canEdit ? (
            <>
              <BpmTfmCsvImporter onSuccess={fetchData} />
              <ManualEntryModal onSuccess={fetchData} />
            </>
          ) : null
        }
      />
    </div>
  )
}

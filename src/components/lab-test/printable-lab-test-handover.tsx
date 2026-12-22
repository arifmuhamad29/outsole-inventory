"use client"

import type { LabTestRecord } from "@/app/actions/lab-test"

export interface PrintableLabTestHandoverProps {
  items: LabTestRecord[]
  docNumber: string
  printedAtLabel: string
  giverName: string
  recipientName: string
  receiptNote?: string
}

const STAGE_ORDER: Record<string, number> = {
  MST: 0,
  EXTREME: 1,
  FSR: 2,
  OTHER: 3,
}

function parseSizeValue(sizeStr: string): { num: number; suffix: string } {
  const match = /^([\d.]+)([a-zA-Z]*)$/.exec(sizeStr.trim())
  if (match) {
    const num = parseFloat(match[1])
    if (!Number.isNaN(num)) {
      return { num, suffix: match[2] || "" }
    }
  }
  return { num: Number.MAX_SAFE_INTEGER, suffix: sizeStr.trim() }
}

function sortItemsForReceipt(items: LabTestRecord[]): LabTestRecord[] {
  return [...items].sort((a, b) => {
    const modelCmp = a.model.localeCompare(b.model)
    if (modelCmp !== 0) return modelCmp

    const stageA = STAGE_ORDER[a.stage] ?? 99
    const stageB = STAGE_ORDER[b.stage] ?? 99
    if (stageA !== stageB) return stageA - stageB

    const parsedA = parseSizeValue(a.size)
    const parsedB = parseSizeValue(b.size)
    if (parsedA.num !== parsedB.num) return parsedA.num - parsedB.num

    const suffixCmp = parsedA.suffix.localeCompare(parsedB.suffix)
    if (suffixCmp !== 0) return suffixCmp

    return a.size.localeCompare(b.size)
  })
}

function formatDateWib(iso: string | null | undefined): string {
  if (!iso) return "-"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "-"
  return d.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
}

function getRoundLabel(round: number): string {
  if (round <= 1) return "Test #1"
  return `Retest #${round - 1}`
}

function getStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "PENDING":
      return "Di CE (Belum ke Lab)"
    case "ON_TEST":
      return "On Test (Di Lab)"
    case "RETEST":
      return "RETEST"
    case "PASS":
      return "PASS"
    default:
      return status || "-"
  }
}

function buildItemRemark(item: LabTestRecord): string {
  const parts: string[] = []
  if (item.handoverNote?.trim()) {
    parts.push(`Dev: ${item.handoverNote.trim()}`)
  }
  if (item.resultNote?.trim()) {
    parts.push(`Lab: ${item.resultNote.trim()}`)
  }
  return parts.length > 0 ? parts.join(" | ") : "-"
}

export function PrintableLabTestHandover({
  items,
  docNumber,
  printedAtLabel,
  giverName,
  recipientName,
  receiptNote,
}: PrintableLabTestHandoverProps) {
  if (!items || items.length === 0) return null

  const sortedItems = sortItemsForReceipt(items)
  const totalQty = sortedItems.reduce((sum, item) => sum + (item.qty || 1), 0)

  const uniqueHandoverDates = Array.from(
    new Set(
      sortedItems
        .map((item) => formatDateWib(item.submittedAt || item.createdAt))
        .filter((d) => d !== "-")
    )
  )
  const handoverDateLabel =
    uniqueHandoverDates.length === 1 ? uniqueHandoverDates[0] : "Sesuai Tabel"

  return (
    <div className="bg-white text-black w-full max-w-[210mm] p-6 sm:p-8 print:p-8 print:max-w-none print:w-full print:bg-white print:text-black">
      {/* Header */}
      <div className="border-b-2 border-black pb-3 mb-5 flex items-center gap-4">
        <div className="w-24 flex justify-start shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/parkland-logo.png"
            alt="Parkland Logo"
            className="h-16 w-auto object-contain"
          />
        </div>
        <div className="flex-1 text-center pr-0 sm:pr-24 print:pr-24">
          <h3 className="text-sm sm:text-base font-bold uppercase tracking-wide text-slate-700 print:text-black">
            Parkland World Indonesia Rembang
          </h3>
          <h1 className="text-base sm:text-lg font-bold uppercase tracking-wider mt-0.5 print:text-black">
            DEVELOPMENT OUTSOLE &amp; TOOLING INVENTORY
          </h1>
          <h2 className="text-lg sm:text-xl font-bold mt-1 uppercase underline underline-offset-4 print:text-black">
            NOTA SERAH TERIMA SAMPEL LAB TEST
          </h2>
        </div>
      </div>

      {/* Metadata Info */}
      <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-x-6 gap-y-1.5 mb-5 text-xs">
        <div className="space-y-1">
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">No. Dokumen</span>
            <span>: {docNumber}</span>
          </div>
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">Tanggal Cetak</span>
            <span>: {printedAtLabel}</span>
          </div>
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">Tgl Serah (Dev → CE)</span>
            <span>: {handoverDateLabel}</span>
          </div>
        </div>
        <div className="space-y-1">
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">Pemberi (Dev)</span>
            <span className="break-words">: {giverName.trim() || "-"}</span>
          </div>
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">Penerima (CE)</span>
            <span className="break-words">: {recipientName.trim() || "-"}</span>
          </div>
          <div className="flex">
            <span className="w-36 font-semibold shrink-0">Total Sampel</span>
            <span>
              : <strong>{sortedItems.length}</strong> Item / <strong>{totalQty}</strong> Pcs
            </span>
          </div>
        </div>
      </div>

      {receiptNote?.trim() && (
        <div className="mb-4 p-2.5 border border-black/70 bg-slate-50 print:bg-white text-xs break-words">
          <span className="font-semibold">Catatan Tambahan: </span>
          <span>{receiptNote.trim()}</span>
        </div>
      )}

      {/* Items Table */}
      <table className="w-full border-collapse border border-black mb-8 text-xs">
        <thead className="table-header-group">
          <tr className="bg-slate-100 print:bg-gray-100">
            <th className="border border-black px-2 py-2 w-9 text-center">No</th>
            <th className="border border-black px-2 py-2 text-left">Article / Model</th>
            <th className="border border-black px-2 py-2 w-20 text-center">Stage</th>
            <th className="border border-black px-2 py-2 w-14 text-center">Size</th>
            <th className="border border-black px-2 py-2 w-14 text-center">Qty</th>
            <th className="border border-black px-2 py-2 w-28 text-left">Ronde &amp; Status</th>
            <th className="border border-black px-2 py-2 w-28 text-left">Tgl Serah / Lab</th>
            <th className="border border-black px-2 py-2 text-left">Remark / Catatan</th>
          </tr>
        </thead>
        <tbody>
          {sortedItems.map((item, idx) => (
            <tr key={item.id} className="break-inside-avoid">
              <td className="border border-black px-2 py-1.5 text-center align-top">
                {idx + 1}
              </td>
              <td className="border border-black px-2 py-1.5 font-semibold uppercase align-top break-words">
                {item.model}
              </td>
              <td className="border border-black px-2 py-1.5 text-center align-top">
                {item.stage}
              </td>
              <td className="border border-black px-2 py-1.5 text-center font-mono font-semibold align-top">
                {item.size}
              </td>
              <td className="border border-black px-2 py-1.5 text-center font-mono font-semibold align-top">
                {item.qty}
              </td>
              <td className="border border-black px-2 py-1.5 align-top leading-snug">
                <div className="font-semibold">{getRoundLabel(item.currentRound)}</div>
                <div className="text-[11px]">{getStatusLabel(item.resultStatus)}</div>
              </td>
              <td className="border border-black px-2 py-1.5 align-top leading-snug">
                <div>Serah: {formatDateWib(item.submittedAt || item.createdAt)}</div>
                <div>Lab: {item.labSubmittedAt ? formatDateWib(item.labSubmittedAt) : "-"}</div>
              </td>
              <td className="border border-black px-2 py-1.5 align-top break-words leading-snug">
                {buildItemRemark(item)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="bg-slate-50 print:bg-gray-50 font-bold break-inside-avoid">
            <td colSpan={4} className="border border-black px-2 py-1.5 text-right uppercase">
              Total ({sortedItems.length} Sampel)
            </td>
            <td className="border border-black px-2 py-1.5 text-center font-mono">
              {totalQty}
            </td>
            <td colSpan={3} className="border border-black px-2 py-1.5 text-left font-normal text-[11px]">
              Harap diperiksa kesesuaian article, stage, size, dan jumlah saat serah terima.
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Signature Section */}
      <div className="grid grid-cols-3 gap-6 mt-12 text-xs text-center break-inside-avoid">
        <div>
          <p className="font-medium mb-14">Diserahkan Oleh (Development),</p>
          <p className="font-semibold underline break-words">
            ({giverName.trim() || "........................"})
          </p>
          <p className="mt-1 text-[11px]">Tgl: .....................</p>
        </div>
        <div>
          <p className="font-medium mb-14">Diterima Oleh (CE),</p>
          <p className="font-semibold underline break-words">
            ({recipientName.trim() || "........................"})
          </p>
          <p className="mt-1 text-[11px]">Tgl: .....................</p>
        </div>
        <div>
          <p className="font-medium mb-14">Diterima Oleh (Tim Lab),</p>
          <p className="font-semibold underline">( ........................ )</p>
          <p className="mt-1 text-[11px]">Tgl: .....................</p>
        </div>
      </div>
    </div>
  )
}


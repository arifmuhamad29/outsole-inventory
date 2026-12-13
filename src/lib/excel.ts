/**
 * Generate and download an Excel (.xlsx) file from JSON data.
 * Dynamically imports SheetJS on demand to keep initial route bundles lean.
 */
export async function downloadExcel(
  data: Record<string, unknown>[],
  filename: string
) {
  const XLSX = await import("xlsx")
  const worksheet = XLSX.utils.json_to_sheet(data)

  // Auto-size columns based on header + data length
  const colWidths = Object.keys(data[0] || {}).map((key) => {
    const maxDataLen = data.reduce((max, row) => {
      const val = String(row[key] ?? "")
      return Math.max(max, val.length)
    }, key.length)
    return { wch: Math.min(maxDataLen + 2, 50) }
  })
  worksheet["!cols"] = colWidths

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, worksheet, "Report")
  XLSX.writeFile(workbook, `${filename}.xlsx`)
}

export const PERMISSIONS = [
  { id: "VIEW_HANDOVER", label: "Lihat Data Handover" },
  { id: "CREATE_HANDOVER", label: "Buat Handover Baru" },
  { id: "DELETE_HANDOVER", label: "Hapus Data Handover" },
  { id: "VIEW_INVENTORY", label: "Lihat Stok BPM/TFM" },
  { id: "EDIT_INVENTORY", label: "Edit Stok BPM/TFM" },
  { id: "MANAGE_USERS", label: "Kelola Akun (Super Admin)" },
  { id: "VIEW_TOOLING_MES", label: "Lihat Tooling (MES)" },
  { id: "EDIT_TOOLING_MES", label: "Edit Tooling (MES)" },
  { id: "MANAGE_STOCK_OPNAME", label: "Kelola Stock Opname" },
  { id: "MANAGE_INBOUND", label: "Kelola Inbound (Scan In)" },
  { id: "MANAGE_OUTBOUND", label: "Kelola Outbound (Scan Out)" },
  { id: "MANAGE_ADJUSTMENT", label: "Kelola Stock Adjustment & Hapus Outsole" },
  { id: "VIEW_REPORTS", label: "Lihat & Export Laporan (Reports)" },
  { id: "VIEW_HISTORY", label: "Lihat Riwayat Transaksi" },
  { id: "VIEW_TRACKING", label: "Lihat Tracking Pembelian" },
  { id: "MANAGE_TRACKING", label: "Kelola Tracking Pembelian" },
  { id: "VIEW_SHOE_LAST", label: "Lihat Shoe Last" },
  { id: "MANAGE_SHOE_LAST", label: "Kelola Shoe Last" },
  { id: "VIEW_LAB_TEST", label: "Lihat Lab Test (Read-Only)" },
  { id: "MANAGE_LAB_TEST", label: "Kelola Lab Test (Development: Input & Serah ke CE)" },
  { id: "UPDATE_LAB_TEST_RESULT", label: "Update Lab Test (Akun Lab: Tgl Diserahkan ke Lab & Hasil Pass/Retest)" }
] as const;

export type PermissionId = typeof PERMISSIONS[number]["id"];

export function hasPermission(
  role: string | undefined | null,
  permissions: readonly string[] | undefined | null,
  required: PermissionId
): boolean {
  if (role === "SUPER_ADMIN") return true;
  return Boolean(permissions?.includes(required));
}

export function hasAnyPermission(
  role: string | undefined | null,
  permissions: readonly string[] | undefined | null,
  required: readonly PermissionId[]
): boolean {
  if (role === "SUPER_ADMIN") return true;
  return required.some((perm) => Boolean(permissions?.includes(perm)));
}

function matchesPath(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function canAccessRoute(
  pathname: string,
  role: string | undefined | null,
  permissions: readonly string[] | undefined | null
): boolean {
  if (role === "SUPER_ADMIN") return true;

  // Base routes accessible to all authenticated users (Inventory is read-only unless granted permissions)
  if (pathname === "/" || matchesPath(pathname, "/inventory")) {
    return true;
  }

  if (matchesPath(pathname, "/account-control")) {
    return false;
  }
  if (matchesPath(pathname, "/inbound")) {
    return hasPermission(role, permissions, "MANAGE_INBOUND");
  }
  if (matchesPath(pathname, "/outbound")) {
    return hasPermission(role, permissions, "MANAGE_OUTBOUND");
  }
  if (matchesPath(pathname, "/adjustment")) {
    return hasPermission(role, permissions, "MANAGE_ADJUSTMENT");
  }
  if (matchesPath(pathname, "/opname")) {
    return hasPermission(role, permissions, "MANAGE_STOCK_OPNAME");
  }
  if (matchesPath(pathname, "/tooling")) {
    return hasAnyPermission(role, permissions, ["VIEW_TOOLING_MES", "EDIT_TOOLING_MES"]);
  }
  if (matchesPath(pathname, "/bpm-tfm")) {
    return hasAnyPermission(role, permissions, ["VIEW_INVENTORY", "EDIT_INVENTORY"]);
  }
  if (matchesPath(pathname, "/lasts")) {
    return hasAnyPermission(role, permissions, ["VIEW_SHOE_LAST", "MANAGE_SHOE_LAST"]);
  }
  if (matchesPath(pathname, "/handover/new")) {
    return hasPermission(role, permissions, "CREATE_HANDOVER");
  }
  if (matchesPath(pathname, "/handover")) {
    return hasAnyPermission(role, permissions, ["VIEW_HANDOVER", "CREATE_HANDOVER", "DELETE_HANDOVER"]);
  }
  if (matchesPath(pathname, "/reports")) {
    return hasPermission(role, permissions, "VIEW_REPORTS");
  }
  if (matchesPath(pathname, "/history") || matchesPath(pathname, "/audit")) {
    return hasPermission(role, permissions, "VIEW_HISTORY");
  }
  if (matchesPath(pathname, "/tracking") || matchesPath(pathname, "/conform-history")) {
    return hasAnyPermission(role, permissions, ["VIEW_TRACKING", "MANAGE_TRACKING"]);
  }
  if (matchesPath(pathname, "/lab-test")) {
    return hasAnyPermission(role, permissions, ["VIEW_LAB_TEST", "MANAGE_LAB_TEST", "UPDATE_LAB_TEST_RESULT"]);
  }
  if (matchesPath(pathname, "/api/export")) {
    return hasPermission(role, permissions, "VIEW_REPORTS");
  }
  if (matchesPath(pathname, "/api/scanner/outbound")) {
    return hasPermission(role, permissions, "MANAGE_OUTBOUND");
  }
  if (matchesPath(pathname, "/api/scanner/handover-check")) {
    return hasPermission(role, permissions, "CREATE_HANDOVER");
  }

  return true;
}

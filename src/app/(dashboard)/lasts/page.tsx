export const dynamic = "force-dynamic";

import { getShoeLasts } from "@/app/actions/last";
import { getLiveSessionUser } from "@/lib/auth-guard";
import { hasAnyPermission, hasPermission } from "@/lib/permissions";
import { LastsClient, type ShoeLastRow } from "./lasts-client";

export default async function ShoeLastPage() {
  const liveUser = await getLiveSessionUser();
  const canView = hasAnyPermission(liveUser?.role, liveUser?.permissions, [
    "VIEW_SHOE_LAST",
    "MANAGE_SHOE_LAST",
  ]);
  const canManage = hasPermission(
    liveUser?.role,
    liveUser?.permissions,
    "MANAGE_SHOE_LAST"
  );

  const raw = canView ? await getShoeLasts() : [];
  const initialData: ShoeLastRow[] = raw.map((r) => ({
    ...r,
    sizes: (r.sizes as Record<string, number>) || {},
  }));

  return (
    <LastsClient
      initialData={initialData}
      initialCanView={canView}
      initialCanManage={canManage}
    />
  );
}

"use server";

import prisma from "@/lib/prisma";
import { requirePermission } from "@/lib/auth-guard";
import { CACHE_TAGS, invalidateCacheTags } from "@/lib/cache-tags";
import { revalidatePath, unstable_cache } from "next/cache";
import { createNotification } from "./notification";

const getCachedShoeLastsRaw = unstable_cache(
  async () => {
    const rows = await prisma.shoeLast.findMany({
      orderBy: { code: "asc" },
    });
    return rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  },
  ["shoe-lasts-v1"],
  {
    revalidate: 300,
    tags: [CACHE_TAGS.SHOE_LAST],
  }
);

export async function getShoeLasts() {
  const rows = await getCachedShoeLastsRaw();
  return rows.map((r) => ({
    ...r,
    createdAt: new Date(r.createdAt),
    updatedAt: new Date(r.updatedAt),
  }));
}

export async function saveShoeLast(data: {
  id?: string;
  code: string;
  models: string;
  status: string;
  category: string;
  sizes: Record<string, number>;
}) {
  const guard = await requirePermission("MANAGE_SHOE_LAST");
  if (!guard.ok) throw new Error(guard.message);

  if (data.id) {
    await prisma.shoeLast.update({
      where: { id: data.id },
      data: {
        code: data.code,
        models: data.models,
        status: data.status,
        category: data.category,
        sizes: data.sizes,
      },
    });
  } else {
    await prisma.shoeLast.create({
      data: {
        code: data.code,
        models: data.models,
        status: data.status,
        category: data.category,
        sizes: data.sizes,
      },
    });
  }
  invalidateCacheTags(CACHE_TAGS.SHOE_LAST);
  revalidatePath("/lasts");

  await createNotification(
    data.id ? "Shoe Last Diupdate" : "Shoe Last Baru",
    `Shoe Last "${data.code}" (${data.models}) berhasil ${data.id ? "diupdate" : "ditambahkan"}.`,
    data.id ? "info" : "success"
  );
}

export async function deleteShoeLast(id: string) {
  const guard = await requirePermission("MANAGE_SHOE_LAST");
  if (!guard.ok) throw new Error(guard.message);

  const last = await prisma.shoeLast.findUnique({ where: { id } });
  await prisma.shoeLast.delete({ where: { id } });
  invalidateCacheTags(CACHE_TAGS.SHOE_LAST);
  revalidatePath("/lasts");

  await createNotification(
    "Shoe Last Dihapus",
    `Shoe Last "${last?.code || id}" telah dihapus.`,
    "warning"
  );
}

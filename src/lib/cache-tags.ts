import { revalidateTag } from "next/cache"

export const CACHE_TAGS = {
  DASHBOARD: "dashboard",
  LAB_TEST: "lab-test",
  TOOLING: "tooling",
  BPM_TFM: "bpm-tfm",
  SHOE_LAST: "shoe-last",
  INVENTORY: "inventory",
  TRACKING: "tracking",
  CONFORM: "conform",
  HANDOVER: "handover",
  USERS: "users",
  AI_SETTINGS: "ai-settings",
} as const

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS]

export function invalidateCacheTags(...tags: CacheTag[]) {
  for (const tag of new Set(tags)) {
    try {
      revalidateTag(tag)
    } catch {
      // Safe no-op outside Next.js request lifecycle
    }
  }
}


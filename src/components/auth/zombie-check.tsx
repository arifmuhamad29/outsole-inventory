"use client"

import { useEffect, useRef } from "react"
import { usePathname } from "next/navigation"

const CHECK_INTERVAL_MS = 180_000

export function ZombieCheck() {
  const pathname = usePathname()
  const lastCheckedAtRef = useRef<number>(Date.now())

  useEffect(() => {
    let isMounted = true

    const checkSessionStatus = () => {
      if (typeof document !== "undefined" && document.hidden) return
      const now = Date.now()
      if (now - lastCheckedAtRef.current < CHECK_INTERVAL_MS) return
      lastCheckedAtRef.current = now

      fetch("/api/auth/check-zombie")
        .then((res) => res.json())
        .then((data) => {
          if (isMounted && data.isZombie) {
            window.location.href = "/api/logout"
          }
        })
        .catch((err) => console.error("Zombie check failed:", err))
    }

    checkSessionStatus()
    document.addEventListener("visibilitychange", checkSessionStatus)

    return () => {
      isMounted = false
      document.removeEventListener("visibilitychange", checkSessionStatus)
    }
  }, [pathname])

  return null
}

import { DashboardLayout } from "@/components/layout/dashboard-layout"
import { AppSessionProvider } from "@/components/providers/session-provider"
import { auth } from "@/lib/auth"
import { getLiveSessionUser } from "@/lib/auth-guard"
import { redirect } from "next/navigation"
import { ZombieCheck } from "@/components/auth/zombie-check"
import { GlobalSearch } from "@/components/GlobalSearch"

export default async function Layout({ children }: { children: React.ReactNode }) {
  const session = await auth()

  if (!session || !session.user) {
    redirect("/login")
  }

  let isZombie = false
  let liveRole: string | undefined = session.user.role
  let livePermissions: string[] = session.user.permissions || []
  let liveName = session.user.name
  let liveUsername = session.user.username

  // Cached per-request live check for zombie sessions & live RBAC sync
  if (session?.user?.id) {
    try {
      const liveUser = await getLiveSessionUser()
      if (!liveUser) {
        isZombie = true
      } else {
        liveRole = liveUser.role
        livePermissions = liveUser.permissions
        liveName = liveUser.name
        liveUsername = liveUser.username
      }
    } catch (error) {
      console.error("Session live check failed:", error)
    }
  }

  if (isZombie) {
    // Redirect to the dedicated API route that has permission to wipe cookies
    redirect("/api/logout")
  }

  const hydratedSession = {
    ...session,
    user: {
      ...session.user,
      name: liveName,
      username: liveUsername,
      role: liveRole ?? session.user.role,
      permissions: livePermissions,
    },
  }

  return (
    <AppSessionProvider session={hydratedSession}>
      <ZombieCheck />
      <DashboardLayout liveRole={liveRole} livePermissions={livePermissions}>
        {children}
      </DashboardLayout>
      <GlobalSearch />
    </AppSessionProvider>
  )
}

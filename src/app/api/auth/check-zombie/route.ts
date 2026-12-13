import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { getCachedUserAuthRecord } from "@/lib/auth-guard"

export async function GET() {
  const session = await auth()
  
  if (!session?.user?.id) {
    return NextResponse.json({ isZombie: true })
  }
  
  try {
    const liveUser = await getCachedUserAuthRecord(session.user.id)
    
    if (
      !liveUser ||
      liveUser.isDeleted ||
      (session.user.sessionVersion !== undefined &&
        liveUser.sessionVersion !== session.user.sessionVersion)
    ) {
      return NextResponse.json({ isZombie: true })
    }
    
    return NextResponse.json({ isZombie: false })
  } catch (error) {
    console.error("Zombie API Check Error:", error)
    // Don't log out on transient DB errors
    return NextResponse.json({ isZombie: false })
  }
}

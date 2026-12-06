"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { Loader2Icon, LogOutIcon } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"

// Bottom of the sidebar: who's signed in, and a Sign out button right
// under it (not tucked away in a menu). Collapsed to icons, the button
// keeps its "Sign out" tooltip.
export function NavUser({ email }: { email: string }) {
  const router = useRouter()
  const [signingOut, setSigningOut] = useState(false)

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await fetch("/api/auth/access-management/signout", { method: "POST" })
      router.push("/admin/auth/access-control/signin")
      router.refresh()
    } finally {
      setSigningOut(false)
    }
  }

  const initials = email.slice(0, 2).toUpperCase()

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" tooltip={email} className="cursor-default hover:bg-transparent">
          <Avatar>
            <AvatarFallback>{initials}</AvatarFallback>
          </Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{email}</span>
          </div>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip="Sign out"
          onClick={handleSignOut}
          disabled={signingOut}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          {signingOut ? <Loader2Icon className="animate-spin" /> : <LogOutIcon />}
          <span>{signingOut ? "Signing out…" : "Sign out"}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

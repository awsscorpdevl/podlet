"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { Loader2, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"

export function SignOutButton() {
  const router = useRouter()
  const [loading, setLoading] = useState(false)

  const onClick = async () => {
    setLoading(true)
    try {
      await fetch("/api/auth/signout", { method: "POST" })
      router.push("/admin/auth/signin")
      router.refresh()
    } finally {
      setLoading(false)
    }
  }

  return (
    <Button
      onClick={onClick}
      disabled={loading}
      variant="outline"
      className="border-admin-border bg-admin-surface text-admin-text hover:bg-admin-surface-soft"
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <>
          <LogOut className="h-4 w-4" /> Sign Out
        </>
      )}
    </Button>
  )
}

"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { Loader2, LockKeyhole } from "lucide-react"
import { AuthFormHeader } from "@/components/auth/auth-form-header"
import { AuthServerError } from "@/components/auth/auth-server-error"
import { PasswordField } from "@/components/auth/password-field"
import { Button } from "@/components/ui/button"
import { FieldGroup } from "@/components/ui/field"

function ResetPasswordContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const email = searchParams.get("email") ?? ""
  const token = searchParams.get("token") ?? ""

  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  useEffect(() => {
    if (!email || !token) router.replace("/admin/auth/access-control/forgot-password")
  }, [email, token, router])

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setServerError(null)
    setLoading(true)
    try {
      const res = await fetch("/api/auth/access-control/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, resetToken: token, password, confirmPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      router.push("/admin/auth/access-control/signin")
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <FieldGroup className="space-y-4">
        <AuthFormHeader
          title="Reset password"
          description={
            <>
              Set a new password for <span className="font-semibold text-admin-primary">{email}</span>
            </>
          }
        />

        <PasswordField
          id="password"
          label="New password"
          value={password}
          onChange={setPassword}
          placeholder="Enter new password"
        />

        <PasswordField
          id="confirmPassword"
          label="Confirm password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          placeholder="Confirm new password"
        />

        <AuthServerError message={serverError} />

        <Button
          type="submit"
          disabled={loading}
          className="h-12 w-full rounded-lg bg-admin-primary font-bold text-admin-on-primary shadow-md shadow-admin-primary/20 hover:bg-admin-primary-strong"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              <LockKeyhole className="h-4 w-4" /> Reset Password
            </>
          )}
        </Button>
      </FieldGroup>
    </form>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordContent />
    </Suspense>
  )
}

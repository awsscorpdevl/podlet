"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useState } from "react"
import { Loader2, Mail } from "lucide-react"
import { AuthFormHeader } from "@/components/auth/auth-form-header"
import { AuthServerError } from "@/components/auth/auth-server-error"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

function ForgotPasswordContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState(searchParams.get("email") ?? "")
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setServerError(null)
    setLoading(true)
    try {
      const res = await fetch("/api/auth/access-control/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      const params = new URLSearchParams({ email })
      if (data.otpTiming?.otpExpiresAt) params.set("otpExpiresAt", data.otpTiming.otpExpiresAt)
      router.push(`/admin/auth/access-control/forgot-password-otp?${params.toString()}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <FieldGroup className="space-y-4">
        <AuthFormHeader
          title="Forgot password"
          description="Enter your admin email address to receive a one-time code for resetting your password."
        />

        <Field>
          <FieldLabel htmlFor="email" className="text-xs font-semibold text-admin-muted">
            Email address
          </FieldLabel>
          <Input
            id="email"
            type="email"
            placeholder="developers@awsscorp.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10 rounded-lg border-admin-border bg-admin-surface-soft focus:border-admin-primary focus:ring-admin-primary/20"
          />
        </Field>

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
              <Mail className="h-4 w-4" /> Send OTP
            </>
          )}
        </Button>

        <button
          type="button"
          onClick={() => router.push("/admin/auth/access-control/signin")}
          className="text-center text-[11px] font-medium text-admin-muted transition-colors hover:text-admin-primary"
        >
          Back to sign in
        </button>
      </FieldGroup>
    </form>
  )
}

export default function ForgotPasswordPage() {
  return (
    <Suspense>
      <ForgotPasswordContent />
    </Suspense>
  )
}

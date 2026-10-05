"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Loader2 } from "lucide-react"
import { AuthFormHeader } from "@/components/auth/auth-form-header"
import { AuthServerError } from "@/components/auth/auth-server-error"
import { PasswordField } from "@/components/auth/password-field"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

export default function SignupPage() {
  const router = useRouter()
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setServerError(null)
    setLoading(true)
    try {
      const res = await fetch("/api/auth/access-control/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firstName, lastName, email, password, confirmPassword }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      const params = new URLSearchParams({ email: data.email ?? email })
      if (data.otpExpiresAt) params.set("otpExpiresAt", data.otpExpiresAt)
      router.push(`/admin/auth/access-control/email-verification?${params.toString()}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <FieldGroup className="space-y-4">
        <AuthFormHeader
          title="Create admin account"
          description={
            <>
              Set up secure access to the{" "}
              <span className="font-semibold text-admin-primary italic">Welkin Public School</span>{" "}
              admin portal.
            </>
          }
        />

        <div className="grid gap-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="firstName" className="text-xs font-semibold text-admin-muted">
                First Name
              </FieldLabel>
              <Input
                id="firstName"
                type="text"
                placeholder="John"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="h-10 rounded-lg border-admin-border bg-admin-surface-soft focus:border-admin-primary focus:ring-admin-primary/20"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="lastName" className="text-xs font-semibold text-admin-muted">
                Last Name
              </FieldLabel>
              <Input
                id="lastName"
                type="text"
                placeholder="Doe"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="h-10 rounded-lg border-admin-border bg-admin-surface-soft focus:border-admin-primary focus:ring-admin-primary/20"
              />
            </Field>
          </div>

          <Field>
            <FieldLabel htmlFor="email" className="text-xs font-semibold text-admin-muted">
              Email address
            </FieldLabel>
            <Input
              id="email"
              type="email"
              placeholder="john.doe@email.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-10 rounded-lg border-admin-border bg-admin-surface-soft focus:border-admin-primary focus:ring-admin-primary/20"
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <PasswordField id="password" label="Password" value={password} onChange={setPassword} />
            <PasswordField
              id="confirmPassword"
              label="Confirm"
              value={confirmPassword}
              onChange={setConfirmPassword}
            />
          </div>

          <AuthServerError message={serverError} />

          <Button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-lg bg-admin-primary font-bold text-admin-on-primary shadow-md shadow-admin-primary/20 hover:bg-admin-primary-strong"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create Account"}
          </Button>
        </div>

        <div className="border-t border-admin-border pt-3 text-center">
          <span className="text-xs font-medium text-admin-muted">Already have admin access?</span>
          <Link
            href="/admin/auth/access-control/signin"
            className="ml-2 text-xs font-bold text-admin-primary underline decoration-2 underline-offset-4 hover:text-admin-primary"
          >
            Sign in here
          </Link>
        </div>
      </FieldGroup>
    </form>
  )
}

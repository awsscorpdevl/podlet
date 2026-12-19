"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { Loader2, LogIn } from "lucide-react"
import { AuthFormHeader } from "@/components/auth/auth-form-header"
import { AuthServerError } from "@/components/auth/auth-server-error"
import { PasswordField } from "@/components/auth/password-field"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { cn } from "cn"
import { fetchSession } from "@/lib/session"

// "rd" came off AdminShell's own redirect (the protected page a signed-
// out visitor actually wanted) and is attacker-controllable client
// input - only ever follow it back into "/admin/dashboard" itself, not
// an absolute URL or a protocol-relative "//evil.com" one, which is
// what an unchecked redirect target would otherwise allow.
function sanitizeRedirectTarget(raw: string | null): string {
  if (!raw || !raw.startsWith("/admin/dashboard")) {
    return "/admin/dashboard"
  }
  return raw
}

export default function SigninPage() {
  return (
    <Suspense fallback={null}>
      <SigninForm />
    </Suspense>
  )
}

// useSearchParams() (for the post-signin "rd" redirect target) needs a
// Suspense boundary around whatever reads it, or Next.js bails out of
// static prerendering for this page entirely - split into its own
// component so SigninPage itself can provide that boundary.
function SigninForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  // Already signed in: straight on to where they were going.
  useEffect(() => {
    fetchSession()
      .then((user) => {
        if (user) router.replace(sanitizeRedirectTarget(searchParams.get("rd")))
      })
      .catch(() => undefined)
  }, [router, searchParams])

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setServerError(null)
    setLoading(true)
    try {
      const res = await fetch("/api/auth/access-control/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      router.push(sanitizeRedirectTarget(searchParams.get("rd")))
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <FieldGroup className="space-y-4">
        <AuthFormHeader
          title="Sign in to admin portal"
          description="Welcome back. Enter your credentials to access Welkin Public School admin dashboard."
        />

        <div className="grid gap-3">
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
              className={cn(
                "h-10 rounded-lg border-admin-border bg-admin-surface-soft focus:border-admin-primary focus:ring-admin-primary/20"
              )}
            />
          </Field>

          <div>
            <PasswordField
              id="password"
              label="Password"
              value={password}
              onChange={setPassword}
              placeholder="Enter your password"
            />
            <div className="mt-2 text-right">
              <Link
                href="/admin/auth/access-control/forgot-password"
                className="text-[11px] font-semibold text-admin-primary hover:text-admin-primary"
              >
                Forgot password?
              </Link>
            </div>
          </div>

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
                <LogIn className="h-4 w-4" /> Sign In
              </>
            )}
          </Button>
        </div>

        <div className="border-t border-admin-border pt-3 text-center">
          <span className="text-xs font-medium text-admin-muted">Need a new admin account?</span>
          <Link
            href="/admin/auth/access-control/signup"
            className="ml-2 text-xs font-bold text-admin-primary underline decoration-2 underline-offset-4 hover:text-admin-primary"
          >
            Create one
          </Link>
        </div>
      </FieldGroup>
    </form>
  )
}

"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"
import { OTPForm } from "@/components/auth/otp-form"

function VerificationContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const email = searchParams.get("email") ?? ""

  const [otp, setOtp] = useState("")
  const [otpError, setOtpError] = useState<string | undefined>()
  const [serverError, setServerError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [resendLoading, setResendLoading] = useState(false)
  const [resendCountdown, setResendCountdown] = useState(0)
  const [resendMax, setResendMax] = useState(60)
  const [expiresAt, setExpiresAt] = useState<string | null>(searchParams.get("otpExpiresAt"))

  useEffect(() => {
    if (!email) router.replace("/admin/auth/access-control/signup")
  }, [email, router])

  // Re-syncs against the server's actual pending-OTP record on every
  // mount - including a plain page refresh, which would otherwise leave
  // the countdown stuck on whatever timing this page was first navigated
  // with (e.g. stale after a resend, or simply gone once the tab reloads).
  useEffect(() => {
    if (!email) return
    fetch(`/api/auth/access-control/resend-email-otp?email=${encodeURIComponent(email)}`)
      .then((res) => res.json())
      .then((data) => {
        const timing = data?.otpTiming
        if (!timing) return
        setResendCountdown(timing.retryAfterSeconds > 0 ? timing.retryAfterSeconds : 0)
        setResendMax(timing.retryAfterSeconds > 0 ? timing.retryAfterSeconds : 60)
        setExpiresAt(timing.otpExpiresAt)
      })
      .catch(() => {})
     
  }, [email])

  useEffect(() => {
    if (resendCountdown <= 0) return
    const id = window.setInterval(() => setResendCountdown((c) => (c > 0 ? c - 1 : 0)), 1000)
    return () => window.clearInterval(id)
  }, [resendCountdown])

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setOtpError(undefined)
    setServerError(null)
    if (otp.length !== 6) {
      setOtpError("Enter the 6-digit code")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/access-control/verify-email-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      router.push("/admin/dashboard")
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setResendLoading(true)
    setServerError(null)
    try {
      const res = await fetch("/api/auth/access-control/resend-email-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setServerError(data?.error ?? "Something went wrong. Please try again.")
        return
      }
      const seconds = data?.otpTiming?.retryAfterSeconds ?? 60
      setResendCountdown(seconds)
      setResendMax(seconds)
      if (data?.otpTiming?.otpExpiresAt) setExpiresAt(data.otpTiming.otpExpiresAt)
    } finally {
      setResendLoading(false)
    }
  }

  return (
    <OTPForm
      email={email}
      otp={otp}
      otpError={otpError}
      serverError={serverError}
      loading={loading}
      resendLoading={resendLoading}
      resendCooldownSeconds={resendCountdown}
      resendMaxSeconds={resendMax}
      expiresAt={expiresAt}
      onChange={setOtp}
      onSubmit={onSubmit}
      onResend={handleResend}
      onBack={() => router.push("/admin/auth/access-control/signup")}
    />
  )
}

export default function EmailVerificationPage() {
  return (
    <Suspense>
      <VerificationContent />
    </Suspense>
  )
}

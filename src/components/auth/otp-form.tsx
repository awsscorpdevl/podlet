"use client"

import { useEffect, useState } from "react"
import { ShieldCheck, Loader2, RotateCcw, ArrowLeft } from "lucide-react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp"

type OTPFormProps = {
  email: string
  otp: string
  otpError?: string
  serverError?: string | null
  loading?: boolean
  resendLoading?: boolean
  resendCooldownSeconds?: number
  resendMaxSeconds?: number
  // ISO timestamp for when the code itself stops being valid - separate
  // from the resend cooldown above, which only governs when "Resend code"
  // becomes clickable again.
  expiresAt?: string | null
  onSubmit: (e: React.FormEvent<HTMLFormElement>) => void
  onChange: (value: string) => void
  onResend?: () => void
  onBack?: () => void
  className?: string
}

function formatMmSs(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, "0")}`
}

// Ticks down to 0 against a fixed deadline (rather than counting down from
// a fixed starting number) so it stays correct even if the tab was
// backgrounded and timers were throttled - each tick recomputes from the
// real clock instead of just decrementing.
function useCountdownSeconds(deadlineIso?: string | null): number | null {
  const [remainingMs, setRemainingMs] = useState<number | null>(null)

  useEffect(() => {
    if (!deadlineIso) {
      setRemainingMs(null)
      return
    }
    const deadline = new Date(deadlineIso).getTime()
    const tick = () => setRemainingMs(Math.max(0, deadline - Date.now()))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [deadlineIso])

  return remainingMs === null ? null : Math.ceil(remainingMs / 1000)
}

const RADIUS = 18
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

function CountdownRing({ seconds, maxSeconds }: { seconds: number; maxSeconds: number }) {
  const progress = maxSeconds > 0 ? seconds / maxSeconds : 0
  const dashOffset = CIRCUMFERENCE * (1 - progress)

  return (
    <div className="relative flex items-center justify-center w-12 h-12">
      <svg className="absolute inset-0 -rotate-90" width="48" height="48" viewBox="0 0 48 48">
        <circle cx="24" cy="24" r={RADIUS} fill="none" strokeWidth="3" className="stroke-admin-border" />
        <circle
          cx="24"
          cy="24"
          r={RADIUS}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          className="stroke-admin-primary transition-[stroke-dashoffset] duration-1000 ease-linear"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="text-xs font-bold text-admin-primary tabular-nums">{seconds}</span>
    </div>
  )
}

export function OTPForm({
  email,
  otp,
  otpError,
  serverError,
  loading,
  resendLoading,
  resendCooldownSeconds = 0,
  resendMaxSeconds = 60,
  expiresAt,
  onSubmit,
  onChange,
  onResend,
  onBack,
  className,
}: OTPFormProps) {
  const onCooldown = resendCooldownSeconds > 0
  const expirySeconds = useCountdownSeconds(expiresAt)
  const isExpired = expirySeconds === 0

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-admin-primary-soft shadow-sm shadow-admin-primary/10">
          <ShieldCheck className="h-7 w-7 text-admin-primary" />
        </div>
        <div className="mt-1 space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-admin-text">Check your email</h1>
          <p className="text-xs text-admin-muted">We sent a 6-digit code to</p>
          <p className="text-xs font-semibold text-admin-primary break-all">{email}</p>
        </div>
        {expirySeconds !== null && (
          <p
            className={cn(
              "text-[11px] font-medium",
              isExpired ? "text-destructive" : "text-admin-muted"
            )}
          >
            {isExpired ? (
              "Code expired - request a new one"
            ) : (
              <>
                Code expires in{" "}
                <span className="font-semibold text-admin-text tabular-nums">
                  {formatMmSs(expirySeconds)}
                </span>
              </>
            )}
          </p>
        )}
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field className="flex flex-col items-center gap-3">
          <FieldLabel
            htmlFor="otp"
            className="text-[11px] font-semibold uppercase tracking-widest text-admin-muted"
          >
            Verification Code
          </FieldLabel>
          <InputOTP maxLength={6} value={otp} onChange={onChange} className="mx-auto justify-center gap-2">
            <InputOTPGroup className="gap-2">
              {[0, 1, 2].map((i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  className={cn(
                    "h-14 w-12 rounded-xl border-2 bg-admin-surface-soft text-xl font-bold transition-colors",
                    otpError ? "border-destructive text-destructive" : "border-admin-border focus-within:border-admin-primary"
                  )}
                />
              ))}
            </InputOTPGroup>
            <div className="flex items-center px-1 text-admin-border">
              <span className="text-lg font-light">–</span>
            </div>
            <InputOTPGroup className="gap-2">
              {[3, 4, 5].map((i) => (
                <InputOTPSlot
                  key={i}
                  index={i}
                  className={cn(
                    "h-14 w-12 rounded-xl border-2 bg-admin-surface-soft text-xl font-bold transition-colors",
                    otpError ? "border-destructive text-destructive" : "border-admin-border focus-within:border-admin-primary"
                  )}
                />
              ))}
            </InputOTPGroup>
          </InputOTP>
          {otpError && <p className="text-center text-[11px] font-medium text-destructive">{otpError}</p>}
        </Field>

        {serverError && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2.5">
            <p className="text-[11px] font-medium text-destructive">{serverError}</p>
          </div>
        )}

        <Button
          type="submit"
          disabled={loading || isExpired}
          className="h-12 w-full rounded-xl bg-admin-primary font-bold text-admin-on-primary shadow-md shadow-admin-primary/20 transition-all active:scale-[0.98] hover:bg-admin-primary-strong"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Verify & Continue"}
        </Button>

        {onResend && (
          <div className="flex flex-col items-center gap-2">
            {onCooldown ? (
              <div className="flex items-center gap-3 rounded-xl border border-admin-border bg-admin-surface-soft px-4 py-3 w-full">
                <CountdownRing seconds={resendCooldownSeconds} maxSeconds={resendMaxSeconds} />
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-semibold text-admin-text">Resend unavailable</span>
                  <span className="text-[11px] text-admin-muted">
                    You can resend in{" "}
                    <span className="font-semibold text-admin-primary tabular-nums">{resendCooldownSeconds}s</span>
                  </span>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={onResend}
                disabled={Boolean(resendLoading)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-admin-primary transition-colors hover:bg-admin-primary-soft disabled:opacity-50"
              >
                {resendLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                {resendLoading ? "Sending…" : "Resend code"}
              </button>
            )}
          </div>
        )}

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex items-center justify-center gap-1 text-[11px] font-medium text-admin-muted transition-colors hover:text-admin-primary"
          >
            <ArrowLeft className="h-3 w-3" />
            Change email address
          </button>
        )}
      </form>
    </div>
  )
}

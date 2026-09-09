import { createHash, randomInt } from "node:crypto"

export const OTP_TTL_MS = 10 * 60 * 1000
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000
export const MAX_OTP_ATTEMPTS = 5
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000

export function generateOtp(): string {
  return String(randomInt(100000, 1000000))
}

export function hashOtp(otp: string): string {
  return createHash("sha256").update(otp).digest("hex")
}

export interface OtpTiming {
  serverNowMs: number
  otpExpiresAt: string
  resendAvailableAt: string
  retryAfterMs: number
  retryAfterSeconds: number
}

export function getOtpTimingMeta(sentAt: Date, expiresAt: Date, cooldownMs: number): OtpTiming {
  const serverNowMs = Date.now()
  const resendAvailableAtMs = sentAt.getTime() + cooldownMs
  const retryAfterMs = Math.max(0, resendAvailableAtMs - serverNowMs)
  return {
    serverNowMs,
    otpExpiresAt: expiresAt.toISOString(),
    resendAvailableAt: new Date(resendAvailableAtMs).toISOString(),
    retryAfterMs,
    retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
  }
}

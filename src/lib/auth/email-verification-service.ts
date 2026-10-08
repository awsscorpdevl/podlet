import { randomUUID } from "node:crypto"
import { UserOtpQuery } from "../db-query/user-otp-query"
import { UserQuery } from "../db-query/user-query"
import { sendEmailVerificationOtp } from "../email/send-otp-email"
import { AuthError } from "./auth-service"
import {
  MAX_OTP_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  type OtpTiming,
  generateOtp,
  getOtpTimingMeta,
  hashOtp,
} from "./otp"
import { createSession } from "./session"

const PURPOSE = "email_verification"

const userQuery = new UserQuery()
const userOtpQuery = new UserOtpQuery()

export interface VerifyEmailOtpResult {
  sessionId: string
  user: { id: string; email: string; uid: string | null }
}

// Same shape as welkin-backend's verifyEmailOtp in "owner" mode - a verified
// user is immediately signed in, no admin approval step to wait on.
export async function verifyEmailOtp(email: string, otp: string): Promise<VerifyEmailOtpResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) throw new AuthError("User not found", 404)

  const record = await userOtpQuery.findByUserAndPurpose(user.id, PURPOSE)
  if (!record) throw new AuthError("No OTP found", 400)
  if (record.attempts >= MAX_OTP_ATTEMPTS) throw new AuthError("Too many attempts", 429)
  if (record.expiresAt < new Date()) throw new AuthError("OTP expired", 422)
  if (record.otpHash !== hashOtp(otp)) {
    await userOtpQuery.incrementAttempts(record.id)
    throw new AuthError("Invalid OTP", 400)
  }

  await userQuery.verifyEmail(user.id)
  await userOtpQuery.deleteById(record.id)

  const sessionId = await createSession({ userId: user.id, email: user.email, userAccountType: user.userAccountType })
  return { sessionId, user: { id: user.id, email: user.email, uid: user.uid } }
}

export interface OtpStatusResult {
  otpTiming: OtpTiming | null
}

// Read-only - lets a page that just got refreshed (losing whatever timing
// it was passed at navigation time) resync against the server's actual
// pending-OTP record instead of trusting stale client state.
export async function getEmailVerificationOtpStatus(email: string): Promise<OtpStatusResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) throw new AuthError("User not found", 404)

  const record = await userOtpQuery.findByUserAndPurpose(user.id, PURPOSE)
  if (!record) return { otpTiming: null }
  return { otpTiming: getOtpTimingMeta(record.sentAt, record.expiresAt, OTP_RESEND_COOLDOWN_MS) }
}

export interface ResendOtpResult {
  sent: boolean
  otpTiming: OtpTiming
}

export async function resendEmailOtp(email: string): Promise<ResendOtpResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) throw new AuthError("User not found", 404)

  const existing = await userOtpQuery.findByUserAndPurpose(user.id, PURPOSE)
  if (existing) {
    const wait = existing.sentAt.getTime() + OTP_RESEND_COOLDOWN_MS - Date.now()
    if (wait > 0) {
      return {
        sent: false,
        otpTiming: getOtpTimingMeta(existing.sentAt, existing.expiresAt, OTP_RESEND_COOLDOWN_MS),
      }
    }
  }

  const otp = generateOtp()
  const otpHash = hashOtp(otp)
  const sentAt = new Date()
  const expiresAt = new Date(sentAt.getTime() + OTP_TTL_MS)

  await sendEmailVerificationOtp(user.email, otp)
  await userOtpQuery.upsert({ id: randomUUID(), userId: user.id, purpose: PURPOSE, otpHash, expiresAt, sentAt })

  return { sent: true, otpTiming: getOtpTimingMeta(sentAt, expiresAt, OTP_RESEND_COOLDOWN_MS) }
}

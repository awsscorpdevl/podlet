import { createHash, randomBytes, randomUUID } from "node:crypto"
import { UserOtpQuery } from "../db-query/user-otp-query"
import { UserQuery } from "../db-query/user-query"
import { UserResetTokenQuery } from "../db-query/user-reset-token-query"
import { sendPasswordResetOtp } from "../email/send-otp-email"
import { AuthError } from "./auth-service"
import {
  MAX_OTP_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  type OtpTiming,
  RESET_TOKEN_TTL_MS,
  generateOtp,
  getOtpTimingMeta,
  hashOtp,
} from "./otp"
import { hashPassword } from "./password"

const PURPOSE = "password_reset"

const userQuery = new UserQuery()
const userOtpQuery = new UserOtpQuery()
const userResetTokenQuery = new UserResetTokenQuery()

export interface ForgotPasswordResult {
  sent: boolean
  otpTiming?: OtpTiming
}

export interface OtpStatusResult {
  otpTiming: OtpTiming | null
}

async function sendResetOtp(userId: string, email: string): Promise<OtpTiming> {
  const otp = generateOtp()
  const otpHash = hashOtp(otp)
  const sentAt = new Date()
  const expiresAt = new Date(sentAt.getTime() + OTP_TTL_MS)

  await sendPasswordResetOtp(email, otp)
  await userOtpQuery.upsert({ id: randomUUID(), userId, purpose: PURPOSE, otpHash, expiresAt, sentAt })

  return getOtpTimingMeta(sentAt, expiresAt, OTP_RESEND_COOLDOWN_MS)
}

// Always responds the same way regardless of whether the email exists -
// otherwise this endpoint becomes a way to enumerate valid accounts.
export async function forgotPassword(email: string): Promise<ForgotPasswordResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) return { sent: true }

  const otpTiming = await sendResetOtp(user.id, user.email)
  return { sent: true, otpTiming }
}

export async function resendForgotPasswordOtp(email: string): Promise<ForgotPasswordResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) return { sent: true }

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

  const otpTiming = await sendResetOtp(user.id, user.email)
  return { sent: true, otpTiming }
}

// Read-only - lets a page that just got refreshed resync against the
// server's actual pending-OTP record instead of trusting stale client
// state. Same no-enumeration rule as the rest of this flow: a
// nonexistent email and "no OTP pending" look identical to the caller.
export async function getForgotPasswordOtpStatus(email: string): Promise<OtpStatusResult> {
  const user = await userQuery.findByEmail(email)
  if (!user) return { otpTiming: null }

  const record = await userOtpQuery.findByUserAndPurpose(user.id, PURPOSE)
  if (!record) return { otpTiming: null }
  return { otpTiming: getOtpTimingMeta(record.sentAt, record.expiresAt, OTP_RESEND_COOLDOWN_MS) }
}

export interface VerifyForgotPasswordOtpResult {
  resetToken: string
}

export async function verifyForgotPasswordOtp(
  email: string,
  otp: string
): Promise<VerifyForgotPasswordOtpResult> {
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

  const resetToken = randomBytes(32).toString("hex")
  const tokenHash = createHash("sha256").update(resetToken).digest("hex")
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS)

  await userOtpQuery.deleteById(record.id)
  await userResetTokenQuery.upsert({ id: randomUUID(), userId: user.id, purpose: PURPOSE, tokenHash, expiresAt })

  return { resetToken }
}

export async function resetPassword(
  email: string,
  resetToken: string,
  password: string,
  confirmPassword: string
): Promise<void> {
  if (password !== confirmPassword) {
    throw new AuthError("Passwords do not match", 400)
  }

  const user = await userQuery.findByEmail(email)
  if (!user) throw new AuthError("User not found", 404)

  const tokenHash = createHash("sha256").update(resetToken).digest("hex")
  const record = await userResetTokenQuery.findByUserAndPurpose(user.id, PURPOSE)
  if (!record || record.tokenHash !== tokenHash) throw new AuthError("Invalid reset token", 400)
  if (record.expiresAt < new Date()) throw new AuthError("Reset token expired", 422)

  const passwordHash = await hashPassword(password)
  await userQuery.updatePassword(user.id, passwordHash)
  await userResetTokenQuery.deleteByUserAndPurpose(user.id, PURPOSE)
}

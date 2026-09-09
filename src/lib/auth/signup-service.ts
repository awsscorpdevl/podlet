import { randomBytes, randomUUID } from "node:crypto"
import { UserOtpQuery } from "../db-query/user-otp-query"
import { type DbUser, UserQuery } from "../db-query/user-query"
import { sendEmailVerificationOtp } from "../email/send-otp-email"
import { AuthError } from "./auth-service"
import { OTP_TTL_MS, generateOtp, hashOtp } from "./otp"
import { hashPassword } from "./password"

const EMAIL_VERIFICATION_PURPOSE = "email_verification"

const userQuery = new UserQuery()
const userOtpQuery = new UserOtpQuery()

export interface SignUpInput {
  email: string
  password: string
  confirmPassword: string
  firstName: string
  lastName: string
}

export interface SignUpResult {
  email: string
  otpExpiresAt: string
}

function slugFromName(firstName: string): string {
  const base = firstName.replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 8)
  return base || "user"
}

async function generateUniqueUsername(firstName: string): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = `${slugFromName(firstName)}${Math.floor(Math.random() * 10000)}${randomBytes(2).toString("hex")}`
    if (!(await userQuery.existsByUsername(candidate))) return candidate
  }
  throw new Error("Failed to generate a unique username")
}

// The owner's email is handed to this pod at startup via env, not chosen
// by whoever signs up first - whichever account matches it always becomes
// the owner, everyone else is "other" regardless of signup order.
function accountTypeFor(email: string): string {
  const ownerEmail = process.env.OWNER_EMAIL
  if (ownerEmail && UserQuery.normalizeEmail(ownerEmail) === email) {
    return "owner"
  }
  return "other"
}

// Same shape as welkin-backend's SignupController in "owner" mode, minus
// the organization/tenant creation - a podlet only ever serves one
// school's database, so a new signup is just a new row in "User".
export async function signUp(input: SignUpInput): Promise<SignUpResult> {
  if (input.password !== input.confirmPassword) {
    throw new AuthError("Passwords do not match", 400)
  }

  const email = UserQuery.normalizeEmail(input.email)
  const existing = await userQuery.findByEmail(email)
  if (existing && existing.isEmailVerified) {
    throw new AuthError("An account with this email already exists", 409)
  }

  const firstName = input.firstName.trim()
  const lastName = input.lastName.trim() || null
  const passwordHash = await hashPassword(input.password)
  const userAccountType = accountTypeFor(email)

  // An existing-but-unverified row means a previous signup attempt never
  // completed - refresh it in place (new password, new name) rather than
  // blocking the retry behind a stale, unusable account.
  const isNewUser = !existing
  const user: DbUser = existing
    ? await userQuery.updateForSignupRetry(existing.id, { passwordHash, firstName, lastName, userAccountType })
    : await userQuery.create({
        id: randomUUID(),
        uid: randomUUID(),
        email,
        username: await generateUniqueUsername(firstName),
        passwordHash,
        firstName,
        lastName,
        status: "active",
        userAccountType,
      })

  const otp = generateOtp()
  const otpHash = hashOtp(otp)
  const sentAt = new Date()
  const expiresAt = new Date(sentAt.getTime() + OTP_TTL_MS)

  await userOtpQuery.upsert({
    id: randomUUID(),
    userId: user.id,
    purpose: EMAIL_VERIFICATION_PURPOSE,
    otpHash,
    expiresAt,
    sentAt,
  })

  try {
    await sendEmailVerificationOtp(user.email, otp)
  } catch (error) {
    if (isNewUser) {
      // Same rollback as welkin-backend's signup: an account that never
      // got its verification email is just a stuck, unusable row - better
      // to undo the signup entirely so the user can retry cleanly. The OTP
      // row has to go first - deleting the User row while it's still
      // referenced would violate the FK (no cascade deletes here, so
      // nothing does that for us).
      try {
        await userOtpQuery.deleteByUserId(user.id)
        await userQuery.deleteById(user.id)
      } catch (rollbackError) {
        console.error("signup rollback failed - user row left behind:", user.id, rollbackError)
      }
    } else {
      // Retrying an existing unverified account - it existed before this
      // request, so a failed email send just leaves it as it was rather
      // than deleting someone's account out from under them.
      console.error("signup retry: failed to resend verification email:", user.id, error)
    }
    throw error
  }

  return { email: user.email, otpExpiresAt: expiresAt.toISOString() }
}

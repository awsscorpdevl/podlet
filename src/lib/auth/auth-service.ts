import { UserQuery } from "../db-query/user-query"
import { verifyPassword } from "./password"
import { createSession } from "./session"

const MAX_ATTEMPTS = 5
const LOCK_MS = 15 * 60 * 1000

const userQuery = new UserQuery()

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = "AuthError"
  }
}

export interface SignInResult {
  sessionId: string
  user: { id: string; email: string; uid: string | null }
}

// Same shape as welkin-backend's SigninController, minus the
// tenantCode/organization-owner lookup - a podlet only ever serves one
// school's database, so there's no tenant to resolve first.
export async function signIn(email: string, password: string): Promise<SignInResult> {
  const user = await userQuery.findByEmail(email)
  if (!user || !user.passwordHash) {
    throw new AuthError("Invalid credentials", 400)
  }

  if (user.status === "pending") {
    throw new AuthError("Your request is still awaiting admin approval", 401)
  }
  if (user.status && user.status !== "active") {
    throw new AuthError("Account is not active", 401)
  }
  if (user.lockUntil && user.lockUntil > new Date()) {
    throw new AuthError("Account locked. Try again later", 429)
  }

  const valid = await verifyPassword(password, user.passwordHash)
  if (!valid) {
    const attempts = (user.failedLoginAttempts ?? 0) + 1
    await userQuery.recordFailedLogin(
      user.id,
      attempts,
      attempts >= MAX_ATTEMPTS ? new Date(Date.now() + LOCK_MS) : null
    )
    throw new AuthError("Invalid credentials", 400)
  }

  if (!user.isEmailVerified) {
    throw new AuthError("Email not verified", 401)
  }

  await userQuery.recordSuccessfulLogin(user.id)

  const sessionId = await createSession({ userId: user.id, email: user.email, userAccountType: user.userAccountType })

  return { sessionId, user: { id: user.id, email: user.email, uid: user.uid } }
}

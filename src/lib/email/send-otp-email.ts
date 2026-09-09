import { getResendClient } from "./resend-client"

function fromAddress(): string {
  return process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev"
}

export async function sendEmailVerificationOtp(email: string, otp: string): Promise<void> {
  const resend = getResendClient()
  const { error } = await resend.emails.send({
    from: fromAddress(),
    to: email,
    subject: "Verify your email",
    text: `Your verification code is ${otp}. It expires in 10 minutes.`,
    html: `<p>Your verification code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes.</p>`,
  })
  if (error) {
    throw new Error(`Failed to send verification email: ${error.message}`)
  }
}

export async function sendPasswordResetOtp(email: string, otp: string): Promise<void> {
  const resend = getResendClient()
  const { error } = await resend.emails.send({
    from: fromAddress(),
    to: email,
    subject: "Reset your password",
    text: `Your password reset code is ${otp}. It expires in 10 minutes. If you didn't request this, you can ignore this email.`,
    html: `<p>Your password reset code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes.</p><p>If you didn't request this, you can ignore this email.</p>`,
  })
  if (error) {
    throw new Error(`Failed to send password reset email: ${error.message}`)
  }
}

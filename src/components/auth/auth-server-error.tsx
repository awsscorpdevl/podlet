type AuthServerErrorProps = {
  message?: string | null
}

export function AuthServerError({ message }: AuthServerErrorProps) {
  if (!message) {
    return null
  }

  return (
    <p className="rounded-md bg-destructive/10 p-2 text-[10px] font-medium text-destructive">
      {message}
    </p>
  )
}

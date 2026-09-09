import type { ReactNode } from "react"

type AuthFormHeaderProps = {
  title: string
  description: ReactNode
}

export function AuthFormHeader({ title, description }: AuthFormHeaderProps) {
  return (
    <div className="mb-1 flex flex-col items-center gap-1 text-center">
      <div className="mb-1 h-1 w-12 rounded-full bg-admin-primary" />
      <h1 className="text-2xl leading-tight font-extrabold tracking-tight text-admin-text">
        {title}
      </h1>
      <p className="max-w-64 text-balance text-xs text-admin-muted">{description}</p>
    </div>
  )
}

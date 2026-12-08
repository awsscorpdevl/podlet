import { GraduationCap } from "lucide-react"

export default function DashboardPage() {
  return (
    <div className="flex flex-1 items-center justify-center p-4 sm:p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-admin-primary-soft text-admin-primary">
          <GraduationCap className="size-7" />
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-admin-text">Welcome back</h1>
      </div>
    </div>
  )
}

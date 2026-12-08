import { Users } from "lucide-react"

// Placeholder - no team-management functionality wired up yet, just
// the route and its own nav entry (see app-sidebar.tsx) so the shell
// exists ahead of building it out.
export default function TeamPage() {
  return (
    <div className="flex flex-1 items-center justify-center p-4 sm:p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-admin-primary-soft text-admin-primary">
          <Users className="size-7" />
        </div>
        <h1 className="text-xl sm:text-2xl font-bold text-admin-text">Team</h1>
        <p className="text-sm text-admin-muted">Team management coming soon.</p>
      </div>
    </div>
  )
}

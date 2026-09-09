import { GraduationCap } from "lucide-react"
import Link from "next/link"

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          <Link href="/" className="flex items-center gap-2 font-bold text-admin-primary">
            <div className="flex size-8 items-center justify-center rounded-lg bg-admin-primary text-admin-on-primary shadow-lg shadow-admin-primary/20">
              <GraduationCap className="size-5" />
            </div>
            Welkin Public School
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </div>
      <div className="relative hidden bg-admin-text lg:block overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-admin-primary/30 via-transparent to-admin-accent/30 z-10" />
        <div className="absolute inset-0 bg-admin-text/40 z-10" />
        <img
          src="https://images.unsplash.com/photo-1523050335192-ce1dee650771?q=80&w=2070&auto=format&fit=crop"
          alt="School Campus"
          className="absolute inset-0 h-full w-full object-cover scale-105"
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center p-12 text-center z-20">
          <div className="max-w-md space-y-6 backdrop-blur-sm bg-admin-text/20 p-8 rounded-2xl border border-admin-on-primary/10">
            <h2 className="text-4xl font-extrabold tracking-tight text-admin-on-primary drop-shadow-2xl">
              Manage Campus Operations With Confidence
            </h2>
            <p className="text-xl text-admin-on-primary/90 font-medium">
              Access the Welkin Public School admin workspace for admissions, staff coordination,
              and daily operations.
            </p>
            <div className="flex justify-center gap-4 pt-4">
              <div className="flex flex-col items-center">
                <span className="text-2xl font-bold text-admin-primary">20+</span>
                <span className="text-xs text-admin-on-primary/60 uppercase tracking-widest">
                  Years
                </span>
              </div>
              <div className="w-px h-10 bg-admin-on-primary/20" />
              <div className="flex flex-col items-center">
                <span className="text-2xl font-bold text-admin-accent">24/7</span>
                <span className="text-xs text-admin-on-primary/60 uppercase tracking-widest">
                  Oversight
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

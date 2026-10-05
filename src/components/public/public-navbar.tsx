"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
import { GraduationCap, Menu, X } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "cn"

const navLinks = [
  { label: "Home", href: "/" },
  { label: "About Us", href: "/public/about" },
  { label: "Admissions", href: "/public/admissions" },
  { label: "Contact Us", href: "/public/contact" },
]

export function PublicNavbar() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const pathname = usePathname()

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-public-border bg-public-surface backdrop-blur-md">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-public-primary shadow-lg shadow-black/10">
            <GraduationCap className="h-5 w-5 text-public-text" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-bold text-public-text">Welkin Public School</p>
            <p className="text-[10px] tracking-widest text-public-primary uppercase">Est. 1995</p>
          </div>
        </Link>

        {/* Desktop nav */}
        <div className="hidden items-center gap-1 md:flex">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={cn(
                "rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                pathname === link.href
                  ? "bg-public-surface-soft text-public-text"
                  : "text-public-muted hover:bg-public-surface-soft hover:text-public-text"
              )}
            >
              {link.label}
            </Link>
          ))}
        </div>

        {/* Desktop CTA */}
        <div className="hidden items-center gap-3 md:flex">
          <Link
            href="/admin/auth/access-control/signin"
            className={cn(
              buttonVariants({ size: "sm" }),
              "bg-public-primary text-public-text shadow-lg shadow-black/10 hover:bg-public-primary-strong font-semibold"
            )}
          >
            Admin Portal
          </Link>
        </div>

        {/* Mobile toggle */}
        <button
          className="rounded-lg p-2 text-public-muted hover:bg-public-surface-soft hover:text-public-text md:hidden"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle menu"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </nav>

      {/* Mobile menu */}
      {mobileOpen && (
        <div className="border-t border-public-border bg-public-surface px-4 pb-5 md:hidden">
          <div className="mt-3 space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "block rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  pathname === link.href
                    ? "bg-public-surface-soft text-public-text"
                    : "text-public-muted hover:bg-public-surface-soft hover:text-public-text"
                )}
              >
                {link.label}
              </Link>
            ))}
          </div>
          <Link
            href="/admin/auth/access-control/signin"
            onClick={() => setMobileOpen(false)}
            className={cn(
              buttonVariants(),
              "mt-4 w-full bg-public-primary text-public-text hover:bg-public-primary-strong font-semibold"
            )}
          >
            Admin Portal
          </Link>
        </div>
      )}
    </header>
  )
}

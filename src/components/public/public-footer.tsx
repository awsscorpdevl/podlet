import Link from "next/link"
import { GraduationCap, Mail, MapPin, Phone } from "lucide-react"
import { Separator } from "@/components/ui/separator"

const quickLinks = [
  { label: "About Us", href: "/public/about" },
  { label: "Admissions", href: "/public/admissions" },
  { label: "Contact Us", href: "/public/contact" },
  { label: "Admin Portal", href: "/admin/auth/access-control/signin" },
]

const academics = [
  "Primary School (K – 5)",
  "Middle School (6 – 8)",
  "Senior Secondary (9 – 12)",
  "Co-Curricular Activities",
]

export function PublicFooter() {
  return (
    <footer className="bg-public-bg text-public-muted">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand */}
          <div className="space-y-4">
            <Link href="/" className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-public-primary">
                <GraduationCap className="h-5 w-5 text-public-text" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-bold text-public-text">Welkin Public School</p>
                <p className="text-[10px] tracking-widest text-public-primary uppercase">
                  Est. 1995
                </p>
              </div>
            </Link>
            <p className="text-sm leading-relaxed">
              Nurturing young minds with academic excellence, moral values, and a love for lifelong
              learning since 1995.
            </p>
          </div>

          {/* Quick links */}
          <div>
            <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-public-text">
              Quick Links
            </h4>
            <ul className="space-y-2 text-sm">
              {quickLinks.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="transition-colors hover:text-public-primary">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Academics */}
          <div>
            <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-public-text">
              Academics
            </h4>
            <ul className="space-y-2 text-sm">
              {academics.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>

          {/* Contact info */}
          <div>
            <h4 className="mb-4 text-xs font-semibold uppercase tracking-widest text-public-text">
              Contact
            </h4>
            <ul className="space-y-3 text-sm">
              <li className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-public-primary" />
                <span>123 School Road, Edu City, EC 400001</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Phone className="h-4 w-4 shrink-0 text-public-primary" />
                <span>+91 98765 43210</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-public-primary" />
                <span>info@welkinpublicschool.edu</span>
              </li>
            </ul>
          </div>
        </div>

        <Separator className="my-8 bg-public-surface-soft" />

        <div className="flex flex-col items-center justify-between gap-3 text-xs sm:flex-row">
          <p>© {new Date().getFullYear()} Welkin Public School. All rights reserved.</p>
          <p className="text-public-muted">Empowering the next generation.</p>
        </div>
      </div>
    </footer>
  )
}

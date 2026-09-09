import Link from "next/link"
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle,
  ClipboardList,
  FileText,
  GraduationCap,
  MessageSquare,
  UserCheck,
} from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "cn"
import { PublicNavbar } from "@/components/public/public-navbar"
import { PublicFooter } from "@/components/public/public-footer"

const steps = [
  {
    icon: FileText,
    step: "01",
    title: "Submit Application",
    desc: "Complete and submit our online application form with your child's basic details, previous school records, and parental information.",
  },
  {
    icon: ClipboardList,
    step: "02",
    title: "Document Submission",
    desc: "Upload required documents including birth certificate, previous year's report card, transfer certificate, and passport-size photographs.",
  },
  {
    icon: UserCheck,
    step: "03",
    title: "Entrance Assessment",
    desc: "Students applying for Grades 2 and above attend a brief, age-appropriate aptitude and aptitude interaction.",
  },
  {
    icon: MessageSquare,
    step: "04",
    title: "Parent Interview",
    desc: "A warm, informal conversation with our admissions team to understand your family's expectations and our school's philosophy.",
  },
  {
    icon: CalendarCheck,
    step: "05",
    title: "Offer Letter",
    desc: "Successful applicants receive an offer letter within five working days of the parent interview.",
  },
  {
    icon: CheckCircle,
    step: "06",
    title: "Fee Payment & Enrolment",
    desc: "Accept the offer, pay the admission fee, and complete the enrolment forms to secure your child's seat.",
  },
]

const requirements = [
  "Copy of child's birth certificate",
  "Last two years' report cards (Grades 2+)",
  "Transfer Certificate / School Leaving Certificate",
  "Aadhaar Card of student and parent / guardian",
  "6 passport-size photographs",
  "Parent / Guardian ID and address proof",
  "Medical fitness certificate",
]

const keyDates = [
  { label: "Application opens", date: "January 15, 2026" },
  { label: "Application deadline", date: "March 31, 2026" },
  { label: "Entrance assessment", date: "April 7 – 14, 2026" },
  { label: "Parent interviews", date: "April 18 – 25, 2026" },
  { label: "Offer letters dispatched", date: "May 1, 2026" },
  { label: "Enrolment deadline", date: "May 20, 2026" },
  { label: "New academic session begins", date: "June 10, 2026" },
]

const faq = [
  {
    q: "What board is Welkin Public School affiliated to?",
    a: "We are affiliated to the Central Board of Secondary Education (CBSE), New Delhi.",
  },
  {
    q: "Is there a waiting list?",
    a: "Yes. When a grade is full, eligible applicants are placed on a waiting list and notified if a seat opens.",
  },
  {
    q: "Are scholarships available?",
    a: "Yes, merit-based scholarships covering up to 50% of tuition are awarded to top-performing applicants each year.",
  },
  {
    q: "Can I transfer my child mid-year?",
    a: "Mid-year admissions are considered on a case-by-case basis subject to seat availability. Contact our admissions office for details.",
  },
]

export default function AdmissionsPage() {
  return (
    <div className="min-h-screen bg-public-bg text-public-text">
      <PublicNavbar />

      {/* ── Hero ── */}
      <section className="relative flex min-h-[44vh] items-center overflow-hidden px-4 pt-20 pb-14 sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_-10%,rgba(16,185,129,0.14),transparent_70%)]" />
        <div className="relative z-10 mx-auto max-w-4xl text-center">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
            Enrol Today
          </p>
          <h1 className="text-4xl font-extrabold text-public-text sm:text-5xl lg:text-6xl">
            Admissions
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-public-muted">
            Securing a place at Welkin Public School is straightforward. Follow our six-step process
            and give your child a world-class start.
          </p>
          <div className="mt-8 inline-flex items-center gap-2 rounded-full border border-public-border bg-public-primary-soft px-5 py-2 text-sm font-semibold text-public-primary">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-public-primary" />
            Admissions Open for 2025–26
          </div>
        </div>
      </section>

      {/* ── Process ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              How to Apply
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">Admission Process</h2>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((s) => (
              <div
                key={s.step}
                className="relative rounded-2xl border border-public-border bg-public-surface p-6 hover:border-public-primary transition-colors"
              >
                <span className="absolute right-5 top-5 text-4xl font-black text-public-text/5 select-none">
                  {s.step}
                </span>
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <s.icon className="h-5 w-5" />
                </div>
                <h4 className="mb-2 font-bold text-public-text">{s.title}</h4>
                <p className="text-sm text-public-muted leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Requirements + Key Dates ── */}
      <section className="bg-public-surface-soft px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-12 lg:grid-cols-2">
            {/* Requirements */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
                Checklist
              </p>
              <h2 className="mb-8 text-2xl font-bold text-public-text sm:text-3xl">
                Required Documents
              </h2>
              <ul className="space-y-3">
                {requirements.map((req) => (
                  <li key={req} className="flex items-start gap-3 text-public-muted text-sm">
                    <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-public-primary" />
                    {req}
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-xs text-public-muted">
                * All documents must be submitted as clear, legible scans or originals.
              </p>
            </div>

            {/* Key Dates */}
            <div>
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
                Timeline
              </p>
              <h2 className="mb-8 text-2xl font-bold text-public-text sm:text-3xl">
                Key Dates 2025–26
              </h2>
              <div className="space-y-3">
                {keyDates.map((kd) => (
                  <div
                    key={kd.label}
                    className="flex items-center justify-between rounded-xl border border-public-border bg-public-surface px-5 py-3"
                  >
                    <span className="text-sm text-public-muted">{kd.label}</span>
                    <span className="text-sm font-semibold text-public-primary">{kd.date}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Fee Structure ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              Fees
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">
              Fee Structure 2025–26
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-public-muted">
              Transparent, all-inclusive annual fees. No hidden charges.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <Card className="border-public-border bg-public-surface hover:border-public-primary transition-colors">
              <CardHeader>
                <GraduationCap className="mb-2 h-7 w-7 text-public-primary" />
                <CardTitle className="text-public-text">Primary (K–5)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-public-muted">
                <div className="flex justify-between">
                  <span>Admission Fee (one-time)</span>
                  <span className="font-medium text-public-text">₹ 15,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Annual Tuition</span>
                  <span className="font-medium text-public-text">₹ 60,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Activity & Sports</span>
                  <span className="font-medium text-public-text">₹ 8,000</span>
                </div>
                <div className="mt-3 flex justify-between border-t border-public-border pt-3">
                  <span className="font-semibold text-public-text">Total Year 1</span>
                  <span className="font-bold text-public-primary">₹ 83,000</span>
                </div>
              </CardContent>
            </Card>

            <Card className="relative border-public-border bg-public-surface-soft">
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-public-primary px-3 py-1 text-xs font-bold text-public-text">
                Most Popular
              </div>
              <CardHeader>
                <GraduationCap className="mb-2 h-7 w-7 text-public-primary" />
                <CardTitle className="text-public-text">Middle (6–8)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-public-muted">
                <div className="flex justify-between">
                  <span>Admission Fee (one-time)</span>
                  <span className="font-medium text-public-text">₹ 15,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Annual Tuition</span>
                  <span className="font-medium text-public-text">₹ 72,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Activity & Sports</span>
                  <span className="font-medium text-public-text">₹ 10,000</span>
                </div>
                <div className="mt-3 flex justify-between border-t border-public-border pt-3">
                  <span className="font-semibold text-public-text">Total Year 1</span>
                  <span className="font-bold text-public-primary">₹ 97,000</span>
                </div>
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface hover:border-public-primary transition-colors">
              <CardHeader>
                <GraduationCap className="mb-2 h-7 w-7 text-public-primary" />
                <CardTitle className="text-public-text">Senior (9–12)</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-public-muted">
                <div className="flex justify-between">
                  <span>Admission Fee (one-time)</span>
                  <span className="font-medium text-public-text">₹ 15,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Annual Tuition</span>
                  <span className="font-medium text-public-text">₹ 90,000</span>
                </div>
                <div className="flex justify-between">
                  <span>Activity & Sports</span>
                  <span className="font-medium text-public-text">₹ 10,000</span>
                </div>
                <div className="mt-3 flex justify-between border-t border-public-border pt-3">
                  <span className="font-semibold text-public-text">Total Year 1</span>
                  <span className="font-bold text-public-primary">₹ 1,15,000</span>
                </div>
              </CardContent>
            </Card>
          </div>
          <p className="mt-4 text-center text-xs text-public-muted">
            Sibling discounts and merit scholarships available. Contact the admissions office for
            details.
          </p>
        </div>
      </section>

      {/* ── FAQ ── */}
      <section className="bg-public-surface-soft px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl">
          <div className="mb-10 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              FAQ
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-4">
            {faq.map((item) => (
              <details
                key={item.q}
                className="group rounded-xl border border-public-border bg-public-surface px-6 py-5 hover:border-public-primary transition-colors"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-public-text">
                  {item.q}
                  <span className="ml-4 shrink-0 text-public-primary transition-transform group-open:rotate-180">
                    ▾
                  </span>
                </summary>
                <p className="mt-3 text-sm text-public-muted leading-relaxed">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="px-4 py-20 text-center sm:px-6 lg:px-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
          Don&rsquo;t Wait
        </p>
        <h2 className="mb-4 text-3xl font-bold text-public-text sm:text-4xl">
          Seats Are Filling Fast
        </h2>
        <p className="mx-auto mb-8 max-w-md text-public-muted">
          Applications close March 31, 2026. Secure your child&rsquo;s place at Welkin Public School
          today.
        </p>
        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
          <a
            href="mailto:admissions@welkinpublicschool.edu"
            className={cn(
              buttonVariants({ size: "lg" }),
              "min-w-[200px] bg-public-primary text-public-text shadow-xl shadow-black/10 hover:bg-public-primary-strong font-semibold"
            )}
          >
            Apply via Email
            <ArrowRight className="ml-2 h-5 w-5" />
          </a>
          <Link
            href="/public/contact"
            className={cn(
              buttonVariants({ size: "lg", variant: "outline" }),
              "min-w-[200px] border-public-border bg-public-surface-soft text-public-text hover:bg-public-surface-soft"
            )}
          >
            Talk to Us
          </Link>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

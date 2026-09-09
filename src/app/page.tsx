import Link from "next/link"
import {
  ArrowRight,
  BookOpen,
  Calendar,
  FlaskConical,
  GraduationCap,
  Heart,
  Medal,
  Shield,
  Star,
  Trophy,
  Users,
} from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "cn"
import { PublicNavbar } from "@/components/public/public-navbar"
import { PublicFooter } from "@/components/public/public-footer"

export default function HomePage() {
  return (
    <div className="min-h-screen bg-public-bg text-public-text">
      <PublicNavbar />

      {/* ── Hero ── */}
      <section className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 pt-16 sm:px-6 lg:px-8">
        {/* Radial glow background */}
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-20%,rgba(16,185,129,0.2),transparent_70%),radial-gradient(ellipse_60%_50%_at_80%_80%,rgba(134,239,172,0.22),transparent_60%)]" />
        {/* Grid pattern */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.05]"
          style={{
            backgroundImage: `linear-gradient(rgba(15,23,42,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.08) 1px, transparent 1px)`,
            backgroundSize: "60px 60px",
          }}
        />

        <div className="relative z-10 mx-auto max-w-4xl space-y-8 text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-public-border bg-public-primary-soft px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-public-primary-strong">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-public-primary" />
            Admissions Open 2025–26
          </span>

          <h1 className="text-5xl font-extrabold leading-tight tracking-tight text-public-text sm:text-6xl lg:text-7xl">
            Where Knowledge
            <br />
            <span className="bg-gradient-to-r from-public-primary to-public-primary-strong bg-clip-text text-transparent">
              Meets Character
            </span>
          </h1>

          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-public-muted sm:text-xl">
            Welkin Public School has been nurturing young minds with academic excellence, moral
            values, and a passion for lifelong learning since 1995.
          </p>

          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/public/admissions"
              className={cn(
                buttonVariants({ size: "lg" }),
                "min-w-[180px] bg-public-primary text-public-text shadow-xl shadow-black/10 hover:bg-public-primary-strong font-semibold text-base"
              )}
            >
              Apply Now
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
            <Link
              href="/public/about"
              className={cn(
                buttonVariants({ size: "lg", variant: "outline" }),
                "min-w-[180px] border-public-border bg-public-surface text-public-text hover:bg-public-surface-soft text-base"
              )}
            >
              Learn More
            </Link>
          </div>

          {/* Trust badges */}
          <div className="flex flex-wrap items-center justify-center gap-6 pt-4 text-sm text-public-muted">
            <span className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-public-primary" />
              State Rank 1 — 2024
            </span>
            <span className="flex items-center gap-2">
              <Medal className="h-4 w-4 text-public-primary" />
              CBSE Affiliated
            </span>
            <span className="flex items-center gap-2">
              <Star className="h-4 w-4 text-public-primary" />
              ISO 9001:2015 Certified
            </span>
          </div>
        </div>
      </section>

      {/* ── Stats Bar ── */}
      <section className="border-y border-public-border bg-public-surface/80 backdrop-blur-sm">
        <div className="mx-auto grid max-w-5xl grid-cols-2 divide-x divide-public-border lg:grid-cols-4">
          <div className="flex flex-col items-center gap-1 px-6 py-10">
            <span className="text-4xl font-extrabold text-public-primary">1995</span>
            <span className="text-xs uppercase tracking-widest text-public-muted">
              Year Founded
            </span>
          </div>
          <div className="flex flex-col items-center gap-1 px-6 py-10">
            <span className="text-4xl font-extrabold text-public-primary">1 200+</span>
            <span className="text-xs uppercase tracking-widest text-public-muted">
              Students Enrolled
            </span>
          </div>
          <div className="flex flex-col items-center gap-1 px-6 py-10 col-span-2 lg:col-span-1">
            <span className="text-4xl font-extrabold text-public-primary">80+</span>
            <span className="text-xs uppercase tracking-widest text-public-muted">
              Expert Faculty
            </span>
          </div>
          <div className="hidden flex-col items-center gap-1 px-6 py-10 lg:flex">
            <span className="text-4xl font-extrabold text-public-primary">98%</span>
            <span className="text-xs uppercase tracking-widest text-public-muted">
              Board Results
            </span>
          </div>
        </div>
      </section>

      {/* ── Why Choose Us ── */}
      <section className="px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              Why Welkin
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">
              An Education Built for the Future
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-public-muted">
              We combine rigorous academics with character development to prepare students for the
              challenges of tomorrow.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <BookOpen className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Academic Excellence</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                Rigorous CBSE curriculum delivered by highly qualified educators committed to
                helping every student reach their full potential.
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <Heart className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Holistic Development</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                Sports, arts, music, and debate programmes cultivate well-rounded personalities
                beyond the classroom.
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <FlaskConical className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Modern Facilities</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                State-of-the-art science labs, a 10 000-volume library, smart classrooms, and a
                fully equipped computer centre.
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Experienced Faculty</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                Our 80+ educators average 15+ years of teaching experience, blending subject mastery
                with innovative pedagogy.
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <Shield className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Safe Environment</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                24/7 CCTV surveillance, trained security staff, and a robust anti-bullying policy
                ensure every child feels safe and valued.
              </CardContent>
            </Card>

            <Card className="border-public-border bg-public-surface shadow-sm hover:border-public-primary transition-colors">
              <CardHeader>
                <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                  <Users className="h-5 w-5" />
                </div>
                <CardTitle className="text-public-text">Vibrant Community</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-public-muted leading-relaxed">
                An engaged parent body, alumni network of 5 000+, and regular community events make
                Welkin truly a school family.
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* ── Academic Programmes ── */}
      <section className="bg-public-surface-soft px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              Programmes
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">Academic Pathways</h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <div className="group relative overflow-hidden rounded-2xl border border-public-border bg-public-surface p-8 hover:border-public-primary transition-colors">
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-public-primary-soft group-hover:bg-public-primary-soft transition-colors" />
              <GraduationCap className="mb-5 h-8 w-8 text-public-primary" />
              <h3 className="mb-2 text-xl font-bold text-public-text">Primary School</h3>
              <p className="mb-1 text-xs font-medium text-public-primary">Grades K – 5</p>
              <p className="mt-3 text-sm leading-relaxed text-public-muted">
                A play-based and inquiry-driven environment that builds foundational literacy,
                numeracy, and a genuine curiosity for learning.
              </p>
            </div>

            <div className="group relative overflow-hidden rounded-2xl border border-public-border bg-public-surface p-8 hover:border-public-primary transition-colors">
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-public-primary-soft group-hover:bg-public-primary-soft transition-colors" />
              <BookOpen className="mb-5 h-8 w-8 text-public-primary" />
              <h3 className="mb-2 text-xl font-bold text-public-text">Middle School</h3>
              <p className="mb-1 text-xs font-medium text-public-primary">Grades 6 – 8</p>
              <p className="mt-3 text-sm leading-relaxed text-public-muted">
                Bridging exploration and discipline — students deepen subject knowledge, develop
                critical thinking, and discover their passions.
              </p>
            </div>

            <div className="group relative overflow-hidden rounded-2xl border border-public-border bg-public-surface p-8 hover:border-public-primary transition-colors">
              <div className="absolute -right-6 -top-6 h-24 w-24 rounded-full bg-public-primary-soft group-hover:bg-public-primary-soft transition-colors" />
              <Trophy className="mb-5 h-8 w-8 text-public-primary" />
              <h3 className="mb-2 text-xl font-bold text-public-text">Senior Secondary</h3>
              <p className="mb-1 text-xs font-medium text-public-primary">Grades 9 – 12</p>
              <p className="mt-3 text-sm leading-relaxed text-public-muted">
                Science, Commerce, and Arts streams with dedicated mentorship, competitive exam
                coaching, and career counselling.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Latest Announcements ── */}
      <section className="px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-14 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-public-primary">
                Latest News
              </p>
              <h2 className="text-3xl font-bold text-public-text sm:text-4xl">Announcements</h2>
            </div>
            <Link
              href="/public/contact"
              className="text-sm font-medium text-public-primary-strong underline underline-offset-4 hover:text-public-primary-strong"
            >
              View all →
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            <article className="rounded-2xl border border-public-border bg-public-surface p-6 shadow-sm hover:border-public-primary transition-colors">
              <div className="mb-4 flex items-center gap-2 text-xs text-public-muted">
                <Calendar className="h-3.5 w-3.5" />
                <span>March 10, 2026</span>
                <span className="rounded-full bg-public-primary-soft px-2 py-0.5 text-public-primary">
                  Admissions
                </span>
              </div>
              <h4 className="mb-2 font-semibold text-public-text leading-snug">
                2025–26 Admissions Now Open for Grades 1 to 11
              </h4>
              <p className="text-sm text-public-muted leading-relaxed">
                Applications are being accepted online. Submit your forms before the March 31
                deadline to secure your child&rsquo;s seat.
              </p>
            </article>

            <article className="rounded-2xl border border-public-border bg-public-surface p-6 shadow-sm hover:border-public-primary transition-colors">
              <div className="mb-4 flex items-center gap-2 text-xs text-public-muted">
                <Calendar className="h-3.5 w-3.5" />
                <span>February 28, 2026</span>
                <span className="rounded-full bg-public-primary-soft px-2 py-0.5 text-public-primary">
                  Achievement
                </span>
              </div>
              <h4 className="mb-2 font-semibold text-public-text leading-snug">
                Welkin Students Sweep State Science Olympiad — 12 Medals
              </h4>
              <p className="text-sm text-public-muted leading-relaxed">
                Our students brought home 12 medals including three gold at the Annual State Science
                Olympiad 2026.
              </p>
            </article>

            <article className="rounded-2xl border border-public-border bg-public-surface p-6 shadow-sm hover:border-public-primary transition-colors">
              <div className="mb-4 flex items-center gap-2 text-xs text-public-muted">
                <Calendar className="h-3.5 w-3.5" />
                <span>February 14, 2026</span>
                <span className="rounded-full bg-public-primary-soft px-2 py-0.5 text-public-primary">
                  Event
                </span>
              </div>
              <h4 className="mb-2 font-semibold text-public-text leading-snug">
                Annual Day Celebration — A Night to Remember
              </h4>
              <p className="text-sm text-public-muted leading-relaxed">
                Hundreds of families gathered to celebrate student achievements, cultural
                performances, and faculty recognition at our Annual Day 2026.
              </p>
            </article>
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="px-4 py-24 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl overflow-hidden rounded-3xl border border-public-border bg-public-surface p-10 text-center shadow-2xl shadow-black/10 sm:p-16">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_70%_at_50%_50%,rgba(16,185,129,0.08),transparent)]" />
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
            Get Started
          </p>
          <h2 className="mb-4 text-3xl font-bold text-public-text sm:text-4xl">
            Join the Welkin Family
          </h2>
          <p className="mx-auto mb-8 max-w-lg text-public-muted">
            Give your child the foundation they deserve. Apply today and take the first step towards
            a future of excellence.
          </p>
          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/public/admissions"
              className={cn(
                buttonVariants({ size: "lg" }),
                "min-w-[180px] bg-public-primary text-public-text shadow-xl shadow-black/10 hover:bg-public-primary-strong font-semibold text-base"
              )}
            >
              Apply Now
              <ArrowRight className="ml-2 h-5 w-5" />
            </Link>
            <Link
              href="/public/contact"
              className={cn(
                buttonVariants({ size: "lg", variant: "outline" }),
                "min-w-[180px] border-public-border bg-public-surface text-public-text hover:bg-public-surface-soft text-base"
              )}
            >
              Contact Us
            </Link>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

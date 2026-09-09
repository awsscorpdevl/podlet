import Link from "next/link"
import {
  ArrowRight,
  BookOpen,
  GraduationCap,
  Heart,
  Lightbulb,
  Star,
  Target,
  Users,
} from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { cn } from "cn"
import { PublicNavbar } from "@/components/public/public-navbar"
import { PublicFooter } from "@/components/public/public-footer"

const values = [
  {
    icon: Star,
    title: "Excellence",
    desc: "We set high standards in academics and character, encouraging every student to reach their personal best.",
  },
  {
    icon: Heart,
    title: "Compassion",
    desc: "Kindness, empathy, and respect for every individual form the bedrock of our school culture.",
  },
  {
    icon: Target,
    title: "Integrity",
    desc: "Honesty and ethical conduct are non-negotiable principles we model and teach every day.",
  },
  {
    icon: Lightbulb,
    title: "Innovation",
    desc: "We embrace curiosity and creativity, equipping students with the skills to thrive in a changing world.",
  },
  {
    icon: Users,
    title: "Community",
    desc: "Strong partnerships between students, parents, staff, and alumni make Welkin more than a school.",
  },
  {
    icon: BookOpen,
    title: "Lifelong Learning",
    desc: "We instil a love of learning that extends far beyond graduation and career achievements.",
  },
]

const leadership = [
  {
    name: "Dr. Anjali Mehta",
    role: "Principal",
    since: "2010",
    bio: "PhD in Educational Leadership from Delhi University. 25+ years in academia, former CBSE regional board member.",
  },
  {
    name: "Mr. Rajan Iyer",
    role: "Vice Principal – Academics",
    since: "2014",
    bio: "M.Sc. in Mathematics, National Award for Excellence in Teaching 2019.",
  },
  {
    name: "Ms. Priya Sinha",
    role: "Vice Principal – Student Affairs",
    since: "2016",
    bio: "Specialist in child psychology and holistic education with 18 years of experience.",
  },
]

export default function AboutPage() {
  return (
    <div className="min-h-screen bg-public-bg text-public-text">
      <PublicNavbar />

      {/* ── Hero Banner ── */}
      <section className="relative flex min-h-[46vh] items-center overflow-hidden px-4 pt-20 pb-14 sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_-10%,rgba(16,185,129,0.14),transparent_70%)]" />
        <div className="relative z-10 mx-auto max-w-4xl text-center">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
            Who We Are
          </p>
          <h1 className="text-4xl font-extrabold text-public-text sm:text-5xl lg:text-6xl">
            About Us
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-public-muted">
            Three decades of shaping futures, building character, and celebrating learning.
          </p>
        </div>
      </section>

      {/* ── Our Story ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
            {/* Text */}
            <div className="space-y-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-public-primary">
                Our Story
              </p>
              <h2 className="text-3xl font-bold text-public-text sm:text-4xl">
                Thirty Years of Shaping the Next Generation
              </h2>
              <p className="text-public-muted leading-relaxed">
                Welkin Public School was founded in 1995 by visionary educators who believed that
                great schooling goes beyond textbooks. Starting with just 120 students and 12
                teachers in a modest building, we have grown into one of the region&rsquo;s most
                respected institutions with over 1 200 students and 80 faculty members.
              </p>
              <p className="text-public-muted leading-relaxed">
                Our CBSE-affiliated curriculum is designed to nurture critical thinkers,
                compassionate citizens, and lifelong learners. Every policy, programme, and
                tradition at Welkin traces back to one unwavering belief: every child deserves an
                education that unlocks their unique potential.
              </p>
              <p className="text-public-muted leading-relaxed">
                Today, our alumni lead in medicine, engineering, law, arts, and entrepreneurship
                across the globe — a testament to the foundation laid within our walls.
              </p>
            </div>

            {/* Milestone timeline */}
            <div className="space-y-4">
              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-public-primary text-xs font-bold text-public-text">
                    95
                  </div>
                  <div className="mt-2 flex-1 w-px bg-public-surface-soft" />
                </div>
                <div className="pb-6">
                  <p className="font-semibold text-public-text">1995 — The Beginning</p>
                  <p className="mt-1 text-sm text-public-muted">
                    Founded with 120 students and 12 dedicated teachers.
                  </p>
                </div>
              </div>

              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-public-primary/80 text-xs font-bold text-public-text">
                    03
                  </div>
                  <div className="mt-2 flex-1 w-px bg-public-surface-soft" />
                </div>
                <div className="pb-6">
                  <p className="font-semibold text-public-text">2003 — Senior Secondary Added</p>
                  <p className="mt-1 text-sm text-public-muted">
                    Grades 11 &amp; 12 launched with Science and Commerce streams.
                  </p>
                </div>
              </div>

              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-public-primary/60 text-xs font-bold text-public-text">
                    12
                  </div>
                  <div className="mt-2 flex-1 w-px bg-public-surface-soft" />
                </div>
                <div className="pb-6">
                  <p className="font-semibold text-public-text">2012 — New Campus Inaugurated</p>
                  <p className="mt-1 text-sm text-public-muted">
                    State-of-the-art labs, library, and sports complex unveiled.
                  </p>
                </div>
              </div>

              <div className="flex gap-4">
                <div className="flex flex-col items-center">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-public-primary/40 text-xs font-bold text-public-text">
                    24
                  </div>
                </div>
                <div>
                  <p className="font-semibold text-public-text">2024 — State Rank #1</p>
                  <p className="mt-1 text-sm text-public-muted">
                    Awarded the state&rsquo;s highest school excellence ranking for the third
                    consecutive year.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Separator className="mx-auto max-w-7xl bg-public-surface-soft" />

      {/* ── Mission & Vision ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-8 md:grid-cols-2">
            <div className="rounded-2xl border border-public-border bg-public-primary-soft p-8">
              <GraduationCap className="mb-4 h-8 w-8 text-public-primary" />
              <h3 className="mb-3 text-xl font-bold text-public-text">Our Mission</h3>
              <p className="text-public-muted leading-relaxed">
                To provide an inclusive, high-quality education that develops intellectual
                curiosity, ethical character, and the skills required for students to contribute
                meaningfully to society and to lead fulfilling lives.
              </p>
            </div>
            <div className="rounded-2xl border border-public-border bg-public-primary-soft p-8">
              <Star className="mb-4 h-8 w-8 text-public-primary" />
              <h3 className="mb-3 text-xl font-bold text-public-text">Our Vision</h3>
              <p className="text-public-muted leading-relaxed">
                To be the region&rsquo;s foremost institution of learning — a school where every
                student is seen, heard, and empowered to become the best version of themselves,
                ready to lead and serve in a complex, interconnected world.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Core Values ── */}
      <section className="bg-public-surface-soft px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              What We Stand For
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">Our Core Values</h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {values.map((v) => (
              <Card
                key={v.title}
                className="border-public-border bg-public-surface hover:border-public-primary transition-colors"
              >
                <CardHeader>
                  <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                    <v.icon className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-public-text">{v.title}</CardTitle>
                </CardHeader>
                <CardContent className="text-sm text-public-muted leading-relaxed">
                  {v.desc}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* ── Principal's Message ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
            A Word From Our Principal
          </p>
          <h2 className="mb-8 text-3xl font-bold text-public-text sm:text-4xl">
            Principal&rsquo;s Message
          </h2>
          <blockquote className="relative rounded-2xl border border-public-border bg-public-surface px-8 py-10 text-left">
            <span className="absolute left-6 top-4 text-6xl leading-none text-public-primary/30 font-serif select-none">
              &quot;
            </span>
            <p className="relative z-10 text-base leading-relaxed text-public-muted italic">
              At Welkin Public School, we believe that education is the most powerful gift we can
              give a child. Our job is not merely to fill young minds with knowledge, but to ignite
              in them a lifelong flame of curiosity, kindness, and ambition. Every child who walks
              through our doors carries infinite potential. Our responsibility — and our privilege —
              is to help them discover it.
            </p>
            <footer className="mt-6 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-public-primary text-sm font-bold text-public-text">
                AM
              </div>
              <div>
                <p className="font-semibold text-public-text">Dr. Anjali Mehta</p>
                <p className="text-xs text-public-muted">Principal, Welkin Public School</p>
              </div>
            </footer>
          </blockquote>
        </div>
      </section>

      {/* ── Leadership ── */}
      <section className="bg-public-surface-soft px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 text-center">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
              Leadership
            </p>
            <h2 className="text-3xl font-bold text-public-text sm:text-4xl">Our Leadership Team</h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {leadership.map((person) => (
              <div
                key={person.name}
                className="rounded-2xl border border-public-border bg-public-surface p-6 hover:border-public-primary transition-colors"
              >
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-public-primary/10 text-lg font-bold text-public-primary">
                  {person.name
                    .split(" ")
                    .slice(0, 2)
                    .map((n) => n[0])
                    .join("")}
                </div>
                <h4 className="font-bold text-public-text">{person.name}</h4>
                <p className="mb-1 text-xs text-public-primary">{person.role}</p>
                <p className="mb-3 text-xs text-public-muted">Joined {person.since}</p>
                <p className="text-sm text-public-muted leading-relaxed">{person.bio}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="px-4 py-20 text-center sm:px-6 lg:px-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
          Next Step
        </p>
        <h2 className="mb-4 text-3xl font-bold text-public-text">Ready to Be Part of Our Story?</h2>
        <p className="mx-auto mb-8 max-w-md text-public-muted">
          Explore our admissions process or reach out — we&rsquo;d love to meet your family.
        </p>
        <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
          <Link
            href="/public/admissions"
            className={cn(
              buttonVariants({ size: "lg" }),
              "min-w-[180px] bg-public-primary text-public-text shadow-xl shadow-black/10 hover:bg-public-primary-strong font-semibold"
            )}
          >
            Admissions
            <ArrowRight className="ml-2 h-5 w-5" />
          </Link>
          <Link
            href="/public/contact"
            className={cn(
              buttonVariants({ size: "lg", variant: "outline" }),
              "min-w-[180px] border-public-border bg-public-surface-soft text-public-text hover:bg-public-surface-soft"
            )}
          >
            Contact Us
          </Link>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

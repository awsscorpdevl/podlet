import { Clock, Mail, MapPin, Phone } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PublicNavbar } from "@/components/public/public-navbar"
import { PublicFooter } from "@/components/public/public-footer"

const contactDetails = [
  {
    icon: MapPin,
    title: "Our Address",
    lines: ["123 School Road, Edu Nagar", "Edu City, EC 400001, India"],
  },
  {
    icon: Phone,
    title: "Phone",
    lines: ["+91 98765 43210", "+91 22 4567 8900"],
  },
  {
    icon: Mail,
    title: "Email",
    lines: ["info@welkinpublicschool.edu", "admissions@welkinpublicschool.edu"],
  },
  {
    icon: Clock,
    title: "Office Hours",
    lines: ["Mon – Fri: 8:00 AM – 5:00 PM", "Sat: 9:00 AM – 1:00 PM"],
  },
]

export default function ContactPage() {
  return (
    <div className="min-h-screen bg-public-bg text-public-text">
      <PublicNavbar />

      {/* ── Hero Banner ── */}
      <section className="relative flex min-h-[40vh] items-center overflow-hidden px-4 pt-20 pb-12 sm:px-6 lg:px-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_50%_-10%,rgba(16,185,129,0.14),transparent_70%)]" />
        <div className="relative z-10 mx-auto max-w-4xl text-center">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-public-primary">
            Get in Touch
          </p>
          <h1 className="text-4xl font-extrabold text-public-text sm:text-5xl lg:text-6xl">
            Contact Us
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-lg text-public-muted">
            We&rsquo;d love to hear from you. Reach out for admissions enquiries, general questions,
            or to schedule a school visit.
          </p>
        </div>
      </section>

      {/* ── Contact grid ── */}
      <section className="px-4 py-20 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid gap-12 lg:grid-cols-2 lg:items-start">
            {/* Contact form */}
            <div className="rounded-2xl border border-public-border bg-public-surface p-8">
              <h2 className="mb-1 text-2xl font-bold text-public-text">Send a Message</h2>
              <p className="mb-8 text-sm text-public-muted">
                Fill in the form below and our team will respond within one business day.
              </p>

              <form className="space-y-5" action="#" method="post" noValidate>
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="firstName" className="text-public-muted">
                      First name
                    </Label>
                    <Input
                      id="firstName"
                      name="firstName"
                      placeholder="Priya"
                      className="border-public-border bg-public-surface-soft text-public-text placeholder:text-public-muted"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName" className="text-public-muted">
                      Last name
                    </Label>
                    <Input
                      id="lastName"
                      name="lastName"
                      placeholder="Sharma"
                      className="border-public-border bg-public-surface-soft text-public-text placeholder:text-public-muted"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email" className="text-public-muted">
                    Email address
                  </Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="priya@example.com"
                    className="border-public-border bg-public-surface-soft text-public-text placeholder:text-public-muted"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="phone" className="text-public-muted">
                    Phone number
                  </Label>
                  <Input
                    id="phone"
                    name="phone"
                    type="tel"
                    placeholder="+91 98765 43210"
                    className="border-public-border bg-public-surface-soft text-public-text placeholder:text-public-muted"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subject" className="text-public-muted">
                    Subject
                  </Label>
                  <Input
                    id="subject"
                    name="subject"
                    placeholder="Admissions enquiry for Grade 6"
                    className="border-public-border bg-public-surface-soft text-public-text placeholder:text-public-muted"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="message" className="text-public-muted">
                    Message
                  </Label>
                  <textarea
                    id="message"
                    name="message"
                    rows={5}
                    placeholder="How can we help you?"
                    className="w-full rounded-md border border-public-border bg-public-surface-soft px-3 py-2 text-sm text-public-text placeholder:text-public-muted focus:outline-none focus:ring-2 focus:ring-public-primary/50 resize-none"
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full bg-public-primary text-public-text hover:bg-public-primary-strong font-semibold"
                >
                  Send Message
                </Button>
              </form>
            </div>

            {/* Contact details + map */}
            <div className="space-y-6">
              {/* Detail cards */}
              <div className="grid gap-4 sm:grid-cols-2">
                {contactDetails.map((item) => (
                  <Card
                    key={item.title}
                    className="border-public-border bg-public-surface hover:border-public-primary transition-colors"
                  >
                    <CardHeader className="pb-2">
                      <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-public-primary-soft text-public-primary">
                        <item.icon className="h-5 w-5" />
                      </div>
                      <CardTitle className="text-sm text-public-text">{item.title}</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-0.5">
                      {item.lines.map((line) => (
                        <p key={line} className="text-sm text-public-muted">
                          {line}
                        </p>
                      ))}
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Map placeholder */}
              <div className="overflow-hidden rounded-2xl border border-public-border">
                <div className="flex h-64 items-center justify-center bg-public-surface">
                  <div className="text-center">
                    <MapPin className="mx-auto mb-3 h-10 w-10 text-public-primary/60" />
                    <p className="text-sm font-medium text-public-muted">
                      123 School Road, Edu Nagar
                    </p>
                    <p className="text-xs text-public-muted">Edu City, EC 400001</p>
                    <a
                      href="https://maps.google.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-block text-xs text-public-primary underline underline-offset-4 hover:text-public-primary"
                    >
                      Open in Google Maps →
                    </a>
                  </div>
                </div>
              </div>

              {/* Quick note */}
              <div className="rounded-xl border border-public-border bg-public-primary-soft p-5 text-sm text-public-muted leading-relaxed">
                <span className="font-semibold text-public-primary">Planning a visit?</span> We
                welcome families for campus tours on weekdays between 10:00 AM and 3:00 PM. Prior
                appointment is appreciated. Please call or email us to arrange.
              </div>
            </div>
          </div>
        </div>
      </section>

      <PublicFooter />
    </div>
  )
}

// Writes out/_redirects for Netlify (runs after `next build`):
//  - /api/*  -> podlet-backend, as a proxy (status 200): the browser only
//    ever talks to this site, so the sign-in cookie is first-party.
//  - old addresses -> their new ones.
// PODLET_BACKEND_URL picks the backend (default: the school's live one).
import { writeFileSync } from "node:fs"

const backend = (process.env.PODLET_BACKEND_URL ?? "https://api.welkinpublicschool.com").replace(/\/+$/, "")

const rules = [
  `/api/*  ${backend}/api/:splat  200!`,
  `/admin  /admin/dashboard/  302`,
  `/admin/  /admin/dashboard/  302`,
  `/admin/dashboard/academic-classes/*  /admin/dashboard/courses/  301`,
  `/admin/dashboard/academic-classes  /admin/dashboard/courses/  301`,
  `/admin/dashboard/student-class-details/*  /admin/dashboard/enrollments/  301`,
  `/admin/dashboard/student-class-details  /admin/dashboard/enrollments/  301`,
  `/admin/dashboard/table/:t  /admin/dashboard/table/?t=:t  301`,
  `/admin/dashboard/documents/:id/print  /admin/dashboard/documents/print/?id=:id  301`,
]

writeFileSync("out/_redirects", rules.join("\n") + "\n")
console.log(`out/_redirects written (backend: ${backend})`)

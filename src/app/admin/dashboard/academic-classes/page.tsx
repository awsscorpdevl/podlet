import { redirect } from "next/navigation"

// Old address: academic classes are "Courses" now.
export default function Page() {
  redirect("/admin/dashboard/courses")
}

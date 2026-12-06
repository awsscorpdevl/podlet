import { redirect } from "next/navigation"

// Old address: student class details are "Enrollments" now.
export default function Page() {
  redirect("/admin/dashboard/enrollments")
}

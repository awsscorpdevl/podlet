"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { GraduationCapIcon, LayoutDashboardIcon, TableIcon, UsersIcon } from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavUser } from "@/components/nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"

// Hardcoded for now - orchestration-backend already has 11 real
// fundamental chunks (see its own backend_chunks table), but there's
// no "list every chunk" page in podlet yet, so this is just the ones
// the admin table UI has actually been built and tested against this
// session. Swap for a fetched list once that page exists.
const TABLES = [
  // { title: "Students", url: "/admin/dashboard/table/students" },
  // { title: "Enrollments (plain)", url: "/admin/dashboard/table/enrollments" },
  // Its own page: the table with a tab per session.
  { title: "Courses", url: "/admin/dashboard/courses" },
  // Temporary - Excel upload of new students, each placed in a course.
  // { title: "Students + course upload", url: "/admin/dashboard/bulk-upload/students/create-with-class" },
  // Enrollments joined with student + course details.
  { title: "Enrollments", url: "/admin/dashboard/enrollments" },
  // Which subjects each course teaches (many-to-many), with a tab per session.
  { title: "Course subjects", url: "/admin/dashboard/course-subjects" },
]

// Team/access-management-adjacent tables - moved out of the plain
// "Tables" dashboard group since they're about who-can-access-what
// rather than app data, same reasoning that already put "Users" here.
const TEAM_TABLES = [
  { title: "Users", url: "/admin/dashboard/table/user" },
  // Which rows of a root table each user gets in a role. Roles themselves
  // (and their policies) are created in orchestration's Access page.
  { title: "Scopes", url: "/admin/auth/access-management/scopes" },
]

// "Team" (who-can-access-what) is only offered to the account owner -
// a member just doesn't see the group. Hiding it here is navigation only,
// not access control: each table route still enforces the caller's own
// permissions server-side (each query runs inside the caller's group role).
export function AppSidebar({
  email,
  isOwner,
  ...props
}: { email: string; isOwner: boolean } & React.ComponentProps<typeof Sidebar>) {
  // On a phone the sidebar slides in over the page - close it once a link
  // has taken you to another page.
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  React.useEffect(() => {
    setOpenMobile(false)
  }, [pathname, setOpenMobile])

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/admin/dashboard" />}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <GraduationCapIcon className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">Welkin Admin</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Dashboard" render={<Link href="/admin/dashboard" />}>
                <LayoutDashboardIcon />
                <span>Dashboard</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <NavMain
          items={[
            ...(isOwner
              ? [
                  {
                    title: "Team",
                    url: "#",
                    icon: <UsersIcon />,
                    isActive: true,
                    items: TEAM_TABLES,
                  },
                ]
              : []),
            {
              title: "Tables",
              url: "#",
              icon: <TableIcon />,
              isActive: true,
              items: TABLES,
            },
          ]}
        />
      </SidebarContent>
      <SidebarFooter>
        <NavUser email={email} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

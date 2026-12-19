"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ArrowLeftRightIcon, GraduationCapIcon, LayoutDashboardIcon, TableIcon, UsersIcon } from "lucide-react"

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
  // { title: "Students", url: "/admin/dashboard/table?t=students" },
  // { title: "Enrollments (plain)", url: "/admin/dashboard/table?t=enrollments" },
  // Its own page: the table with a tab per session.
  { title: "Courses", url: "/admin/dashboard/courses" },
  // Temporary - Excel upload of new students, each placed in a course.
  // { title: "Students + course upload", url: "/admin/dashboard/bulk-upload?b=students&r=create-with-class" },
  // Enrollments joined with student + course details.
  { title: "Enrollments", url: "/admin/dashboard/enrollments" },
  // Which subjects each course teaches (many-to-many), with a tab per session.
  { title: "Course subjects", url: "/admin/dashboard/course-subjects" },
]

// Team/access-management-adjacent tables - moved out of the plain
// "Tables" dashboard group since they're about who-can-access-what
// rather than app data, same reasoning that already put "Users" here.
const TEAM_TABLES = [
  { title: "Users", url: "/admin/dashboard/table?t=user" },
  // "Scopes" (/admin/auth/access-management/scopes) is hidden from the menu:
  // class teachers are assigned from the Courses table instead. The page
  // still works by its URL.
]

// "Team" (who-can-access-what) is only offered to the account owner -
// a member just doesn't see the group. Hiding it here is navigation only,
// not access control: each table route still enforces the caller's own
// permissions server-side (each query runs inside the caller's group role).
// workingAs: the role a member with several roles works as right now (see
// AdminShell) - shown under the brand, tapping it goes to switch.
export function AppSidebar({
  email,
  isOwner,
  workingAs = null,
  ...props
}: { email: string; isOwner: boolean; workingAs?: string | null } & React.ComponentProps<typeof Sidebar>) {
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
          {workingAs && (
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip={`Working as ${workingAs} - switch`}
                render={<Link href="/admin/choose-role" />}
                className="h-auto border border-sidebar-border py-1.5"
              >
                <ArrowLeftRightIcon />
                <div className="grid flex-1 text-left leading-tight">
                  <span className="text-[11px] text-muted-foreground">Working as</span>
                  <span className="truncate text-sm font-medium">{workingAs}</span>
                </div>
                <span className="text-xs text-muted-foreground">Switch</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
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
              // Documents (ID cards, certificates...) are the owner's for now.
              items: isOwner ? [...TABLES, { title: "Documents", url: "/admin/dashboard/documents" }] : TABLES,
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

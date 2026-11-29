"use client"

import * as React from "react"
import Link from "next/link"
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
} from "@/components/ui/sidebar"

// Hardcoded for now - orchestration-backend already has 11 real
// fundamental chunks (see its own backend_chunks table), but there's
// no "list every chunk" page in podlet yet, so this is just the ones
// the admin table UI has actually been built and tested against this
// session. Swap for a fetched list once that page exists.
const TABLES = [
  { title: "Students", url: "/admin/dashboard/table/students" },
  { title: "Student Class", url: "/admin/dashboard/table/student-class" },
  { title: "Academic Classes", url: "/admin/dashboard/table/academic-classes" },
  // Temporary - Excel upload of new students, each placed in a class.
  { title: "Students + class upload", url: "/admin/dashboard/bulk-upload/students/create-with-class" },
  // Temporary - student classes joined with student + academic class details.
  { title: "Student class details", url: "/admin/dashboard/query/student-class/get-with-details" },
  
]

// Team/access-management-adjacent tables - moved out of the plain
// "Tables" dashboard group since they're about who-can-access-what
// rather than app data, same reasoning that already put "Users" here.
const TEAM_TABLES = [
  { title: "Users", url: "/admin/dashboard/table/user" },
  { title: "Group Roles", url: "/admin/auth/access-management/group-roles" },
  { title: "App User Roles", url: "/admin/auth/access-management/app-user-roles" },
  { title: "Tables", url: "/admin/auth/access-management/tables" },
]

// "Team" (who-can-access-what) is only offered to the account owner -
// a member just doesn't see the group. Hiding it here is navigation only,
// not access control: each table route still enforces the caller's own
// permissions server-side (see dynamic-api's permission guard).
export function AppSidebar({
  email,
  isOwner,
  ...props
}: { email: string; isOwner: boolean } & React.ComponentProps<typeof Sidebar>) {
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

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
]

// Team/access-management-adjacent tables - moved out of the plain
// "Tables" dashboard group since they're about who-can-access-what
// rather than app data, same reasoning that already put "Users" here.
const TEAM_TABLES = [
  { title: "Users", url: "/admin/auth/access-management/user" },
  { title: "Roles", url: "/admin/dashboard/table/roles" },
  { title: "Role Assignments", url: "/admin/auth/access-management/role-assignment" },
  { title: "Permission Conditions", url: "/admin/auth/access-management/permission-condition" },
]

export function AppSidebar({
  email,
  ...props
}: { email: string } & React.ComponentProps<typeof Sidebar>) {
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
            {
              title: "Team",
              url: "#",
              icon: <UsersIcon />,
              isActive: true,
              items: TEAM_TABLES,
            },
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

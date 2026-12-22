"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { ChevronsUpDown, LogOut, Settings } from "lucide-react";

import { Avatar, AvatarFallback } from "@317/ui-common/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@317/ui-common/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@317/ui-common/components/ui/sidebar";
import { useSignOut } from "@/components/layout/use-sign-out";
import { Private } from "@/components/private";

function initials(name: string | null | undefined): string {
  if (!name) return "?";
  return name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

const ROLE_LABELS: Record<string, string> = { staff: "Staff", snco: "SNCO", nco: "NCO" };

/** Sidebar footer: who is signed in, with Settings and Sign out. `onNavigate`
 *  closes the phone's sidebar sheet, as the sidebar's own links do. */
export function UserMenu({ onNavigate }: { onNavigate?: () => void } = {}) {
  const { data: session } = useSession();
  const user = session?.user;
  const { requestSignOut, signOutDialog } = useSignOut();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={user?.name ?? "Account"}>
              <Avatar className="size-8 rounded-md">
                <AvatarFallback className="bg-sidebar-primary text-sidebar-primary-foreground rounded-md text-xs">
                  {initials(user?.name)}
                </AvatarFallback>
              </Avatar>
              <div className="grid flex-1 text-left leading-tight">
                <span className="truncate text-sm font-medium">{user?.name ?? "Signed out"}</span>
                <span className="text-sidebar-foreground/60 truncate text-xs">
                  {session?.role ? (ROLE_LABELS[session.role] ?? session.role) : ""}
                </span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
          >
            <DropdownMenuLabel className="font-normal">
              <p className="text-sm font-medium">{user?.name}</p>
              <Private>
                <p className="text-muted-foreground text-xs">{user?.email}</p>
              </Private>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <Link href="/settings" onClick={onNavigate}>
                  <Settings />
                  Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={requestSignOut}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {signOutDialog}
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

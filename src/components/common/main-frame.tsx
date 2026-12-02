"use client";

import type { ReactNode } from "react";
import { useSidebarStore } from "@/components/common/sidebar-store";
import { cn } from "@/utils/cn";

/** Zone de contenu : plus large quand le menu est réduit, pour profiter de tout l'écran. */
export function MainFrame({ initialCollapsed = false, children }: Readonly<{ initialCollapsed?: boolean; children: ReactNode }>): React.JSX.Element {
  const collapsed = useSidebarStore((state) => state.collapsed) ?? initialCollapsed;
  return <main className={cn("mx-auto w-full flex-1 px-4 py-5 transition-[max-width] sm:px-6 sm:py-6", collapsed ? "max-w-[110rem]" : "max-w-7xl")}>{children}</main>;
}

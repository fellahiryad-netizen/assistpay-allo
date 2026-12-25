"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import {
  Gauge,
  ClipboardCheck,
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Car,
  CopyCheck,
  FilePlus2,
  Handshake,
  HandCoins,
  Bell,
  Landmark,
  LayoutDashboard,
  Mail,
  ScrollText,
  Send,
  ShieldCheck,
  UserRound,
  Users,
  PanelLeftClose,
  PanelLeftOpen,
  type LucideIcon,
} from "lucide-react";
import { SkinToggle } from "@/components/common/skin-toggle";
import { useSidebarStore } from "@/components/common/sidebar-store";
import type { NavGroup, NavIcon } from "@/components/common/nav-items";
import { cn } from "@/utils/cn";
import { withBasePath } from "@/lib/base-path";

const ICONS: Readonly<Record<NavIcon, LucideIcon>> = {
  dashboard: LayoutDashboard,
  pilot: Gauge,
  quality: ClipboardCheck,
  credit: ArrowDownLeft,
  debit: ArrowUpRight,
  partners: Handshake,
  invoice: FilePlus2,
  caar: Car,
  bdg: Building2,
  request: HandCoins,
  transfer: Send,
  bank: Landmark,
  double: CopyCheck,
  hr: Users,
  users: ShieldCheck,
  journal: ScrollText,
  account: UserRound,
  alert: Bell,
  mail: Mail,
};

/** Propriétés du menu latéral. */
export interface SidebarProps {
  groups: NavGroup[];
  /** Menu réduit au dernier passage (cookie lu côté serveur). */
  initialCollapsed?: boolean;
}

function matches(href: string, pathname: string, sens: string | null): boolean {
  const [path, query] = href.split("?");
  if (path === "/") return pathname === "/";
  if (!path || !(pathname === path || pathname.startsWith(`${path}/`))) return false;
  if (!query) return true;
  return new URLSearchParams(query).get("sens") === sens;
}

/** Entrée active : la plus précise de celles qui correspondent à l'adresse. */
function activeHref(groups: NavGroup[], pathname: string, sens: string | null): string | null {
  const candidates = groups.flatMap((group) => group.items).filter((item) => matches(item.href, pathname, sens));
  candidates.sort((a, b) => b.href.length - a.href.length);
  return candidates[0]?.href ?? null;
}

/** Menu latéral : fixe sur grand écran, tiroir sur mobile ; défilement propre si le menu est long. */
export function Sidebar({ groups, initialCollapsed = false }: Readonly<SidebarProps>): React.JSX.Element {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const sens = searchParams.get("sens");
  const open = useSidebarStore((state) => state.open);
  const setOpen = useSidebarStore((state) => state.setOpen);
  const setCollapsed = useSidebarStore((state) => state.setCollapsed);
  const collapsed = useSidebarStore((state) => state.collapsed) ?? initialCollapsed;
  const current = activeHref(groups, pathname, sens);

  useEffect(() => {
    setOpen(false);
  }, [pathname, sens, setOpen]);

  // Raccourci Ctrl+B (ou Cmd+B) : réduire ou épingler le menu.
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        setCollapsed(!(useSidebarStore.getState().collapsed ?? initialCollapsed));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [initialCollapsed, setCollapsed]);

  return (
    <>
      <div
        aria-hidden
        onClick={() => setOpen(false)}
        className={cn("fixed inset-0 z-30 bg-foreground/40", collapsed ? "" : "lg:hidden", open ? "block" : "hidden")}
      />
      <aside
        className={cn(
          "neo-side fixed inset-y-0 left-0 z-40 flex w-72 flex-col transition-transform",
          collapsed ? "" : "lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="neo-brand relative shrink-0 px-5 py-4">
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className="absolute right-2 top-2 hidden items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white/70 hover:bg-white/10 hover:text-white lg:flex"
            title={collapsed ? "Épingler le menu (Ctrl+B)" : "Réduire le menu pour agrandir l'écran (Ctrl+B)"}
            aria-label={collapsed ? "Épingler le menu" : "Réduire le menu"}
          >
            {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
            {collapsed ? "Épingler" : "Réduire"}
          </button>
          <div className="flex items-center gap-3">
            <img src={withBasePath("/logo-allo.png")} alt="Allo Assistance" width={80} height={44} className="neo-logo" />
            <div className="leading-tight">
              <p className="neo-word">
                Assist<span>Pay</span>
              </p>
              <p className="neo-tag">Facturation · créances · règlements</p>
            </div>
          </div>
          <SkinToggle />
        </div>
        <nav className="neo-scroll flex-1 overflow-y-auto px-3 py-4" aria-label="Menu principal">
          {groups.map((group) => (
            <div key={group.label} className="mb-3">
              <p className="neo-group">{group.label}</p>
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = ICONS[item.icon];
                  const active = item.href === current;
                  return (
                    <li key={item.href}>
                      <Link href={item.href} aria-current={active ? "page" : undefined} className="neo-link">
                        <span className="neo-icon">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        {item.label}
                        {item.badge ? <span className="ml-auto rounded-full bg-[hsl(14_90%_55%)] px-2 py-0.5 text-[11px] font-semibold leading-none text-white">{item.badge}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="neo-foot flex shrink-0 items-center gap-2 px-5 py-3">
          <span className="neo-pulse" aria-hidden />
          <span>EURL ALLO ASSISTANCE · Chéraga</span>
        </div>
      </aside>
    </>
  );
}

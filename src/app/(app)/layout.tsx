import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { Header } from "@/components/common/header";
import { filterNav, NAV_GROUPS } from "@/components/common/nav-items";
import { Sidebar } from "@/components/common/sidebar";
import { MainFrame } from "@/components/common/main-frame";
import { MENU_COOKIE } from "@/components/common/menu-cookie";
import { countAlerts } from "@/features/invoices/services/alert-service";
import { autoCaatAdvances } from "@/features/invoices/services/caat-advances";
import { countToIssue } from "@/features/provider-invoices/services/fp-store";
import { countPendingDeletions } from "@/features/invoices/services/deletion-service";
import { AdminNotices } from "@/components/common/admin-notices";
import { DuplicatesBanner } from "@/components/common/duplicates-banner";
import { listDuplicates } from "@/features/invoices/services/duplicate-service";
import { listAdminNotices } from "@/features/system/services/admin-notices";
import { can, PROFILE_LABELS } from "@/features/access/services/access-rules";
import { canSeePlatformAccess } from "@/features/platform-access/access";
import { canAccessTreasury } from "@/features/treasury/services/treasury-access";

export const dynamic = "force-dynamic";

/** Mise en page de l'application connectée : menu filtré selon les accès, en-tête, contenu. */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>): Promise<React.JSX.Element> {
  const user = await requireUser();
  const collapsed = (await cookies()).get(MENU_COOKIE)?.value === "reduit";
  const groups = filterNav(NAV_GROUPS, (module) => {
    if (module === "all") return true;
    if (module === "admin") return user.isAdmin;
    if (module === "history") return !user.isAdmin && can(user, "FACT");
    if (module === "invoices") return can(user, "FCLI") || can(user, "FFOUR");
    if (module === "treasury") return canAccessTreasury(user);
    if (module === "platform") return canSeePlatformAccess(user);
    return can(user, module);
  });
  await autoCaatAdvances(user);
  const [alerts, pendingDeletions, toIssue] = await Promise.all([
    groups.some((group) => group.items.some((item) => item.href === "/alertes")) ? countAlerts(user) : Promise.resolve(0),
    countPendingDeletions(user),
    countToIssue(user),
  ]);
  // Doublons de factures fournisseurs : annoncés à ceux qui gèrent la facturation fournisseur (pastille du menu et bandeau),
  // seulement quand une facture du groupe reste à régler et que le groupe n'a pas été écarté.
  const [notices, duplicates] = await Promise.all([listAdminNotices(user), can(user, "FFOUR", "EDIT") ? listDuplicates(user, { menu: true }) : Promise.resolve(null)]);
  const duplicateGroups = duplicates?.success ? duplicates.data.groups.filter((group) => group.urgent) : [];
  const withBadges = groups.map((group) => ({ ...group, items: group.items.map((item) => (item.href === "/alertes" ? { ...item, badge: alerts } : item.href === "/suppressions" ? { ...item, badge: pendingDeletions } : item.href === "/factures-prestataires" ? { ...item, badge: toIssue } : item.href === "/factures?sens=DEBIT" ? { ...item, badge: duplicateGroups.length } : item)) }));
  return (
    <div className="flex min-h-screen">
      <Suspense fallback={<div className={collapsed ? "hidden" : "hidden w-72 shrink-0 border-r bg-card lg:block"} />}>
        <Sidebar groups={withBadges} initialCollapsed={collapsed} />
      </Suspense>
      <div className="flex min-w-0 flex-1 flex-col">
        <Header userName={user.name} profileLabel={PROFILE_LABELS[user.profile]} initialCollapsed={collapsed} />
        <MainFrame initialCollapsed={collapsed}>
          <AdminNotices notices={notices} />
          <DuplicatesBanner groups={duplicateGroups.length} invoices={duplicateGroups.reduce((n, g) => n + g.items.length, 0)} providers={[...new Set(duplicateGroups.map((g) => g.tiers))]} />
          {children}
        </MainFrame>
      </div>
    </div>
  );
}

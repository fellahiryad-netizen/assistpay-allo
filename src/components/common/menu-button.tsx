"use client";

import { ChevronRight, Menu } from "lucide-react";
import { useSidebarStore } from "@/components/common/sidebar-store";
import { Button } from "@/components/ui/button";
import { withBasePath } from "@/lib/base-path";

/** Propriétés du bouton de menu. */
export interface MenuButtonProps {
  /** Menu réduit au dernier passage (cookie lu côté serveur). */
  initialCollapsed?: boolean;
}

/**
 * Bouton d'ouverture du menu : icône sur mobile ; sur grand écran, quand le menu est réduit, le logo avec une flèche
 * (un clic fait réapparaître le menu par-dessus la page, qui se referme après le choix d'une page).
 */
export function MenuButton({ initialCollapsed = false }: Readonly<MenuButtonProps>): React.JSX.Element {
  const toggle = useSidebarStore((state) => state.toggle);
  const collapsed = useSidebarStore((state) => state.collapsed) ?? initialCollapsed;
  return (
    <>
      <Button type="button" variant="ghost" size="icon" className="lg:hidden" onClick={toggle} aria-label="Ouvrir le menu">
        <Menu />
      </Button>
      {collapsed ? (
        <button type="button" onClick={toggle} className="hidden items-center gap-2 rounded-md border bg-background px-2 py-1 hover:bg-muted lg:flex" aria-label="Afficher le menu" title="Afficher le menu (Ctrl+B pour l'épingler)">
          <img src={withBasePath("/logo-allo.png")} alt="" width={40} height={22} />
          <span className="text-sm font-semibold">Menu</span>
          <ChevronRight className="size-4" aria-hidden />
        </button>
      ) : null}
    </>
  );
}

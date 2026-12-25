import { create } from "zustand";
import { MENU_COOKIE } from "@/components/common/menu-cookie";
import { cookiePath } from "@/lib/base-path";

/** État du menu latéral : tiroir (mobile ou menu réduit) et mode réduit sur grand écran. */
export interface SidebarState {
  open: boolean;
  /** Choix de l'utilisateur ; `null` tant qu'il n'a rien changé (on suit alors le cookie lu par le serveur). */
  collapsed: boolean | null;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  /** Réduit ou épingle le menu et retient le choix. */
  setCollapsed: (collapsed: boolean) => void;
}

/** Store global du menu latéral. */
export const useSidebarStore = create<SidebarState>((set) => ({
  open: false,
  collapsed: null,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
  setCollapsed: (collapsed) => {
    try {
      document.cookie = `${MENU_COOKIE}=${collapsed ? "reduit" : "epingle"}; path=${cookiePath()}; max-age=31536000; samesite=lax`;
    } catch {
      /* le choix reste valable pour cette session */
    }
    set({ collapsed, open: false });
  },
}));

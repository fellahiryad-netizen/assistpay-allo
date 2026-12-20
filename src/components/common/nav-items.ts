import type { ModuleKey } from "@/features/access/types";

/** Entrée du menu latéral. */
export interface NavItem {
  href: string;
  label: string;
  icon: NavIcon;
  /** Onglet du tableau des accès requis ; `admin` = réservé aux administrateurs. */
  module: ModuleKey | "admin" | "all" | "invoices" | "history" | "treasury" | "platform";
  /** Pastille de compteur (renseignée à l'affichage, par exemple le nombre d'alertes). */
  badge?: number;
}

/** Icônes disponibles pour le menu. */
export type NavIcon =
  | "dashboard"
  | "pilot"
  | "quality"
  | "credit"
  | "debit"
  | "partners"
  | "invoice"
  | "caar"
  | "bdg"
  | "request"
  | "transfer"
  | "bank"
  | "double"
  | "hr"
  | "users"
  | "journal"
  | "account"
  | "alert"
  | "mail";

/** Groupe du menu. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}

/** Arborescence du menu, identique à celle de la version actuelle d'AssistPay. */
export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Pilotage",
    items: [
      { href: "/", label: "Tableau de bord", icon: "dashboard", module: "DASH" },
      { href: "/pilotage", label: "Pilotage et clôture", icon: "pilot", module: "PILOT" },
      { href: "/controle", label: "Contrôle qualité", icon: "quality", module: "QC" },
      { href: "/alertes", label: "Alertes impayés", icon: "alert", module: "ALERT" },
    ],
  },
  {
    label: "Factures",
    items: [
      { href: "/factures", label: "Toutes les factures", icon: "invoice", module: "invoices" },
      { href: "/factures?sens=CREDIT", label: "Factures partenaires", icon: "credit", module: "FCLI" },
      { href: "/creances", label: "Créances par compagnie", icon: "credit", module: "FCLI" },
      { href: "/avances", label: "Tableau CAAT / CAAR", icon: "credit", module: "FCLI" },
      { href: "/regul", label: "CAAT Régul 10 %", icon: "credit", module: "FCLI" },
      { href: "/caar-regul", label: "CAAR Régul 10 %", icon: "credit", module: "FCLI" },
      { href: "/factures?sens=DEBIT", label: "Factures fournisseurs", icon: "debit", module: "FFOUR" },
      { href: "/mla", label: "Facture MLA", icon: "invoice", module: "FACT" },
      { href: "/factures-prestataires", label: "Demande facture prestataire", icon: "debit", module: "FFOUR" },
      { href: "/prestataires", label: "Suivi des paiements prestataires", icon: "partners", module: "PREST" },
      { href: "/historique", label: "Historique 2023-2025", icon: "journal", module: "HIST" },
    ],
  },
  {
    label: "Ventes",
    items: [
      { href: "/partenaires", label: "Partenaires", icon: "partners", module: "PART" },
      { href: "/adresses-courrier", label: "Adresses courrier", icon: "mail", module: "PART" },
      { href: "/facturation", label: "Établir une facture", icon: "invoice", module: "FACT" },
      { href: "/avoirs", label: "Factures d'avoir", icon: "invoice", module: "FACT" },
      { href: "/numerotation", label: "Registre de numérotation", icon: "invoice", module: "FACT" },
      { href: "/caar", label: "CAAR production", icon: "caar", module: "CAAR" },
      { href: "/bdg", label: "BDG débours et frais", icon: "bdg", module: "BDG" },
    ],
  },
  {
    label: "Achats et banque",
    items: [
      { href: "/demandes", label: "Demandes de paiement", icon: "request", module: "DP" },
      { href: "/virements", label: "Virements et RIB", icon: "transfer", module: "VIR" },
      { href: "/releve", label: "Relevé bancaire", icon: "bank", module: "RELEVE" },
      { href: "/tresorerie", label: "Trésorerie", icon: "bank", module: "treasury" },
      { href: "/telecom", label: "Suivi télécom", icon: "alert", module: "treasury" },
      { href: "/releve/rapprochement", label: "Double emploi", icon: "double", module: "FFOUR" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/rh", label: "RH (salaires)", icon: "hr", module: "RH" },
      { href: "/suppressions", label: "Suppressions à valider", icon: "alert", module: "admin" },
      { href: "/suppressions", label: "Historique des suppressions", icon: "alert", module: "history" },
      { href: "/acces", label: "Utilisateurs et accès", icon: "users", module: "admin" },
      { href: "/acces-plateforme", label: "Accès plateforme", icon: "users", module: "platform" },
      { href: "/journal", label: "Journal des actions", icon: "journal", module: "all" },
      { href: "/monitoring", label: "Monitoring", icon: "dashboard", module: "admin" },
      { href: "/compte", label: "Mon compte", icon: "account", module: "all" },
    ],
  },
];

/** Garde seulement les entrées que l'utilisateur peut ouvrir . */
export function filterNav(groups: readonly NavGroup[], allows: (module: NavItem["module"]) => boolean): NavGroup[] {
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => allows(item.module)) }))
    .filter((group) => group.items.length > 0);
}

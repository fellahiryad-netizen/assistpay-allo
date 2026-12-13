"use client";

import { useEffect } from "react";

const STORAGE_KEY = "assistpay:scroll";

/** Lit la position enregistrée pour cette page, ou `null`. */
function readSaved(): number | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { path?: unknown; y?: unknown };
    window.sessionStorage.removeItem(STORAGE_KEY);
    return saved.path === window.location.pathname && typeof saved.y === "number" ? saved.y : null;
  } catch {
    return null;
  }
}

/**
 * Garde la position de l'écran quand on valide un filtre : les formulaires marqués `data-keep-scroll`
 * enregistrent la hauteur de défilement, et la page rechargée y revient au lieu de remonter tout en haut.
 */
export function KeepScroll(): null {
  useEffect(() => {
    const saved = readSaved();
    if (saved !== null) window.requestAnimationFrame(() => window.scrollTo({ top: saved, behavior: "instant" }));
    const onSubmit = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof HTMLFormElement) || !target.hasAttribute("data-keep-scroll")) return;
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ path: window.location.pathname, y: window.scrollY }));
      } catch {
        // Stockage indisponible : la page remonte comme avant, sans autre conséquence.
      }
    };
    document.addEventListener("submit", onSubmit);
    return () => document.removeEventListener("submit", onSubmit);
  }, []);
  return null;
}

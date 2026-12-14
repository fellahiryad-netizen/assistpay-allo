import { describe, expect, it } from "vitest";
import { analyseLines } from "@/features/statement/services/statement-matching";
import type { PayableInvoice } from "@/features/invoices/services/invoice-balance";

/** Facture BDG CAAT « débours + frais ». */
function bdg(id: string, succursale: string, over: Partial<PayableInvoice>): PayableInvoice {
  return {
    id, legacyId: `l-${id}`, sens: "CREDIT", status: "EN_ATTENTE", categorie: "BDG CAAT", tiers: `CAAT ${succursale}`, numero: id, libelle: `SINISTRE BDG SEPTEMBRE 2026/CAAT-Succursale-${succursale}`,
    montant: 2_833_044.9, montantGlobal: null, debours: 2_767_356.9, frais: 65_688, dateFacture: "2026-10-20", dateOperation: null, cheque: "", succursale, payroll: false, origine: "", paymentRefs: [], extra: {}, ...over,
  } as unknown as PayableInvoice;
}
const fraisLine = { key: "k-frais", date: "2026-10-28", libelle: "Virt Telecompens/donneur d'ordre: EPE SPA CAAT", montant: 65_688, sens: "CREDIT" as const, type: "VIRMT" as const, numero: "" };

describe("frais de gestion de même montant sur deux factures BDG", () => {
  const alger = bdg("alger3", "ALGER III", { extra: { regDebours: "2026-10-28" } });
  const annaba = bdg("annaba", "ANNABA", { status: "EN_ATTENTE", extra: { regFrais: "2026-10-28" } });
  it("propose la facture qui attend ses frais plutôt que de rattacher la ligne à celle déjà saisie", () => {
    const result = analyseLines({ lines: [fraisLine], pending: [alger], recorded: [annaba], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.recorded).toHaveLength(0);
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.items[0]?.invoiceId).toBe("alger3");
  });
  it("laisse la ligne à traiter quand deux factures déjà saisies ont les mêmes frais", () => {
    const tlemcen = bdg("tlemcen", "TLEMCEN", { extra: { regFrais: "2026-10-30" } });
    const result = analyseLines({ lines: [fraisLine], pending: [], recorded: [annaba, tlemcen], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.recorded).toHaveLength(0);
    expect(result.todo).toHaveLength(1);
  });
  it("rattache normalement quand aucune autre facture n'a ce montant", () => {
    const seul = bdg("seul", "ANNABA", { frais: 70_000, montant: 2_837_356.9, extra: { regFrais: "2026-10-28" } });
    const result = analyseLines({ lines: [{ ...fraisLine, montant: 70_000 }], pending: [], recorded: [seul], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.recorded).toHaveLength(1);
  });
});

describe("virement global sur une facture dont une partie est déjà prise", () => {
  it("ne rattache pas le total à une facture dont les frais sont déjà liés à une autre ligne", () => {
    const annaba = bdg("annaba", "ANNABA", { status: "REGLE", dateOperation: "2026-11-12", montant: 2_065_709.1, debours: 2_000_021.1, frais: 65_688, extra: { regDebours: "2026-11-12", regFrais: "2026-11-12" } });
    const global = { key: "k-tout", date: "2026-11-12", libelle: "Virement /o :CAAT", montant: 2_065_709.1, sens: "CREDIT" as const, type: "VIRMT" as const, numero: "" };
    const result = analyseLines({ lines: [global], pending: [], recorded: [annaba], linkedInvoiceIds: new Set(), transferFor: () => null });
    expect(result.recorded).toHaveLength(1);
    const taken = analyseLines({ lines: [global], pending: [], recorded: [annaba], linkedInvoiceIds: new Set(["annaba"]), transferFor: () => null });
    expect(taken.recorded).toHaveLength(0);
  });
});

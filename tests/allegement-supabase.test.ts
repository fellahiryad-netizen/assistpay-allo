import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ count: 2, updatedAt: new Date("2026-12-24T10:00:00Z"), loads: 0, rows: [] as unknown[] }));
vi.mock("@/lib/db", () => ({
  db: {
    invoice: {
      aggregate: async () => ({ _count: { _all: state.count }, _max: { updatedAt: state.updatedAt } }),
      findMany: async () => { state.loads += 1; return state.rows; },
    },
    setting: { findUnique: async () => null },
  },
}));
vi.mock("@/features/journal/services/journal-service", () => ({ logAction: async () => undefined }));
vi.mock("@/features/system/services/admin-notices", () => ({ notifyAdmins: async () => undefined }));

import type { AuthUser } from "@/features/access/types";
import { listDuplicates } from "@/features/invoices/services/duplicate-service";
import { clearInvoiceReuse, reuseWhileInvoicesUnchanged, STAMP_TTL_MS } from "@/features/invoices/services/invoice-stamp";

const admin = { id: "u", name: "Admin", isAdmin: true, profile: "ADMIN", access: {} } as unknown as AuthUser;
const row = (id: string): unknown => ({ id, numero: "FACT1/2026", tiers: "ALPHA", libelle: "", montant: 10, status: "EN_ATTENTE", dateFacture: null, dateOperation: null, origine: "", createdAt: new Date("2026-12-01"), paymentRefs: [] });

describe("allègement des lectures du menu", () => {
  beforeEach(() => {
    clearInvoiceReuse();
    vi.useRealTimers();
    Object.assign(state, { count: 2, updatedAt: new Date("2026-12-24T10:00:00Z"), loads: 0, rows: [row("a"), row("b")] });
  });

  it("ne relit pas les factures tant que rien n'a changé, avec le même résultat", async () => {
    const first = await listDuplicates(admin, { menu: true });
    const second = await listDuplicates(admin, { menu: true });
    expect(state.loads).toBe(1);
    expect(second).toEqual(first);
    expect(first.success && first.data.groups).toHaveLength(1);
  });

  it("relit après une modification ou une suppression", async () => {
    await listDuplicates(admin, { menu: true });
    state.updatedAt = new Date("2026-12-24T10:05:00Z");
    await listDuplicates(admin, { menu: true });
    expect(state.loads).toBe(2);
    Object.assign(state, { count: 1, rows: [row("a")] });
    const after = await listDuplicates(admin, { menu: true });
    expect(state.loads).toBe(3);
    expect(after.success && after.data.groups).toHaveLength(0);
  });

  it("la page Doublons lit toujours la base", async () => {
    await listDuplicates(admin);
    await listDuplicates(admin);
    expect(state.loads).toBe(2);
  });

  it("recalcule après le délai maximal, sépare les droits et ne garde pas les erreurs", async () => {
    vi.useFakeTimers();
    const compute = vi.fn(async () => 1);
    await reuseWhileInvoicesUnchanged("x|true", compute);
    await reuseWhileInvoicesUnchanged("x|false", compute);
    expect(compute).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(STAMP_TTL_MS + 1);
    await reuseWhileInvoicesUnchanged("x|true", compute);
    expect(compute).toHaveBeenCalledTimes(3);
    await expect(reuseWhileInvoicesUnchanged("y", async () => { throw new Error("panne"); })).rejects.toThrow("panne");
    expect(await reuseWhileInvoicesUnchanged("y", async () => 5)).toBe(5);
  });
});

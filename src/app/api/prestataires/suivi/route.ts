import { NextResponse, type NextRequest } from "next/server";
import { exportProviderTracking } from "@/features/provider-tracking/services/tracking-export";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/prestataires/suivi?tiers=&activite=&annee= — fiche Excel d'un prestataire (paiements débloqués et factures en attente). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const p = request.nextUrl.searchParams;
  const tiers = (p.get("tiers") ?? "").trim();
  if (!tiers) return NextResponse.json({ error: "Prestataire manquant." }, { status: 400 });
  const act = p.get("activite");
  const year = Number(p.get("annee")) || 0;
  const result = await exportProviderTracking(user, { tiers, activity: act === "assistance" || act === "bdg" ? act : "", year: year >= 2000 && year <= 2100 ? year : 0 });
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : result.code === "NOT_FOUND" ? 404 : 500 });
  return new NextResponse(Buffer.from(result.data.bytes), { headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${encodeURIComponent(result.data.name)}"`, "Cache-Control": "no-store" } });
}

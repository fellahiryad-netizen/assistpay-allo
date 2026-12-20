import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { receivablesQuerySchema } from "@/features/receivables/schemas";
import { exportEtatReglementsPdf } from "@/features/receivables/services/receivables-etat-pdf";

export const dynamic = "force-dynamic";

/** GET /api/creances/etat-pdf?detail=CAAT — état des règlements d'un partenaire en PDF (réglé et en attente), à lui envoyer. */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const raw = Object.fromEntries([...request.nextUrl.searchParams.entries()].filter(([, value]) => value !== ""));
  const parsed = receivablesQuerySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Filtres invalides." }, { status: 400 });
  const result = await exportEtatReglementsPdf(user, parsed.data);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : result.code === "VALIDATION" ? 400 : 500 });
  return new NextResponse(Buffer.from(result.data.bytes), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${encodeURIComponent(result.data.name)}"`, "Cache-Control": "no-store" },
  });
}

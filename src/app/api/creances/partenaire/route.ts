import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { receivablesQuerySchema } from "@/features/receivables/schemas";
import { exportPartnerFile } from "@/features/receivables/services/receivables-partner-file";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/creances/partenaire — fichier Excel des paiements en attente d'un partenaire, à envoyer à sa DFC (`detail=CAAT`, filtre année). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const raw = Object.fromEntries([...request.nextUrl.searchParams.entries()].filter(([, value]) => value !== ""));
  const parsed = receivablesQuerySchema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Filtres invalides." }, { status: 400 });
  const query = parsed.data;
  const result = await exportPartnerFile(user, query);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : result.code === "VALIDATION" ? 400 : 500 });
  return new NextResponse(Buffer.from(result.data.bytes), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${encodeURIComponent(result.data.name)}"`, "Cache-Control": "no-store" },
  });
}

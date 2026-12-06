import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { refundsWorkbook } from "@/features/refunds/services/refund-service";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/demandes/remboursements?annee=&compagnie=&succursale= — extraction Excel des remboursements clients (signée du nom du compte connecté). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const result = await refundsWorkbook(user, { annee: Number(params.get("annee")) || null, compagnie: (params.get("compagnie") ?? "").slice(0, 60), succursale: (params.get("succursale") ?? "").slice(0, 60) });
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : 500 });
  return new NextResponse(Buffer.from(result.data.bytes), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${encodeURIComponent(result.data.name)}"`, "Cache-Control": "no-store" },
  });
}

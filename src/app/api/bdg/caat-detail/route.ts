import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { exportCaatMonth } from "@/features/bdg/services/caat-history-export";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/bdg/caat-detail?ids=<id>,<id> — Excel des factures BDG CAAT par succursale (récapitulatif et une feuille par succursale). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const ids = (request.nextUrl.searchParams.get("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (ids.length === 0) return NextResponse.json({ error: "Factures non précisées." }, { status: 400 });
  const result = await exportCaatMonth(user, ids);
  if (!result.success) {
    const status = result.code === "FORBIDDEN" ? 403 : result.code === "NOT_FOUND" ? 404 : result.code === "VALIDATION" ? 400 : 500;
    return NextResponse.json({ error: result.error }, { status });
  }
  return new NextResponse(Buffer.from(result.data.bytes), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.data.name)}`, "Cache-Control": "no-store" },
  });
}

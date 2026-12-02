import { NextResponse, type NextRequest } from "next/server";
import { exportCaarPolices } from "@/features/caar-controles/services/caar-polices-export";
import { parseCaarPolicesQuery } from "@/features/caar-controles/services/caar-polices-query";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/caar-regul/polices?succ=&agence=&statut=&ym= — Excel des polices non retrouvées, annulées et avec sinistre (CAAR Régul 10 %). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const result = await exportCaarPolices(user, parseCaarPolicesQuery(Object.fromEntries(request.nextUrl.searchParams.entries())));
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : result.code === "NOT_FOUND" ? 404 : result.code === "VALIDATION" ? 400 : 500 });
  return new NextResponse(Buffer.from(result.data.bytes), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename="${encodeURIComponent(result.data.name)}"`, "Cache-Control": "no-store" },
  });
}

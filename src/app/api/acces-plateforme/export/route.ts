import { NextResponse, type NextRequest } from "next/server";
import { exportPlatformAccounts } from "@/features/platform-access/services/platform-access-service";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/acces-plateforme/export?pf=CAAR|CAAT|ALL — extraction Excel des accès CALL360 (réservée à la direction et à l'administrateur du suivi). */
export async function GET(request: NextRequest): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const pf = request.nextUrl.searchParams.get("pf");
  const scope = pf === "CAAR" || pf === "CAAT" ? pf : "ALL";
  const result = await exportPlatformAccounts(user, scope);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : 500 });
  return new NextResponse(Buffer.from(result.data.data), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.data.name)}`, "Cache-Control": "no-store" },
  });
}

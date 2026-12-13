import { NextResponse, type NextRequest } from "next/server";
import { readPartnerFile } from "@/features/bdg/services/partner-history";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** GET /api/bdg/historique/<id> — télécharge un fichier Excel partenaire conservé dans le CRM. */
export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const { id } = await context.params;
  const result = await readPartnerFile(user, id);
  if (!result.success) return NextResponse.json({ error: result.error }, { status: result.code === "FORBIDDEN" ? 403 : result.code === "NOT_FOUND" ? 404 : 500 });
  return new NextResponse(Buffer.from(result.data.data), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(result.data.name)}`, "Cache-Control": "no-store" },
  });
}

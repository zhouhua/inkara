import { getUserRow, upsertUserByPhone } from "@/lib/auth-adapter";
import { resolveServerDb } from "@/lib/db-server";
import { mintDesktopToken } from "@/lib/desktop-token";
import { normalizePhone, verifySmsOtp } from "@/lib/sms-otp";

export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { phone?: string; code?: string };
  try {
    body = (await req.json()) as { phone?: string; code?: string };
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const phone = normalizePhone(String(body.phone ?? ""));
  const code = String(body.code ?? "");
  if (!phone || !/^\d{6}$/.test(code)) {
    return Response.json({ error: "invalid_credentials" }, { status: 400 });
  }

  const db = await resolveServerDb();
  if (!db) {
    return Response.json(
      { error: "db_unavailable", message: "Database unavailable" },
      { status: 503 },
    );
  }

  const verified = await verifySmsOtp(db, phone, code);
  if (!verified.ok) {
    return Response.json({ error: verified.error }, { status: 401 });
  }

  const row = await upsertUserByPhone(db, phone);
  const user = (await getUserRow(db, row.id)) ?? row;
  if (user.status === "banned") {
    return Response.json(
      { error: "banned", message: "Account banned" },
      { status: 403 },
    );
  }

  const minted = mintDesktopToken(user.id);
  return Response.json({
    token: minted.token,
    expiresAt: minted.expiresAt,
    user: {
      id: user.id,
      phone: user.phone,
      email: user.email,
      name: user.name,
    },
  });
}

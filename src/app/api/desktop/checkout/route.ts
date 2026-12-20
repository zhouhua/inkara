import { startCheckout } from "@/lib/billing/checkout";
import { requireDesktopUser } from "@/lib/desktop-auth";
import { resolveD1 } from "@/lib/subject";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = await requireDesktopUser(req);
  if (!auth.ok) {
    return Response.json(
      { error: auth.error, message: auth.message },
      { status: auth.status },
    );
  }

  const db = await resolveD1();
  if (!db) {
    return Response.json({ error: "billing_unavailable" }, { status: 503 });
  }

  let body: { sku?: string; channel?: string };
  try {
    body = (await req.json()) as { sku?: string; channel?: string };
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }

  const sku = typeof body.sku === "string" ? body.sku : "";
  const channelRaw = typeof body.channel === "string" ? body.channel : "alipay";
  return startCheckout({
    db,
    userId: auth.user.id,
    sku,
    channelRaw,
    req,
  });
}

import { requireDesktopUser } from "@/lib/desktop-auth";
import { createD1BillingStore } from "@/lib/billing/d1-store";
import { ensureDailyGrant, getBalance } from "@/lib/billing/ledger";
import { resolveD1 } from "@/lib/subject";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await requireDesktopUser(req);
  if (!auth.ok) {
    return Response.json(
      { error: auth.error, message: auth.message },
      { status: auth.status },
    );
  }

  const db = await resolveD1();
  if (!db) {
    return Response.json(
      { error: "billing_unavailable", message: "D1 binding missing" },
      { status: 503 },
    );
  }

  const store = createD1BillingStore(db);
  const now = new Date();
  await ensureDailyGrant(store, auth.user.id, now);
  const balance = await getBalance(store, auth.user.id, now);
  const subRow = await db
    .prepare(
      `SELECT cancel_at_period_end FROM subscriptions
       WHERE user_id = ? AND status = 'active'
       ORDER BY current_period_end DESC LIMIT 1`,
    )
    .bind(auth.user.id)
    .first<{ cancel_at_period_end: number }>();

  return Response.json({
    anonymous: false,
    userId: auth.user.id,
    email: auth.user.email,
    phone: auth.user.phone,
    name: auth.user.name,
    role: auth.user.role,
    status: auth.user.status,
    subscription: {
      active: balance.hasActiveSubscription,
      cancelAtPeriodEnd: Boolean(subRow?.cancel_at_period_end),
    },
    usage: balance.usage,
    period: balance.period,
    credits: {
      purchased: balance.purchased,
      daily: balance.daily,
      goodwill: balance.goodwill,
    },
    goodwillGrantedThisPeriod: balance.goodwillGrantedThisPeriod,
  });
}

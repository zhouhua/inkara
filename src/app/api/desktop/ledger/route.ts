import { requireDesktopUser } from "@/lib/desktop-auth";
import { resolveD1 } from "@/lib/subject";

export const runtime = "nodejs";

type LedgerRow = {
  id: string;
  delta: number;
  reason: string;
  created_at: string;
};

type OrderRow = {
  id: string;
  sku: string;
  amount_fen: number;
  status: string;
  created_at: string;
};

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

  const entries = await db
    .prepare(
      `SELECT id, delta, reason, created_at
       FROM ledger_entries
       WHERE subject_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
    .bind(auth.user.id)
    .all<LedgerRow>();

  const orders = await db
    .prepare(
      `SELECT id, sku, amount_fen, status, created_at
       FROM orders
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 20`,
    )
    .bind(auth.user.id)
    .all<OrderRow>();

  return Response.json({
    entries: entries.results ?? [],
    orders: orders.results ?? [],
  });
}

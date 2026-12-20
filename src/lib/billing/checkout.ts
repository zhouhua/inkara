import { CATALOG, isSkuId, skuLabelKey } from "@/lib/billing/catalog";
import { getPaymentProvider, isPaymentChannel } from "@/lib/billing/providers";
import type { PaymentChannel } from "@/lib/billing/providers/types";
import type { D1Database } from "@/lib/db-server";
import { t } from "@/lib/i18n";
import { requestLocale } from "@/lib/request-locale";

function appOrigin(req: Request): string {
  const envOrigin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (envOrigin) return envOrigin;
  return new URL(req.url).origin;
}

export async function startCheckout(input: {
  db: D1Database;
  userId: string;
  sku: string;
  channelRaw: string;
  req: Request;
}): Promise<Response> {
  if (!isSkuId(input.sku)) {
    return Response.json({ error: "invalid_sku" }, { status: 400 });
  }
  if (!isPaymentChannel(input.channelRaw)) {
    return Response.json({ error: "invalid_channel" }, { status: 400 });
  }
  const channel: PaymentChannel = input.channelRaw;
  const item = CATALOG[input.sku];
  const orderId = `ord_${crypto.randomUUID()}`;

  await input.db
    .prepare(
      `INSERT INTO orders
         (id, user_id, sku, amount_fen, status, channel, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'pending', ?, datetime('now'), datetime('now'))`,
    )
    .bind(orderId, input.userId, input.sku, item.priceFen, channel)
    .run();

  const origin = appOrigin(input.req);
  const notifyUrl = `${origin}/api/billing/webhook/${channel}`;
  const returnUrl = `${origin}/?billing=return&channel=${channel}`;

  try {
    const provider = getPaymentProvider(channel);
    const locale = await requestLocale();
    const label = t(locale, skuLabelKey(input.sku));
    const title = `${t(locale, "brand")} · ${label}`;
    const payment = await provider.createPayment({
      orderId,
      amountFen: item.priceFen,
      title,
      notifyUrl,
      returnUrl,
    });

    if (payment.providerTradeNo) {
      await input.db
        .prepare(
          `UPDATE orders SET provider_trade_no = ?, updated_at = datetime('now')
           WHERE id = ?`,
        )
        .bind(payment.providerTradeNo, orderId)
        .run();
    }

    return Response.json({
      orderId,
      channel,
      provider: provider.id,
      mode: payment.mode ?? (payment.codeUrl ? "qrcode" : "redirect"),
      payUrl: payment.payUrl ?? null,
      codeUrl: payment.codeUrl ?? null,
      amountFen: item.priceFen,
      sku: input.sku,
    });
  } catch (err) {
    await input.db
      .prepare(
        `UPDATE orders SET status = 'failed', updated_at = datetime('now') WHERE id = ?`,
      )
      .bind(orderId)
      .run();
    const message = err instanceof Error ? err.message : "checkout_failed";
    return Response.json(
      { error: "checkout_failed", message },
      { status: 502 },
    );
  }
}

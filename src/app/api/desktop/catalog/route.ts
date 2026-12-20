import { CATALOG } from "@/lib/billing/catalog";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({
    items: Object.entries(CATALOG).map(([sku, item]) => ({
      sku,
      ...item,
    })),
  });
}

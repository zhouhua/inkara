import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/desktop/catalog/route";
import { CATALOG } from "@/lib/billing/catalog";

describe("GET /api/desktop/catalog", () => {
  it("returns the existing billing catalog", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{ sku: string; priceFen: number }>;
    };
    expect(body.items).toHaveLength(Object.keys(CATALOG).length);
    expect(body.items.find((item) => item.sku === "pack_50")?.priceFen).toBe(
      CATALOG.pack_50.priceFen,
    );
  });
});

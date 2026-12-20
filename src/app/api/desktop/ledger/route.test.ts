import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/desktop-auth", () => ({
  requireDesktopUser: vi.fn(),
}));

vi.mock("@/lib/subject", () => ({
  resolveD1: vi.fn(),
}));

import { GET } from "@/app/api/desktop/ledger/route";
import { requireDesktopUser } from "@/lib/desktop-auth";
import { resolveD1 } from "@/lib/subject";

const authMock = vi.mocked(requireDesktopUser);
const dbMock = vi.mocked(resolveD1);

beforeEach(() => {
  authMock.mockReset();
  dbMock.mockReset();
});

describe("GET /api/desktop/ledger", () => {
  it("returns 401 without a desktop session", async () => {
    authMock.mockResolvedValue({
      ok: false,
      status: 401,
      error: "login_required",
    });
    const res = await GET(new Request("http://localhost/api/desktop/ledger"));
    expect(res.status).toBe(401);
  });

  it("returns existing ledger rows and orders", async () => {
    authMock.mockResolvedValue({
      ok: true,
      user: { id: "user-1", status: "active" } as never,
    });
    dbMock.mockResolvedValue({
      prepare: (sql: string) => ({
        bind: () => ({
          all: async () => ({
            results: sql.includes("ledger_entries")
              ? [
                  {
                    id: "led_1",
                    delta: -1,
                    reason: "consume:daily_grant",
                    created_at: "2026-12-20 01:00:00",
                  },
                ]
              : [
                  {
                    id: "ord_1",
                    sku: "pack_50",
                    amount_fen: 990,
                    status: "paid",
                    created_at: "2026-12-19 12:00:00",
                  },
                ],
          }),
        }),
      }),
    } as never);

    const res = await GET(
      new Request("http://localhost/api/desktop/ledger", {
        headers: { Authorization: "Bearer test" },
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      entries: [{ delta: -1, reason: "consume:daily_grant" }],
      orders: [{ sku: "pack_50", amount_fen: 990, status: "paid" }],
    });
  });
});

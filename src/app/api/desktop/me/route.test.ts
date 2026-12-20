import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/desktop-auth", () => ({
  requireDesktopUser: vi.fn(),
}));

vi.mock("@/lib/subject", () => ({
  resolveD1: vi.fn(),
}));

vi.mock("@/lib/billing/d1-store", () => ({
  createD1BillingStore: vi.fn(() => ({})),
}));

vi.mock("@/lib/billing/ledger", () => ({
  ensureDailyGrant: vi.fn(async () => {}),
  getBalance: vi.fn(async () => ({
    purchased: 3,
    daily: 2,
    goodwill: 0,
    usage: 0,
    period: "2026-12",
    hasActiveSubscription: false,
    goodwillGrantedThisPeriod: false,
  })),
}));

import { GET } from "@/app/api/desktop/me/route";
import { requireDesktopUser } from "@/lib/desktop-auth";
import { resolveD1 } from "@/lib/subject";

const authMock = vi.mocked(requireDesktopUser);
const dbMock = vi.mocked(resolveD1);

beforeEach(() => {
  authMock.mockReset();
  dbMock.mockReset();
});

describe("GET /api/desktop/me", () => {
  it("returns 401 without a desktop session", async () => {
    authMock.mockResolvedValue({
      ok: false,
      status: 401,
      error: "login_required",
    });
    const res = await GET(new Request("http://localhost/api/desktop/me"));
    expect(res.status).toBe(401);
  });

  it("returns credits from the existing ledger", async () => {
    authMock.mockResolvedValue({
      ok: true,
      user: {
        id: "user-1",
        email: null,
        phone: "+8613800138000",
        name: null,
        role: "user",
        status: "active",
      } as never,
    });
    dbMock.mockResolvedValue({
      prepare: () => ({
        bind: () => ({
          first: async () => null,
        }),
      }),
    } as never);
    const res = await GET(
      new Request("http://localhost/api/desktop/me", {
        headers: { Authorization: "Bearer test" },
      }),
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      userId: "user-1",
      credits: { purchased: 3, daily: 2, goodwill: 0 },
    });
  });
});

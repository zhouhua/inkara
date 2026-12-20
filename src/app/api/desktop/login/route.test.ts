import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db-server", () => ({
  resolveServerDb: vi.fn(async () => ({})),
}));

vi.mock("@/lib/sms-otp", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/sms-otp")>("@/lib/sms-otp");
  return {
    ...actual,
    verifySmsOtp: vi.fn(async () => ({ ok: true })),
  };
});

vi.mock("@/lib/auth-adapter", () => ({
  upsertUserByPhone: vi.fn(async () => ({
    id: "user-1",
    email: null,
    phone: "+8613800138000",
    name: null,
    status: "active",
    role: "user",
  })),
  getUserRow: vi.fn(async () => ({
    id: "user-1",
    email: null,
    phone: "+8613800138000",
    name: null,
    status: "active",
    role: "user",
  })),
}));

import { POST } from "@/app/api/desktop/login/route";
import { upsertUserByPhone } from "@/lib/auth-adapter";
import { verifyDesktopToken } from "@/lib/desktop-token";
import { verifySmsOtp } from "@/lib/sms-otp";

const verifySmsOtpMock = vi.mocked(verifySmsOtp);
const upsertUserByPhoneMock = vi.mocked(upsertUserByPhone);

beforeEach(() => {
  process.env.AUTH_SECRET = "desktop-secret";
  verifySmsOtpMock.mockReset();
  verifySmsOtpMock.mockResolvedValue({ ok: true });
  upsertUserByPhoneMock.mockClear();
});

describe("POST /api/desktop/login", () => {
  it("returns 400 for a bad phone", async () => {
    const res = await POST(
      new Request("http://localhost/api/desktop/login", {
        method: "POST",
        body: JSON.stringify({ phone: "123", code: "123456" }),
      }),
    );
    expect(res.status).toBe(400);
  });

  it("returns 401 when the code is wrong", async () => {
    verifySmsOtpMock.mockResolvedValue({ ok: false, error: "otp_invalid" });
    const res = await POST(
      new Request("http://localhost/api/desktop/login", {
        method: "POST",
        body: JSON.stringify({ phone: "13800138000", code: "000000" }),
      }),
    );
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toMatchObject({ error: "otp_invalid" });
  });

  it("mints a desktop token after a valid code", async () => {
    const res = await POST(
      new Request("http://localhost/api/desktop/login", {
        method: "POST",
        body: JSON.stringify({ phone: "13800138000", code: "123456" }),
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; user: { id: string } };
    expect(body.user.id).toBe("user-1");
    expect(verifyDesktopToken(body.token)).toBe("user-1");
  });
});

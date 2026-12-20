import { describe, expect, it } from "vitest";
import {
  mintDesktopToken,
  readBearerToken,
  verifyDesktopToken,
} from "./desktop-token";

describe("desktop token", () => {
  it("round-trips user id", () => {
    process.env.AUTH_SECRET = "desktop-secret";
    const { token, expiresAt } = mintDesktopToken("user-1", 1_000);
    expect(expiresAt).toBeGreaterThan(1_000);
    expect(verifyDesktopToken(token, 1_000)).toBe("user-1");
  });

  it("rejects tampered or expired tokens", () => {
    process.env.AUTH_SECRET = "desktop-secret";
    const { token, expiresAt } = mintDesktopToken("user-1", 1_000);
    expect(verifyDesktopToken(`${token}x`, 1_000)).toBeNull();
    expect(verifyDesktopToken(token, expiresAt + 1)).toBeNull();
  });

  it("reads a bearer header", () => {
    const req = new Request("http://localhost/api/desktop/me", {
      headers: { Authorization: "Bearer abc.def" },
    });
    expect(readBearerToken(req)).toBe("abc.def");
    expect(readBearerToken(new Request("http://localhost"))).toBeNull();
  });
});

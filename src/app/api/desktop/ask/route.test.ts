import { beforeEach, describe, expect, it, vi } from "vitest";

const streamText = vi.fn();
const createLlmModel = vi.fn(() => ({ provider: "mock" }));

vi.mock("ai", () => ({
  streamText: (...args: unknown[]) => streamText(...args),
  APICallError: {
    isInstance: (error: unknown) =>
      Boolean(error && typeof error === "object" && "statusCode" in error),
  },
}));

vi.mock("@/lib/llm", async () => {
  const actual = await vi.importActual<typeof import("@/lib/llm")>("@/lib/llm");
  return {
    ...actual,
    createLlmModel: (...args: unknown[]) => createLlmModel(...args),
  };
});

vi.mock("@/lib/desktop-auth", () => ({
  requireDesktopUser: vi.fn(async () => ({
    ok: true,
    user: { id: "user-1", status: "active" },
  })),
}));

vi.mock("@/lib/billing/gate", () => ({
  gateUserAskConsume: vi.fn(async () => ({
    ok: true,
    subjectId: "user-1",
    via: "daily_grant",
    store: {},
  })),
  refundAskConsume: vi.fn(async () => {}),
}));

import { POST } from "@/app/api/desktop/ask/route";
import { gateUserAskConsume, refundAskConsume } from "@/lib/billing/gate";
import { requireDesktopUser } from "@/lib/desktop-auth";

const gateMock = vi.mocked(gateUserAskConsume);
const refundMock = vi.mocked(refundAskConsume);
const authMock = vi.mocked(requireDesktopUser);

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/desktop/ask", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test",
    },
    body: JSON.stringify(body),
  });
}

async function readSse(res: Response) {
  const text = await res.text();
  return text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>);
}

beforeEach(() => {
  streamText.mockReset();
  createLlmModel.mockClear();
  gateMock.mockReset();
  refundMock.mockReset();
  authMock.mockReset();
  authMock.mockResolvedValue({
    ok: true,
    user: { id: "user-1", status: "active" } as never,
  });
  gateMock.mockResolvedValue({
    ok: true,
    subjectId: "user-1",
    via: "daily_grant",
    store: {} as never,
  });
  process.env.MODEL_API_KEY = "env-key";
  process.env.MODEL_BASE_URL = "https://example.com/v1";
  process.env.MODEL_NAME = "test-model";
});

describe("POST /api/desktop/ask", () => {
  it("returns 401 when the desktop token is missing", async () => {
    authMock.mockResolvedValue({
      ok: false,
      status: 401,
      error: "login_required",
    });
    const res = await POST(jsonRequest({ prompt: "总结画面" }));
    expect(res.status).toBe(401);
    expect(gateMock).not.toHaveBeenCalled();
  });

  it("returns 429 when credits are exhausted", async () => {
    gateMock.mockResolvedValue({
      ok: false,
      status: 429,
      error: "quota_exhausted",
    });
    const res = await POST(jsonRequest({ prompt: "总结画面" }));
    expect(res.status).toBe(429);
    expect(streamText).not.toHaveBeenCalled();
  });

  it("refunds once when model initialization fails", async () => {
    createLlmModel.mockImplementationOnce(() => {
      throw new Error("private detail");
    });
    const res = await POST(jsonRequest({ prompt: "总结画面" }));
    expect(await readSse(res)).toEqual([
      { type: "error", error: "stream_failed", message: "upstream" },
    ]);
    expect(refundMock).toHaveBeenCalledTimes(1);
  });

  it("streams a screenshot answer", async () => {
    streamText.mockReturnValue({
      textStream: (async function* () {
        yield "画面";
        yield "说明";
      })(),
      text: Promise.resolve("画面说明"),
    });
    const res = await POST(
      jsonRequest({
        prompt: "总结画面",
        image: "data:image/png;base64,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      }),
    );
    expect(res.status).toBe(200);
    const events = await readSse(res);
    expect(events.some((event) => event.type === "delta")).toBe(true);
    expect(events.find((event) => event.type === "done")).toMatchObject({
      type: "done",
      text: "画面说明",
    });
    expect(refundMock).not.toHaveBeenCalled();
  });
});

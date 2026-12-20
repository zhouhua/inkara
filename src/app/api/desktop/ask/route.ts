import { gateUserAskConsume, refundAskConsume } from "@/lib/billing/gate";
import { requireDesktopUser } from "@/lib/desktop-auth";
import { createLlmModel, resolveLlmCredentials } from "@/lib/llm";
import { APICallError, streamText, type ModelMessage } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_PROMPT = 4_000;
const MAX_IMAGE_CHARS = 12_000_000;
const MAX_TURNS = 16;

type Turn = { role: "user" | "assistant"; text: string };

type AskBody = {
  prompt?: string;
  image?: string;
  turns?: Turn[];
  locale?: "zh" | "en";
};

type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "done"; text: string }
  | { type: "error"; error: string; message?: string };

function jsonError(body: { error: string; message?: string }, status: number) {
  return Response.json(body, { status });
}

function imageDataUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || value.length > MAX_IMAGE_CHARS) return null;
  if (
    value.startsWith("data:image/png;base64,") ||
    value.startsWith("data:image/jpeg;base64,")
  ) {
    return value;
  }
  if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 32) {
    return `data:image/png;base64,${value.replace(/\s+/g, "")}`;
  }
  return null;
}

function cleanTurns(input: unknown): Turn[] {
  if (!Array.isArray(input)) return [];
  const turns: Turn[] = [];
  for (const item of input.slice(-MAX_TURNS)) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Turn).role;
    const text =
      typeof (item as Turn).text === "string" ? (item as Turn).text.trim() : "";
    if ((role !== "user" && role !== "assistant") || !text) continue;
    if (text.length > MAX_PROMPT) continue;
    turns.push({ role, text });
  }
  return turns;
}

export async function POST(req: Request) {
  const auth = await requireDesktopUser(req);
  if (!auth.ok) {
    return jsonError({ error: auth.error, message: auth.message }, auth.status);
  }

  let body: AskBody;
  try {
    body = (await req.json()) as AskBody;
  } catch {
    return jsonError({ error: "invalid_json" }, 400);
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt || prompt.length > MAX_PROMPT) {
    return jsonError({ error: "invalid_prompt" }, 400);
  }

  const image =
    typeof body.image === "string" && body.image.length > 0
      ? imageDataUrl(body.image)
      : null;
  if (typeof body.image === "string" && body.image.length > 0 && !image) {
    return jsonError({ error: "invalid_image" }, 400);
  }

  const resolved = resolveLlmCredentials({});
  if (!resolved.ok) {
    return jsonError({ error: resolved.error, message: resolved.message }, 500);
  }

  const gate = await gateUserAskConsume(auth.user.id);
  if (!gate.ok) {
    return jsonError({ error: gate.error, message: gate.message }, gate.status);
  }

  const locale = body.locale === "en" ? "en" : "zh";
  const turns = cleanTurns(body.turns);
  const system =
    locale === "en"
      ? "You answer questions about the user's screenshot. Use only the provided image and conversation. Be concise and accurate."
      : "你根据用户提供的截图回答问题。只使用给出的图片和对话，回答准确、简洁。";

  const messages: ModelMessage[] = turns.map((turn) =>
    turn.role === "assistant"
      ? { role: "assistant", content: turn.text }
      : { role: "user", content: turn.text },
  );

  messages.push({
    role: "user",
    content: image
      ? [
          { type: "text", text: prompt },
          { type: "image", image },
        ]
      : prompt,
  });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StreamEvent) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
        );
      };

      let reply = "";
      let failed = false;
      try {
        const result = streamText({
          model: createLlmModel(resolved.creds),
          system,
          messages,
          temperature: 0.4,
          maxOutputTokens: 2000,
          onError() {
            failed = true;
          },
        });

        for await (const delta of result.textStream) {
          if (!delta) continue;
          reply += delta;
          send({ type: "delta", text: delta });
        }

        const finalText = (await result.text).trim() || reply.trim();
        if (failed || !finalText) {
          throw new Error("empty_reply");
        }
        if (finalText.length > reply.length) {
          send({ type: "delta", text: finalText.slice(reply.length) });
        }
        send({ type: "done", text: finalText });
        controller.close();
      } catch (error) {
        await refundAskConsume(gate);
        if (APICallError.isInstance(error)) {
          const status = error.statusCode;
          send({
            type: "error",
            error:
              status === 401 || status === 403
                ? "unauthorized"
                : "upstream_error",
            message: "upstream",
          });
        } else {
          send({
            type: "error",
            error: "stream_failed",
            message: "upstream",
          });
        }
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

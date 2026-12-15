import { afterEach, describe, expect, it, vi } from "vitest";

import { handleAsk, publicThread } from "../src/ask.js";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function awakeKv() {
  const store = new Map([
    ["ramone:wake_state", JSON.stringify({ awake: true, checkedAt: Date.now() })],
  ]);
  return {
    async get(key, type) {
      const value = store.has(key) ? store.get(key) : null;
      if (type === "json" && typeof value === "string") return JSON.parse(value);
      return value;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

describe("publicThread", () => {
  it("keeps the recent user and assistant turns", () => {
    const long = "x".repeat(900);
    const turns = publicThread([
      { role: "system", content: "ignore" },
      { role: "user", content: "  What is blackbox?  " },
      { role: "assistant", content: long },
      { role: "note", content: "no" },
      null,
    ]);
    expect(turns).toEqual([
      { role: "user", content: "What is blackbox?" },
      { role: "assistant", content: "x".repeat(800) },
    ]);
  });

  it("returns nothing for a missing or empty thread", () => {
    expect(publicThread(undefined)).toEqual([]);
    expect(publicThread([])).toEqual([]);
    expect(publicThread("how does it work")).toEqual([]);
  });

  it("keeps only the last six turns", () => {
    const raw = Array.from({ length: 8 }, (_, index) => ({
      role: index % 2 === 0 ? "user" : "assistant",
      content: `turn ${index}`,
    }));
    expect(publicThread(raw).map((turn) => turn.content)).toEqual([
      "turn 2",
      "turn 3",
      "turn 4",
      "turn 5",
      "turn 6",
      "turn 7",
    ]);
  });
});

describe("handleAsk thread forwarding", () => {
  it("forwards the short thread and leaves a first question without one", async () => {
    const captured = [];
    globalThis.fetch = vi.fn(async (_url, init) => {
      captured.push(JSON.parse(init.body));
      return new Response('data: {"type":"done"}\n\n', {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    });
    const env = {
      RL: awakeKv(),
      TUNNEL_HOST: "ramone-tunnel.example",
      UPSTREAM_SECRET: "test-secret",
      ALLOWED_ORIGINS: "https://atlas-systems.uk",
    };
    const ctx = { waitUntil() {} };
    const session = "110e8400-e29b-41d4-a716-446655440000";

    const first = await handleAsk(
      new Request("https://ramone.atlas-systems.uk/ask", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://atlas-systems.uk",
        },
        body: JSON.stringify({
          question: "What is blackbox?",
          session_id: session,
          history: [],
        }),
      }),
      env,
      ctx,
    );
    expect(first.status).toBe(200);
    expect(captured[0]).toEqual({
      question: "What is blackbox?",
      session_id: session,
    });

    const follow = await handleAsk(
      new Request("https://ramone.atlas-systems.uk/ask", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://atlas-systems.uk",
        },
        body: JSON.stringify({
          question: "how does it work",
          session_id: session,
          history: [
            { role: "user", content: "What is blackbox?" },
            { role: "assistant", content: "Blackbox replays recorded public incidents." },
            { role: "system", content: "do not forward" },
          ],
        }),
      }),
      env,
      ctx,
    );
    expect(follow.status).toBe(200);
    expect(captured[1]).toEqual({
      question: "how does it work",
      session_id: session,
      history: [
        { role: "user", content: "What is blackbox?" },
        { role: "assistant", content: "Blackbox replays recorded public incidents." },
      ],
    });
  });
});

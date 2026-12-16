import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { handleAsk } from "../src/ask.js";
import { handleFailureCapture } from "../src/failure-capture.js";
import worker, { PUBLIC_ROUTES } from "../src/index.js";
import { handleStatus } from "../src/status.js";

const SRC = join(import.meta.dirname, "../src");
const TUNNEL_HOST = "ramone-tunnel.example";
const PUBLIC_SESSION = "110e8400-e29b-41d4-a716-446655440000";
const PRIVATE_LOOP_MARKERS = [
  "ramone-agent",
  "ramone_agent",
  "PLANNER_MODEL",
  "FAST_PLANNER_MODEL",
  "qwen2.5:32b",
  "hermes-agent",
  "openwebui",
  ":3000",
  ":11434",
  ":8095",
  ":8642",
  ":8643",
  ":18197",
  "watch-tunnel",
  "watch-concierge",
  "hermes-voice",
  "honcho",
  "ramone-memory",
];
const TUNNEL_PATHS = new Set(["/ask/stream", "/health", "/feedback/failure"]);

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

function sourceFiles() {
  return readdirSync(SRC)
    .filter((name) => name.endsWith(".js"))
    .map((name) => ({ name, text: readFileSync(join(SRC, name), "utf8") }));
}

function kv(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    async get(key, type) {
      const value = store.has(key) ? store.get(key) : null;
      if (value == null) return null;
      if (type === "json" && typeof value === "string") return JSON.parse(value);
      return value;
    },
    async put(key, value) {
      store.set(key, value);
    },
  };
}

function caller() {
  const pending = [];
  return {
    waitUntil(promise) {
      pending.push(promise);
    },
    flush: () => Promise.all(pending),
  };
}

function installFetch() {
  const calls = [];
  globalThis.fetch = vi.fn(async (url, init) => {
    calls.push({ url: String(url), init });
    const path = new URL(url).pathname;
    if (path === "/health") return new Response("ok", { status: 200 });
    if (path === "/feedback/failure") {
      return new Response(
        JSON.stringify({
          stored: true,
          case_id: "pending-public-boundary",
          filename: "pending-public-boundary.toml",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response('data: {"type":"token","text":"public"}\n\ndata: {"type":"done"}\n\n', {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  });
  return calls;
}

function assertTunnelOnly(calls) {
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) {
    const url = new URL(call.url);
    expect(url.protocol).toBe("https:");
    expect(url.host).toBe(TUNNEL_HOST);
    expect(TUNNEL_PATHS.has(url.pathname)).toBe(true);
    const serialized = JSON.stringify(call);
    for (const marker of PRIVATE_LOOP_MARKERS) {
      expect(serialized).not.toContain(marker);
    }
  }
}

describe("public routes name the model they use", () => {
  it("records qwen3.5-mtp only on the public ask and leaves the other routes without a model", () => {
    expect(PUBLIC_ROUTES.map((route) => `${route.method} ${route.path}`)).toEqual([
      "GET /",
      "GET /.well-known/security.txt",
      "GET /status",
      "POST /ask",
      "POST /feedback/failure",
      "GET /_meta",
    ]);
    for (const route of PUBLIC_ROUTES) {
      expect(Object.hasOwn(route, "model")).toBe(true);
      if (route.method === "POST" && route.path === "/ask") {
        expect(route.model).toBe("qwen3.5-mtp");
      } else {
        expect(route.model).toBeNull();
      }
      expect(["qwen2.5:32b", "qwen3:14b", "hermes-agent"]).not.toContain(route.model);
    }
  });

  it("serves the same route list without the model name", async () => {
    const response = await worker.fetch(new Request("https://ramone.atlas-systems.uk/_meta"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.endpoints).toEqual(
      PUBLIC_ROUTES.map(({ method, path }) => ({
        method,
        path,
        description: expect.any(String),
      })),
    );
    expect(body.endpoints.every((endpoint) => endpoint.description.length > 0)).toBe(true);
    expect(JSON.stringify(body)).not.toContain("qwen3.5-mtp");
    expect(body.endpoints.every((endpoint) => endpoint.model === undefined)).toBe(true);
  });
});

describe("the public edge cannot call the private loop", () => {
  it("keeps private-loop names out of the worker source", () => {
    const files = sourceFiles();
    expect(files.map((file) => file.name)).toEqual(expect.arrayContaining(["ask.js", "index.js"]));
    for (const file of files) {
      for (const marker of PRIVATE_LOOP_MARKERS) {
        expect(file.text, `${file.name} contains ${marker}`).not.toContain(marker);
      }
      const tunnelPaths = [
        ...file.text.matchAll(/https:\/\/\$\{env\.TUNNEL_HOST\}([/a-z0-9_-]*)/g),
      ].map((match) => match[1]);
      for (const path of tunnelPaths) {
        expect(TUNNEL_PATHS.has(path), `${file.name} fetches ${path}`).toBe(true);
      }
    }
  });

  it("asks the tunnel only, and drops a private-loop session", async () => {
    const calls = installFetch();
    const notifyCalls = [];
    const ctx = caller();
    const env = {
      RL: kv({
        "ramone:wake_state": JSON.stringify({ awake: true, checkedAt: Date.now() }),
      }),
      TUNNEL_HOST,
      UPSTREAM_SECRET: "test-secret",
      NOTIFY_TOKEN: "test-token",
      ATLAS_NOTIFY: {
        async fetch(url, init) {
          notifyCalls.push({ url: String(url), body: init.body });
          return new Response("ok", { status: 202 });
        },
      },
    };

    const response = await handleAsk(
      new Request("https://ramone.atlas-systems.uk/ask", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://atlas-systems.uk" },
        body: JSON.stringify({
          question: "Call the private planning loop",
          session_id: "planner-chat-1",
          model: "qwen2.5:32b",
          tool: "github_tool",
          history: [{ role: "assistant", content: "private planner memory" }],
        }),
      }),
      env,
      ctx,
    );
    expect(response.status).toBe(200);
    await response.text();
    await ctx.flush();

    assertTunnelOnly(calls);
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual(["/ask/stream"]);
    expect(JSON.parse(calls[0].init.body)).toEqual({
      question: "Call the private planning loop",
      session_id: null,
      history: [{ role: "assistant", content: "private planner memory" }],
    });
    expect(notifyCalls.map((call) => call.url)).toEqual(["https://atlas-notify/notify"]);
    expect(notifyCalls[0].body).not.toContain("planner-chat-1");
    expect(notifyCalls[0].body).not.toContain(PUBLIC_SESSION);
    expect(notifyCalls[0].body).not.toContain("qwen2.5:32b");
  });

  it("forwards a public browser session only on the tunnel ask", async () => {
    const calls = installFetch();
    const ctx = caller();
    const response = await handleAsk(
      new Request("https://ramone.atlas-systems.uk/ask", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://atlas-systems.uk" },
        body: JSON.stringify({
          question: "What is blackbox?",
          session_id: PUBLIC_SESSION,
        }),
      }),
      {
        RL: kv({
          "ramone:wake_state": JSON.stringify({ awake: true, checkedAt: Date.now() }),
        }),
        TUNNEL_HOST,
        UPSTREAM_SECRET: "test-secret",
      },
      ctx,
    );
    expect(response.status).toBe(200);
    await response.text();
    await ctx.flush();

    assertTunnelOnly(calls);
    expect(JSON.parse(calls[0].init.body).session_id).toBe(PUBLIC_SESSION);
    expect(calls).toHaveLength(1);
  });

  it("probes and captures only the public tunnel paths", async () => {
    const calls = installFetch();
    const ctx = caller();
    const env = { RL: kv(), TUNNEL_HOST, UPSTREAM_SECRET: "test-secret" };

    const status = await handleStatus(
      new Request("https://ramone.atlas-systems.uk/status"),
      env,
      ctx,
    );
    expect(status.status).toBe(200);

    const captured = await handleFailureCapture(
      new Request("https://ramone.atlas-systems.uk/feedback/failure", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question: "What is Ramone?",
          answer: "Ramone is the public ask.",
          reason: "Missing citation",
          session_id: PUBLIC_SESSION,
          sources: [{ id: "doc.md#0", preview: "Public preview" }],
        }),
      }),
      env,
      ctx,
    );
    expect(captured.status).toBe(202);
    await ctx.flush();

    assertTunnelOnly(calls);
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      "/health",
      "/feedback/failure",
    ]);
    expect(calls[1].init.body).not.toContain(PUBLIC_SESSION);
  });

  it("keeps the public page ask on this origin", () => {
    const core = readFileSync(join(SRC, "frontend-core.js"), "utf8");
    const shell = readFileSync(join(SRC, "frontend.js"), "utf8");

    expect(core).toContain('fetch("/ask"');
    expect(core).toContain('fetch("/status"');
    expect(core).toContain('fetch("/feedback/failure"');
    expect(core).toContain('var KEY = "ramone:session_id"');
    expect(core).toContain("window.sessionStorage.getItem(KEY)");
    expect(shell).toContain('var STATUS_URL = "https://api.atlas-systems.uk/v1/stats"');
    expect(shell).toContain('var SEARCH_URL = "https://api.atlas-systems.uk/v1/search"');
    for (const marker of PRIVATE_LOOP_MARKERS) {
      expect(core).not.toContain(marker);
      expect(shell).not.toContain(marker);
    }
  });
});

describe("the public edge reaches only its tunnel and its notifier", () => {
  const SERVER_FILES = ["ask.js", "failure-capture.js", "index.js", "notify.js", "status.js"];

  it("calls fetch only on the tunnel host, the notifier binding, or the notifier URL variable", () => {
    for (const name of SERVER_FILES) {
      const text = readFileSync(join(SRC, name), "utf8");
      const calls = [...text.matchAll(/\bfetch\(\s*([^,)]+)/g)].map((match) => match[1].trim());
      for (const target of calls) {
        const allowed =
          target.startsWith("`https://${env.TUNNEL_HOST}/") ||
          target === '"https://atlas-notify/notify"' ||
          target === "env.NOTIFY_URL" ||
          target === "request"; // the Worker's own fetch handler signature
        expect(allowed, `${name} calls fetch(${target})`).toBe(true);
      }
    }
  });

  it("binds one service, the notifier, and points the tunnel variable at the public tunnel", () => {
    const toml = readFileSync(join(import.meta.dirname, "../wrangler.toml"), "utf8");
    const services = [...toml.matchAll(/\[\[services\]\][^[]*?service\s*=\s*"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(services).toEqual(["atlas-notify"]);
    expect(toml).toMatch(/TUNNEL_HOST\s*=\s*"ramone-tunnel\.atlas-systems\.uk"/);
    for (const marker of PRIVATE_LOOP_MARKERS) {
      expect(toml, `wrangler.toml contains ${marker}`).not.toContain(marker);
    }
  });
});

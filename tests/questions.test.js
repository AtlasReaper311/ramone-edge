import { describe, it, expect } from "vitest";
import {
  isInterfaceRequest,
  normaliseQuestion,
  recordInterfaceQuestion,
} from "../src/questions.js";
import { buildQuestionEvent } from "../src/notify.js";

function kv() {
  const store = new Map();
  return {
    async get(k) {
      return store.get(k) ?? null;
    },
    async put(k, v) {
      store.set(k, v);
    },
    store,
  };
}

const req = (origin) =>
  new Request("https://ramone.atlas-systems.uk/ask", {
    method: "POST",
    headers: origin ? { origin } : {},
  });

describe("isInterfaceRequest", () => {
  it("counts the full interface origin only", () => {
    expect(isInterfaceRequest(req("https://ramone.atlas-systems.uk"), {})).toBe(true);
    expect(isInterfaceRequest(req("https://atlas-systems.uk"), {})).toBe(false);
    expect(isInterfaceRequest(req(null), {})).toBe(false);
  });
});

describe("recordInterfaceQuestion", () => {
  const now = new Date("2026-12-18T10:00:00Z");

  it("normalises case, spacing and trailing punctuation", () => {
    expect(normaliseQuestion("  What IS   Atlas?! ")).toBe("what is atlas");
  });

  it("counts a repeat of the same question once", async () => {
    const env = { RL: kv() };
    const a = await recordInterfaceQuestion(env, "What is Atlas?", now);
    const b = await recordInterfaceQuestion(env, "what is   atlas", now);
    const c = await recordInterfaceQuestion(env, "How is it hosted?", now);
    expect(a).toEqual({ unique: true, count: 1 });
    expect(b).toEqual({ unique: false, count: 1 });
    expect(c).toEqual({ unique: true, count: 2 });
  });

  it("never stores question text", async () => {
    const env = { RL: kv() };
    await recordInterfaceQuestion(env, "secret question text", now);
    expect(JSON.stringify([...env.RL.store])).not.toContain("secret");
  });

  it("starts a fresh count each UTC day", async () => {
    const env = { RL: kv() };
    await recordInterfaceQuestion(env, "same", now);
    const next = await recordInterfaceQuestion(env, "same", new Date("2026-12-19T00:01:00Z"));
    expect(next).toEqual({ unique: true, count: 1 });
  });
});

describe("buildQuestionEvent", () => {
  it("carries the count and no question text", () => {
    const e = buildQuestionEvent({ uniqueToday: 4 });
    expect(e.title).toBe("ramone: unique question");
    expect(e.fields.unique_today).toBe(4);
    expect(e.level).toBe("info");
  });
});

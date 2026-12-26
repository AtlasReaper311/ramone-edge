import { describe, it, expect } from "vitest";
import worker from "../src/index.js";

// Pins the /_meta response this Worker must keep producing from the shared
// worker-meta-kit meta.js. It held before the Worker moved onto the kit.
describe("worker-meta-kit meta adoption", () => {
  it("/_meta response is unchanged", async () => {
    const res = await worker.fetch(new Request("https://ramone.atlas-systems.uk/_meta"), {}, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = await res.json();
    expect(Object.keys(body).slice(0, 2)).toEqual(["status", "name"]);
    expect(body.status).toBe("live");
    expect(body.name).toBe("ramone-edge");
  });
});

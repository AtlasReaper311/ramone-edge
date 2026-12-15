import crypto from "node:crypto";
import fs from "node:fs";
import { describe, expect, it } from "vitest";

import { renderFrontend } from "../src/frontend.js";
import { handleBrowserIcon } from "../src/browser-icons.js";
import { handleInterfaceAsset } from "../src/interface-assets.js";
import { BROWSER_ICONS } from "../src/browser-icons.generated.js";
import previewWorker from "../src/interface-preview.js";
import {
  RAMONE_INTERFACE_CSS,
  RAMONE_INTERFACE_FONT_ASSETS,
  RAMONE_INTERFACE_FONT_CSS,
  RAMONE_INTERFACE_SHA256,
  RAMONE_INTERFACE_VERSION,
} from "../src/interface-bundle.generated.js";

const rendered = renderFrontend({});
const core = fs.readFileSync("src/frontend-core.js", "utf8");
const indexSource = fs.readFileSync("src/index.js", "utf8");
const wrangler = fs.readFileSync("wrangler.toml", "utf8");
const previewWrangler = fs.readFileSync("wrangler.interface-preview.toml", "utf8");
const previewWorkflow = fs
  .readFileSync(".github/workflows/interface-preview.yml", "utf8")
  .replace(/\r\n/g, "\n");
const bundleRoot = "assets/interface/v0.5.0";

function manifestBytes(path) {
  const buffer = fs.readFileSync(path);
  if (/\.(css|json|yml|yaml|md)$/i.test(path)) {
    return Buffer.from(buffer.toString("utf8").replace(/\r\n/g, "\n"), "utf8");
  }
  return buffer;
}

function sha256(path) {
  return crypto.createHash("sha256").update(manifestBytes(path)).digest("hex");
}

describe("Ramone estate shell", () => {
  it("keeps the original operational renderer as the core authority", () => {
    expect(core).toContain('fetch("/status"');
    expect(core).toContain('fetch("/ask"');
    expect(core).toContain('fetch("/feedback/failure"');
    expect(core).toContain('var MAX = 2000');
    expect(core).toContain('ramone:session_id');
    expect(core).toContain('evt.type === "token"');
    expect(core).toContain('evt.type === "sources"');
    expect(core).toContain('setInterval(pollStatus, 30000)');
  });

  it("materializes the accepted V2 shell, search, local icons, and metadata", () => {
    for (const route of ["/work/", "/writing/", "/lab/", "/systems/", "/about/"]) {
      expect(rendered).toContain(`https://atlas-systems.uk${route}`);
    }
    expect(rendered).toContain('class="atlas-global-header ramone-global-header"');
    expect(rendered).toContain('class="atlas-header__inner"');
    expect(rendered).toContain(".ramone-global-header .atlas-global-header__nav { gap: 24px; }");
    expect(rendered).toContain(".ramone-global-header .atlas-global-header__link { padding-inline: 12px; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }");
    expect(rendered).not.toContain(".ramone-global-header .atlas-global-header__link { padding: 0; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }");
    expect(rendered).not.toContain(".ramone-global-header .atlas-global-header__nav { gap: 0; }");
    expect(rendered).toContain('class="atlas-bottom-nav ramone-bottom-nav"');
    expect(rendered).toContain('class="topbar atlas-product-strip ramone-product-strip"');
    expect(rendered).toContain("data-estate-search-open");
    expect(rendered).toContain('root.id = "atlas-estate-search"');
    expect(rendered).toContain('input.id = "atlas-estate-search-input"');
    expect(rendered).toContain('data-state="checking"');
    expect(rendered).toContain(">Checking</span>");
    expect(rendered).toContain('<link rel="canonical" href="https://ramone.atlas-systems.uk/"');
    expect(rendered).toContain('<link rel="icon" href="/favicon.ico"');
    expect(rendered).toContain('property="og:image" content="https://atlas-systems.uk/og/ramone.png"');
    expect(rendered).toContain('name="twitter:image" content="https://atlas-systems.uk/og/ramone.png"');
    expect(rendered).toContain('property="og:image:alt" content="Ramone. Local AI, self-hosted. // Atlas Systems"');
    expect(rendered).toContain('name="twitter:image:alt" content="Ramone. Local AI, self-hosted. // Atlas Systems"');
    expect(rendered).toContain('name="twitter:card"');
    expect(rendered).toContain(`name="atlas-interface-version" content="${RAMONE_INTERFACE_VERSION}"`);
    expect(rendered).toContain(`name="atlas-interface-sha256" content="${RAMONE_INTERFACE_SHA256}"`);
  });

  it("keeps the accepted route order in desktop and mobile navigation", () => {
    const expected = ["Work", "Writing", "Lab", "Systems", "About"];
    const desktop = rendered.match(/<nav class="atlas-global-header__nav"[\s\S]*?<\/nav>/)?.[0];
    const mobile = rendered.match(/<nav class="atlas-bottom-nav ramone-bottom-nav"[\s\S]*?<\/nav>/)?.[0];
    expect(desktop).toBeTruthy();
    expect(mobile).toBeTruthy();
    for (const source of [desktop, mobile]) {
      let previous = -1;
      for (const route of expected) {
        const position = source.indexOf(`>${route}</a>`);
        expect(position).toBeGreaterThan(previous);
        previous = position;
      }
    }
    expect(desktop).toContain('href="https://atlas-systems.uk/lab/" aria-current="page"');
    expect(mobile).toContain('href="https://atlas-systems.uk/lab/" aria-current="page"');
  });

  it("uses one main landmark and one principal heading", () => {
    expect(rendered.match(/<main>/g)).toHaveLength(1);
    expect(rendered.match(/<\/main>/g)).toHaveLength(1);
    expect(rendered.match(/<h1\b/g)).toHaveLength(1);
    expect(rendered).toContain('<span class="sr-only">Hi, I\'m Ramone.</span>');
    expect(rendered).toContain('id="ramone-greeting-prefix">Hi, I\'m </span>');
    expect(rendered).toContain('id="ramone-greeting-name">Ramone.</em>');
    expect(rendered).toContain('<p class="ramone-command">Ask my infrastructure.</p>');
  });

  it("presents one integrated workspace with conversation first and a responsive knowledge rail", () => {
    expect(rendered).toContain('class="ramone-workspace" id="ramone-workspace" data-mode="idle"');
    expect(rendered).toContain('class="ramone-stage"');
    expect(rendered).toContain('class="ramone-boundary" aria-labelledby="ramone-boundary-title"');
    expect(rendered.indexOf('class="ramone-stage"')).toBeLessThan(
      rendered.indexOf('class="ramone-boundary"'),
    );
    expect(rendered.indexOf('id="machine-availability"')).toBeLessThan(
      rendered.indexOf('class="composer" id="composer"'),
    );
    expect(rendered.indexOf('class="composer" id="composer"')).toBeLessThan(
      rendered.indexOf('class="starter-prompts"'),
    );
    expect(rendered).toContain('grid-template-areas: "boundary stage"');
    expect(rendered).toContain('grid-template-areas: "stage" "boundary"');
    expect(rendered).toContain('class="ramone-boundary-links"');
    expect(rendered).toContain("Read the build log");
    expect(rendered).toContain("Inspect the source");
  });

  it("removes token streaming from the live region and announces completion once", () => {
    expect(rendered).toContain('<div class="log" id="log"></div>');
    expect(rendered).not.toContain('<div class="log" id="log" aria-live="polite"></div>');
    expect(rendered).toContain('id="response-announcer" role="status" aria-live="polite"');
    expect(rendered).toContain('region.textContent = "Ramone response complete."');
    expect(rendered).toContain('region.textContent = "Ramone response ended with an error."');
  });

  it("preserves the Ramone product strip and separates machine availability", () => {
    expect(rendered).toContain('class="ramone-product-name">Ramone</strong>');
    expect(rendered).toContain('class="atlas-badge atlas-badge--maturity">Production</span>');
    expect(rendered).toContain('id="machine-state" aria-live="polite"');
    expect(rendered).toContain('id="state-text">connecting</span>');
    expect(rendered).toContain("SPECULAR-CORE is currently offline.");
    expect(rendered).toContain('document.body.classList.toggle("ramone-offline", !awake)');
    expect(rendered).toContain('awake ? "awake" : "asleep"');
    expect(rendered).not.toContain('awake ? "SPECULAR-CORE online" : "SPECULAR-CORE offline"');
    expect(rendered).toContain('state: "operational"');
    expect(rendered).toContain('operational: "Operational"');
    expect(rendered).not.toContain('state: "nominal"');
  });

  it("keeps visitor copy public-safe while explaining the knowledge boundary", () => {
    expect(rendered).toContain("I answer questions about the public Atlas Systems estate");
    expect(rendered).toContain("Grounded in what Atlas publishes.");
    expect(rendered).toContain("I can use");
    expect(rendered).toContain("I cannot see");
    for (const privateDetail of [
      "RTX 5070",
      "qwen3.5-mtp",
      "Cloudflare Tunnel",
      "ramone-tunnel.atlas-systems.uk",
      "UPSTREAM_SECRET",
      "X-Atlas-Secret",
    ]) {
      expect(rendered).not.toContain(privateDetail);
    }
  });

  it("adds the approved product interactions without changing session ownership", () => {
    expect(rendered).toContain('class="ramone-knowledge-flow" aria-hidden="true"');
    expect(rendered).toContain("prefers-reduced-motion: reduce");
    expect(rendered).toContain(".flow-packets { display: none; }");
    expect(rendered).toContain('starterPrompts.classList.add("is-receding")');
    expect(rendered).toContain('document.createElement("details")');
    expect(rendered).toContain('card.className = "source-card"');
    expect(rendered).toContain('button.className = "failure-report"');
    expect(rendered).toContain('button.textContent = "report answer"');
    expect(rendered).toContain(".char-count { color: var(--atlas-text-faint)");
    expect(rendered).toContain(".atlas-search-trigger kbd { color: var(--atlas-text-faint)");
    expect(rendered).toContain('var KEY = "ramone:session_id"');
    expect(rendered).toContain('window.sessionStorage.getItem(KEY)');
    expect(rendered).toContain('window.sessionStorage.setItem(KEY, fresh)');
    expect(rendered).toContain('window.localStorage.removeItem(KEY)');
    expect(rendered).toContain('window.localStorage.removeItem("ramone:session_id")');
    expect(rendered).toContain('s.url.indexOf("https://") === 0');
    expect(rendered).toContain('s.title.trim()');
    expect(rendered).toContain("The public corpus is not answering right now.");
  });

  it("makes Ramone visibly work on a request without replacing the interface", () => {
    expect(rendered).toContain('workspace.dataset.mode = "working"');
    expect(rendered).toContain('workspace.classList.add("is-engaged", "is-working")');
    expect(rendered).toContain('modeLabel.textContent = "Grounded local AI // working"');
    expect(rendered).toContain('"looking through public documentation"');
    expect(rendered).toContain('"checking source context"');
    expect(rendered).toContain('setActivity("writing a grounded answer")');
    expect(rendered).toContain('setActivity("attaching public evidence")');
    expect(rendered).toContain('workspace.dataset.mode = "conversation"');
    expect(rendered).toContain('modeLabel.textContent = "Grounded local AI // conversation"');
    expect(rendered).toContain(".ramone-workspace.is-engaged .ramone-intro");
  });

  it("types the arrival once per browser session and keeps reduced motion static", () => {
    expect(rendered).toContain('window.sessionStorage.getItem("ramone:arrival_seen")');
    expect(rendered).toContain('window.sessionStorage.setItem("ramone:arrival_seen", "true")');
    expect(rendered).toContain('var prefix = "Hi, I\'m "');
    expect(rendered).toContain("if (seen || prefersReducedMotion)");
    expect(rendered).toContain("runMusings()");
    expect(rendered).toContain(".ramone-greeting-caret");
    expect(rendered).toContain(".ramone-musing-caret");
  });

  it("curates local personality responses without presenting fabricated evidence", () => {
    expect(rendered).toContain("var PERSONALITY_RESPONSES = [");
    expect(rendered).toContain("findPersonalityResponse(question)");
    expect(rendered).toContain("if (personality)");
    expect(rendered).toContain("await streamPersonalityReply(localText, localReply)");
    expect(rendered).toContain('kind: "personality response · local · no evidence"');
    expect(rendered).toContain('"easter egg"');
    expect(rendered).toContain('"wi wi wi"');
    expect(rendered).toContain('"bark"');
    expect(rendered).not.toContain("ramone/manners.md");
    expect(rendered).not.toContain("ramone/joke-book.md");
    expect(rendered).not.toContain("hardware/specs.json");
  });

  it("keeps Atlas-owned links same-tab and external links safe", () => {
    expect(rendered).toContain('var OWNED = new Set([');
    expect(rendered).toContain('anchor.removeAttribute("target")');
    expect(rendered).toContain('anchor.rel = "noopener noreferrer"');
  });

  it("keeps the machine API routes and meanings unchanged", () => {
    expect(indexSource).toContain('url.pathname === "/"');
    expect(indexSource).toContain('url.pathname === "/status"');
    expect(indexSource).toContain('url.pathname === "/ask"');
    expect(indexSource).toContain('url.pathname === "/feedback/failure"');
    expect(indexSource).toContain('return handleAsk(request, env, ctx)');
    expect(indexSource).toContain('return handleFailureCapture(request, env, ctx)');
    expect(indexSource).toContain('return handleStatus(request, env, ctx)');
    expect(indexSource).toContain('const meta = handleMeta(url, META)');
  });

  it("enables version preview URLs without defining a production preview route", () => {
    expect(wrangler).toMatch(/^preview_urls = true$/m);
    expect(wrangler).not.toContain("interface-pr-");
  });

  it("keeps the review preview isolated and demonstrates the full evidence UX", async () => {
    expect(previewWrangler).toMatch(/^workers_dev = true$/m);
    expect(previewWrangler).toMatch(/^preview_urls = false$/m);
    expect(previewWrangler).not.toMatch(/^(route|routes|\[\[routes\]\]|\[triggers\]|\[\[services\]\]|\[\[kv_namespaces\]\])/m);

    const status = await previewWorker.fetch(new Request("https://preview.invalid/status"));
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ awake: false, preview: true });

    const ask = await previewWorker.fetch(new Request("https://preview.invalid/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question: "preview" }),
    }));
    expect(ask.status).toBe(200);
    expect(ask.headers.get("content-type")).toContain("text/event-stream");
    const stream = await ask.text();
    expect(stream).toContain('"type":"token"');
    expect(stream).toContain('"type":"sources"');
    expect(stream).toContain("deterministic preview response");
    expect(stream).not.toContain("UPSTREAM_SECRET");
  });

  it("governs previews by exact SHA and captures the accepted browser matrix", () => {
    expect(previewWorkflow).toContain("ref: ${{ github.event.pull_request.head.sha }}");
    expect(previewWorkflow).not.toContain("feat/estate-shell-v1");
    expect(previewWorkflow).toContain("permissions:\n  contents: read");
    expect(previewWorkflow).toContain("pull-requests: write");
    expect(previewWorkflow).toContain("scripts/capture-interface-evidence.mjs");
    expect(previewWorkflow).toContain("playwright@1.61.1");
    expect(previewWorkflow).toContain("@axe-core/playwright@4.12.1");
    expect(previewWorkflow).toContain("retention-days: 14");
    const evidenceRunner = fs.readFileSync("scripts/capture-interface-evidence.mjs", "utf8");
    for (const width of [320, 375, 768, 1024, 1440]) {
      expect(evidenceRunner).toContain(`"${width}"`);
    }
    expect(evidenceRunner).toContain('["chrome"');
    expect(evidenceRunner).toContain('["firefox"');
    expect(evidenceRunner).toContain("details.source-card[open]");
    expect(evidenceRunner).toContain("target.width < 44 || target.height < 44");
  });

  it("embeds the pinned, fingerprinted Interface Kit without a runtime dependency", () => {
    const manifest = JSON.parse(
      fs.readFileSync(`${bundleRoot}/manifest.json`, "utf8"),
    );
    expect(RAMONE_INTERFACE_VERSION).toBe("0.5.0");
    expect(manifest.contract_version).toBe("2.0.0");
    expect(Object.keys(manifest.files).sort()).toEqual([
      "atlas-fonts.css",
      "atlas-interface-kit.css",
      "components.json",
      "fonts/dm-serif-display-400-italic.woff2",
      "fonts/dm-serif-display-400.woff2",
      "fonts/ibm-plex-mono-400.woff2",
      "fonts/ibm-plex-mono-500.woff2",
      "licenses/DM-Serif-Display-OFL.txt",
      "licenses/IBM-Plex-Mono-OFL.txt",
      "semantics.json",
      "tokens.json",
    ]);
    for (const [name, record] of Object.entries(manifest.files)) {
      expect(manifestBytes(`${bundleRoot}/${name}`).length).toBe(record.bytes);
      expect(sha256(`${bundleRoot}/${name}`)).toBe(record.sha256);
    }
    expect(RAMONE_INTERFACE_SHA256).toBe(
      manifest.files["atlas-interface-kit.css"].sha256,
    );
    expect(RAMONE_INTERFACE_CSS).toContain("Atlas Interface Kit v0.5.0");
    expect(RAMONE_INTERFACE_CSS).toContain(".atlas-global-header");
    expect(RAMONE_INTERFACE_CSS).toContain(".atlas-bottom-nav");
    expect(rendered).toContain("--atlas-shell-gutter:max(24px,calc((100% - 1280px)/2))");
    expect(rendered).toContain("grid-template-columns: minmax(230px,1fr) auto minmax(230px,1fr)");
    expect(rendered).toContain("width: min(calc(100% - 48px), 1280px)");
    expect(RAMONE_INTERFACE_CSS).not.toMatch(/https?:\/\//);
    expect(RAMONE_INTERFACE_FONT_CSS).toContain("@font-face");
    expect(RAMONE_INTERFACE_FONT_CSS).toContain("/assets/interface/fonts/");
    expect(rendered).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });

  it("serves the generated interface fonts with immutable fingerprints", async () => {
    const routes = Object.keys(RAMONE_INTERFACE_FONT_ASSETS);
    expect(routes).toHaveLength(4);
    expect(handleInterfaceAsset("/assets/interface/fonts/not-found.woff2")).toBeNull();
    for (const route of routes) {
      const response = handleInterfaceAsset(route);
      expect(response).toBeInstanceOf(Response);
      expect(response.headers.get("content-type")).toBe("font/woff2");
      expect(response.headers.get("cache-control")).toContain("immutable");
      expect(response.headers.get("x-atlas-interface-sha256")).toMatch(/^[a-f0-9]{64}$/);
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }
  });

  it("serves only generated local browser icons", async () => {
    expect(handleBrowserIcon("/not-an-icon")).toBeNull();
    const routes = Object.keys(BROWSER_ICONS);
    if (routes.length === 0) return;
    expect(routes).toEqual([
      "/favicon.ico",
      "/favicon-16x16.png",
      "/favicon-32x32.png",
      "/apple-touch-icon.png",
      "/android-chrome-192x192.png",
      "/android-chrome-512x512.png",
      "/site.webmanifest",
    ]);
    for (const route of routes) {
      const response = handleBrowserIcon(route);
      expect(response).toBeInstanceOf(Response);
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
    }
  });
});

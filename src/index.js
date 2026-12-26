/**
 * ramone-edge
 *
 * Public Worker that fronts the Ramone local AI inference stack running on
 * SPECULAR-CORE through a Cloudflare Tunnel. The Worker is the only
 * publicly addressable component; it serves the standalone interface on
 * GET requests, enforces rate limits, proxies
 * question/answer traffic into the tunnel, and reports every interaction
 * to atlas-notify.
 *
 * Routes:
 *   GET  /             standalone HTML interface
 *   GET  /.well-known/security.txt security contact
 *   GET  /status       cached awake/asleep probe for live indicators
 *   POST /ask          proxied Q&A, streams SSE back to the client
 *   POST /feedback/failure user-clicked draft eval capture
 *   GET  /*            noindex HTML 404 for browser navigation, JSON otherwise
 *   *    /*            JSON 404
 */

import { handleAsk } from "./ask.js";
import { handleFailureCapture } from "./failure-capture.js";
import { handleStatus } from "./status.js";
import { renderFrontend } from "./frontend-phase6.js";
import { renderNotFoundFrontend } from "./not-found.js";
import { handleBrowserIcon } from "./browser-icons.js";
import { handleInterfaceAsset } from "./interface-assets.js";
import { corsHeaders, handlePreflight } from "./cors.js";
import { handleMeta } from "./kit/meta.js";
import { secureResponse } from "./security.js";

const SECURITY_TEXT = `Contact: mailto:atlas@atlas-systems.uk
Expires: 2027-07-24T23:59:59Z
Preferred-Languages: en
Canonical: https://ramone.atlas-systems.uk/.well-known/security.txt
`;

const PUBLIC_ROUTE_DESCRIPTIONS = {
  "GET /": "Standalone Ramone interface",
  "GET /.well-known/security.txt": "Security contact",
  "GET /status": "Cached awake/asleep probe for live indicators",
  "POST /ask": "Rate-limited Q&A proxy streaming SSE from the local stack",
  "POST /feedback/failure": "User-clicked draft eval capture for a completed Ramone answer",
  "GET /_meta": "This document",
};

/**
 * Model each public route uses.
 *
 * POST /ask names qwen3.5-mtp, the generation model the public ask path
 * already records. Routes that do not generate name null. This table is
 * source evidence for the edge. It is not copied into the visitor page
 * or into /_meta. The private planning loop is not a route here.
 */
export const PUBLIC_ROUTES = Object.freeze([
  Object.freeze({ method: "GET", path: "/", model: null }),
  Object.freeze({ method: "GET", path: "/.well-known/security.txt", model: null }),
  Object.freeze({ method: "GET", path: "/status", model: null }),
  Object.freeze({ method: "POST", path: "/ask", model: "qwen3.5-mtp" }),
  Object.freeze({ method: "POST", path: "/feedback/failure", model: null }),
  Object.freeze({ method: "GET", path: "/_meta", model: null }),
]);

const META = {
  name: "ramone-edge",
  description: "Public edge for the Ramone local-AI tunnel with rate limits and SSE responses",
  version: "1.0.0",
  endpoints: PUBLIC_ROUTES.map(({ method, path }) => ({
    method,
    path,
    description: PUBLIC_ROUTE_DESCRIPTIONS[`${method} ${path}`],
  })),
  source: "https://github.com/AtlasReaper311/ramone-edge",
};

function wantsHtml(request) {
  if (request.method !== "GET") return false;
  const accept = request.headers.get("accept") || "";
  const mode = request.headers.get("sec-fetch-mode") || "";
  return accept.toLowerCase().includes("text/html") || mode.toLowerCase() === "navigate";
}

async function routeRequest(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "GET") {
      const browserIcon = handleBrowserIcon(url.pathname);
      if (browserIcon) return browserIcon;
      const interfaceAsset = handleInterfaceAsset(url.pathname);
      if (interfaceAsset) return interfaceAsset;
    }

    const meta = handleMeta(url, META);
    if (meta) return meta;

    if (request.method === "OPTIONS") {
      return handlePreflight(request, env);
    }

    try {
      if (request.method === "GET" && url.pathname === "/") {
        return new Response(renderFrontend(env), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "public, max-age=300",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
          },
        });
      }

      if (request.method === "GET" && url.pathname === "/.well-known/security.txt") {
        return new Response(SECURITY_TEXT, {
          headers: {
            "content-type": "text/plain; charset=utf-8",
            "cache-control": "public, max-age=3600",
          },
        });
      }

      if (request.method === "GET" && url.pathname === "/status") {
        return handleStatus(request, env, ctx);
      }

      if (request.method === "POST" && url.pathname === "/ask") {
        return handleAsk(request, env, ctx);
      }

      if (request.method === "POST" && url.pathname === "/feedback/failure") {
        return handleFailureCapture(request, env, ctx);
      }

      if (wantsHtml(request)) {
        return new Response(renderNotFoundFrontend(), {
          status: 404,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
          },
        });
      }

      return json({ error: "not_found" }, 404, request, env);
    } catch (err) {
      console.error("unhandled error:", err && err.stack ? err.stack : err);
      return json({ error: "internal_error" }, 500, request, env);
    }
}

export default {
  async fetch(request, env, ctx) {
    return secureResponse(await routeRequest(request, env, ctx));
  },
};

function json(body, status, request, env) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...corsHeaders(request, env),
    },
  });
}

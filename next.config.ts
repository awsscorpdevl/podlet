import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// podlet is a static site: `pnpm build` writes plain files to out/ (drop
// that folder on Netlify). Everything server-side lives in podlet-backend;
// the browser reaches it at /api/* on this same site - Netlify forwards
// those requests (out/_redirects, written by scripts/netlify-redirects.mjs),
// so sign-in cookies stay first-party and there's no CORS.
//
// In `pnpm dev` the dev server does that forwarding itself (rewrites below):
// PODLET_BACKEND_URL, default the school's live backend.
const BACKEND_URL = (process.env.PODLET_BACKEND_URL ?? "https://api.welkinpublicschool.com").replace(/\/+$/, "");

export default function config(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      async rewrites() {
        return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
      },
    };
  }
  return {
    output: "export",
    // /admin/dashboard/ -> admin/dashboard/index.html: works on any static host.
    trailingSlash: true,
  };
}

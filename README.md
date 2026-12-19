# podlet

The school's website and admin portal - a **static site** (Next.js static
export). It has no server code of its own: everything that needs one (sign-in,
sessions, queries, uploads) is in **podlet-backend**, which runs per school in
the cluster (e.g. `https://api.welkinpublicschool.com`).

The browser always calls `/api/...` on this same site; the host forwards those
requests to podlet-backend. So the sign-in cookie stays first-party and there's
no CORS to set up.

## Develop

```bash
pnpm install
pnpm dev            # http://localhost:3001, /api/* forwarded to the backend
```

`PODLET_BACKEND_URL` picks the backend (default `https://api.welkinpublicschool.com`),
e.g. `PODLET_BACKEND_URL=http://localhost:8080 pnpm dev` for a local podlet-backend.

## Build and deploy (Netlify)

```bash
pnpm build          # writes out/, including out/_redirects
```

Drop the **`out/`** folder on Netlify (app.netlify.com/drop, or the site's
Deploys page). Nothing else to set up - `out/_redirects` already:

- forwards `/api/*` to the backend (as a proxy, so the address bar stays on
  the site),
- sends old addresses to their new ones.

Build with `PODLET_BACKEND_URL=...` to point a copy at another backend.

## Addresses that carry an id

A static site has one page per address, so ids are query parameters:

| Page | Address |
| --- | --- |
| Any table | `/admin/dashboard/table/?t=<table>` |
| Design a document | `/admin/dashboard/documents/edit/?id=<id>` |
| Print a document | `/admin/dashboard/documents/print/?id=<id>` |
| Try a query | `/admin/dashboard/query/?b=<table>&r=<request>` |
| Bulk upload | `/admin/dashboard/bulk-upload/?b=<table>&r=<request>` |

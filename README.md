# SnapHomz — natural-language property search on the MLS

A housing request typed in plain language ("budget 1M, a home in Austin texas 78739,
I love nature and food") becomes real MLS searches, a ranked shortlist of five buyable
homes, and an explanation for every position — with the evidence quoted verbatim from the
listing it came from.

The same engine is exposed three ways:

| Surface | What it is | Entry point |
|---|---|---|
| **MCP server** | 8 tools for ChatGPT, Claude, or any MCP host | `mcp_integration/packages/mcp-server` |
| **Demo site** | a browser page that runs the identical pipeline | `mcp_integration/apps/demo-web` |
| **Property page** | a 3D map + listing sheet for one record | `MCP_UI` |

There is no framework here beyond the MCP SDK, `jose` for token validation, `zod` for tool
inputs, and React + MapLibre for the page. Node 24 runs the TypeScript directly — there is
no build step for the server.

**Status:** working end to end against the live RealEstateAPI v2 MLS. 145 unit tests pass
offline, 7 live tests exercise the real API, and the whole path is driven by an MCP client
over stdio and HTTP.

---

## Repository map

```
mcp_part/
├── mcp_integration/          the engine — an npm workspaces monorepo
│   ├── packages/
│   │   ├── reapi/            v2 HTTP client: envelope, guard, address matching, ids
│   │   ├── property/         raw record → Property + features[{label,value}]
│   │   ├── compiler/         sentence → Intent → SearchQuery; relaxation ladder
│   │   ├── enrich/           MLS text signals + Overpass POI provider (disk-cached)
│   │   ├── scoring/          weights, rubric, citations, explain()
│   │   └── mcp-server/       tools, resources, transports, Auth0, photo proxy, page payload
│   ├── apps/demo-web/        the browser site + /api/property, /api/find, /photos
│   ├── idea/                 design docs (PLAN.md is the specification of record)
│   ├── Dockerfile            property API image       (port 8788)
│   ├── Dockerfile.mcp        MCP server image         (port 8787)
│   ├── fly.toml              Fly app: snaphomz-property-api
│   └── fly.mcp.toml          Fly app: snaphomz-mcp
│
└── MCP_UI/                   the property page — Vite + React 19 + MapLibre GL
    ├── src/map/              MapLibre scene, optional Google photoreal 3D, base styles
    ├── src/panorama/         Street View overlay
    ├── src/navigation/       nearby place search + driving routes (Google Places/Routes)
    ├── src/components/       the listing panel
    └── src/data/             typed page payload, parcel lookup (bundled + live ArcGIS)
```

`mcp_integration` and `MCP_UI` are **separate git repositories**. They ship to different
hosts, hold different secrets, and fail independently.

For the deep operational detail on the MCP server specifically — the ChatGPT tunnel
procedure, the Auth0 tenant settings, every API quirk with its test — read
[`mcp_integration/README.md`](mcp_integration/README.md). It is the field manual. This file
is the front door, and [`ARCHITECTURE.md`](ARCHITECTURE.md) explains how the machinery
actually moves data.

---

## Quickstart

### The engine

```bash
cd mcp_integration
npm install
cp .env.example .env        # then fill in REAPI_KEY
npm test                    # 145 unit tests, no network
npm run typecheck           # tsc --noEmit across every package
```

Two credentials are required, and they are **not interchangeable**:

| Variable | Used for | Notes |
|---|---|---|
| `REAPI_KEY` | `/v2/MLSSearch`, `/v2/MLSDetail` | sent as `x-api-key`; needs an MLS subscription, not just public records |
| `REALESTATE_IMAGE_TOKEN` | `imagecdn.realty.dev` photo fetching | that host rejects `REAPI_KEY`; also wants a browser User-Agent |

### Run it as an MCP server

```bash
npm run start:stdio         # stdio transport, no auth — for a local host
npm run start:http          # HTTP transport on :8787, behind Auth0 when configured
```

Verify the wire, not just the logic:

```bash
npm run probe               # drives the server over stdio with the SDK's own client
npm run probe:http          # initialize → tools/list → a real find_homes over HTTP
```

`probe:http` is the diagnostic that matters when a host fails: if it passes, the server is
not the problem.

### Run the two web surfaces

```bash
# terminal 1 — API + demo site
cd mcp_integration && npm run demo      # http://localhost:8788

# terminal 2 — property page
cd MCP_UI && npm install && npm run dev # http://localhost:5191
```

`MCP_UI` proxies `/api` and `/photos` to `127.0.0.1:8788` (see `vite.config.ts`), so the page
is same-origin in development and a `?listing=` link just works. Open
`http://localhost:5191/?listing=<id>` with any id a tool returned.

---

## The 8 tools

Four mirror the API and return JSON. Four hold our judgement and return finished Markdown.

| Tool | Scope | Returns | What it does |
|---|---|---|---|
| `find_homes` | `tools:search` | Markdown | the whole pipeline from one sentence |
| `search_listings` | `tools:search` | JSON | filtered search, fans out over statuses |
| `count_listings` | `tools:search` | JSON | cheap count with a per-status breakdown |
| `get_listing` | `tools:detail` | JSON | one full record including `homedetails` |
| `resolve_address` | `tools:detail` | JSON | address → listing, with street-name validation |
| `explain_home` | `tools:detail` | Markdown | why one home ranks where it does |
| `compare_homes` | `tools:detail` | Markdown | 2–5 listings scored against the same request |
| `area_profile` | `tools:enrich` | Markdown | market size and plausibility for a place |

Resources: `mls://catalog/statuses`, `mls://catalog/property-types`,
`mls://catalog/sort-fields` — the enum values, published as data so a client never has to
guess a value that v2 would silently accept and match zero times.

Every tool carries `readOnlyHint: true`, so a host does not prompt for confirmation on each
call. Every tool is read-only by construction: nothing here writes to the MLS.

### Why half the tools return prose

When a tool returns JSON, the model does the formatting — and formatting is where honesty
leaks. An assessed value gets read out as an asking price. A phrase every listing in the zip
shares gets quoted as if it were specific to this home. So `find_homes` returns the finished
block: a count line with the budget and area used, five numbered entries with a signed
listing image and a beds/baths/sq ft/lot/year line, one compact "Why it suits you" backed by
scored evidence, and a "what this ranking could not use" section.

Server-level `instructions` carry the same rules to the client, so a model that ignores the
Markdown and formats on its own still follows them. Nothing emits `ui://` resources or output
schemas: a host with a widget renderer has nothing to render, and answers stay text.

---

## What it does that a listing page does not

- **Budget applies to the asking price of a home that is actually for sale.** Never to an
  estimated value of a property that is not listed. The comparison product we benchmarked
  returned five unlisted records priced against a $1M budget.
- **Preferences become weights, not vibes.** "I love nature and food" compiles to a weight
  vector and a fixed formula over real evidence, so the ranking is reproducible and every
  position carries its reasons.
- **Every claim is citable.** `nature · weight 33%` is followed by the verbatim field value
  and the field it came from — `"isParkView: true" (MLS field)`, or the remark sentence
  itself. "Description mentions dining" cannot be checked; a sentence from the remarks can.
- **Evidence everyone shares is discounted.** In a zip, "close to shopping and dining" is in
  most listings and cannot explain why one home outranked another. Terms present in ≥60% of
  the result set are marked `boilerplate` and their contribution cut by 65%.
- **It says what it ignored.** A preference it cannot model is listed in the response. A
  query that matched nothing reports which constraint it widened. A data source that was
  unreachable is named rather than silently dropped.

---

## What it will not do

These are refusals, not gaps. The data does not exist and the code says so rather than
inventing a number.

- **Rentals, leases, land and commercial property.** Every search is a purchase search, even
  when the prompt says "rent". Residential-for-sale only.
- **School ratings, crime, walkability, commute times.** Not in this dataset. Named as
  missing instead of estimated. (The `MCP_UI` page can compute a real driving time to a
  place *you* name through Google Routes — that is a different thing from a walkability
  score.)
- **A price for something that is not for sale.** Assessed and estimated values are shown,
  labelled as county-roll figures, and never mixed into the budget or the ranking.
- **Third-party listing links.** Answers use the returned SnapHomz view and signed-image URLs
  exclusively; the server instructions forbid substituting Zillow or Realtor.com results.

---

## Environment

### `mcp_integration`

| Variable | Required | Purpose |
|---|---|---|
| `REAPI_KEY` | yes (except unit tests) | RealEstateAPI v2 key |
| `REALESTATE_IMAGE_TOKEN` | for photos | photo CDN credential, separate from the above |
| `PHOTO_PROXY_SECRET` | for photos | HMAC key signing our own `/photos` URLs |
| `AUTH0_ISSUER` / `AUTH0_AUDIENCE` | for auth | must be set together; unset runs **unauthenticated** and logs a warning |
| `AUTH0_JWKS_URI` | no | overrides the derived JWKS location |
| `MCP_RESOURCE_URL` | production | canonical public origin of the MCP server; the OAuth `resource` |
| `MCP_HTTP_PORT` | no | defaults to 8787 |
| `DEMO_PORT` / `PORT` | no | defaults to 8788 |
| `PROPERTY_UI_URL` | for links | where tool results point users (default `http://localhost:5191`) |
| `OVERPASS_ENDPOINT` | no | set to `none`/`off` to disable POI enrichment explicitly |
| `POI_CACHE_DIR` | no | disk cache for POI answers (default `.cache/poi`) |
| `CORS_ALLOWED_ORIGINS` | production | comma-separated origins allowed to call `/api/*` |
| `PUBLIC_API_URL` | production | public origin of the API, so photo URLs are absolute |

### `MCP_UI`

| Variable | Purpose |
|---|---|
| `VITE_PROPERTY_API` | public origin of the property API; empty in dev (Vite proxy handles it) |
| `VITE_GOOGLE_MAPS_KEY` | optional; enables Google photorealistic 3D, Street View, Places and Routes. **Visible in the built bundle** — restrict it by HTTP referrer in Google Cloud |
| `PROPERTY_API_ORIGIN` | where the Vite dev proxy points (default `http://127.0.0.1:8788`) |

Without a Google key the page still works: MapLibre renders keyless Esri imagery with AWS
terrain and OpenFreeMap buildings, and Street View falls back to the keyless embed.

---

## Deployment

Three deploys, three sets of secrets. The UI is static and holds no credential; the two
backends each hold only what they need.

**1. Property API → Fly.io** (`fly.toml`, `Dockerfile`, port 8788)

```bash
fly apps create snaphomz-property-api
fly secrets set REAPI_KEY=... REALESTATE_IMAGE_TOKEN=... PHOTO_PROXY_SECRET=$(openssl rand -hex 24)
fly secrets set CORS_ALLOWED_ORIGINS=https://<ui-host> PUBLIC_API_URL=https://<api-host>
fly secrets set PROPERTY_UI_URL=https://<ui-host>
fly deploy
curl https://<api-host>/healthz
```

**2. MCP server → Fly.io** (`fly.mcp.toml`, `Dockerfile.mcp`, port 8787)

```bash
fly deploy --config fly.mcp.toml
fly secrets set --config fly.mcp.toml \
  AUTH0_ISSUER=https://<tenant>.us.auth0.com/ \
  AUTH0_AUDIENCE=https://<mcp-host> \
  MCP_RESOURCE_URL=https://<mcp-host>
```

**3. UI → Cloudflare Pages**

- Build command `npm run build`, output directory `dist`, root `MCP_UI`.
- Variables `VITE_PROPERTY_API` and `VITE_GOOGLE_MAPS_KEY`.

Order matters: deploy the API first, set `CORS_ALLOWED_ORIGINS` to the UI's final URL, then
build the UI so it knows the API address. Tool links use `PROPERTY_UI_URL`, so set it to the
UI address before connecting a host.

### Connecting ChatGPT

Two paths, and the choice is about who can reach the server, not about features.

- **Development — Secure MCP Tunnel.** `tunnel-client` runs on the same machine, opens an
  outbound connection, and forwards MCP requests to `http://127.0.0.1:8787/mcp`. No domain, no
  certificate, no inbound port. Custom MCP servers are web-only and need a Business,
  Enterprise or Edu workspace. Authentication is deliberately `No authentication`: the tunnel
  *is* the access boundary.
- **Publishing — public HTTPS with OAuth.** A tunnel does not satisfy plugin submission. The
  server is an OAuth 2.1 **resource server**: it validates tokens and never issues them
  (Auth0 issues them).

`mcp_integration/README.md` has the step-by-step for both, including the Auth0 toggles that
the MCP spec currently requires.

---

## Testing

| Command | Covers | Cost |
|---|---|---|
| `npm test` | 145 unit tests, fixtures only | free, ~0.6 s, no network |
| `npm run test:live` | 7 tests against the real API | spends quota; needs `.env` |
| `npm run probe` | the real MCP wire over stdio, end to end | one search's worth of quota |
| `npm run probe:http` | the same over HTTP with the SDK client | one search's worth |
| `npm run typecheck` | every package and the demo site | free |
| `npm run smoke` | a bare `MLSSearch`/`MLSDetail` round trip | one call each |

The live tests are the tripwire: a fixture cannot tell you the API changed shape. The unit
tests encode the quirks so a refactor cannot quietly reintroduce them.

`MCP_UI` has no test suite — it has `npm run typecheck` and `npm run build`, and it renders
live data so a broken field shows up as an omitted section rather than a wrong number.

---

## Known limitations

- **POI enrichment is implemented but unverified from this host.** `overpass-api.de`
  permanently banned this IP during development and the public mirrors returned non-JSON. The
  provider returns `null` rather than a zeroed profile, trips a circuit breaker on a ban, and
  the scoring layer reports which evidence tiers it actually used. Point `OVERPASS_ENDPOINT`
  at a self-hosted instance to enable it. Nature and food scoring already works without it, on
  the listing's own language (`Backs To Greenbelt Park, Near Golf Course, Many Trees`).
- **The NL compiler is rule-based.** Deterministic, offline, testable; it covers the common
  shapes and reports what it could not map. `Intent` is the seam for an LLM compiler later.
- **One status per request.** v2 has no OR across statuses, so a two-status search is two
  calls. Nothing caches those counts, so a repeated search pays again.
- **No rate limiting or per-user cost attribution yet.** `/api/property` and `/api/find` spend
  real API credit for any caller. Do not share those URLs before adding auth or a limiter.
- **`limit` is accepted but ignored above five.** `find_homes`, `search_listings` and
  `/api/find` all take a `limit`, and `/api/find` will accept up to 10 — but `runFind` sets
  `MAX_HOMES = 5` regardless and `search_listings` hardcodes `resultLimit = 5`. The
  five-choice shortlist is a product decision, not a parameter.
- **Detail responses are not cached.** POI answers and photo bytes are, but a repeat search
  pays for its `MLSDetail` calls again. A 15-minute listing cache would roughly halve the cost
  of a session; it is not built.

---

## Where to read next

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — components, boundaries, request lifecycles, the
  dataflow through each surface, and the invariants the code enforces.
- [`mcp_integration/README.md`](mcp_integration/README.md) — the MCP server field manual:
  Auth0 setup, the tunnel procedure, and four verified ways the upstream API will mislead you.
- [`mcp_integration/idea/PLAN.md`](mcp_integration/idea/PLAN.md) — the specification of record,
  including the question taxonomy and the empirical API notes.

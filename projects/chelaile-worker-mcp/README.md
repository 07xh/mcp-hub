# Chelaile Realtime MCP Worker

- Version: `0.1.0`
- Runtime: Cloudflare Workers
- Transport: stateless Streamable HTTP MCP at `/mcp`
- Scope: read-only bus and stop lookup, vehicle positions, ETA, and first-stop timetable
- Status: **implementation candidate; not deployed and not connected to the production 12306 Site**

## Source selection

This adapter uses the Cloudflare-compatible business logic from [Justintunsday/chelaile-api-server](https://github.com/Justintunsday/chelaile-api-server) as its base. That project already separates shared fetch/reshape functions from its Node and Worker transports, bounds upstream response bodies, rejects non-2xx responses, disables automatic redirects, and applies timeouts.

The timetable parser additionally incorporates the full-day fallback fix from [KamijoToma/chelaile-mcp](https://github.com/KamijoToma/chelaile-mcp), commit [16d3308](https://github.com/KamijoToma/chelaile-mcp/commit/16d33086abaac73b24e14b7f76bcd07a02fa64fc), with an extra distinction for the day-before-yesterday fallback and validation of malformed `HH:MM` values.

This project does **not** call the third-party hosted API endpoint from the source repository. It calls the Chelaile upstream directly using the vendored fetch-based transport. The original upstream source attribution and MIT notice are retained in [NOTICE.md](NOTICE.md) and [LICENSE](LICENSE).

## MCP tools

| Tool | Purpose |
| --- | --- |
| `bus_list_cities` | Search supported cities and obtain `city_id` |
| `bus_get_city_config` | Read city refresh/display policy |
| `bus_search` | Search lines, stops, and POIs |
| `bus_search_more` | Fetch more search results |
| `bus_get_nearby_stops` | Nearby stops and available real-time arrivals |
| `bus_get_stop_detail` | Stop platforms, lines, and metro associations |
| `bus_get_line_detail` | Line station order, first/last times, fare, and vehicle list |
| `bus_get_line_realtime` | Realtime vehicles and ETA for a specific line/stop |
| `bus_list_line_buses` | Nearest approaching vehicle(s) at a stop |
| `bus_get_line_route` | Stop markers or optional line-shape points |
| `bus_get_timetable` | First-stop departures, including historical full-day fallback |
| `bus_refresh_lines` | Batch refresh up to 10 line/stop pairs |

The adapter intentionally omits IP-based location and reverse-geocoding tools: a cloud Worker must not present its own egress IP as the user's location, and the existing 12306 Site already has Amap geocoding. It also omits `bus_plan_transit`: Amap remains the default source for route planning, while Chelaile is reserved for live bus information.

## Architecture and security

- `agents/mcp/server` `createMcpHandler` builds a fresh MCP SDK v2 server per request; no Durable Object or per-session state is needed.
- `MCP_ACCESS_TOKEN` is mandatory and must be at least 32 characters for `/mcp`. Only an `Authorization: Bearer ...` header is accepted; query-string credentials are rejected.
- `/health` is a public, no-store health endpoint and does not expose upstream data.
- CORS is disabled for the MCP handler. Do not add wildcard browser access.
- No Cookie, user account, location history, or write operation is used.
- The shared upstream client has a 15-second Node timeout / 20-second Worker fetch timeout, at most two network attempts, manual redirect handling, and a 16 MiB upstream body limit. Its JSONP envelope scanner respects quoted strings and escape characters, so braces inside message fields do not truncate the response.
- WGS-84 is required for nearby-stop and real-time location arguments. Search POIs may be GCJ-02 and are labelled with `gpsType`; never pass Amap GCJ-02 coordinates into a WGS-84 field.
- The Cloudflare token is a deployment secret and must never be committed.

Cloudflare's current Agents SDK uses `createMcpHandler` for stateless MCP SDK v2 servers. The handler serves Streamable HTTP and does not require a Durable Object.

## Local development

Requirements: Node.js 22+, npm, and a Cloudflare account only for deployment.

```bash
npm install
npm run check
npm test
npm run build
npm run dev
```

Set the secret before deploying:

```bash
npx wrangler secret put MCP_ACCESS_TOKEN
npm run deploy
```

The MCP endpoint is `https://<worker-subdomain>.workers.dev/mcp`. Configure the MCP client with the matching Bearer token. Do not publish the token in a repository, issue, screenshot, or chat.

## Acceptance gates before production

The code and unit tests do not prove that Chelaile currently has usable real-time coverage in every city. In particular, **Xinyang, Luoshan, and Dengzhou are not yet verified**.

The source repository's static city-list snapshot (updated 2026-11-23) contains **Xinyang, city_id `450`**. It does not list Luoshan or Dengzhou as separate city entries. Treat `450` only as a test lead: the live `bus_list_cities` response must confirm it before use, and nearby stations/vehicle ETA around the campus, Luoshan, and Dengzhou still require real queries.

Before adding this Worker to the production 12306 Site, verify:

1. `bus_list_cities` resolves the correct city IDs for Xinyang and the service area around Luoshan/Dengzhou.
2. `bus_search` and `bus_get_nearby_stops` return real stations and lines near the Jianghuai campus, Luoshan Station, and Dengzhou Station.
3. `bus_get_line_realtime` returns plausible vehicle positions, `realData`, and ETA timestamps; distinguish unavailable data from an empty result.
4. Coordinate conversions are tested and labelled. Do not silently mix WGS-84 and GCJ-02.
5. Live tests cover early service, late evening, no-service windows, malformed upstream responses, HTTP errors, and timeouts.
6. The MCP endpoint is protected by a secret and Cloudflare-side rate limiting before public deployment.

**Current result:** source modules vendored, Worker MCP adapter added, and timetable regression tests specified. Build/CI and real city coverage are still pending. No production Worker or 12306 Site has been changed.

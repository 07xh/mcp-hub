# Chelaile Realtime MCP Worker

- Version: `0.1.0`
- Runtime: Cloudflare Workers
- Transport: stateless Streamable HTTP MCP at `/mcp`
- Scope: read-only bus and stop lookup, vehicle positions, ETA, and first-stop timetable
- Status: **candidate validated with local MCP client and live upstream probes; not deployed and not connected to the production 12306 Site**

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
| `bus_get_nearby_stops` | Nearby stops and available real-time arrivals, with proximity-confidence warning |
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
- `bus_get_nearby_stops` returns `proximityVerified` and a warning when the upstream omits stop distances. A city-level fallback must not be presented as a confirmed nearby stop; use Amap or another map source for static stop discovery.
- The Cloudflare token is a deployment secret and must never be committed.

Cloudflare's current Agents SDK uses `createMcpHandler` for stateless MCP SDK v2 servers. The handler serves Streamable HTTP and does not require a Durable Object.

## Local development

Requirements: Node.js 22+, npm, and a Cloudflare account only for deployment.

```bash
npm install
npm run check
npm test
npm run test:mcp -- --live
npm run build
npm run dev
```

Set the secret before deploying:

```bash
npx wrangler secret put MCP_ACCESS_TOKEN
npm run deploy
```

The MCP endpoint is `https://<worker-subdomain>.workers.dev/mcp`. Configure the MCP client with the matching Bearer token. Do not publish the token in a repository, issue, screenshot, or chat.

## Live verification (2026-12-11)

The local Worker was started with Wrangler and tested using the official MCP Streamable HTTP client package. The live upstream checks below were executed through the MCP tool calls, not by calling helper functions directly.

- MCP protocol: passed initialization, `tools/list` (12 tools), schema validation, and the protected endpoint's 401 behavior for missing Bearer credentials and query-string-only credentials.
- CI: TypeScript check, 14 unit tests, local MCP protocol/auth smoke, live upstream smoke, and Wrangler dry-run build all pass. Wrangler is pinned to 4.173.1 so its local runtime supports the declared 2026-12-11 compatibility date.
- Live city list: Xinyang is `city_id=450`; Nanyang is `city_id=029`. Searching the live city list for `罗山` and `邓州` returned no separate city entries.
- Jianghuai campus / Luoshan Station: Amap's reference data identifies the campus bus stop as `华水大学` (罗山2路北线/南线) and the Luoshan railway-station bus stop as `火车站` (罗山1路/3路). Chelaile city 450 did not return those lines/stations in line search. Nearby queries at both Luoshan locations returned the same Xinyang urban-core stop list with no distance values, whether given converted WGS-84 or diagnostic raw GCJ-02 coordinates. A control query at the urban-core `龙飞山城` point returned distances, confirming the upstream does not verify proximity for those Luoshan locations. **Do not use Chelaile's city-450 nearby results as campus/Luoshan directions.**
- Dengzhou railway station: Chelaile city 029 returned `火车站` at 15 m, with `邓州12`, `邓州4`, and `邓州2`. Line detail for `邓州12` returned 火车站 → 金营, first bus 07:00, last bus 18:20, fare 1 元. The realtime endpoint returned `realData=true` but zero vehicles at the late-evening test time; **a live ETA with an operating vehicle has not yet been verified**. Amap listed `邓州12路`, `邓州17路`, and `邓州4路`, so line coverage is not identical across providers.
- Proximity safety: the Worker now returns `proximityVerified=false` and an explicit warning whenever any returned stop has no upstream distance. This prevents a city-default fallback from being presented as a confirmed nearby stop.

## Acceptance gates before production

1. Re-run Dengzhou `bus_get_line_realtime` during operating hours and verify an actual vehicle/ETA, not just `realData=true`.
2. Keep Amap as the static stop/route fallback for Jianghuai campus and Luoshan until Chelaile returns matching stations with verifiable distances.
3. Validate Dengzhou's route 17 discrepancy and test more than one operating route.
4. Test early service, late evening, no-service windows, malformed upstream responses, HTTP errors, and timeouts.
5. Configure Cloudflare-side rate limiting and confirm the deployed endpoint's Host/Origin policy before any production connection.

**Current result:** local MCP client/auth path and Worker build pass; live upstream proves useful partial Dengzhou coverage but does not support the user's Jianghuai/Luoshan bus area. No Worker has been deployed and the production 12306 Site has not been changed.

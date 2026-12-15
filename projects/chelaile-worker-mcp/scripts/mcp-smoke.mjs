import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const root = fileURLToPath(new URL("..", import.meta.url));
const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const port = Number(process.env.MCP_SMOKE_PORT ?? 8791);
const baseUrl = `http://localhost:${port}`;
const token = "local-smoke-only-secret-never-use-in-production-2026";
const live = process.argv.includes("--live");
let logs = "";
let child;

function appendLog(chunk) {
  logs = (logs + chunk.toString()).slice(-16000);
}

function parseToolResult(result) {
  if (result.isError) {
    const text = result.content?.find((item) => item.type === "text")?.text ?? "tool returned an error";
    throw new Error(text);
  }
  const text = result.content?.find((item) => item.type === "text")?.text;
  if (text) return JSON.parse(text);
  if (result.structuredContent) return result.structuredContent;
  throw new Error("MCP tool returned neither text nor structured content");
}

async function waitForWorker() {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) {
      throw new Error("Wrangler exited before becoming ready:\n" + logs);
    }
    try {
      const response = await fetch(baseUrl + "/health", { signal: AbortSignal.timeout(1500) });
      if (response.ok) {
        const body = await response.json();
        assert.equal(body.name, "chelaile-realtime-mcp");
        assert.equal(response.headers.get("cache-control"), "no-store");
        return;
      }
    } catch {
      // Wrangler is still starting.
    }
    await delay(500);
  }
  throw new Error("Wrangler did not become ready:\n" + logs);
}

async function runLiveSmoke(client) {
  try {
    const cityResult = await client.callTool({
      name: "bus_list_cities",
      arguments: { keyword: "yang", hot_only: false, limit: 100 },
    });
    const cityData = parseToolResult(cityResult);
    const cities = Array.isArray(cityData.cities) ? cityData.cities : [];
    const xinyang = cities.find((city) => city.cityName?.includes("信阳"));
    const nanyang = cities.find((city) => city.cityName?.includes("南阳"));
    console.log("[LIVE] city search:", JSON.stringify({
      matches: cities.map((city) => ({ cityName: city.cityName, cityId: city.cityId })),
      xinyang: xinyang?.cityId ?? null,
      nanyang: nanyang?.cityId ?? null,
    }));

    for (const keyword of ["罗山", "邓州"]) {
      try {
        const result = await client.callTool({
          name: "bus_list_cities",
          arguments: { keyword, hot_only: false, limit: 20 },
        });
        const data = parseToolResult(result);
        console.log("[LIVE] county city lookup:", JSON.stringify({
          keyword,
          matches: (data.cities ?? []).map((city) => ({
            cityName: city.cityName,
            cityId: city.cityId,
          })),
        }));
      } catch (error) {
        console.warn("[LIVE] county city lookup warning:", keyword, String(error));
      }
    }

    const probes = [
      ...(xinyang ? [{ cityId: xinyang.cityId, keyword: "华水大学" }] : []),
      ...(xinyang ? [{ cityId: xinyang.cityId, keyword: "罗山2路" }] : []),
      ...(nanyang ? [{ cityId: nanyang.cityId, keyword: "邓州12路" }] : []),
    ];
    for (const probe of probes) {
      try {
        const result = await client.callTool({
          name: "bus_search",
          arguments: { city_id: probe.cityId, keyword: probe.keyword },
        });
        const data = parseToolResult(result);
        console.log("[LIVE] search:", JSON.stringify({
          cityId: probe.cityId,
          keyword: probe.keyword,
          lines: (data.lines ?? []).map((line) => line.name).slice(0, 8),
          stations: (data.stations ?? []).map((station) => station.sn).slice(0, 8),
          pois: (data.pois ?? []).map((poi) => poi.name).slice(0, 8),
        }));
      } catch (error) {
        console.warn("[LIVE] search warning:", probe.keyword, String(error));
      }
    }

    // WGS-84 test coordinates converted from Amap GCJ-02 bus-stop POI centers:
    // 华水大学(公交站), 罗山火车站(公交站), and 邓州火车站(公交站).
    // These are public POI centers, not the user's live/device location.
    const nearbyProbes = [
      ...(xinyang ? [
        { label: "江淮校区华水大学站 (WGS-84)", cityId: xinyang.cityId, lat: "32.209480", lng: "114.478348" },
        { label: "江淮校区华水大学站 (GCJ-02 diagnostic)", cityId: xinyang.cityId, lat: "32.207396", lng: "114.483846" },
        { label: "罗山火车站公交站 (WGS-84)", cityId: xinyang.cityId, lat: "32.169806", lng: "114.543900" },
        { label: "罗山火车站公交站 (GCJ-02 diagnostic)", cityId: xinyang.cityId, lat: "32.167548", lng: "114.549162" },
        { label: "信阳城区龙飞山城控制点 (WGS-84)", cityId: xinyang.cityId, lat: "32.140960", lng: "114.127990" },
      ] : []),
      ...(nanyang ? [
        { label: "邓州火车站公交站 (WGS-84)", cityId: nanyang.cityId, lat: "32.684777", lng: "112.066802" },
      ] : []),
    ];
    for (const probe of nearbyProbes) {
      try {
        const result = await client.callTool({
          name: "bus_get_nearby_stops",
          arguments: { city_id: probe.cityId, lat: probe.lat, lng: probe.lng, limit: 8 },
        });
        const data = parseToolResult(result);
        const stops = data.stops ?? [];
        console.log("[LIVE] nearby:", JSON.stringify({
          place: probe.label,
          cityId: probe.cityId,
          proximityVerified: data.proximityVerified ?? false,
          note: data.note ?? null,
          stops: stops.map((stop) => ({
            name: stop.sn,
            sId: stop.sId,
            physicalStId: stop.physicalStId ?? null,
            distance: stop.distance ?? null,
            lines: (stop.lines ?? []).map((line) => ({
              name: line.name,
              lineId: line.lineId,
              targetOrder: line.targetOrder ?? null,
              targetStationId: line.targetStationId ?? null,
              etaSeconds: line.buses?.[0]?.travelTime ?? null,
              busCount: line.buses?.length ?? 0,
            })),
          })),
        }));

        if (probe.label === "邓州火车站公交站 (WGS-84)") {
          const station = stops.find((stop) => stop.sn?.includes("火车站"));
          const line = station?.lines?.find((item) => item.name?.includes("邓州12"));
          if (line?.lineId) {
            try {
              const detailResult = await client.callTool({
                name: "bus_get_line_detail",
                arguments: {
                  city_id: probe.cityId,
                  line_id: line.lineId,
                  lat: probe.lat,
                  lng: probe.lng,
                },
              });
              const detail = parseToolResult(detailResult);
              console.log("[LIVE] Dengzhou line detail:", JSON.stringify({
                name: detail.line?.name,
                startSn: detail.line?.startSn,
                endSn: detail.line?.endSn,
                firstTime: detail.line?.firstTime,
                lastTime: detail.line?.lastTime,
                price: detail.line?.price,
                empty: detail.empty ?? false,
                vehicleCount: detail.buses?.length ?? 0,
              }));
              if (line.targetOrder && line.targetStationId) {
                const realtimeResult = await client.callTool({
                  name: "bus_get_line_realtime",
                  arguments: {
                    city_id: probe.cityId,
                    line_id: line.lineId,
                    target_order: String(line.targetOrder),
                    station_id: line.targetStationId,
                    lat: probe.lat,
                    lng: probe.lng,
                  },
                });
                const realtime = parseToolResult(realtimeResult);
                console.log("[LIVE] Dengzhou line realtime:", JSON.stringify({
                  line: realtime.line?.name,
                  targetOrder: realtime.targetOrder,
                  realData: realtime.realData,
                  vehicleCount: realtime.buses?.length ?? 0,
                  etas: (realtime.buses ?? []).map((bus) => bus.travelTime ?? null),
                  note: realtime.note,
                }));
              }
            } catch (error) {
              console.warn("[LIVE] Dengzhou detail/realtime warning:", String(error));
            }
          }
        }
      } catch (error) {
        console.warn("[LIVE] nearby warning:", probe.label, String(error));
      }
    }
    if (!xinyang || !nanyang) {
      console.warn("[LIVE] one or more expected cities were not returned; nearby coverage remains unverified");
    }
  } catch (error) {
    console.warn("[LIVE] upstream smoke could not complete:", String(error));
  }
}

async function main() {
  child = spawn(process.execPath, [
    wrangler,
    "dev",
    "--local",
    "--port",
    String(port),
    "--var",
    `MCP_ACCESS_TOKEN:${token}`,
  ], {
    cwd: root,
    env: { ...process.env, CI: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", appendLog);
  child.stderr.on("data", appendLog);

  let client;
  try {
    await waitForWorker();

    const unauthorized = await fetch(baseUrl + "/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "unauthorized-smoke", version: "0.1.0" },
      } }),
    });
    assert.equal(unauthorized.status, 401, "MCP must reject requests without a Bearer token");
    assert.equal(unauthorized.headers.get("www-authenticate"), "Bearer");

    const queryToken = await fetch(baseUrl + "/mcp?token=" + encodeURIComponent(token), {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "initialize", params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "query-token-smoke", version: "0.1.0" },
      } }),
    });
    assert.equal(queryToken.status, 401, "query-string credentials must not authenticate MCP requests");

    client = new Client(
      { name: "chelaile-worker-smoke", version: "0.1.0" },
      { versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl + "/mcp"), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    });
    await client.connect(transport);

    const listed = await client.listTools();
    const names = new Set(listed.tools.map((tool) => tool.name));
    const expected = [
      "bus_list_cities",
      "bus_get_city_config",
      "bus_search",
      "bus_search_more",
      "bus_get_nearby_stops",
      "bus_get_stop_detail",
      "bus_get_line_detail",
      "bus_get_line_realtime",
      "bus_list_line_buses",
      "bus_get_line_route",
      "bus_get_timetable",
      "bus_refresh_lines",
    ];
    for (const name of expected) assert.ok(names.has(name), `tools/list is missing ${name}`);
    assert.equal(listed.tools.length, expected.length, "unexpected tool count");
    assert.ok(listed.tools.every((tool) => tool.annotations?.readOnlyHint === true),
      "every exposed tool must be marked read-only");

    let invalidRejected = false;
    try {
      const invalid = await client.callTool({
        name: "bus_search",
        arguments: { city_id: "", keyword: "" },
      });
      invalidRejected = invalid.isError === true;
    } catch {
      invalidRejected = true;
    }
    assert.ok(invalidRejected, "invalid tool arguments must be rejected");

    console.log("[PASS] health, Bearer auth, query-token rejection, MCP initialize, tools/list (12 tools), and schema validation");
    if (live) await runLiveSmoke(client);
  } finally {
    if (client) await client.close().catch(() => {});
    if (child && child.exitCode === null) {
      child.kill("SIGTERM");
      await Promise.race([
        new Promise((resolve) => child.once("exit", resolve)),
        delay(3000),
      ]);
      if (child.exitCode === null) child.kill("SIGKILL");
    }
  }
}

main().catch((error) => {
  console.error(error);
  if (logs) console.error("--- Wrangler output ---\n" + logs);
  process.exitCode = 1;
});

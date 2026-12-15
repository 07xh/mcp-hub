import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

import { fetchCityConfig, fetchCityList } from "./tools/city.js";
import { fetchSearch, fetchSearchMore } from "./tools/search.js";
import { fetchNearbyStops, fetchStopDetail } from "./tools/stops.js";
import {
  fetchLineBuses,
  fetchLineDetail,
  fetchLineRealtime,
  fetchLineRoute,
  fetchRefresh,
  fetchTimetable,
} from "./tools/lines.js";

export interface Env {
  MCP_ACCESS_TOKEN?: string;
}

const cityId = z.string().trim().min(1).max(16);
const id = z.string().trim().min(1).max(128);
const positiveIntegerString = z.string().regex(/^[1-9]\d{0,4}$/);
const coordinate = (min: number, max: number) =>
  z.string().trim().regex(/^-?\d+(?:\.\d+)?$/).refine((value) => {
    const number = Number(value);
    return Number.isFinite(number) && number >= min && number <= max;
  }, "Coordinate is outside the valid range");
const latitude = coordinate(-90, 90);
const longitude = coordinate(-180, 180);
function assertCoordinatePair(lat?: string, lng?: string): void {
  if ((lat === undefined) !== (lng === undefined)) {
    throw new Error("lat and lng must be supplied together");
  }
}
const atTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM in Beijing time");

function ok(data: unknown) {
  const payload =
    data && typeof data === "object" && !Array.isArray(data)
      ? data as Record<string, unknown>
      : { data };
  const structuredContent = {
    ...payload,
    source: "chelaile",
    retrievedAt: new Date().toISOString(),
  };
  return {
    content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
    structuredContent,
  };
}

function failed(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown upstream error";
  return {
    isError: true,
    content: [{ type: "text" as const, text: "车来了查询失败：" + message }],
  };
}

async function run<T>(operation: () => Promise<T>) {
  try {
    return ok(await operation());
  } catch (error) {
    return failed(error);
  }
}

function createServer() {
  const server = new McpServer({
    name: "chelaile-realtime-mcp",
    version: "0.1.0",
  });

  server.registerTool(
    "bus_list_cities",
    {
      title: "查询车来了支持的城市",
      description: "列出车来了支持的城市和 city_id。传 keyword 可在完整城市表中按城市名或拼音查找；不传 keyword 时默认只返回热门城市。不要把城市覆盖当成实时公交已验收。",
      inputSchema: {
        keyword: z.string().trim().min(1).max(40).optional(),
        hot_only: z.boolean().default(true),
        limit: z.number().int().min(1).max(100).default(50),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ keyword, hot_only, limit }) => run(async () => {
      const result = await fetchCityList(keyword ? false : hot_only);
      const needle = keyword?.toLocaleLowerCase();
      const filtered = needle
        ? result.cities.filter((city) =>
            city.cityName.toLocaleLowerCase().includes(needle) ||
            (city.pinyin ?? "").toLocaleLowerCase().includes(needle),
          )
        : result.cities;
      return {
        cities: filtered.slice(0, limit),
        count: Math.min(filtered.length, limit),
        total: filtered.length,
        truncated: filtered.length > limit,
      };
    }),
  );

  server.registerTool(
    "bus_get_city_config",
    {
      title: "查询城市公交刷新策略",
      description: "查询指定 city_id 的车来了刷新间隔和到站展示策略。仅作接口策略参考，不代表该城市有实时车辆数据。",
      inputSchema: { city_id: cityId },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id }) => run(() => fetchCityConfig(city_id)),
  );

  server.registerTool(
    "bus_search",
    {
      title: "搜索公交线路、站点和 POI",
      description: "按城市和关键词搜索线路、站点及 POI。线路结果包含方向和内部 line_id；站点坐标会标明 gpsType，不能混用 WGS-84 与 GCJ-02。",
      inputSchema: {
        city_id: cityId,
        keyword: z.string().trim().min(1).max(80),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, keyword }) => run(() => fetchSearch(city_id, keyword)),
  );

  server.registerTool(
    "bus_search_more",
    {
      title: "分页搜索更多公交结果",
      description: "继续读取指定城市和关键词的更多结果。type=1 线路、2 站点、3 POI。",
      inputSchema: {
        city_id: cityId,
        keyword: z.string().trim().min(1).max(80),
        type: z.enum(["1", "2", "3"]).default("1"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, keyword, type }) => run(() => fetchSearchMore(city_id, keyword, type)),
  );

  server.registerTool(
    "bus_get_nearby_stops",
    {
      title: "查询附近公交站及实时到站",
      description: "按 WGS-84 坐标查询附近站点、经过线路和可用的实时到站信息。lat/lng 必须是 WGS-84；如果只有高德 GCJ-02 坐标，不要直接传入。上游可能在服务覆盖区外回退到城市默认站点；若返回 proximityVerified=false 或 note，距离未经核验，不得把结果描述为附近站点，应改用地图服务做静态站点发现。limit 最大 20。",
      inputSchema: {
        city_id: cityId,
        lat: latitude,
        lng: longitude,
        limit: z.number().int().min(1).max(20).default(5),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, lat, lng, limit }) => run(() => fetchNearbyStops(city_id, lat, lng, limit)),
  );

  server.registerTool(
    "bus_get_stop_detail",
    {
      title: "查询公交站详情",
      description: "按 nearby/search 返回的 physicalStId 查询站点全部线路、站台坐标和附近地铁。physical_st_id 与 namesake_st_id 应来自同一次搜索结果。",
      inputSchema: {
        city_id: cityId,
        physical_st_id: id,
        namesake_st_id: id.optional(),
        first_line_id: id.optional(),
        lat: latitude.optional(),
        lng: longitude.optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, physical_st_id, namesake_st_id, first_line_id, lat, lng }) =>
      run(() => {
        assertCoordinatePair(lat, lng);
        return fetchStopDetail({
          cityId: city_id,
          physicalStId: physical_st_id,
          namesakeStId: namesake_st_id,
          firstLineId: first_line_id,
          lat,
          lng,
        });
      }),
  );

  server.registerTool(
    "bus_get_line_detail",
    {
      title: "查询公交线路详情",
      description: "查询线路站序、首末班、票价、反向线路和当前车辆。输入 line_id 必须来自同一城市的 bus_search。地铁 line_id 不支持此工具；遇到 empty=true 不要重复尝试。",
      inputSchema: {
        city_id: cityId,
        line_id: id,
        lat: latitude.optional(),
        lng: longitude.optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_id, lat, lng }) =>
      run(() => {
        assertCoordinatePair(lat, lng);
        return fetchLineDetail(city_id, line_id, lat, lng);
      }),
  );

  server.registerTool(
    "bus_get_line_realtime",
    {
      title: "查询指定站点的公交实时车辆和 ETA",
      description: "查询某条线路驶向指定站点的车辆位置和 ETA。target_order、station_id 应从 nearby 或 line_detail 结果取得；坐标使用 WGS-84。上游通常只给最接近目标站的车辆 ETA，其他车辆 eta=null 不代表没有车辆。",
      inputSchema: {
        city_id: cityId,
        line_id: id,
        target_order: positiveIntegerString,
        station_id: id,
        lat: latitude,
        lng: longitude,
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_id, target_order, station_id, lat, lng }) =>
      run(() => fetchLineRealtime({
        cityId: city_id,
        lineId: line_id,
        targetOrder: target_order,
        stationId: station_id,
        lat,
        lng,
      })),
  );

  server.registerTool(
    "bus_list_line_buses",
    {
      title: "查询线路上即将到站的车辆",
      description: "快速查询目标站附近即将到站的车辆。上游通常只返回 1–2 辆临近车辆，不是整条线路的完整车辆清单；完整车辆位置请用 bus_get_line_detail。",
      inputSchema: {
        city_id: cityId,
        line_id: id,
        target_order: positiveIntegerString,
        station_name: z.string().trim().min(1).max(80),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_id, target_order, station_name }) =>
      run(() => fetchLineBuses({
        cityId: city_id,
        lineId: line_id,
        targetOrder: target_order,
        stationName: station_name,
      })),
  );

  server.registerTool(
    "bus_get_line_route",
    {
      title: "查询公交线路轨迹",
      description: "返回公交线路的站点坐标或完整轨迹点。include_shape 默认 false，只返回站点标记，减少响应体积。此工具不替代高德导航路线。",
      inputSchema: {
        city_id: cityId,
        line_id: id,
        include_shape: z.boolean().default(false),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_id, include_shape }) =>
      run(() => fetchLineRoute(city_id, line_id, include_shape)),
  );

  server.registerTool(
    "bus_get_timetable",
    {
      title: "查询首站发车时刻（含末班车回退）",
      description: "查询线路首站下一班发车时间。line_no 必须使用 bus_search 结果中的乘客可见线路名（如 71），不能使用内部 lineNo。车来了当天预测是滚动窗口；本工具同时读取前两个服务日的完整历史班次，避免晚间末班车被当天窗口截断。at_time 可指定北京时间 HH:MM，返回严格晚于该时刻的下一班。部分线路只提供发车间隔，或没有逐班时刻；此时请用 bus_get_line_detail 的 firstTime/lastTime。",
      inputSchema: {
        city_id: cityId,
        line_id: id,
        line_no: z.string().trim().min(1).max(40),
        direction: z.enum(["0", "1"]),
        at_time: atTime.optional(),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_id, line_no, direction, at_time }) =>
      run(() => fetchTimetable({
        cityId: city_id,
        lineId: line_id,
        lineNo: line_no,
        direction,
        atTime: at_time,
      })),
  );

  server.registerTool(
    "bus_refresh_lines",
    {
      title: "批量刷新多条线路的实时车辆",
      description: "一次刷新最多 10 组 lineId,stopId,nextId,targetOrder。nextId 可为空；每组必须来自之前的线路/站点查询。仅用于用户明确关注的线路，不要高频轮询。",
      inputSchema: {
        city_id: cityId,
        line_stn: z.string().trim().min(1).max(2048).refine((value) => {
          const groups = value.split(";");
          return groups.length <= 10 && groups.every((group) => {
            const fields = group.split(",");
            return fields.length === 4 &&
              fields[0].trim().length > 0 &&
              fields[1].trim().length > 0 &&
              /^[1-9]\d*$/.test(fields[3].trim());
          });
        }, "Expected at most 10 lineId,stopId,nextId,targetOrder groups"),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async ({ city_id, line_stn }) => run(() => fetchRefresh(city_id, line_stn)),
  );

  return server;
}

const handler = createMcpHandler(createServer, {
  route: "/mcp",
  corsOptions: false,
});

function bearerMatches(request: Request, expected: string): boolean {
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(authorization);
  if (!match) return false;
  const supplied = new TextEncoder().encode(match[1]);
  const wanted = new TextEncoder().encode(expected);
  if (supplied.length !== wanted.length) return false;
  let difference = 0;
  for (let i = 0; i < wanted.length; i++) difference |= supplied[i] ^ wanted[i];
  return difference === 0;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json(
        { status: "ok", name: "chelaile-realtime-mcp", version: "0.1.0", time: new Date().toISOString() },
        { headers: { "Cache-Control": "no-store" } },
      );
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    if (!env.MCP_ACCESS_TOKEN || env.MCP_ACCESS_TOKEN.length < 32) {
      return new Response("MCP_ACCESS_TOKEN is not configured or is too short (minimum 32 characters)", { status: 503 });
    }
    if (!bearerMatches(request, env.MCP_ACCESS_TOKEN)) {
      return new Response("Unauthorized", {
        status: 401,
        headers: { "WWW-Authenticate": "Bearer" },
      });
    }
    return handler(request, env, ctx);
  },
};

import { BASE_URL, DEFAULT_PARAMS, request } from "../http-client.js";
import { roundCoord } from "../format.js";


// ---------- raw types ----------

interface RawTravel {
  order?: number;
  travelTime?: number;
  arrivalTime?: number;
  recommTip?: string;
}

interface RawBus {
  busId?: string;
  licence?: string;
  order?: number;
  lat?: number;
  lng?: number;
  speed?: number;
  capacity?: number;
  distanceToWaitStn?: number;
  distanceToDest?: number;
  distanceToTgt?: number;
  nextStationName?: string;
  // refresh-line endpoint returns these at the top level (no travels[] wrap)
  travelTime?: number;
  arrivalTime?: number;
  travels?: RawTravel[];
}

interface RawLineField {
  lineId?: string;
  name?: string;
  lineNo?: string;
  direction?: number;
  startSn?: string;
  endSn?: string;
  firstTime?: string;
  lastTime?: string;
  price?: string;
  stationsNum?: number;
}

interface RawMetro {
  lineId?: string;
  fullName?: string;
  lineNo?: string;
  color?: string;
}

interface RawStation {
  order?: number;
  sId?: string;
  sn?: string;
  wgsLat?: number;
  wgsLng?: number;
  physicalStId?: string;
  namesakeStId?: string;
  metros?: RawMetro[];
}

interface RawOtherLine {
  lineId?: string;
  startSn?: string;
  endSn?: string;
  firstTime?: string;
  lastTime?: string;
  price?: string;
}

interface RawLineDetailResponse {
  line?: RawLineField;
  stations?: RawStation[];
  buses?: RawBus[];
  otherlines?: RawOtherLine[];
  depDesc?: string;
  preArrivalTime?: string;
  targetOrder?: number;
}

interface RawBusDetailResponse {
  buses?: RawBus[];
  line?: RawLineField;
  targetOrder?: number;
  realData?: boolean;
}

interface RawBusListResponse {
  targetOrder?: number;
  buses?: RawBus[];
}

interface RawLineRouteResponse {
  route?: Array<{ lat: number; lng: number; stopOrder?: number }>;
}

interface TripSegment {
  fTime?: string;
  eTime?: string;
  depInterval?: number;
  depIntervalTips?: string;
  schedules?: Array<{ time?: string }>;
  times?: string[];
}

interface TimetableBlock {
  depTitle?: string;
  depDesc?: string;
  nearDepTime?: string;
  state?: number;
  timetable?: TripSegment[];
}

function asTimetableBlock(value: unknown): TimetableBlock | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as TimetableBlock;
}

function blockSegments(block: TimetableBlock | null): TripSegment[] {
  return Array.isArray(block?.timetable) ? block.timetable : [];
}

function isValidDepartureTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function segmentTimes(segment: TripSegment): string[] {
  const fromSchedules = (segment.schedules ?? [])
    .map((item) => item.time ?? "")
    .filter(isValidDepartureTime);
  const values = fromSchedules.length
    ? fromSchedules
    : (segment.times ?? []).filter(isValidDepartureTime);
  return [...new Set(values)].sort();
}

function blockDepartures(block: TimetableBlock | null): string[] {
  return [...new Set(blockSegments(block).flatMap(segmentTimes))].sort();
}

function beijingNowHHMM(): string {
  return new Date().toLocaleTimeString("en-GB", {
    timeZone: "Asia/Shanghai",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  }).slice(0, 5);
}

interface RawTimetableResponse {
  line?: RawLineField;
  timeTableType?: number;
  timetable?: unknown;
  yesterdayTimetable?: unknown;
  beforeYesterdayTimetable?: unknown;
  scheduleTags?: unknown[];
}

interface RawRefreshResponse {
  lines?: Array<{
    line?: RawLineField;
    buses?: RawBus[];
    depDesc?: string;
  }>;
}

// ---------- lean types ----------

interface LeanEta {
  travelTime: number;
  arrivalTime: number;
  displayTime?: string;
}

interface LeanBusLine {
  busId: string;
  order: number;
  lat: number;
  lng: number;
  speed: number;
  capacity: number;
  distanceToWaitStn?: number;
}

interface LeanRealtimeBus extends LeanBusLine {
  licence?: string;
  eta: LeanEta | null;
}

interface LeanLineBus extends LeanBusLine {
  licence?: string;
  nextStop?: string;
  eta: LeanEta | null;
}

interface LeanLine {
  lineId: string;
  name: string;
  lineNo: string;
  direction: number;
  startSn: string;
  endSn: string;
  firstTime?: string;
  lastTime?: string;
  price?: string;
  stationsNum?: number;
}

interface LeanStation {
  order: number;
  sId: string;
  sn: string;
  wgsLat: number;
  wgsLng: number;
  physicalStId?: string;
  namesakeStId?: string;
  metros: Array<{ name: string; lineNo: string; color?: string }>;
}

export interface LeanLineDetail {
  line: LeanLine;
  stations: LeanStation[];
  buses: LeanBusLine[];
  reverseDirection: {
    lineId: string;
    startSn: string;
    endSn: string;
    firstTime?: string;
    lastTime?: string;
    price?: string;
  } | null;
  depDesc?: string;
  preArrivalTime?: string;
  targetOrder?: number;
  // Populated when upstream returned a fully-empty payload (typical for subway
  // lineIds). Lets the agent route to the right follow-up instead of looping.
  empty?: boolean;
  hint?: string;
}

export interface LeanLineRealtime {
  // Upstream does NOT return startSn on this endpoint; only endSn. Callers who
  // need startSn must read it from bus_get_line_detail.
  line: Pick<LeanLine, "lineId" | "name" | "direction" | "endSn">;
  targetOrder: number;
  realData: boolean;
  buses: LeanRealtimeBus[];
  note: string;
}

export interface LeanLineBuses {
  targetOrder: number;
  buses: LeanLineBus[];
}

export interface LeanLineRoute {
  pointCount: number;
  stopCount: number;
  points: Array<{ lat: number; lng: number; stopOrder?: number }>;
}

export interface LeanTimetable {
  line: Pick<LeanLine, "lineId" | "name" | "direction" | "startSn" | "endSn">;
  timeTableType: number;
  mode: "scheduled" | "interval" | "special" | "unknown";
  timetable: unknown[] | null;
  firstStopDepartures: string[];
  segments: Array<{
    fromTime: string;
    toTime: string;
    intervalMin: number;
    intervalTips?: string;
    departures: string[];
  }>;
  nextDeparture?: string;
  nextDepartureSource?: "today-prediction" | "yesterday-actual" | "day-before-actual";
  lastPredictedDeparture?: string;
  yesterdayDepartures: string[];
  dayBeforeDepartures: string[];
  depTitle?: string;
  depDesc?: string;
  note?: string;
}

export interface LeanRefresh {
  lines: Array<{
    line: Pick<LeanLine, "lineId" | "name" | "direction" | "endSn">;
    depDesc?: string;
    buses: Array<{
      busId: string;
      order: number;
      capacity: number;
      distanceToDest?: number;
      eta: LeanEta | null;
    }>;
  }>;
}

// ---------- reshape helpers ----------

export function leanLine(l: RawLineField | undefined): LeanLine {
  return {
    lineId: l?.lineId ?? "",
    name: l?.name ?? "",
    lineNo: l?.lineNo ?? "",
    direction: l?.direction ?? 0,
    startSn: l?.startSn ?? "",
    endSn: l?.endSn ?? "",
    firstTime: l?.firstTime || undefined,
    lastTime: l?.lastTime || undefined,
    price: l?.price || undefined,
    stationsNum: l?.stationsNum,
  };
}

export function leanEta(travels: RawTravel[] | undefined): LeanEta | null {
  const t = travels?.[0];
  if (!t || !t.travelTime || t.travelTime < 0) return null;
  return {
    travelTime: t.travelTime,
    arrivalTime: t.arrivalTime ?? -1,
    displayTime: t.recommTip,
  };
}

export function leanBusLine(b: RawBus): LeanBusLine {
  return {
    busId: b.busId ?? "",
    order: b.order ?? 0,
    lat: roundCoord(b.lat),
    lng: roundCoord(b.lng),
    speed: b.speed ?? 0,
    capacity: b.capacity ?? 0,
    ...(b.distanceToWaitStn != null && b.distanceToWaitStn >= 0
      ? { distanceToWaitStn: b.distanceToWaitStn }
      : {}),
  };
}

export function fmtEta(eta: LeanEta | null): string {
  if (!eta) return "—";
  if (eta.travelTime < 60) return `${eta.travelTime}s`;
  return `${Math.round(eta.travelTime / 60)}min${eta.displayTime ? ` (${eta.displayTime})` : ""}`;
}

// ---------- reshape per tool ----------

export function reshapeLineDetail(raw: RawLineDetailResponse): LeanLineDetail {
  const rev = raw.otherlines?.[0];
  const stations = (raw.stations ?? []).map((s) => ({
    order: s.order ?? 0,
    sId: s.sId ?? "",
    sn: s.sn ?? "",
    wgsLat: roundCoord(s.wgsLat),
    wgsLng: roundCoord(s.wgsLng),
    ...(s.physicalStId ? { physicalStId: s.physicalStId } : {}),
    ...(s.namesakeStId ? { namesakeStId: s.namesakeStId } : {}),
    metros: (s.metros ?? []).map((m) => ({
      name: m.fullName ?? "",
      lineNo: m.lineNo ?? "",
      color: m.color,
    })),
  }));
  const buses = (raw.buses ?? []).map(leanBusLine);
  // Subway lineIds (e.g. '1057') and a handful of decommissioned bus lineIds
  // come back as an all-empty shell. Surface that explicitly so the agent
  // routes to bus_get_stop_detail / bus_plan_transit instead of looping.
  const isEmpty =
    !raw.line?.lineId &&
    !raw.line?.name &&
    stations.length === 0 &&
    buses.length === 0;
  return {
    line: leanLine(raw.line),
    stations,
    buses,
    reverseDirection: rev
      ? {
          lineId: rev.lineId ?? "",
          startSn: rev.startSn ?? "",
          endSn: rev.endSn ?? "",
          firstTime: rev.firstTime || undefined,
          lastTime: rev.lastTime || undefined,
          price: rev.price || undefined,
        }
      : null,
    depDesc: raw.depDesc || undefined,
    preArrivalTime: raw.preArrivalTime || undefined,
    targetOrder: raw.targetOrder,
    ...(isEmpty
      ? {
          empty: true,
          hint:
            "Upstream returned no data for this lineId. This typically means it is a SUBWAY line (bus_get_line_detail does not cover metro), or the lineId has been retired. For subway first/last times, call bus_get_nearby_stops at a coordinate the metro passes through and read the `subwayLines[].directions` of any returned stop with `isSubway:true` (stop_detail's `metros` only has line names, no schedule). For metro routing, use bus_plan_transit. For buses, re-resolve the lineId via bus_search.",
        }
      : {}),
  };
}

export function reshapeLineRealtime(raw: RawBusDetailResponse): LeanLineRealtime {
  const buses = (raw.buses ?? []).map<LeanRealtimeBus>((b) => ({
    ...leanBusLine(b),
    licence: b.licence || undefined,
    eta: leanEta(b.travels),
  }));
  return {
    line: {
      lineId: raw.line?.lineId ?? "",
      name: raw.line?.name ?? "",
      direction: raw.line?.direction ?? 0,
      endSn: raw.line?.endSn ?? "",
    },
    targetOrder: raw.targetOrder ?? 0,
    realData: raw.realData ?? false,
    buses,
    note:
      "Upstream only predicts an ETA for the nearest bus heading to your stop. Buses farther down the line are still listed (with position) but their `eta` is null.",
  };
}

export function reshapeLineBuses(raw: RawBusListResponse): LeanLineBuses {
  return {
    targetOrder: raw.targetOrder ?? 0,
    buses: (raw.buses ?? []).map<LeanLineBus>((b) => ({
      ...leanBusLine(b),
      licence: b.licence || undefined,
      nextStop: b.nextStationName || undefined,
      eta: leanEta(b.travels),
    })),
  };
}

export function reshapeLineRoute(
  raw: RawLineRouteResponse,
  includeShape: boolean,
): LeanLineRoute {
  const all = (raw.route ?? []).map((p) => ({
    lat: roundCoord(p.lat),
    lng: roundCoord(p.lng),
    ...(p.stopOrder != null ? { stopOrder: p.stopOrder } : {}),
  }));
  const points = includeShape ? all : all.filter((p) => p.stopOrder != null);
  return {
    pointCount: all.length,
    stopCount: all.filter((p) => p.stopOrder != null).length,
    points,
  };
}

export function reshapeTimetable(
  raw: RawTimetableResponse,
  atTime?: string,
): LeanTimetable {
  const type = raw.timeTableType ?? 0;
  const mode: LeanTimetable["mode"] =
    type === 1 ? "scheduled" : type === 2 ? "interval" : type === 3 ? "special" : "unknown";

  const today = asTimetableBlock(raw.timetable);
  const yesterday = asTimetableBlock(raw.yesterdayTimetable);
  const dayBefore = asTimetableBlock(raw.beforeYesterdayTimetable);
  const todayTrips = blockDepartures(today);
  const yesterdayTrips = blockDepartures(yesterday);
  const dayBeforeTrips = blockDepartures(dayBefore);

  const reference = atTime ?? beijingNowHHMM();
  const after = (times: string[]): string | undefined =>
    atTime ? times.find((time) => time > reference) : times.find((time) => time >= reference);

  const fromToday = after(todayTrips);
  const fromYesterday = after(yesterdayTrips);
  const fromDayBefore = after(dayBeforeTrips);
  const nextDeparture = fromToday ?? fromYesterday ?? fromDayBefore;
  const nextDepartureSource: LeanTimetable["nextDepartureSource"] = fromToday
    ? "today-prediction"
    : fromYesterday
      ? "yesterday-actual"
      : fromDayBefore
        ? "day-before-actual"
        : undefined;

  const note =
    mode === "interval"
      ? "This line runs at a fixed headway; the upstream does not return per-trip times. Use bus_get_line_detail for firstTime/lastTime/price."
      : mode === "scheduled"
        ? todayTrips.length === 0
          ? "No per-trip predictions were returned for today. Recent actual schedules are shown separately when available."
          : undefined
        : "Timetable type not recognised; use bus_get_line_detail for first/last departure information.";

  return {
    line: {
      lineId: raw.line?.lineId ?? "",
      name: raw.line?.name ?? "",
      direction: raw.line?.direction ?? 0,
      startSn: raw.line?.startSn ?? "",
      endSn: raw.line?.endSn ?? "",
    },
    timeTableType: type,
    mode,
    timetable: blockSegments(today),
    firstStopDepartures: todayTrips,
    segments: blockSegments(today).map((segment) => ({
      fromTime: isValidDepartureTime(segment.fTime ?? "") ? segment.fTime! : "",
      toTime: isValidDepartureTime(segment.eTime ?? "") ? segment.eTime! : "",
      intervalMin: Number.isFinite(segment.depInterval) ? segment.depInterval! : -1,
      ...(segment.depIntervalTips ? { intervalTips: segment.depIntervalTips } : {}),
      departures: segmentTimes(segment),
    })),
    ...(nextDeparture ? { nextDeparture } : {}),
    ...(nextDepartureSource ? { nextDepartureSource } : {}),
    ...(todayTrips.length ? { lastPredictedDeparture: todayTrips[todayTrips.length - 1] } : {}),
    yesterdayDepartures: yesterdayTrips,
    dayBeforeDepartures: dayBeforeTrips,
    ...(today?.depTitle ? { depTitle: today.depTitle } : {}),
    ...(today?.depDesc ? { depDesc: today.depDesc } : {}),
    note,
  };
}
export function reshapeRefresh(raw: RawRefreshResponse): LeanRefresh {
  return {
    lines: (raw.lines ?? []).map((li) => ({
      line: {
        lineId: li.line?.lineId ?? "",
        name: li.line?.name ?? "",
        direction: li.line?.direction ?? 0,
        endSn: li.line?.endSn ?? "",
      },
      depDesc: li.depDesc || undefined,
      buses: (li.buses ?? []).map((b) => ({
        busId: b.busId ?? "",
        order: b.order ?? 0,
        capacity: b.capacity ?? 0,
        distanceToDest:
          b.distanceToTgt ?? b.distanceToDest ?? undefined,
        eta: (() => {
          if (!b.travelTime || b.travelTime < 0) return null;
          return {
            travelTime: b.travelTime,
            arrivalTime: b.arrivalTime ?? -1,
          } as LeanEta;
        })(),
      })),
    })),
  };
}

// ---------- fetch (shared by MCP tools and HTTP API) ----------

export async function fetchLineDetail(
  cityId: string,
  lineId: string,
  lat?: string,
  lng?: string,
): Promise<LeanLineDetail> {
  const raw = await request<RawLineDetailResponse>(
    `${BASE_URL}/bus/line!encryptedLineDetail.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: cityId,
      lineId,
      lat: lat ?? "",
      lng: lng ?? "",
      geo_lat: lat ?? "",
      geo_lng: lng ?? "",
    },
  );
  return reshapeLineDetail(raw);
}

export async function fetchLineRoute(
  cityId: string,
  lineId: string,
  includeShape: boolean,
): Promise<LeanLineRoute> {
  const raw = await request<RawLineRouteResponse>(
    `${BASE_URL}/bus/line!lineRoute.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: cityId,
      lineId,
    },
  );
  return reshapeLineRoute(raw, includeShape);
}

export interface LineRealtimeArgs {
  cityId: string;
  lineId: string;
  targetOrder: string;
  stationId: string;
  lat: string;
  lng: string;
}

export async function fetchLineRealtime(
  args: LineRealtimeArgs,
): Promise<LeanLineRealtime> {
  const raw = await request<RawBusDetailResponse>(
    `${BASE_URL}/bus/line!encryptedBusDetail.action`,
    {
      ...DEFAULT_PARAMS,
      cshow: "busDetail",
      specail: "0",
      specialType: "undefined",
      cityId: args.cityId,
      localCityId: args.cityId,
      lineId: args.lineId,
      targetOrder: args.targetOrder,
      specialTargetOrder: args.targetOrder,
      stationId: args.stationId,
      lat: args.lat,
      lng: args.lng,
      geo_lat: args.lat,
      geo_lng: args.lng,
      userId: "",
      h5Id: "",
      unionId: "",
      accountId: "",
      secret: "",
    },
  );
  return reshapeLineRealtime(raw);
}

export interface LineBusesArgs {
  cityId: string;
  lineId: string;
  targetOrder: string;
  stationName: string;
}

export async function fetchLineBuses(
  args: LineBusesArgs,
): Promise<LeanLineBuses> {
  const raw = await request<RawBusListResponse>(
    `${BASE_URL}/bus/line!busList.action`,
    {
      ...DEFAULT_PARAMS,
      cityId: args.cityId,
      localCityId: args.cityId,
      lineId: args.lineId,
      targetOrder: args.targetOrder,
      stationName: args.stationName,
      nextStationName: "",
    },
  );
  return reshapeLineBuses(raw);
}

export interface TimetableArgs {
  cityId: string;
  lineId: string;
  lineNo: string;
  direction: "0" | "1";
  atTime?: string;
}

export async function fetchTimetable(
  args: TimetableArgs,
): Promise<LeanTimetable> {
  const raw = await request<RawTimetableResponse>(
    `${BASE_URL}/bus/line!preStartTimetableNew.action`,
    {
      ...DEFAULT_PARAMS,
      cityId: args.cityId,
      lineId: args.lineId,
      lineNo: args.lineNo,
      direction: args.direction,
    },
  );
  return reshapeTimetable(raw, args.atTime);
}

export async function fetchRefresh(
  cityId: string,
  lineStn: string,
): Promise<LeanRefresh> {
  const raw = await request<RawRefreshResponse>(
    `${BASE_URL}/bus/line!encryptedTsfRealInfos.action`,
    {
      ...DEFAULT_PARAMS,
      reqSrc: "2",
      cityId,
      localCityId: cityId,
      lineStn,
    },
  );
  return reshapeRefresh(raw);
}

// ---------- markdown renderers ----------

export function renderLineDetail(d: LeanLineDetail): string {
  if (d.empty) {
    return [
      "# Line detail: empty",
      `_${d.hint ?? "Upstream returned no data."}_`,
    ].join("\n");
  }
  const out: string[] = [
    `# Line ${d.line.name} (${d.line.lineId})`,
    `- ${d.line.startSn} → ${d.line.endSn} | direction=${d.line.direction}`,
    `- first ${d.line.firstTime ?? "?"} / last ${d.line.lastTime ?? "?"} | ${d.line.price ?? ""} | ${d.line.stationsNum ?? "?"} stops`,
  ];
  if (d.preArrivalTime) out.push(`- Next at start: ${d.preArrivalTime}`);
  if (d.depDesc) out.push(`- ${d.depDesc}`);
  if (d.reverseDirection) {
    out.push(
      `- Reverse: lineId=${d.reverseDirection.lineId} ${d.reverseDirection.startSn}→${d.reverseDirection.endSn}`,
    );
  }
  if (d.stations.length) {
    out.push("", "## Stations");
    for (const s of d.stations) {
      const metro = s.metros.length ? ` [${s.metros.map((m) => m.name).join(", ")}]` : "";
      out.push(`  ${s.order}. ${s.sn} (${s.sId})${metro}`);
    }
  }
  if (d.buses.length) {
    out.push("", `## Live buses (${d.buses.length})`);
    for (const b of d.buses) {
      out.push(
        `- ${b.busId} order=${b.order} (${b.lat},${b.lng}) speed=${b.speed} capacity=${b.capacity}`,
      );
    }
  }
  return out.join("\n");
}

export function renderLineRealtime(d: LeanLineRealtime): string {
  const out: string[] = [
    `# Realtime ${d.line.name} → ${d.line.endSn} (targetOrder=${d.targetOrder})`,
    `- realData=${d.realData} | buses=${d.buses.length}`,
  ];
  for (const b of d.buses) {
    const dist = b.distanceToWaitStn != null ? `, ${b.distanceToWaitStn}m away` : "";
    out.push(
      `- ${b.licence || b.busId} order=${b.order} speed=${b.speed}km/h cap=${b.capacity}${dist} | ETA ${fmtEta(b.eta)}`,
    );
  }
  if (!d.buses.length) out.push("_No buses currently running._");
  out.push("", `_Note: ${d.note}_`);
  return out.join("\n");
}

export function renderLineBuses(d: LeanLineBuses): string {
  if (!d.buses.length) return "_No buses on this line right now._";
  const out: string[] = [`# Buses (targetOrder=${d.targetOrder})`];
  for (const b of d.buses) {
    out.push(
      `- ${b.licence || b.busId} order=${b.order} speed=${b.speed} cap=${b.capacity} → ${b.nextStop ?? "?"} | ETA ${fmtEta(b.eta)}`,
    );
  }
  return out.join("\n");
}

export function renderLineRoute(d: LeanLineRoute): string {
  return `# Line route: ${d.pointCount} points (${d.stopCount} stop markers). Request response_format=json to read the actual coordinates.`;
}

export function renderTimetable(d: LeanTimetable): string {
  const lines = [
    "# Timetable for " + d.line.name + " (" + d.line.lineId + ")",
    "- direction: " + d.line.direction + " (" + d.line.startSn + " → " + d.line.endSn + ")",
    "- mode: " + d.mode + " (timeTableType=" + d.timeTableType + ")",
  ];
  if (d.nextDeparture) {
    const source = d.nextDepartureSource === "today-prediction"
      ? "today's rolling prediction"
      : d.nextDepartureSource === "yesterday-actual"
        ? "yesterday's actual full-day schedule"
        : "the day-before-yesterday actual schedule";
    lines.push("- next first-stop departure: **" + d.nextDeparture + "** (source: " + source + ")");
  } else {
    lines.push("- no later departure found in the returned prediction/history windows");
  }
  if (d.segments.length) {
    lines.push("- today's predicted departures" + (d.depTitle ? " (" + d.depTitle + ")" : "") + ":");
    for (const segment of d.segments) {
      const headway = segment.intervalMin > 0
        ? segment.fromTime + "–" + segment.toTime + " every " + segment.intervalMin + " min"
        : segment.fromTime + "–" + segment.toTime;
      lines.push("  - " + headway + ": " + (segment.departures.join(", ") || "(none)"));
    }
  }
  if (d.yesterdayDepartures.length) {
    lines.push("- yesterday's actual departures: " + d.yesterdayDepartures.join(", "));
  }
  if (d.dayBeforeDepartures.length) {
    lines.push("- day-before-yesterday actual departures: " + d.dayBeforeDepartures.join(", "));
  }
  if (d.depDesc) lines.push("- upstream note: " + d.depDesc.trim());
  if (d.note) lines.push("- " + d.note);
  return lines.join("\n");
}
export function renderRefresh(d: LeanRefresh): string {
  if (!d.lines.length) {
    return "_Upstream returned no entries. This endpoint occasionally returns an empty list on a transient hiccup — retry once. If it persists, verify each `lineId,stopId,nextId,targetOrder` quadruple (nextId may be empty)._";
  }
  const out: string[] = [`# Refresh (${d.lines.length} lines)`];
  for (const li of d.lines) {
    out.push(
      `- ${li.line.name} (${li.line.lineId}) → ${li.line.endSn}: ${li.buses.length} bus(es)${li.depDesc ? `, ${li.depDesc}` : ""}`,
    );
    for (const b of li.buses) {
      out.push(`  - ${b.busId} order=${b.order} cap=${b.capacity} ETA ${fmtEta(b.eta)}`);
    }
  }
  return out.join("\n");
}

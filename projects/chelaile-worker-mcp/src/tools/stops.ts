import { BASE_URL, DEFAULT_PARAMS, request } from "../http-client.js";
import { roundCoord, sanitizeDistance } from "../format.js";


// ---------- types & reshape ----------

interface RawBus {
  busId?: string;
  order?: number;
  arrivalTime?: number;
  travelTime?: number;
  distanceToDest?: number;
  capacity?: number;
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
  shortDesc?: string;
  nextOperationTimeDesc?: string;
  state?: number;
}

interface RawLineItem {
  line?: RawLineField;
  preArrivalTime?: string;
  targetStation?: { sId?: string; sn?: string; order?: number };
  stnStates?: RawBus[];
}

interface RawSubwaySubline {
  destName?: string;
  firstTime?: string;
  lastTime?: string;
}

interface RawSubwayLine {
  line?: { lineName?: string; shortName?: string; bgColor?: string };
  sublines?: RawSubwaySubline[];
}

interface RawNearStop {
  sId?: string;
  sn?: string;
  distance?: number;
  isSubway?: number;
  physicalStId?: string;
  namesakeStId?: string;
  firstLineId?: string;
  lines?: RawLineItem[];
  subwayV2Lines?: RawSubwayLine[];
}

interface RawNearbyResponse {
  nearSts?: RawNearStop[];
}

interface RawMetro {
  lineId?: string;
  fullName?: string;
  lineNo?: string;
  color?: string;
}

interface RawStation {
  sId?: string;
  sn?: string;
  lat?: number;
  lng?: number;
  distance?: number;
  lines?: RawLineItem[];
  metros?: RawMetro[];
}

interface RawStopDetailResponse {
  stationList?: RawStation[];
}

interface LeanBus {
  busId: string;
  order: number;
  arrivalTime: number;
  travelTime: number;
  distanceToDest?: number;
  capacity: number;
}

interface LeanNearbyLine {
  lineId: string;
  name: string;
  direction: number;
  endSn: string;
  status: string;
  preArrivalTime?: string;
  firstTime?: string;
  lastTime?: string;
  targetOrder?: number;
  targetStationId?: string;
  buses: LeanBus[];
}

interface LeanSubwayLine {
  name: string;
  shortName: string;
  color?: string;
  directions: Array<{ destName: string; firstTime: string; lastTime: string }>;
}

export interface LeanNearStop {
  sId: string;
  sn: string;
  distance?: number;
  isSubway: boolean;
  physicalStId?: string;
  namesakeStId?: string;
  firstLineId?: string;
  lines: LeanNearbyLine[];
  subwayLines: LeanSubwayLine[];
}

export interface LeanNearby {
  stops: LeanNearStop[];
  proximityVerified: boolean;
  note?: string;
}

interface LeanStopLine {
  lineId: string;
  name: string;
  direction: number;
  startSn: string;
  endSn: string;
  firstTime?: string;
  lastTime?: string;
  price?: string;
  targetOrder?: number;
  targetStationId?: string;
  buses: LeanBus[];
}

interface LeanMetro {
  name: string;
  lineNo: string;
  color?: string;
}

export interface LeanStation {
  sId: string;
  sn: string;
  lat: number;
  lng: number;
  distance?: number;
  lines: LeanStopLine[];
  metros: LeanMetro[];
}

export interface LeanStopDetail {
  stations: LeanStation[];
}

function lineStatus(line: RawLineField | undefined): string {
  if (!line) return "";
  return (
    line.shortDesc?.trim() ||
    line.nextOperationTimeDesc?.trim() ||
    ""
  );
}

export function reshapeBus(b: RawBus): LeanBus {
  return {
    busId: b.busId ?? "",
    order: b.order ?? 0,
    arrivalTime: b.arrivalTime ?? -1,
    travelTime: b.travelTime ?? -1,
    ...(b.distanceToDest != null ? { distanceToDest: b.distanceToDest } : {}),
    capacity: b.capacity ?? 0,
  };
}

export export function reshapeNearby(raw: RawNearbyResponse, limit: number): LeanNearby {
  const stops = (raw.nearSts ?? []).slice(0, limit).map((s) => {
      const distance = sanitizeDistance(s.distance);
      return {
      sId: s.sId ?? "",
      sn: s.sn ?? "",
      ...(distance != null ? { distance } : {}),
      isSubway: s.isSubway === 1,
      physicalStId: s.physicalStId,
      namesakeStId: s.namesakeStId,
      firstLineId: s.firstLineId,
      lines: (s.lines ?? []).map<LeanNearbyLine>((li) => ({
        lineId: li.line?.lineId ?? "",
        name: li.line?.name ?? "",
        direction: li.line?.direction ?? 0,
        endSn: li.line?.endSn ?? "",
        status: lineStatus(li.line),
        preArrivalTime: li.preArrivalTime || undefined,
        firstTime: li.line?.firstTime || undefined,
        lastTime: li.line?.lastTime || undefined,
        targetOrder: li.targetStation?.order,
        targetStationId: li.targetStation?.sId,
        buses: (li.stnStates ?? []).map(reshapeBus),
      })),
      subwayLines: (s.subwayV2Lines ?? []).map<LeanSubwayLine>((m) => ({
        name: m.line?.lineName ?? "",
        shortName: m.line?.shortName ?? "",
        color: m.line?.bgColor,
        directions: (m.sublines ?? []).map((sub) => ({
          destName: sub.destName ?? "",
          firstTime: sub.firstTime ?? "",
          lastTime: sub.lastTime ?? "",
        })),
      })),
      };
    });
  const hasMissingDistance = stops.some((stop) => stop.distance == null);
  const proximityVerified = stops.length > 0 && !hasMissingDistance;
  return {
    stops,
    proximityVerified,
    ...(hasMissingDistance
      ? {
          note: "The upstream did not provide a distance for every returned stop. Proximity is unverified; do not present stops without a distance as confirmed nearby. Use a map provider for static stop discovery.",
        }
      : {}),
  };
}

export function reshapeStopDetail(raw: RawStopDetailResponse): LeanStopDetail {
  const stations = (raw.stationList ?? []).map<LeanStation>((st) => {
    const distance = sanitizeDistance(st.distance);
    const lines = (st.lines ?? [])
      .map<LeanStopLine>((li) => ({
        lineId: li.line?.lineId ?? "",
        name: li.line?.name ?? "",
        direction: li.line?.direction ?? 0,
        startSn: li.line?.startSn ?? "",
        endSn: li.line?.endSn ?? "",
        firstTime: li.line?.firstTime || undefined,
        lastTime: li.line?.lastTime || undefined,
        price: li.line?.price || undefined,
        targetOrder: li.targetStation?.order,
        targetStationId: li.targetStation?.sId,
        buses: (li.stnStates ?? []).map(reshapeBus),
      }))
      // Drop sparse line entries that have neither endpoints nor a lineId —
      // upstream sometimes echoes a same-name physical station with stub
      // lines and they confuse the markdown render with "92 →  | ?–?".
      .filter((l) => l.lineId || l.startSn || l.endSn);
    return {
      sId: st.sId ?? "",
      sn: st.sn ?? "",
      lat: roundCoord(st.lat),
      lng: roundCoord(st.lng),
      ...(distance != null ? { distance } : {}),
      lines,
      metros: (st.metros ?? []).map((m) => ({
        name: m.fullName ?? "",
        lineNo: m.lineNo ?? "",
        color: m.color,
      })),
    };
  });
  // After filtering stub lines, drop stations that ended up with no useful
  // payload at all (no lines and no metros). This kills the duplicate empty
  // "## Lines through this stop / - 92 →  | ?–?" tail-blocks that used to
  // appear on multi-platform stops.
  const usable = stations.filter((s) => s.lines.length || s.metros.length);
  // Upstream sometimes echoes the same physical station twice (same sId,
  // same coords), the second copy being a strict subset of the first —
  // e.g. lines:[] with the same metros. Dedupe by sId, keeping the richer
  // record (most lines, then most metros). Stations without an sId fall
  // through unchanged so we don't accidentally collapse unrelated rows.
  const byId = new Map<string, LeanStation>();
  const result: LeanStation[] = [];
  for (const s of usable) {
    if (!s.sId) { result.push(s); continue; }
    const prev = byId.get(s.sId);
    if (!prev) { byId.set(s.sId, s); result.push(s); continue; }
    if (
      s.lines.length > prev.lines.length ||
      (s.lines.length === prev.lines.length && s.metros.length > prev.metros.length)
    ) {
      const i = result.indexOf(prev);
      result[i] = s;
      byId.set(s.sId, s);
    }
  }
  return { stations: result };
}

// ---------- fetch (shared by MCP tools and HTTP API) ----------

export async function fetchNearbyStops(
  cityId: string,
  lat: string,
  lng: string,
  limit: number,
): Promise<LeanNearby> {
  const raw = await request<RawNearbyResponse>(
    `${BASE_URL}/bus/stop!encryptedHomePage.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: "undefined",
      lat,
      lng,
      geo_lat: lat,
      geo_lng: lng,
      type: "5",
      permission: "0",
    },
  );
  return reshapeNearby(raw, limit);
}

export interface StopDetailArgs {
  cityId: string;
  physicalStId: string;
  namesakeStId?: string;
  firstLineId?: string;
  lat?: string;
  lng?: string;
}

export async function fetchStopDetail(
  args: StopDetailArgs,
): Promise<LeanStopDetail> {
  const raw = await request<RawStopDetailResponse>(
    `${BASE_URL}/bus/stop!encryptedPhyStnDetail.action`,
    {
      ...DEFAULT_PARAMS,
      cityId: args.cityId,
      localCityId: args.cityId,
      physicalStId: args.physicalStId,
      namesakeStId: args.namesakeStId ?? "",
      firstLineId: args.firstLineId ?? "",
      stationId: "",
      lat: args.lat ?? "",
      lng: args.lng ?? "",
      geo_lat: args.lat ?? "",
      geo_lng: args.lng ?? "",
      actionState: "1",
      permission: "0",
    },
  );
  return reshapeStopDetail(raw);
}

// ---------- markdown renderers ----------

export function fmtEta(b: LeanBus): string {
  if (!b.travelTime || b.travelTime <= 0) return "—";
  if (b.travelTime < 60) return `${b.travelTime}s`;
  return `${Math.round(b.travelTime / 60)}min`;
}

export function renderNearby(d: LeanNearby): string {
  if (!d.stops.length) return "_No nearby stops._";
  const out: string[] = [`# Nearby stops (${d.stops.length})`];
  if (d.note) out.push("", `> ⚠ ${d.note}`);
  for (const s of d.stops) {
    const dist = s.distance != null ? ` — ${s.distance}m` : "";
    out.push("", `## ${s.sn} (${s.sId})${dist}${s.isSubway ? " [metro]" : ""}`);
    if (s.physicalStId) out.push(`- physicalStId: ${s.physicalStId}`);
    if (s.namesakeStId) out.push(`- namesakeStId: ${s.namesakeStId}`);
    for (const li of s.lines) {
      const etas = li.buses.length
        ? li.buses.map(fmtEta).join(", ")
        : li.preArrivalTime
          ? `dep ${li.preArrivalTime}`
          : "—";
      out.push(
        `- ${li.name} → ${li.endSn} (lineId=${li.lineId}, targetOrder=${li.targetOrder ?? "?"}) ${li.status ? `[${li.status}] ` : ""}ETA: ${etas}`,
      );
    }
    for (const m of s.subwayLines) {
      const dirs = m.directions
        .map((d) => `→${d.destName} (${d.firstTime}–${d.lastTime})`)
        .join("; ");
      out.push(`- 🚇 ${m.name}: ${dirs}`);
    }
  }
  return out.join("\n");
}

export function renderStopDetail(d: LeanStopDetail): string {
  if (!d.stations.length) return "_No stop matched._";
  const out: string[] = [];
  for (const st of d.stations) {
    out.push(`# ${st.sn} (${st.sId})`, `- coords (WGS): ${st.lat}, ${st.lng}`);
    if (st.distance != null) out.push(`- distance: ${st.distance}m`);
    if (st.lines.length) {
      out.push("", "## Lines through this stop");
      for (const li of st.lines) {
        out.push(
          `- ${li.name} ${li.startSn} → ${li.endSn} | ${li.firstTime ?? "?"}–${li.lastTime ?? "?"} | ${li.price ?? ""}`,
        );
        for (const b of li.buses) {
          out.push(
            `  - bus ${b.busId} order=${b.order} ETA=${fmtEta(b)} distToStop=${b.distanceToDest ?? "?"}m`,
          );
        }
      }
    }
    if (st.metros.length) {
      out.push(
        "",
        "## Nearby metro",
        ...st.metros.map((m) => `- ${m.name}`),
      );
    }
    out.push("");
  }
  return out.join("\n");
}

// ---------- tools ----------

import { BASE_URL, DEFAULT_PARAMS, request } from "../http-client.js";
import { roundCoord, sanitizeDistance } from "../format.js";

import type { SearchResponse } from "../types.js";

interface LeanLineDirection {
  direction: number;
  lineId: string;
  startSn: string;
  endSn: string;
}

interface LeanLine {
  name: string;
  lineNo: string;
  isSubway: boolean;
  directions: LeanLineDirection[];
  // Compat fields: most callers historically read `lineId`/`startSn`/`endSn`
  // off the top level. Keep them populated from the direction=0 entry (or the
  // first one) so existing flows don't break.
  lineId: string;
  direction: number;
  startSn: string;
  endSn: string;
  hint?: string;
}

interface LeanStation {
  sId: string;
  sn: string;
  lat: number;
  lng: number;
  gpsType: "wgs" | "gcj";
  physicalStId?: string;
  namesakeStId?: string;
  distance?: number;
  isSubway: boolean;
}

interface LeanPoi {
  name: string;
  address: string;
  tag: string;
  district: string;
  lat: number;
  lng: number;
  gpsType: "gcj";
}

interface LeanSearch {
  highlightKey: string;
  lines: LeanLine[];
  stations: LeanStation[];
  pois: LeanPoi[];
}

export function reshapeSearch(raw: SearchResponse): LeanSearch {
  const r = raw.result ?? {};
  // Upstream emits one row per (lineNo, direction). For the agent that's noise:
  // "71路 (direction 0)" and "71路 (direction 1)" look like two distinct lines.
  // Fold by lineNo and expose both directions as nested entries.
  const groups = new Map<string, LeanLine>();
  const orderedKeys: string[] = [];
  for (const l of r.lines ?? []) {
    const isSubway = l.subwayV2 === 1;
    // Use lineNo when present; some entries (older data) only have a name.
    // Fall back to lineId so we don't accidentally merge unrelated rows.
    const key = l.lineNo || `${l.name ?? ""}::${l.lineId ?? ""}`;
    const dir: LeanLineDirection = {
      direction: l.direction ?? 0,
      lineId: l.lineId ?? "",
      startSn: l.startSn ?? "",
      endSn: l.endSn ?? "",
    };
    let g = groups.get(key);
    if (!g) {
      g = {
        name: l.name ?? "",
        lineNo: l.lineNo ?? "",
        isSubway,
        directions: [],
        // Stub top-level compat fields; filled after both directions arrive.
        lineId: "",
        direction: 0,
        startSn: "",
        endSn: "",
        ...(isSubway
          ? {
              hint:
                "Subway lines are not supported by bus_get_line_detail. To get station list / first / last, use bus_get_stop_detail on a station the metro passes through (its `metros` field), or use bus_plan_transit for routes.",
            }
          : {}),
      };
      groups.set(key, g);
      orderedKeys.push(key);
    }
    g.directions.push(dir);
  }
  // Hydrate top-level compat fields from the canonical direction (prefer 0).
  for (const g of groups.values()) {
    const canonical =
      g.directions.find((d) => d.direction === 0) ?? g.directions[0];
    if (canonical) {
      g.lineId = canonical.lineId;
      g.direction = canonical.direction;
      g.startSn = canonical.startSn;
      g.endSn = canonical.endSn;
    }
  }
  return {
    highlightKey: raw.highlightKey ?? "",
    lines: orderedKeys.map((k) => groups.get(k)!),
    stations: (r.stations ?? []).map((s) => {
      const distance = sanitizeDistance(s.distance);
      return {
        sId: s.sId ?? "",
        sn: s.sn ?? "",
        lat: roundCoord(s.lat),
        lng: roundCoord(s.lng),
        gpsType: (s.gpsType === "gcj" ? "gcj" : "wgs") as "wgs" | "gcj",
        physicalStId: s.physicalStId,
        namesakeStId: s.namesakeStId,
        ...(distance != null ? { distance } : {}),
        isSubway: s.subwayV2 === 1,
      };
    }),
    pois: (r.pois ?? []).map((p) => ({
      name: p.sn1 ?? "",
      address: p.sn1Address ?? "",
      tag: p.sn1Tag ?? "",
      district: p.adname ?? "",
      lat: roundCoord(p.lat),
      lng: roundCoord(p.lng),
      gpsType: "gcj" as const,
    })),
  };
}

// Fetch + reshape logic shared by the MCP tools and the HTTP API.
export async function fetchSearch(
  cityId: string,
  keyword: string,
): Promise<LeanSearch> {
  const raw = await request<SearchResponse>(
    `${BASE_URL}/bus/query!nSearch.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: cityId,
      key: keyword,
      supportPhyStn: "true",
    },
  );
  return reshapeSearch(raw);
}

export async function fetchSearchMore(
  cityId: string,
  keyword: string,
  type: "1" | "2" | "3",
): Promise<LeanSearch> {
  const raw = await request<SearchResponse>(
    `${BASE_URL}/bus/query!searchMore.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: cityId,
      key: keyword,
      type,
      supportPhyStn: "true",
    },
  );
  return reshapeSearch(raw);
}

export function renderSearch(d: LeanSearch): string {
  const out: string[] = [`# Search results (highlight: ${d.highlightKey || "-"})`];
  if (d.lines.length) {
    out.push("", "## Lines");
    for (const l of d.lines) {
      out.push(`- ${l.name}${l.isSubway ? " [metro]" : ""}`);
      for (const dir of l.directions) {
        out.push(
          `    ↳ direction=${dir.direction} lineId=${dir.lineId} — ${dir.startSn} → ${dir.endSn}`,
        );
      }
      if (l.hint) out.push(`    ⚠ ${l.hint}`);
    }
  }
  if (d.stations.length) {
    out.push("", "## Stations");
    for (const s of d.stations) {
      out.push(
        `- ${s.sn} (sId=${s.sId})${s.isSubway ? " [metro]" : ""} @ ${s.lat},${s.lng} [${s.gpsType}]`,
      );
      // physicalStId + namesakeStId are required by bus_get_stop_detail.
      // Emitting them inline keeps the agent from having to round-trip through
      // bus_get_nearby_stops just to resolve a station ID.
      if (s.physicalStId) {
        out.push(
          `    physicalStId=${s.physicalStId}${s.namesakeStId ? `, namesakeStId=${s.namesakeStId}` : ""} → bus_get_stop_detail`,
        );
      }
    }
  }
  if (d.pois.length) {
    out.push("", "## POIs (GCJ-02 coords)");
    for (const p of d.pois) {
      out.push(
        `- ${p.name} — ${p.address || p.district} @ ${p.lat},${p.lng}${p.tag ? ` [${p.tag}]` : ""}`,
      );
    }
  }
  if (out.length === 1) out.push("", "_No matches._");
  return out.join("\n");
}

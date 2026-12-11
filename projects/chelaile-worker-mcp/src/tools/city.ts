import {
  BASE_DOMAIN,
  BASE_URL,
  DEFAULT_PARAMS,
  request,
  requestPlain,
} from "../http-client.js";

import type { CityConfigResponse, CityListResponse } from "../types.js";

export interface LeanCity {
  cityId: string;
  cityName: string;
  pinyin?: string;
  supportSubway: boolean;
  hot: boolean;
}

export interface LeanCityList {
  cities: LeanCity[];
}

export type LeanCityConfig = Pick<
  CityConfigResponse,
  "maxInterval" | "arrivingStationLimitSeconds" | "busDisplayConfig"
>;

// Fetch + reshape logic shared by the MCP tools and the HTTP API.
export async function fetchCityList(hotOnly: boolean): Promise<LeanCityList> {
  const raw = await requestPlain<CityListResponse>(
    `${BASE_DOMAIN}/wwd/ncitylist`,
    { ...DEFAULT_PARAMS },
  );
  return reshapeCityList(raw, hotOnly);
}

export async function fetchCityConfig(
  cityId: string,
): Promise<LeanCityConfig> {
  const raw = await request<CityConfigResponse>(
    `${BASE_URL}/bus/cityMaxInterval.action`,
    {
      ...DEFAULT_PARAMS,
      cityId,
      localCityId: cityId,
    },
  );
  return {
    maxInterval: raw.maxInterval,
    arrivingStationLimitSeconds: raw.arrivingStationLimitSeconds,
    busDisplayConfig: raw.busDisplayConfig,
  };
}

export function reshapeCityList(
  raw: CityListResponse,
  hotOnly: boolean,
): LeanCityList {
  const list = raw.cityList ?? [];
  const filtered = hotOnly ? list.filter((c) => c.isHot === 1) : list;
  return {
    cities: filtered.map((c) => ({
      cityId: c.cityId,
      cityName: c.cityName,
      pinyin: c.pinyin,
      supportSubway: c.supportSubway === 1,
      hot: c.isHot === 1,
    })),
  };
}

export function renderCityList(data: LeanCityList): string {
  const hot = data.cities.filter((c) => c.hot);
  const lines: string[] = [`# Supported Cities (${data.cities.length})`, ""];
  if (hot.length) {
    lines.push(
      "## Hot cities",
      ...hot.map((c) => `- ${c.cityName} (${c.cityId})`),
      "",
    );
  }
  lines.push("## All cities");
  for (const c of data.cities) {
    lines.push(
      `- ${c.cityName} (${c.cityId})${c.pinyin ? ` [${c.pinyin}]` : ""}`,
    );
  }
  return lines.join("\n");
}

export function renderCityConfig(cityId: string, c: CityConfigResponse): string {
  return [
    `# City config (${cityId})`,
    `- Refresh interval cap: ${c.maxInterval ?? "?"} s`,
    `- "Arriving" threshold: ${c.arrivingStationLimitSeconds ?? "?"} s`,
    `- Line-detail bus display fields: ${c.busDisplayConfig?.lineDetail ?? "?"}`,
    `- Other-page bus display fields: ${c.busDisplayConfig?.other ?? "?"}`,
  ].join("\n");
}

export type VideoPlatform = "bilibili" | "youtube" | "douyin" | "tiktok";
export type TranscriptAction = "subtitles" | "transcript";

export interface TranscriptPlan {
  platform: VideoPlatform;
  action: TranscriptAction;
  params: { url: string; language?: string };
  priceUsdPerCall: number;
  estimatedUsdPer1000Calls: number;
  verification: "catalogued_not_live_tested";
}

const ROUTES: Array<{
  platform: VideoPlatform;
  action: TranscriptAction;
  domains: string[];
  priceUsdPerCall: number;
}> = [
  { platform: "bilibili", action: "subtitles", domains: ["bilibili.com", "b23.tv"], priceUsdPerCall: 0.000792 },
  { platform: "youtube", action: "transcript", domains: ["youtube.com", "youtu.be"], priceUsdPerCall: 0.000556 },
  { platform: "douyin", action: "transcript", domains: ["douyin.com", "iesdouyin.com"], priceUsdPerCall: 0.000556 },
  { platform: "tiktok", action: "transcript", domains: ["tiktok.com"], priceUsdPerCall: 0.000556 },
];

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Build a costed plan only. This function does not call EveryInfra,
 * send a network request, read cookies, or consume account balance.
 */
export function planTranscript(urlInput: string, language?: string): TranscriptPlan {
  const url = new URL(urlInput);

  if (url.protocol !== "https:") {
    throw new Error("Only HTTPS video URLs are accepted.");
  }
  if (url.username || url.password) {
    throw new Error("URLs containing embedded credentials are not accepted.");
  }

  const host = url.hostname.toLowerCase();
  const route = ROUTES.find((candidate) =>
    candidate.domains.some((domain) => hostMatches(host, domain)),
  );

  if (!route) {
    throw new Error("Unsupported video host. No automatic route was selected.");
  }
  if (language && route.platform !== "youtube") {
    throw new Error("The catalog only documents a language parameter for YouTube.");
  }

  const params: TranscriptPlan["params"] = { url: url.toString() };
  if (language) params.language = language;

  return {
    platform: route.platform,
    action: route.action,
    params,
    priceUsdPerCall: route.priceUsdPerCall,
    estimatedUsdPer1000Calls: route.priceUsdPerCall * 1000,
    verification: "catalogued_not_live_tested",
  };
}

export function planTranscriptBatch(urls: string[], language?: string[]) {
  const plans = urls.map((url, index) => planTranscript(url, language?.[index]));
  return {
    plans,
    callCount: plans.length,
    estimatedCostUsd: plans.reduce((total, plan) => total + plan.priceUsdPerCall, 0),
  };
}

export function assertWithinBudget(estimatedCostUsd: number, maxCostUsd: number): void {
  if (!Number.isFinite(maxCostUsd) || maxCostUsd < 0) {
    throw new Error("A valid non-negative budget is required.");
  }
  if (estimatedCostUsd > maxCostUsd) {
    throw new Error(
      `Estimated cost $${estimatedCostUsd.toFixed(6)} exceeds budget $${maxCostUsd.toFixed(6)}.`,
    );
  }
}

import { NextRequest, NextResponse } from "next/server";
import { buildAppSearchUrl, TV_APPS, type AppSlug } from "@/lib/commands";

export interface MediaSearchResultItem {
  videoId: string;
  title: string;
  channel?: string;
  duration?: string;
}

function extractTextFromRuns(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const obj = node as { simpleText?: unknown; runs?: Array<{ text?: unknown }> };
  if (typeof obj.simpleText === "string") return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (typeof r?.text === "string" ? r.text : ""))
      .join("")
      .trim();
  }
  return "";
}

function parseYouTubeInitialData(html: string): MediaSearchResultItem[] {
  const results: MediaSearchResultItem[] = [];
  const seen = new Set<string>();

  const markers = ["var ytInitialData = ", 'window["ytInitialData"] = '];
  let jsonStr: string | null = null;
  for (const marker of markers) {
    const start = html.indexOf(marker);
    if (start === -1) continue;
    const from = start + marker.length;
    const end = html.indexOf(";</script>", from);
    if (end !== -1) {
      jsonStr = html.slice(from, end).trim();
      break;
    }
  }

  if (jsonStr) {
    try {
      const data = JSON.parse(jsonStr) as {
        contents?: {
          twoColumnSearchResultsRenderer?: {
            primaryContents?: {
              sectionListRenderer?: {
                contents?: Array<{
                  itemSectionRenderer?: {
                    contents?: Array<{
                      videoRenderer?: {
                        videoId?: unknown;
                        title?: unknown;
                        ownerText?: unknown;
                        longBylineText?: unknown;
                        lengthText?: unknown;
                      };
                    }>;
                  };
                }>;
              };
            };
          };
        };
      };

      const sections =
        data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer
          ?.contents ?? [];

      for (const section of sections) {
        const items = section.itemSectionRenderer?.contents ?? [];
        for (const item of items) {
          const vr = item.videoRenderer;
          const videoId = typeof vr?.videoId === "string" ? vr.videoId : "";
          if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId) || seen.has(videoId)) continue;
          seen.add(videoId);
          const title = extractTextFromRuns(vr?.title) || `YouTube video (${videoId})`;
          const channel =
            extractTextFromRuns(vr?.ownerText) || extractTextFromRuns(vr?.longBylineText) || undefined;
          const duration = extractTextFromRuns(vr?.lengthText) || undefined;
          results.push({ videoId, title, channel, duration });
          if (results.length >= 5) return results;
        }
      }
    } catch {
      // Fall through to regex extractor below
    }
  }

  // Fallback regex extraction if ytInitialData shape shifts
  const regex =
    /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})".*?"title":\{"runs":\[\{"text":"((?:\\.|[^"\\])*)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const videoId = match[1];
    if (seen.has(videoId)) continue;
    seen.add(videoId);
    let title = match[2];
    try {
      title = JSON.parse(`"${match[2]}"`) as string;
    } catch {
      // Keep raw match
    }
    results.push({ videoId, title });
    if (results.length >= 5) break;
  }

  return results;
}

async function searchYouTubeApi(query: string, apiKey: string): Promise<MediaSearchResultItem[]> {
  const url =
    "https://www.googleapis.com/youtube/v3/search" +
    `?part=snippet&type=video&maxResults=5&regionCode=IN&q=${encodeURIComponent(query)}` +
    `&key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      items?: Array<{
        id?: { videoId?: unknown };
        snippet?: { title?: unknown; channelTitle?: unknown };
      }>;
    };
    const items = data.items ?? [];
    return items
      .filter((item) => typeof item.id?.videoId === "string" && /^[a-zA-Z0-9_-]{11}$/.test(item.id.videoId))
      .map((item) => ({
        videoId: item.id!.videoId as string,
        title: typeof item.snippet?.title === "string" ? item.snippet.title : "YouTube video",
        channel: typeof item.snippet?.channelTitle === "string" ? item.snippet.channelTitle : undefined,
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function searchYouTubeScrape(query: string): Promise<MediaSearchResultItem[]> {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=en&gl=IN`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept-Language": "en-IN,en;q=0.9,te;q=0.8",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) return [];
    const html = await res.text();
    return parseYouTubeInitialData(html);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawApp = (searchParams.get("app") || "youtube").toLowerCase().trim();
  const query = (searchParams.get("q") || "").trim().slice(0, 160);

  if (!query) {
    return NextResponse.json(
      { ok: false, error: "Missing search query parameter q." },
      { status: 400 }
    );
  }

  const app: AppSlug = rawApp in TV_APPS ? (rawApp as AppSlug) : "youtube";
  const def = TV_APPS[app];
  const searchUrl = buildAppSearchUrl(app, query);

  if (app !== "youtube") {
    return NextResponse.json({
      ok: true,
      app,
      appLabel: def.label,
      query,
      playableInApp: false,
      videoId: null,
      title: null,
      results: [],
      searchUrl,
      note: `${def.label} on Samsung Tizen blocks external apps from running in-app search or autoplay directly. SmartVoice opens ${def.label} on TV and gives a 1-tap TV Browser search fallback.`,
    });
  }

  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  let results: MediaSearchResultItem[] = [];
  if (apiKey) {
    results = await searchYouTubeApi(query, apiKey);
  }
  if (results.length === 0) {
    results = await searchYouTubeScrape(query);
  }

  const top = results[0] ?? null;
  if (!top) {
    return NextResponse.json({
      ok: true,
      app: "youtube",
      appLabel: def.label,
      query,
      playableInApp: false,
      videoId: null,
      title: null,
      results: [],
      searchUrl,
      note: "Could not resolve a direct YouTube video ID right now — use TV Browser search fallback.",
    });
  }

  return NextResponse.json({
    ok: true,
    app: "youtube",
    appLabel: def.label,
    query,
    playableInApp: true,
    videoId: top.videoId,
    title: top.title,
    channel: top.channel ?? null,
    duration: top.duration ?? null,
    results,
    searchUrl,
  });
}

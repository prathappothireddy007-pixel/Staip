import {
  ALLOWED_TIZEN_KEYS,
  type AppSlug,
  type ParseResult,
  TV_APPS,
  type TizenKey,
  type TvCommandAction,
} from "./commands.ts";

interface GeminiActionCandidate {
  type?: string;
  key?: string;
  repeat?: number;
  app?: string;
  query?: string;
  channel?: string;
  label?: string;
}

function sanitizeActions(candidates: unknown): TvCommandAction[] {
  if (!Array.isArray(candidates)) return [];
  const safe: TvCommandAction[] = [];

  for (const item of candidates.slice(0, 5)) {
    const c = item as GeminiActionCandidate;
    if (!c || typeof c !== "object") continue;

    if (c.type === "key" && typeof c.key === "string" && ALLOWED_TIZEN_KEYS.has(c.key as TizenKey)) {
      const repeat =
        typeof c.repeat === "number" && Number.isFinite(c.repeat)
          ? Math.max(1, Math.min(10, Math.round(c.repeat)))
          : 1;
      safe.push({
        type: "key",
        key: c.key as TizenKey,
        repeat,
        label: typeof c.label === "string" && c.label.trim() ? c.label.trim() : c.key,
      });
    } else if (
      c.type === "play_in_app" &&
      typeof c.app === "string" &&
      c.app in TV_APPS &&
      typeof c.query === "string" &&
      c.query.trim().length > 0
    ) {
      const def = TV_APPS[c.app as AppSlug];
      const query = c.query.trim().slice(0, 120);
      safe.push({
        type: "play_in_app",
        app: def.slug,
        appId: def.defaultAppId,
        query,
        label: `Play "${query}" in ${def.label}`,
      });
    } else if (c.type === "launch_app" && typeof c.app === "string" && c.app in TV_APPS) {
      const def = TV_APPS[c.app as AppSlug];
      safe.push({
        type: "launch_app",
        app: def.slug,
        appId: def.defaultAppId,
        label: `Open ${def.label}`,
      });
    } else if (c.type === "channel_number" && typeof c.channel === "string" && /^\d{1,4}$/.test(c.channel)) {
      safe.push({
        type: "channel_number",
        channel: c.channel,
        label: `Channel ${c.channel}`,
      });
    } else if (c.type === "power_off") {
      safe.push({ type: "power_off", label: "Power Off" });
    } else if (c.type === "wake") {
      safe.push({ type: "wake", label: "Wake / Power On" });
    }
  }

  return safe;
}

/**
 * Optional Tier 2 fallback using Gemini REST API (only called when GEMINI_API_KEY is set).
 * Zero extra npm packages required, works cleanly in Vercel Serverless Functions.
 */
export async function parseWithGeminiFallback(
  rawText: string,
  languageHint: "en-IN" | "te-IN" | "auto"
): Promise<ParseResult | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const systemPrompt = [
    "You convert natural English, Telugu (Unicode), and Tenglish (Romanized Telugu) voice commands",
    "for a Samsung Tizen TV (UA43T5450AKXXL) into JSON actions.",
    "Return ONLY valid JSON: {\"explanation\": \"short summary\", \"actions\": [...]}",
    "Allowed action objects:",
    `- {\"type\":\"key\",\"key\":\"<KEY>\",\"repeat\":1..10,\"label\":\"short label\"} where KEY is one of: ${Array.from(
      ALLOWED_TIZEN_KEYS
    ).join(", ")}`,
    `- {\"type\":\"play_in_app\",\"app\":\"<slug>\",\"query\":\"<search title or song>\",\"label\":\"Play query in App\"} where slug is one of: ${Object.keys(
      TV_APPS
    ).join(", ")}`,
    `- {\"type\":\"launch_app\",\"app\":\"<slug>\",\"label\":\"Open App\"} where slug is one of: ${Object.keys(
      TV_APPS
    ).join(", ")}`,
    "- {\"type\":\"channel_number\",\"channel\":\"105\",\"label\":\"Channel 105\"}",
    "- {\"type\":\"power_off\",\"label\":\"Power Off\"}",
    "- {\"type\":\"wake\",\"label\":\"Wake / Power On\"}",
    "If the user says to play/search/watch a specific video, song, movie, or show inside an app, use play_in_app instead of launch_app.",
    "If the request is unrelated to TV control, return {\"explanation\":\"Not a TV command\",\"actions\":[]}.",
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: `${systemPrompt}\n\nUser command (${languageHint}): "${rawText}"` }],
          },
        ],
        generationConfig: {
          temperature: 0,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!response.ok) return null;
    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof text !== "string") return null;

    const parsed = JSON.parse(text) as { explanation?: string; actions?: unknown };
    const actions = sanitizeActions(parsed.actions);
    if (actions.length === 0) return null;

    return {
      ok: true,
      rawText,
      normalizedText: rawText.trim(),
      source: "gemini",
      confidence: 0.85,
      languageHint,
      explanation:
        typeof parsed.explanation === "string" && parsed.explanation.trim()
          ? parsed.explanation.trim()
          : actions.map((a) => a.label).join(" → "),
      actions,
      fallbackUsed: true,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

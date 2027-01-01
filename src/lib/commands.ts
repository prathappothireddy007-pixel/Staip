export type TizenKey =
  | "KEY_POWER"
  | "KEY_POWEROFF"
  | "KEY_VOLUP"
  | "KEY_VOLDOWN"
  | "KEY_MUTE"
  | "KEY_CHUP"
  | "KEY_CHDOWN"
  | "KEY_HOME"
  | "KEY_RETURN"
  | "KEY_EXIT"
  | "KEY_MENU"
  | "KEY_SOURCE"
  | "KEY_UP"
  | "KEY_DOWN"
  | "KEY_LEFT"
  | "KEY_RIGHT"
  | "KEY_ENTER"
  | "KEY_PLAY"
  | "KEY_PAUSE"
  | "KEY_STOP"
  | "KEY_FF"
  | "KEY_REWIND"
  | "KEY_INFO"
  | "KEY_GUIDE"
  | "KEY_0"
  | "KEY_1"
  | "KEY_2"
  | "KEY_3"
  | "KEY_4"
  | "KEY_5"
  | "KEY_6"
  | "KEY_7"
  | "KEY_8"
  | "KEY_9";

export const ALLOWED_TIZEN_KEYS: ReadonlySet<TizenKey> = new Set<TizenKey>([
  "KEY_POWER",
  "KEY_POWEROFF",
  "KEY_VOLUP",
  "KEY_VOLDOWN",
  "KEY_MUTE",
  "KEY_CHUP",
  "KEY_CHDOWN",
  "KEY_HOME",
  "KEY_RETURN",
  "KEY_EXIT",
  "KEY_MENU",
  "KEY_SOURCE",
  "KEY_UP",
  "KEY_DOWN",
  "KEY_LEFT",
  "KEY_RIGHT",
  "KEY_ENTER",
  "KEY_PLAY",
  "KEY_PAUSE",
  "KEY_STOP",
  "KEY_FF",
  "KEY_REWIND",
  "KEY_INFO",
  "KEY_GUIDE",
  "KEY_0",
  "KEY_1",
  "KEY_2",
  "KEY_3",
  "KEY_4",
  "KEY_5",
  "KEY_6",
  "KEY_7",
  "KEY_8",
  "KEY_9",
]);

export type AppSlug =
  | "youtube"
  | "netflix"
  | "prime"
  | "hotstar"
  | "sonyliv"
  | "zee5"
  | "sunnxt"
  | "aha"
  | "browser"
  | "tvplus";

export interface TvAppDefinition {
  slug: AppSlug;
  label: string;
  teluguLabel: string;
  /** Default Samsung Tizen app ID; override at runtime via ed.installedApp.get */
  defaultAppId: string;
  /** Alternative known Tizen app IDs (e.g. pre-2020 vs 2020+ firmware) */
  fallbackAppIds?: string[];
  /** Case-insensitive substrings used to match ed.installedApp.get responses */
  installedNameHints?: string[];
  /** Search URL template with {q} placeholder for TV Browser fallback */
  searchUrlTemplate?: string;
  /** Whether SmartVoice can resolve and trigger direct in-app playback */
  supportsDirectPlay?: boolean;
  accent: string;
}

export const TV_APPS: Record<AppSlug, TvAppDefinition> = {
  youtube: {
    slug: "youtube",
    label: "YouTube",
    teluguLabel: "యూట్యూబ్",
    defaultAppId: "111299001912",
    installedNameHints: ["youtube"],
    searchUrlTemplate: "https://www.youtube.com/results?search_query={q}",
    supportsDirectPlay: true,
    accent: "#e5483e",
  },
  netflix: {
    slug: "netflix",
    label: "Netflix",
    teluguLabel: "నెట్‌ఫ్లిక్స్",
    defaultAppId: "3201907018807",
    fallbackAppIds: ["11101200001"],
    installedNameHints: ["netflix"],
    searchUrlTemplate: "https://www.netflix.com/search?q={q}",
    accent: "#d9382e",
  },
  prime: {
    slug: "prime",
    label: "Prime Video",
    teluguLabel: "ప్రైమ్ వీడియో",
    defaultAppId: "3201910019365",
    fallbackAppIds: ["3201512006785"],
    installedNameHints: ["prime video", "amazon prime", "prime"],
    searchUrlTemplate: "https://www.primevideo.com/search?phrase={q}",
    accent: "#2d8fd5",
  },
  hotstar: {
    slug: "hotstar",
    label: "JioHotstar",
    teluguLabel: "హాట్‌స్టార్",
    defaultAppId: "3201909019271",
    installedNameHints: ["jiohotstar", "hotstar", "disney"],
    searchUrlTemplate: "https://www.hotstar.com/in/explore?search_query={q}",
    accent: "#2b6cb0",
  },
  sonyliv: {
    slug: "sonyliv",
    label: "Sony LIV",
    teluguLabel: "సోనీ లివ్",
    defaultAppId: "",
    installedNameHints: ["sonyliv", "sony liv", "sony"],
    searchUrlTemplate: "https://www.sonyliv.com/search?q={q}",
    accent: "#d97706",
  },
  zee5: {
    slug: "zee5",
    label: "ZEE5",
    teluguLabel: "జీ5",
    defaultAppId: "3201806016390",
    installedNameHints: ["zee5", "zee 5"],
    searchUrlTemplate: "https://www.zee5.com/search?q={q}",
    accent: "#c27803",
  },
  sunnxt: {
    slug: "sunnxt",
    label: "Sun NXT",
    teluguLabel: "సన్ ఎన్ఎక్స్టీ",
    defaultAppId: "",
    installedNameHints: ["sunnxt", "sun nxt", "sun next"],
    searchUrlTemplate: "https://www.sunnxt.com/search?q={q}",
    accent: "#dd6b20",
  },
  aha: {
    slug: "aha",
    label: "aha",
    teluguLabel: "ఆహా",
    defaultAppId: "3202006021162",
    installedNameHints: ["aha"],
    searchUrlTemplate: "https://www.aha.video/search?q={q}",
    accent: "#ea580c",
  },
  browser: {
    slug: "browser",
    label: "Internet",
    teluguLabel: "బ్రౌజర్",
    defaultAppId: "org.tizen.browser",
    installedNameHints: ["internet", "browser"],
    searchUrlTemplate: "https://www.google.com/search?q={q}",
    accent: "#4b89dc",
  },
  tvplus: {
    slug: "tvplus",
    label: "Samsung TV Plus",
    teluguLabel: "టీవీ ప్లస్",
    defaultAppId: "3201901017640",
    installedNameHints: ["tv plus", "samsung tv plus"],
    accent: "#718096",
  },
};

export function getAppCandidateIds(app: AppSlug): string[] {
  const def = TV_APPS[app];
  const ids = [def.defaultAppId, ...(def.fallbackAppIds ?? [])]
    .map((id) => id.trim())
    .filter(Boolean);
  return Array.from(new Set(ids));
}

export function buildAppSearchUrl(app: AppSlug, query: string): string {
  const def = TV_APPS[app];
  const cleaned = query.trim();
  if (def.searchUrlTemplate) {
    return def.searchUrlTemplate.replace("{q}", encodeURIComponent(cleaned));
  }
  return `https://www.google.com/search?q=${encodeURIComponent(`${def.label} ${cleaned}`)}`;
}

export type TvCommandAction =
  | { type: "key"; key: TizenKey; repeat?: number; label: string }
  | { type: "launch_app"; app: AppSlug; appId: string; label: string }
  | { type: "play_in_app"; app: AppSlug; appId: string; query: string; label: string }
  | { type: "channel_number"; channel: string; label: string }
  | { type: "wake"; label: string }
  | { type: "power_off"; label: string };

export interface ParseResult {
  ok: boolean;
  rawText: string;
  normalizedText: string;
  source: "rules" | "gemini" | "none";
  confidence: number;
  languageHint: "en-IN" | "te-IN" | "auto";
  explanation: string;
  actions: TvCommandAction[];
  fallbackUsed?: boolean;
}

export const QUICK_PHRASE_SUGGESTIONS: Array<{
  label: string;
  phrase: string;
  lang: "en-IN" | "te-IN";
}> = [
  { label: "YT Play", phrase: "play attention in youtube", lang: "en-IN" },
  { label: "Hotstar", phrase: "play salaar in hotstar", lang: "en-IN" },
  { label: "Vol +3", phrase: "sound penchu 3", lang: "en-IN" },
  { label: "Vol -", phrase: "వాల్యూమ్ తగ్గించు", lang: "te-IN" },
  { label: "Mute", phrase: "mute cheyyi", lang: "en-IN" },
  { label: "YouTube", phrase: "యూట్యూబ్ ఓపెన్ చేయి", lang: "te-IN" },
  { label: "Netflix", phrase: "Netflix pettu", lang: "en-IN" },
  { label: "Ch 105", phrase: "channel 105", lang: "en-IN" },
  { label: "Pause", phrase: "ఆపు", lang: "te-IN" },
  { label: "Home", phrase: "home vellu", lang: "en-IN" },
];

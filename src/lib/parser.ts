import {
  type AppSlug,
  type ParseResult,
  TV_APPS,
  type TizenKey,
  type TvCommandAction,
} from "./commands.ts";

const MAX_REPEAT = 10;

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  // Telugu transliterated (Tenglish)
  okati: 1,
  oka: 1,
  rendu: 2,
  moodu: 3,
  nalugu: 4,
  aidu: 5,
  aaru: 6,
  edu: 7,
  enimidi: 8,
  tommidi: 9,
  padi: 10,
  konchem: 2,
  koncham: 2,
  koddiga: 2,
  ekkuva: 5,
  chala: 5,
  chaala: 5,
  // Telugu Unicode
  "ఒకటి": 1,
  "ఒక": 1,
  "రెండు": 2,
  "మూడు": 3,
  "నాలుగు": 4,
  "ఐదు": 5,
  "ఆరు": 6,
  "ఏడు": 7,
  "ఎనిమిది": 8,
  "తొమ్మిది": 9,
  "పది": 10,
  "కొంచెం": 2,
  "కొద్దిగా": 2,
  "ఎక్కువ": 5,
  "చాలా": 5,
};

interface AppAlias {
  slug: AppSlug;
  patterns: RegExp[];
}

const APP_ALIASES: AppAlias[] = [
  {
    slug: "youtube",
    patterns: [/\byou\s*tube\b/i, /\byt\b/i, /యూ\s*ట్యూబ్/u, /యు\s*ట్యూబ్/u],
  },
  {
    slug: "netflix",
    patterns: [/\bnet\s*flix\b/i, /నెట్‌?\s*ఫ్లిక్స్/u],
  },
  {
    slug: "prime",
    patterns: [
      /\bprime\s*video\b/i,
      /\bamazon\s*prime\b/i,
      /\bprime\b/i,
      /ప్రైమ్(\s*వీడియో)?/u,
      /అమెజాన్\s*ప్రైమ్/u,
    ],
  },
  {
    slug: "hotstar",
    patterns: [
      /\bjio\s*hot\s*star\b/i,
      /\bdisney\s*\+?\s*hot\s*star\b/i,
      /\bhot\s*star\b/i,
      /హాట్‌?\s*స్టార్/u,
    ],
  },
  {
    slug: "sonyliv",
    patterns: [/\bsony\s*liv\b/i, /సోనీ\s*లివ్/u],
  },
  {
    slug: "zee5",
    patterns: [/\bzee\s*5\b/i, /\bzee\s*five\b/i, /జీ\s*5/u, /జీ\s*ఫైవ్/u],
  },
  {
    slug: "sunnxt",
    patterns: [/\bsun\s*n\s*x\s*t\b/i, /\bsun\s*next\b/i, /సన్\s*(ఎన్ఎక్స్టీ|నెక్స్ట్)/u],
  },
  {
    slug: "aha",
    patterns: [/\baha\b/i, /ఆహా/u],
  },
  {
    slug: "browser",
    patterns: [/\bbrowser\b/i, /\binternet\b/i, /బ్రౌజర్/u, /ఇంటర్నెట్/u],
  },
  {
    slug: "tvplus",
    patterns: [/\btv\s*plus\b/i, /టీవీ\s*ప్లస్/u],
  },
];

function clampRepeat(value: number): number {
  if (!Number.isFinite(value) || value < 1) return 1;
  return Math.min(MAX_REPEAT, Math.round(value));
}

function extractRepeatCount(segment: string, fallback = 1): number {
  const digitMatch = segment.match(/(?<!channel\s)(?<!ch\s)(?<!ఛానల్\s)\b([1-9]|10)\b/i);
  if (digitMatch) {
    return clampRepeat(Number(digitMatch[1]));
  }

  const tokens = segment.toLowerCase().split(/\s+/);
  for (const token of tokens) {
    const clean = token.replace(/[.,!?]/g, "");
    if (clean in WORD_NUMBERS) {
      return clampRepeat(WORD_NUMBERS[clean]);
    }
  }

  return fallback;
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function findAppAlias(text: string): { slug: AppSlug; index: number; end: number } | null {
  for (const alias of APP_ALIASES) {
    for (const pattern of alias.patterns) {
      const m = pattern.exec(text);
      if (m && typeof m.index === "number") {
        return { slug: alias.slug, index: m.index, end: m.index + m[0].length };
      }
    }
  }
  return null;
}

function cleanMediaQuery(raw: string): string {
  let q = raw
    .replace(/^[\s,.:;!?'"“”‘’\-–—]+/, "")
    .replace(/[\s,.:;!?'"“”‘’\-–—]+$/, "")
    // Leading Telugu locative / English prepositions & verbs
    .replace(/^(?:‌లోను|‌లో|లోను|లో|lo|in|on|from|into|inside|via|using|with|app|and|then|to|for)\b\s*/iu, "")
    .replace(/^(?:please|pls|kindly|hey|can you|could you)\s+/iu, "")
    .replace(
      /^(?:play|search\s+for|search|watch|find|show\s+me|show|put|stream|open|launch|start|run|listen\s+to|listen)\s+/iu,
      ""
    )
    .replace(/^(?:the\s+)?(?:video|song|movie|show|trailer|episode|clip)\s+(?:of|called|named)\s+/iu, "")
    .replace(/^(?:ప్లే\s*(?:చేయి|చేయండి|చెయ్యి)?|సెర్చ్\s*(?:చేయి|చేయండి|చెయ్యి)?|చూపించు|పెట్టు|పెట్టండి|వెతుకు)\s+/u, "")
    // Trailing Telugu / Tenglish / English action verbs & prepositions
    .replace(
      /\s+(?:in|on|from|into|inside|via|using|at|by|through|please|pls|right now|now|for me)$/iu,
      ""
    )
    .replace(
      /\s+(?:play\s*(?:cheyyi|chey|chei|cheyi|cheyandi|chesi)?|search\s*(?:cheyyi|chey|chei|cheyi|cheyandi|chesi)?|watch\s*(?:cheyyi|chey|cheyandi)?|open\s*(?:cheyyi|chey|chei|cheyi|cheyandi)?|pettu|pettandi|veyi|veiyyi|veyyandi|chupinchu|chupinchandi|chudu|chudandi|kottu|vetuku)$/iu,
      ""
    )
    .replace(
      /\s*(?:ప్లే\s*(?:చేయి|చేయండి|చెయ్యి)|సెర్చ్\s*(?:చేయి|చేయండి|చెయ్యి)|ఓపెన్\s*(?:చేయి|చేయండి|చెయ్యి)|చూపించు|చూపించండి|పెట్టు|పెట్టండి|వేయి|వెతుకు|చూడు)$/u,
      ""
    )
    .replace(/^[\s,.:;!?'"“”‘’\-–—]+/, "")
    .replace(/[\s,.:;!?'"“”‘’\-–—]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  // Strip a second trailing verb/preposition layer (e.g. "attention song play in")
  q = q
    .replace(/\s+(?:in|on|from|via|using|at|for|please|pls)$/iu, "")
    .replace(/^(?:please|pls|play|search\s+for|search|watch|find|show)\s+/iu, "")
    .trim();

  return q;
}

const ONLY_APP_FILLER_RE =
  /^(?:open|launch|start|run|close|exit|app|tv|me|please|pls|cheyyi|chey|chei|cheyi|cheyandi|pettu|pettandi|veyi|lo|in|on|ఓపెన్|తెరువు|చేయి|చేయండి|చెయ్యి|పెట్టు|పెట్టండి|ప్లీజ్|లో|యాప్|టీవీ|\s)+$/iu;

const MEDIA_INTENT_RE =
  /(?:\b(?:play|search|watch|find|show|stream|put|listen|pettu|pettandi|veyi|veiyyi|chupinchu|chupinchandi|vetuku|kottu)\b|ప్లే|సెర్చ్|పెట్టు|పెట్టండి|చూపించు|చూపించండి|వేయి|వెతుకు|చూడు)/iu;

const TELUGU_LO_SUFFIX_RE = /^(?:‌లోను|‌లో|లోను|లో|lo\b)/iu;

function parsePlayInApp(text: string): TvCommandAction | null {
  const cleanedText = text.trim();
  if (!cleanedText) return null;

  // Do not hijack plain app launch or power/volume/mute commands
  const alias = findAppAlias(cleanedText);
  if (!alias) return null;

  const before = cleanedText.slice(0, alias.index).trim();
  const after = cleanedText.slice(alias.end).trim();

  // Pattern A: "play attention in youtube", "search salaar on hotstar", "open ... play attention in youtube"
  const trailingAppPreposition = /(?:^|\s)(?:in|on|from|via|into|inside|through|lo|లో|‌లో)$/iu.test(
    before
  );

  let rawQuery = "";
  let matched = false;

  if (trailingAppPreposition && !after && MEDIA_INTENT_RE.test(before)) {
    rawQuery = before;
    matched = true;
  } else if (
    // Pattern B: "open youtube and play attention", "in hotstar play salaar", "youtube lo attention pettu", "యూట్యూబ్‌లో అటెన్షన్ ప్లే చేయి"
    (TELUGU_LO_SUFFIX_RE.test(after) ||
      /^(?:and\s+|then\s+|chesi\s+|మరియు\s+|తర్వాత\s+|చేసి\s+)/iu.test(after) ||
      /^(?:play|search|watch|find|show|stream|put|listen|ప్లే|సెర్చ్|వెతుకు)\b/iu.test(after) ||
      /(?:in|on|from|inside)$/iu.test(before)) &&
    after.length > 0 &&
    (MEDIA_INTENT_RE.test(cleanedText) || TELUGU_LO_SUFFIX_RE.test(after))
  ) {
    // Prefer the query part after the app name, stripping leading connector / Telugu locative
    const strippedAfter = after
      .replace(/^(?:‌లోను|‌లో|లోను|లో)\s*/u, "")
      .replace(/^(?:lo|and|then|chesi|మరియు|తర్వాత|చేసి)\s+/iu, "")
      .trim();
    if (strippedAfter && !ONLY_APP_FILLER_RE.test(strippedAfter)) {
      rawQuery = strippedAfter;
      matched = true;
    }
  } else if (before && after && MEDIA_INTENT_RE.test(before)) {
    // Pattern C: "play attention in youtube please" / "search rrr on youtube now"
    const cleanAfter = after.replace(/[\s,.:;!?]+/g, " ").trim().toLowerCase();
    if (
      /^(?:please|pls|now|right now|cheyyi|chey|chei|cheyi|cheyandi|pettu|pettandi|veyi|veiyyi|chupinchu|ప్లే చేయి|పెట్టు|సెర్చ్ చేయి|ప్లీజ్)$/.test(
        cleanAfter
      )
    ) {
      rawQuery = before;
      matched = true;
    }
  }

  if (!matched) return null;

  const query = cleanMediaQuery(rawQuery);
  if (!query || query.length < 2 || ONLY_APP_FILLER_RE.test(query)) {
    return null;
  }

  // Avoid matching pure volume/channel phrases that happened to contain an app word
  if (/(?:\bvolume\b|\bsound\b|\bchannel\b|\bpower\s+off\b|\bmute\b)/i.test(query)) {
    return null;
  }

  const def = TV_APPS[alias.slug];
  return {
    type: "play_in_app",
    app: def.slug,
    appId: def.defaultAppId,
    query: query.slice(0, 120),
    label: `Play "${query.slice(0, 60)}" in ${def.label}`,
  };
}

function parseSingleSegment(segment: string): TvCommandAction | null {
  const text = segment.trim();
  if (!text) return null;

  // 1. Power OFF (explicit before generic power/off checks)
  if (
    hasAny(text, [
      /\b(turn|switch)\s+off\b/i,
      /\bpower\s+off\b/i,
      /\btv\s+off\b/i,
      /\boff\s+(tv|cheyyi|chey|chei|cheyi)\b/i,
      /\baapu\s+tv\b/i,
      /\bsleep\s+tv\b/i,
      /(టీవీ|టివి)?\s*(ఆఫ్|ఆఫ్‌)\s*(చేయి|చేయండి|చెయ్యి)?/u,
      /పవర్\s*ఆఫ్/u,
    ])
  ) {
    return { type: "power_off", label: "Power Off" };
  }

  // 2. Power ON / Wake TV
  if (
    hasAny(text, [
      /\b(turn|switch)\s+on\b/i,
      /\bpower\s+on\b/i,
      /\bwake(\s+up)?\b/i,
      /\btv\s+on\b/i,
      /\bon\s+(tv|cheyyi|chey|chei|cheyi)\b/i,
      /(టీవీ|టివి)?\s*ఆన్\s*(చేయి|చేయండి|చెయ్యి)?/u,
      /పవర్\s*ఆన్/u,
    ])
  ) {
    return { type: "wake", label: "Wake / Power On" };
  }

  // 3. Mute / Unmute
  if (
    hasAny(text, [
      /\bunmute\b/i,
      /\bmute\b/i,
      /\bsilent\b/i,
      /\bsound\s+(bandh|band|off|stop)\b/i,
      /\bno\s+sound\b/i,
      /మ్యూట్/u,
      /సౌండ్\s*(ఆఫ్|ఆపు|బంద్)/u,
      /నిశ్శబ్దం/u,
    ])
  ) {
    return { type: "key", key: "KEY_MUTE", repeat: 1, label: "Mute / Unmute" };
  }

  // 4. Direct channel number (e.g. "channel 105", "ch 42", "ఛానల్ 12")
  const channelNumMatch =
    text.match(/\b(?:channel|ch|chan|ఛానల్|ఛానెల్)\s*(?:number|no|నంబర్)?\s*(\d{1,4})\b/i) ??
    text.match(/\b(\d{1,4})\s*(?:channel|ch|ఛానల్|ఛానెల్)\b/i);
  if (channelNumMatch?.[1]) {
    const ch = channelNumMatch[1];
    return {
      type: "channel_number",
      channel: ch,
      label: `Channel ${ch}`,
    };
  }

  // 5. Channel up / next channel
  if (
    hasAny(text, [
      /\b(channel|ch)\s+(up|next|plus|penchu|marchu)\b/i,
      /\bnext\s+channel\b/i,
      /\bchannel\s+ekkuva\b/i,
      /(ఛానల్|ఛానెల్)\s*(మార్చు|పెంచు|నెక్స్ట్|తర్వాత|పైకి)/u,
      /తర్వాతి\s*(ఛానల్|ఛానెల్)/u,
    ])
  ) {
    const repeat = extractRepeatCount(text, 1);
    return {
      type: "key",
      key: "KEY_CHUP",
      repeat,
      label: repeat > 1 ? `Channel Up ×${repeat}` : "Channel Up",
    };
  }

  // 6. Channel down / previous channel
  if (
    hasAny(text, [
      /\b(channel|ch)\s+(down|prev|previous|back|minus|tagginchu)\b/i,
      /\bprev(ious)?\s+channel\b/i,
      /(ఛానల్|ఛానెల్)\s*(తగ్గించు|వెనక్కి|ముందు|కిందికి)/u,
      /మునుపటి\s*(ఛానల్|ఛానెల్)/u,
    ])
  ) {
    const repeat = extractRepeatCount(text, 1);
    return {
      type: "key",
      key: "KEY_CHDOWN",
      repeat,
      label: repeat > 1 ? `Channel Down ×${repeat}` : "Channel Down",
    };
  }

  // 7. Volume up (English + Telugu + Tenglish)
  if (
    hasAny(text, [
      /\b(vol|volume|sound|audio)\s*(up|plus|high|higher|louder|increase|boost|raise|penchu|penchandi|ekkuva|jaasti|jasti)\b/i,
      /\b(increase|raise|turn\s+up|bump|boost|penchu)\s+(the\s+)?(vol|volume|sound|audio)\b/i,
      /\blouder\b/i,
      /\bvolume\s*\+/i,
      /\b(sound|vol|volume)\s+([1-9]|10)\s+(penchu|up|plus)\b/i,
      /(వాల్యూమ్|సౌండ్|శబ్దం|వాల్యుమ్)\s*(\d+\s*)?(పెంచు|పెంచండి|ఎక్కువ|పైకి|జాస్తి)/u,
      /(పెంచు|పెంచండి)\s*(వాల్యూమ్|సౌండ్|శబ్దం)/u,
      /కొంచెం\s*(వాల్యూమ్|సౌండ్)\s*(పెంచు|ఎక్కువ)/u,
    ])
  ) {
    const repeat = extractRepeatCount(text, 2);
    return {
      type: "key",
      key: "KEY_VOLUP",
      repeat,
      label: `Volume Up ×${repeat}`,
    };
  }

  // 8. Volume down (English + Telugu + Tenglish)
  if (
    hasAny(text, [
      /\b(vol|volume|sound|audio)\s*(down|minus|low|lower|softer|quieter|decrease|reduce|tagginchu|tagginchandi|thakkuva|takkuva|kam)\b/i,
      /\b(decrease|reduce|lower|turn\s+down|tagginchu)\s+(the\s+)?(vol|volume|sound|audio)\b/i,
      /\bquieter\b/i,
      /\bsofter\b/i,
      /\bvolume\s*-/i,
      /\b(sound|vol|volume)\s+([1-9]|10)\s+(tagginchu|down|minus)\b/i,
      /(వాల్యూమ్|సౌండ్|శబ్దం|వాల్యుమ్)\s*(\d+\s*)?(తగ్గించు|తగ్గించండి|తక్కువ|కిందికి|కమ్)/u,
      /(తగ్గించు|తగ్గించండి)\s*(వాల్యూమ్|సౌండ్|శబ్దం)/u,
      /కొంచెం\s*(వాల్యూమ్|సౌండ్)\s*(తగ్గించు|తక్కువ)/u,
    ])
  ) {
    const repeat = extractRepeatCount(text, 2);
    return {
      type: "key",
      key: "KEY_VOLDOWN",
      repeat,
      label: `Volume Down ×${repeat}`,
    };
  }

  // 9. Play / search specific content inside an app (e.g. "play attention in youtube")
  const playInApp = parsePlayInApp(text);
  if (playInApp) {
    return playInApp;
  }

  // 10. App launch (YouTube, Netflix, Prime, Hotstar, SonyLIV, ZEE5, aha, etc.)
  for (const alias of APP_ALIASES) {
    if (alias.patterns.some((p) => p.test(text))) {
      const def = TV_APPS[alias.slug];
      return {
        type: "launch_app",
        app: def.slug,
        appId: def.defaultAppId,
        label: `Open ${def.label}`,
      };
    }
  }

  // 10. Media controls
  if (
    hasAny(text, [
      /\bpause\b/i,
      /\baapu\b/i,
      /\bapu\b/i,
      /\bstop\s+playing\b/i,
      /పాజ్/u,
      /ఆపు/u,
      /ఆపండి/u,
      /నిలిపివేయి/u,
    ])
  ) {
    return { type: "key", key: "KEY_PAUSE", repeat: 1, label: "Pause" };
  }

  if (
    hasAny(text, [
      /\bplay\b/i,
      /\bresume\b/i,
      /\bcontinue\b/i,
      /\bstart\s+playing\b/i,
      /ప్లే/u,
      /మళ్లీ\s*ఆరంభించు/u,
      /నడుపు/u,
    ])
  ) {
    return { type: "key", key: "KEY_PLAY", repeat: 1, label: "Play" };
  }

  if (hasAny(text, [/\bforward\b/i, /\bfast\s*forward\b/i, /\bskip\b/i, /ముందుకు\s*జరుపు/u])) {
    return { type: "key", key: "KEY_FF", repeat: 1, label: "Fast Forward" };
  }

  if (hasAny(text, [/\brewind\b/i, /\bbackward\b/i, /వెనక్కి\s*జరుపు/u])) {
    return { type: "key", key: "KEY_REWIND", repeat: 1, label: "Rewind" };
  }

  // 11. Navigation controls
  if (hasAny(text, [/\bhome\b/i, /\bmain\s+menu\b/i, /హోమ్/u, /హోం/u, /మెనూ\s*పేజీ/u])) {
    return { type: "key", key: "KEY_HOME", repeat: 1, label: "Home" };
  }

  if (
    hasAny(text, [
      /\bback\b/i,
      /\breturn\b/i,
      /\bgo\s+back\b/i,
      /\bvenakki\b/i,
      /వెనక్కి/u,
      /బ్యాక్/u,
    ])
  ) {
    return { type: "key", key: "KEY_RETURN", repeat: 1, label: "Back" };
  }

  if (hasAny(text, [/\bexit\b/i, /\bclose\b/i, /ఎగ్జిట్/u, /మూసివేయి/u])) {
    return { type: "key", key: "KEY_EXIT", repeat: 1, label: "Exit" };
  }

  if (hasAny(text, [/\bsource\b/i, /\bhdmi\b/i, /\binput\b/i, /సోర్స్/u, /ఇన్‌పుట్/u, /హెచ్‌డిఎంఐ/u])) {
    return { type: "key", key: "KEY_SOURCE", repeat: 1, label: "Source / HDMI" };
  }

  if (hasAny(text, [/\bmenu\b/i, /\bsettings?\b/i, /మెనూ/u, /సెట్టింగ్స్/u])) {
    return { type: "key", key: "KEY_MENU", repeat: 1, label: "Settings / Menu" };
  }

  if (hasAny(text, [/\bguide\b/i, /గైడ్/u])) {
    return { type: "key", key: "KEY_GUIDE", repeat: 1, label: "Guide" };
  }

  if (hasAny(text, [/\binfo\b/i, /ఇన్ఫో/u])) {
    return { type: "key", key: "KEY_INFO", repeat: 1, label: "Info" };
  }

  // 12. D-pad directions + OK/Select
  const directionalKeys: Array<{ key: TizenKey; label: string; patterns: RegExp[] }> = [
    { key: "KEY_UP", label: "Up", patterns: [/\bup\b/i, /\bpaiki\b/i, /పైకి/u] },
    { key: "KEY_DOWN", label: "Down", patterns: [/\bdown\b/i, /\bkindaki\b/i, /\bkindiki\b/i, /కిందికి/u] },
    { key: "KEY_LEFT", label: "Left", patterns: [/\bleft\b/i, /\bedama\b/i, /ఎడమ/u] },
    { key: "KEY_RIGHT", label: "Right", patterns: [/\bright\b/i, /\bkudi\b/i, /కుడి/u] },
    {
      key: "KEY_ENTER",
      label: "OK / Select",
      patterns: [/\bok\b/i, /\bokay\b/i, /\benter\b/i, /\bselect\b/i, /\bclick\b/i, /\bnokku\b/i, /ఓకే/u, /సెలెక్ట్/u, /నొక్కు/u],
    },
  ];

  for (const d of directionalKeys) {
    if (hasAny(text, d.patterns)) {
      return { type: "key", key: d.key, repeat: 1, label: d.label };
    }
  }

  return null;
}

function splitChainedCommands(input: string): string[] {
  // Split natural chained phrases in English and Telugu/Tenglish
  return input
    .split(/(?:,|;|\band\b|\bthen\b|\bchesi\b|\btaruvata\b|\btarwata\b|మరియు|తర్వాత|చేసి)/iu)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function parseVoiceCommandRules(
  rawText: string,
  languageHint: "en-IN" | "te-IN" | "auto" = "auto"
): ParseResult {
  const normalizedText = rawText
    .replace(/\s+/g, " ")
    .trim();

  if (!normalizedText) {
    return {
      ok: false,
      rawText,
      normalizedText,
      source: "none",
      confidence: 0,
      languageHint,
      explanation: "Speak or type a command like \"sound penchu\" or \"యూట్యూబ్ ఓపెన్ చేయి\".",
      actions: [],
    };
  }

  // Keep "open youtube and play attention" intact instead of splitting on "and"
  if (
    /^(?:open|launch|go\s+to|start)?\s*.+?\s+(?:and|then)\s+(?:play|search|watch|find|show|stream|put|listen)\b/iu.test(
      normalizedText
    ) &&
    !/^(?:mute|unmute|vol|volume|sound|channel|ch|home|back|exit|power|turn\s+off|turn\s+on)\b/iu.test(
      normalizedText
    )
  ) {
    const wholePlayInApp = parsePlayInApp(normalizedText);
    if (wholePlayInApp) {
      return {
        ok: true,
        rawText,
        normalizedText,
        source: "rules",
        confidence: 0.96,
        languageHint,
        explanation: wholePlayInApp.label,
        actions: [wholePlayInApp],
      };
    }
  }

  const segments = splitChainedCommands(normalizedText);
  const actions: TvCommandAction[] = [];

  for (const seg of segments) {
    const parsed = parseSingleSegment(seg);
    if (parsed) {
      actions.push(parsed);
    }
  }

  // Fallback: try whole string unsplit if segments yielded nothing
  if (actions.length === 0 && segments.length > 1) {
    const whole = parseSingleSegment(normalizedText);
    if (whole) actions.push(whole);
  }

  if (actions.length > 0) {
    return {
      ok: true,
      rawText,
      normalizedText,
      source: "rules",
      confidence: actions.length === segments.length ? 0.96 : 0.8,
      languageHint,
      explanation: actions.map((a) => a.label).join(" → "),
      actions,
    };
  }

  return {
    ok: false,
    rawText,
    normalizedText,
    source: "none",
    confidence: 0,
    languageHint,
    explanation: `Didn't recognize "${normalizedText}". Try "volume up", "sound penchu", or "యూట్యూబ్ ఓపెన్ చేయి".`,
    actions: [],
  };
}

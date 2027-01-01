"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildAppSearchUrl,
  QUICK_PHRASE_SUGGESTIONS,
  TV_APPS,
  type AppSlug,
  type ParseResult,
  type TizenKey,
  type TvCommandAction,
} from "@/lib/commands";
import { parseVoiceCommandRules } from "@/lib/parser";
import {
  DEFAULT_TV_CONFIG,
  dispatchToNativeTizen,
  getNativeSamsungTvPlugin,
  openUrlOnNativeTizen,
  playYouTubeOnNativeTizen,
  sendTextToNativeTizen,
  type TvConnectionConfig,
} from "@/lib/tv-transport";
import {
  INITIAL_SIM_TV_STATE,
  TvSimulatorScreen,
  type SimulatedTvState,
} from "./TvSimulatorScreen";
import { RemotePad } from "./RemotePad";
import { SettingsSheet } from "./SettingsSheet";
import { KeyboardSheet } from "./KeyboardSheet";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

interface HistoryEntry {
  id: string;
  phrase: string;
  summary: string;
  source: string;
  ok: boolean;
}

interface MediaMatch {
  videoId: string;
  title: string;
  channel?: string;
  duration?: string;
}

interface MediaCardState {
  app: AppSlug;
  appLabel: string;
  query: string;
  videoId?: string | null;
  title?: string | null;
  channel?: string | null;
  duration?: string | null;
  results: MediaMatch[];
  searchUrl: string;
  method?: string;
  note: string;
}

const STORAGE_KEY = "smartvoice.tv.config.v1";

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function applyActionToSimulator(
  prev: SimulatedTvState,
  action: TvCommandAction
): SimulatedTvState {
  if (action.type === "wake") {
    return { ...prev, powerOn: true, lastKeyLabel: "WAKE / WOL" };
  }
  if (action.type === "power_off") {
    return { ...prev, powerOn: false, nowPlaying: "", lastKeyLabel: "KEY_POWER" };
  }
  if (action.type === "key" && action.key === "KEY_POWER") {
    return { ...prev, powerOn: !prev.powerOn, nowPlaying: "", lastKeyLabel: "KEY_POWER" };
  }
  if (!prev.powerOn) {
    return { ...prev, lastKeyLabel: "TV OFF" };
  }

  if (action.type === "play_in_app") {
    return {
      ...prev,
      activeApp: action.app,
      playing: true,
      nowPlaying: `Searching: ${action.query}`,
      lastKeyLabel: `PLAY:${action.app.toUpperCase()}`,
      cursorHint: action.label,
    };
  }

  if (action.type === "launch_app") {
    return {
      ...prev,
      activeApp: action.app,
      playing: true,
      nowPlaying: "",
      lastKeyLabel: `APP:${action.app.toUpperCase()}`,
      cursorHint: action.label,
    };
  }

  if (action.type === "channel_number") {
    const ch = Number(action.channel) || prev.channel;
    return {
      ...prev,
      activeApp: "livetv",
      channel: ch,
      playing: true,
      nowPlaying: "",
      lastKeyLabel: `CH ${ch}`,
    };
  }

  const repeat = action.repeat ?? 1;
  switch (action.key) {
    case "KEY_VOLUP":
      return {
        ...prev,
        muted: false,
        volume: Math.min(100, prev.volume + repeat * 2),
        lastKeyLabel: repeat > 1 ? `KEY_VOLUP ×${repeat}` : "KEY_VOLUP",
      };
    case "KEY_VOLDOWN":
      return {
        ...prev,
        muted: false,
        volume: Math.max(0, prev.volume - repeat * 2),
        lastKeyLabel: repeat > 1 ? `KEY_VOLDOWN ×${repeat}` : "KEY_VOLDOWN",
      };
    case "KEY_MUTE":
      return { ...prev, muted: !prev.muted, lastKeyLabel: "KEY_MUTE" };
    case "KEY_CHUP":
      return {
        ...prev,
        activeApp: "livetv",
        channel: prev.channel + repeat,
        lastKeyLabel: "KEY_CHUP",
      };
    case "KEY_CHDOWN":
      return {
        ...prev,
        activeApp: "livetv",
        channel: Math.max(1, prev.channel - repeat),
        lastKeyLabel: "KEY_CHDOWN",
      };
    case "KEY_HOME":
      return {
        ...prev,
        activeApp: "home",
        nowPlaying: "",
        cursorHint: "Home Hub",
        lastKeyLabel: "KEY_HOME",
      };
    case "KEY_RETURN":
      return {
        ...prev,
        activeApp: "home",
        cursorHint: "Back",
        lastKeyLabel: "KEY_RETURN",
      };
    case "KEY_SOURCE": {
      const order: SimulatedTvState["source"][] = ["Live TV", "HDMI 1", "HDMI 2"];
      const next = order[(order.indexOf(prev.source) + 1) % order.length];
      return { ...prev, source: next, activeApp: "livetv", nowPlaying: "", lastKeyLabel: `SRC:${next}` };
    }
    case "KEY_PLAY":
      return { ...prev, playing: true, lastKeyLabel: "KEY_PLAY" };
    case "KEY_PAUSE":
      return { ...prev, playing: false, lastKeyLabel: "KEY_PAUSE" };
    case "KEY_UP":
      return { ...prev, cursorHint: "Focus: Up", lastKeyLabel: "KEY_UP" };
    case "KEY_DOWN":
      return { ...prev, cursorHint: "Focus: Down", lastKeyLabel: "KEY_DOWN" };
    case "KEY_LEFT":
      return { ...prev, cursorHint: "Focus: Left", lastKeyLabel: "KEY_LEFT" };
    case "KEY_RIGHT":
      return { ...prev, cursorHint: "Focus: Right", lastKeyLabel: "KEY_RIGHT" };
    case "KEY_ENTER":
      return { ...prev, cursorHint: "Selected item", lastKeyLabel: "KEY_ENTER" };
    default:
      return { ...prev, lastKeyLabel: action.key };
  }
}

export function SmartVoiceApp() {
  const [config, setConfig] = useState<TvConnectionConfig>(DEFAULT_TV_CONFIG);
  const [lang, setLang] = useState<"auto" | "en-IN" | "te-IN">("auto");
  const [simState, setSimState] = useState<SimulatedTvState>(INITIAL_SIM_TV_STATE);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [typedInput, setTypedInput] = useState("");
  const [feedback, setFeedback] = useState<{
    text: string;
    tone: "idle" | "ok" | "err";
  }>({ text: "Tap mic or try a quick English / Telugu phrase", tone: "idle" });
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [mediaCard, setMediaCard] = useState<MediaCardState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [kbText, setKbText] = useState("");
  const [kbStatus, setKbStatus] = useState<{ text: string; tone: "idle" | "ok" | "err" }>({
    text: "Use YT Search for YouTube, Web/URL for sites, or Send Text on Samsung boxes",
    tone: "idle",
  });
  const [kbVoiceActive, setKbVoiceActive] = useState(false);
  const [aiAvailable, setAiAvailable] = useState<boolean | null>(null);
  const [lastLatency, setLastLatency] = useState<number | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      const hasNative = Boolean(getNativeSamsungTvPlugin());
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<TvConnectionConfig>;
        queueMicrotask(() => {
          setConfig((prev) => ({
            ...prev,
            ...parsed,
            ...(hasNative && !parsed.mode ? { mode: "capacitor-tizen" } : {}),
          }));
        });
      } else if (hasNative) {
        queueMicrotask(() => {
          setConfig((prev) => ({ ...prev, mode: "capacitor-tizen" }));
        });
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const persistConfig = useCallback((next: TvConnectionConfig) => {
    setConfig(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const pushHistory = useCallback(
    (phrase: string, summary: string, source: string, ok: boolean) => {
      setHistory((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          phrase,
          summary,
          source,
          ok,
        },
        ...prev.slice(0, 7),
      ]);
    },
    []
  );

  const executePlayInApp = useCallback(
    async (
      action: Extract<TvCommandAction, { type: "play_in_app" }>,
      phraseLabel: string,
      sourceLabel: string
    ) => {
      const def = TV_APPS[action.app];
      const fallbackUrl = buildAppSearchUrl(action.app, action.query);

      if (action.app === "youtube") {
        setFeedback({ text: `Searching YouTube for "${action.query}"…`, tone: "idle" });
        let data: {
          ok?: boolean;
          videoId?: string | null;
          title?: string | null;
          channel?: string | null;
          duration?: string | null;
          results?: MediaMatch[];
          searchUrl?: string;
          note?: string;
        } = {};

        try {
          const res = await fetch(
            `/api/media-search?app=youtube&q=${encodeURIComponent(action.query)}`
          );
          if (res.ok) {
            data = await res.json();
          }
        } catch {
          // Network failure handled below with browser search fallback
        }

        const searchUrl = data.searchUrl || fallbackUrl;
        const results = Array.isArray(data.results) ? data.results : [];
        const videoId = data.videoId ?? results[0]?.videoId ?? null;
        const title = data.title ?? results[0]?.title ?? null;

        if (!videoId) {
          setMediaCard({
            app: "youtube",
            appLabel: def.label,
            query: action.query,
            videoId: null,
            title: null,
            results: [],
            searchUrl,
            note:
              data.note ||
              "Could not resolve a direct YouTube video ID — tap YT in Browser to search on TV.",
          });
          setFeedback({ text: `No direct video match — use YT in Browser fallback`, tone: "err" });
          pushHistory(phraseLabel, `YT fallback: ${action.query}`, sourceLabel, false);
          return;
        }

        if (config.mode === "simulator") {
          setSimState((prev) => ({
            ...prev,
            powerOn: true,
            activeApp: "youtube",
            playing: true,
            nowPlaying: `▶ ${title || action.query}`,
            lastKeyLabel: `YT:${videoId}`,
            cursorHint: `Playing "${action.query}"`,
          }));
          setLastLatency(18);
          setMediaCard({
            app: "youtube",
            appLabel: def.label,
            query: action.query,
            videoId,
            title,
            channel: data.channel ?? results[0]?.channel ?? null,
            duration: data.duration ?? results[0]?.duration ?? null,
            results,
            searchUrl,
            method: "simulator",
            note: "Matched top YouTube video (Simulator preview).",
          });
          setFeedback({ text: `Playing "${title || action.query}" in YouTube · simulator`, tone: "ok" });
          pushHistory(phraseLabel, `YT ▶ ${title || action.query}`, sourceLabel, true);
          return;
        }

        const playRes = await playYouTubeOnNativeTizen(videoId, config, "auto");
        setLastLatency(playRes.latencyMs);
        if (playRes.newToken) {
          persistConfig({ ...config, pairingToken: playRes.newToken });
        }
        setMediaCard({
          app: "youtube",
          appLabel: def.label,
          query: action.query,
          videoId,
          title,
          channel: data.channel ?? results[0]?.channel ?? null,
          duration: data.duration ?? results[0]?.duration ?? null,
          results,
          searchUrl,
          method: playRes.method,
          note: playRes.ok
            ? `${playRes.message} · Method: ${playRes.method === "dial" ? "DIAL" : "Deep Link"}.`
            : playRes.message,
        });
        setFeedback({
          text: `${playRes.message} (${playRes.latencyMs}ms)`,
          tone: playRes.ok ? "ok" : "err",
        });
        pushHistory(
          phraseLabel,
          playRes.ok ? `YT ▶ ${title || action.query}` : "YT play failed",
          sourceLabel,
          playRes.ok
        );
        return;
      }

      // Other OTT apps (JioHotstar, Netflix, Prime Video, Sony LIV, ZEE5, Sun NXT, aha)
      // Samsung Tizen blocks external apps from passing search/autoplay queries into these apps.
      const note = `${def.label} on Samsung Tizen doesn't allow external in-app search/autoplay. Opened ${def.label} — tap below to search in TV Browser instead.`;

      if (config.mode === "simulator") {
        setSimState((prev) => ({
          ...prev,
          powerOn: true,
          activeApp: action.app,
          playing: true,
          nowPlaying: `Opened ${def.label} (Search: "${action.query}")`,
          lastKeyLabel: `APP:${action.app.toUpperCase()}`,
          cursorHint: `Opened ${def.label}`,
        }));
        setLastLatency(12);
        setMediaCard({
          app: action.app,
          appLabel: def.label,
          query: action.query,
          results: [],
          searchUrl: fallbackUrl,
          note,
        });
        setFeedback({
          text: `Opened ${def.label} · use TV Browser button to search "${action.query}"`,
          tone: "ok",
        });
        pushHistory(phraseLabel, `Open ${def.label} (+ search link)`, sourceLabel, true);
        return;
      }

      const launchRes = await dispatchToNativeTizen(
        [{ type: "launch_app", app: action.app, appId: action.appId, label: `Open ${def.label}` }],
        config
      );
      setLastLatency(launchRes.latencyMs);
      if (launchRes.newToken) {
        persistConfig({ ...config, pairingToken: launchRes.newToken });
      }
      setMediaCard({
        app: action.app,
        appLabel: def.label,
        query: action.query,
        results: [],
        searchUrl: fallbackUrl,
        note: launchRes.ok
          ? note
          : `${launchRes.message} — tap below to search "${action.query}" in TV Browser.`,
      });
      setFeedback({
        text: launchRes.ok
          ? `Opened ${def.label} (${launchRes.latencyMs}ms) · Browser search ready below`
          : `${launchRes.message} (${launchRes.latencyMs}ms)`,
        tone: launchRes.ok ? "ok" : "err",
      });
      pushHistory(
        phraseLabel,
        launchRes.ok ? `Open ${def.label} (+ search link)` : `Open ${def.label} failed`,
        sourceLabel,
        launchRes.ok
      );
    },
    [config, persistConfig, pushHistory]
  );

  const executeActions = useCallback(
    async (actions: TvCommandAction[], phraseLabel: string, sourceLabel: string) => {
      const playAction = actions.find(
        (a): a is Extract<TvCommandAction, { type: "play_in_app" }> => a.type === "play_in_app"
      );
      const otherActions = actions.filter((a) => a.type !== "play_in_app");

      const shouldClearCard =
        !playAction &&
        otherActions.some(
          (a) =>
            a.type === "launch_app" ||
            a.type === "power_off" ||
            a.type === "channel_number" ||
            (a.type === "key" && (a.key === "KEY_HOME" || a.key === "KEY_EXIT"))
        );
      if (shouldClearCard) {
        setMediaCard(null);
      }

      if (otherActions.length > 0) {
        if (config.mode === "simulator") {
          setSimState((prev) => otherActions.reduce(applyActionToSimulator, prev));
          setLastLatency(12);
          const summary = otherActions.map((a) => a.label).join(" → ");
          setFeedback({ text: `${summary} · simulator`, tone: "ok" });
          pushHistory(phraseLabel, summary, sourceLabel, true);
        } else {
          const result = await dispatchToNativeTizen(otherActions, config);
          setLastLatency(result.latencyMs);
          if (result.newToken) {
            persistConfig({ ...config, pairingToken: result.newToken });
          }
          setFeedback({
            text: `${result.message} (${result.latencyMs}ms)`,
            tone: result.ok ? "ok" : "err",
          });
          pushHistory(
            phraseLabel,
            result.ok ? otherActions.map((a) => a.label).join(" → ") : "Failed",
            sourceLabel,
            result.ok
          );
        }
      }

      if (playAction) {
        await executePlayInApp(playAction, phraseLabel, sourceLabel);
      }
    },
    [config, executePlayInApp, persistConfig, pushHistory]
  );

  const submitVoiceText = useCallback(
    async (text: string, hintOverride?: "auto" | "en-IN" | "te-IN") => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const languageHint = hintOverride ?? lang;
      setTranscript(cleaned);
      setBusy(true);
      setFeedback({ text: "Parsing command…", tone: "idle" });

      try {
        // Tier 1: run bilingual rule engine locally (0ms, works offline and avoids unnecessary server hops)
        const localResult = parseVoiceCommandRules(cleaned, languageHint);
        if (localResult.ok && localResult.actions.length > 0) {
          await executeActions(localResult.actions, cleaned, localResult.source);
          return;
        }

        // Tier 2: ask Vercel /api/parse (Gemini AI fallback when GEMINI_API_KEY is configured)
        const res = await fetch("/api/parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: cleaned,
            lang: languageHint,
            useAi: true,
          }),
        });

        if (!res.ok) {
          setFeedback({ text: localResult.explanation, tone: "err" });
          setHistory((prev) => [
            {
              id: `${Date.now()}-err`,
              phrase: cleaned,
              summary: "Unrecognized",
              source: "none",
              ok: false,
            },
            ...prev.slice(0, 7),
          ]);
          return;
        }

        const data = (await res.json()) as ParseResult & { aiAvailable?: boolean };
        if (typeof data.aiAvailable === "boolean") {
          setAiAvailable(data.aiAvailable);
        }

        if (!data.ok || data.actions.length === 0) {
          setFeedback({ text: data.explanation, tone: "err" });
          setHistory((prev) => [
            {
              id: `${Date.now()}-err`,
              phrase: cleaned,
              summary: "Unrecognized",
              source: "none",
              ok: false,
            },
            ...prev.slice(0, 7),
          ]);
          return;
        }

        await executeActions(data.actions, cleaned, data.source);
      } catch {
        const localFallback = parseVoiceCommandRules(cleaned, languageHint);
        setFeedback({ text: localFallback.explanation, tone: "err" });
      } finally {
        setBusy(false);
      }
    },
    [executeActions, lang]
  );

  const toggleMic = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const voiceLang = lang === "te-IN" ? "te-IN" : "en-IN";
    const nativePlugin = getNativeSamsungTvPlugin();
    if (nativePlugin?.listenVoice) {
      setListening(true);
      setTranscript("");
      setFeedback({
        text: voiceLang === "te-IN" ? "వింటున్నాను… (Speak Telugu)" : "Listening… (English / Tenglish)",
        tone: "idle",
      });
      void nativePlugin
        .listenVoice({ lang: voiceLang })
        .then((res) => {
          setListening(false);
          if (res.ok && res.text?.trim()) {
            void submitVoiceText(res.text.trim());
          } else {
            setFeedback({
              text: res.message || "No speech detected. Try again or type below.",
              tone: "err",
            });
          }
        })
        .catch(() => {
          setListening(false);
          setFeedback({ text: "Voice input failed. Try again or type below.", tone: "err" });
        });
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setFeedback({
        text: "Voice mic unavailable in this browser. Type a command below or open in Android Chrome.",
        tone: "err",
      });
      return;
    }

    const recognition = new Ctor();
    recognition.lang = lang === "te-IN" ? "te-IN" : "en-IN";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    let finalText = "";
    recognition.onresult = (event) => {
      let interim = "";
      for (let i = 0; i < event.results.length; i++) {
        const item = event.results[i];
        if (item.isFinal) {
          finalText += item[0].transcript + " ";
        } else {
          interim += item[0].transcript;
        }
      }
      setTranscript((finalText || interim).trim());
    };

    recognition.onerror = (event) => {
      setListening(false);
      setFeedback({
        text:
          event.error === "not-allowed"
            ? "Microphone permission denied. Allow mic access or type below."
            : `Mic error: ${event.error}`,
        tone: "err",
      });
    };

    recognition.onend = () => {
      setListening(false);
      const result = finalText.trim();
      if (result) {
        void submitVoiceText(result);
      }
    };

    recognitionRef.current = recognition;
    setTranscript("");
    setFeedback({
      text: lang === "te-IN" ? "వింటున్నాను… (Speak Telugu)" : "Listening… (English / Tenglish)",
      tone: "idle",
    });
    setListening(true);
    recognition.start();
  };

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedInput.trim()) return;
    const cmd = typedInput;
    setTypedInput("");
    void submitVoiceText(cmd);
  };

  const handleQuickButton = (action: TvCommandAction) => {
    setTranscript(action.label);
    void executeActions([action], action.label, "button");
  };

  const toggleMode = () => {
    persistConfig({
      ...config,
      mode: config.mode === "simulator" ? "capacitor-tizen" : "simulator",
    });
  };

  const handleKeyboardSendText = useCallback(
    async (text: string) => {
      if (config.mode === "simulator") {
        setSimState((prev) => ({
          ...prev,
          typedText: text,
          lastKeyLabel: text ? "IME:SEND" : "IME:CLEAR",
        }));
        setKbStatus({
          text: text ? `Sent "${text}" to TV box · simulator` : "Cleared TV input · simulator",
          tone: "ok",
        });
        return;
      }

      const result = await sendTextToNativeTizen(text, config, { end: true });
      setLastLatency(result.latencyMs);
      if (result.newToken) {
        persistConfig({ ...config, pairingToken: result.newToken });
      }
      setKbStatus({
        text: `${result.message} (${result.latencyMs}ms)`,
        tone: result.ok ? "ok" : "err",
      });
    },
    [config, persistConfig]
  );

  const handleKeyboardOpenSearch = useCallback(
    async (target: "youtube" | "web") => {
      const q = kbText.trim();
      if (!q) return;
      const url =
        target === "youtube"
          ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
          : /^https?:\/\//i.test(q)
          ? q
          : `https://www.google.com/search?q=${encodeURIComponent(q)}`;

      if (config.mode === "simulator") {
        setSimState((prev) => ({
          ...prev,
          activeApp: "browser",
          typedText: q,
          lastKeyLabel: target === "youtube" ? "YT:SEARCH" : "WEB:OPEN",
        }));
        setKbStatus({
          text: `Opened ${target === "youtube" ? "YouTube search" : "Browser"} for "${q}" · simulator`,
          tone: "ok",
        });
        setHistory((prev) => [
          {
            id: `${Date.now()}-kb`,
            phrase: `⌨ ${q}`,
            summary: target === "youtube" ? "YT Search" : "Web Open",
            source: "keyboard",
            ok: true,
          },
          ...prev.slice(0, 7),
        ]);
        return;
      }

      const result = await openUrlOnNativeTizen(url, config);
      setLastLatency(result.latencyMs);
      if (result.newToken) {
        persistConfig({ ...config, pairingToken: result.newToken });
      }
      setKbStatus({
        text: `${result.message} (${result.latencyMs}ms)`,
        tone: result.ok ? "ok" : "err",
      });
      setHistory((prev) => [
        {
          id: `${Date.now()}-kb`,
          phrase: `⌨ ${q}`,
          summary: result.ok ? (target === "youtube" ? "YT Search" : "Web Open") : "Failed",
          source: "keyboard",
          ok: result.ok,
        },
        ...prev.slice(0, 7),
      ]);
    },
    [config, kbText, persistConfig]
  );

  const handleKeyboardKey = useCallback(
    (key: TizenKey, label: string) => {
      void executeActions([{ type: "key", key, repeat: 1, label }], label, "keyboard");
    },
    [executeActions]
  );

  const handleKeyboardDictate = () => {
    const voiceLang = lang === "te-IN" ? "te-IN" : "en-IN";
    const nativePlugin = getNativeSamsungTvPlugin();
    if (nativePlugin?.listenVoice) {
      setKbVoiceActive(true);
      setKbStatus({
        text: voiceLang === "te-IN" ? "వింటున్నాను… (Dictating Telugu)" : "Listening… (Dictate text)",
        tone: "idle",
      });
      void nativePlugin
        .listenVoice({ lang: voiceLang })
        .then((res) => {
          setKbVoiceActive(false);
          if (res.ok && res.text?.trim()) {
            setKbText(res.text.trim());
            setKbStatus({ text: `Ready: "${res.text.trim()}" — tap YT Search, Web, or Send Text`, tone: "ok" });
          } else {
            setKbStatus({ text: res.message || "No speech captured.", tone: "err" });
          }
        })
        .catch(() => {
          setKbVoiceActive(false);
          setKbStatus({ text: "Voice dictation failed.", tone: "err" });
        });
      return;
    }

    const Ctor = getSpeechCtor();
    if (!Ctor) {
      setKbStatus({ text: "Mic unavailable here — type directly above.", tone: "err" });
      return;
    }
    const recognition = new Ctor();
    recognition.lang = voiceLang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setKbVoiceActive(true);
    recognition.onresult = (event) => {
      const spoken = event.results[0]?.[0]?.transcript?.trim();
      if (spoken) {
        setKbText(spoken);
        setKbStatus({ text: `Ready: "${spoken}" — tap YT Search, Web, or Send Text`, tone: "ok" });
      }
    };
    recognition.onerror = () => {
      setKbVoiceActive(false);
      setKbStatus({ text: "Mic permission denied or unavailable.", tone: "err" });
    };
    recognition.onend = () => setKbVoiceActive(false);
    recognition.start();
  };

  const handlePlayYouTubeMatch = useCallback(
    async (
      match: MediaMatch,
      mode: "auto" | "dial" | "ws_deeplink" = "auto"
    ) => {
      if (config.mode === "simulator") {
        setSimState((prev) => ({
          ...prev,
          powerOn: true,
          activeApp: "youtube",
          playing: true,
          nowPlaying: `▶ ${match.title}`,
          lastKeyLabel: `YT:${match.videoId}`,
        }));
        setMediaCard((prev) =>
          prev
            ? {
                ...prev,
                videoId: match.videoId,
                title: match.title,
                channel: match.channel ?? null,
                duration: match.duration ?? null,
                method: "simulator",
                note: "Switched YouTube video (Simulator preview).",
              }
            : prev
        );
        setFeedback({ text: `Playing "${match.title}" in YouTube · simulator`, tone: "ok" });
        return;
      }

      setBusy(true);
      try {
        const res = await playYouTubeOnNativeTizen(match.videoId, config, mode);
        setLastLatency(res.latencyMs);
        if (res.newToken) {
          persistConfig({ ...config, pairingToken: res.newToken });
        }
        setMediaCard((prev) =>
          prev
            ? {
                ...prev,
                videoId: match.videoId,
                title: match.title,
                channel: match.channel ?? null,
                duration: match.duration ?? null,
                method: res.method,
                note: res.ok
                  ? `${res.message} · Method: ${res.method === "dial" ? "DIAL" : "Deep Link"}.`
                  : res.message,
              }
            : prev
        );
        setFeedback({
          text: `${res.message} (${res.latencyMs}ms)`,
          tone: res.ok ? "ok" : "err",
        });
      } finally {
        setBusy(false);
      }
    },
    [config, persistConfig]
  );

  const handleOpenMediaInBrowser = useCallback(
    async (card: MediaCardState) => {
      if (config.mode === "simulator") {
        setSimState((prev) => ({
          ...prev,
          powerOn: true,
          activeApp: "browser",
          playing: true,
          nowPlaying: `Browser: ${card.appLabel} "${card.query}"`,
          lastKeyLabel: "WEB:SEARCH",
        }));
        setFeedback({
          text: `Opened ${card.appLabel} search for "${card.query}" in TV Browser · simulator`,
          tone: "ok",
        });
        pushHistory(`Browser: ${card.query}`, `${card.appLabel} search`, "media", true);
        return;
      }

      setBusy(true);
      try {
        const res = await openUrlOnNativeTizen(card.searchUrl, config);
        setLastLatency(res.latencyMs);
        if (res.newToken) {
          persistConfig({ ...config, pairingToken: res.newToken });
        }
        setFeedback({
          text: `${res.message} (${res.latencyMs}ms)`,
          tone: res.ok ? "ok" : "err",
        });
        pushHistory(`Browser: ${card.query}`, `${card.appLabel} search`, "media", res.ok);
      } finally {
        setBusy(false);
      }
    },
    [config, persistConfig, pushHistory]
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <span className="brand-dot" />
          </div>
          <div>
            <h1 className="brand-title">SmartVoice</h1>
            <div className="brand-model">UA43T5450AKXXL</div>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            id="btn-mode-toggle"
            type="button"
            className={`mode-toggle ${
              config.mode === "capacitor-tizen" ? "real-active" : "sim-active"
            }`}
            onClick={toggleMode}
            title="Switch between Virtual TV Simulator and Real TV LAN bridge"
          >
            <span className="mode-led" />
            {config.mode === "simulator" ? "Simulator" : "Real TV"}
          </button>

          <button
            id="btn-keyboard"
            type="button"
            className={`icon-btn ${keyboardOpen ? "active-accent" : ""}`}
            onClick={() => setKeyboardOpen(true)}
            aria-label="Open live TV keyboard"
            title="Live TV Keyboard"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="5" width="20" height="14" rx="2.5" />
              <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
            </svg>
          </button>

          <button
            id="btn-settings"
            type="button"
            className="icon-btn"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open TV settings"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.42 1.09H21a2 2 0 1 1 0 4h-.09c-.65.07-1.16.49-1.42 1.09Z" />
            </svg>
          </button>
        </div>
      </header>

      <section className="chassis" aria-label="SmartVoice Remote Console">
        {config.mode === "simulator" ? (
          <TvSimulatorScreen state={simState} />
        ) : (
          <div className="real-status-strip">
            <span className="target">
              wss://{config.tvIp}:{config.tvPort}
            </span>
            <span className="state">
              {config.pairingToken ? "Token saved" : "Pair on 1st cmd"}
              {lastLatency !== null ? ` · ${lastLatency}ms` : ""}
            </span>
          </div>
        )}

        <div className="voice-console">
          <div className="lang-row" role="tablist" aria-label="Voice recognition language">
            <button
              id="lang-auto"
              type="button"
              role="tab"
              aria-selected={lang === "auto"}
              className={`lang-btn ${lang === "auto" ? "active" : ""}`}
              onClick={() => setLang("auto")}
            >
              Auto
            </button>
            <button
              id="lang-en"
              type="button"
              role="tab"
              aria-selected={lang === "en-IN"}
              className={`lang-btn ${lang === "en-IN" ? "active" : ""}`}
              onClick={() => setLang("en-IN")}
            >
              English
            </button>
            <button
              id="lang-te"
              type="button"
              role="tab"
              aria-selected={lang === "te-IN"}
              className={`lang-btn ${lang === "te-IN" ? "active" : ""}`}
              onClick={() => setLang("te-IN")}
            >
              తెలుగు
            </button>
          </div>

          <div className={`mic-stage ${listening ? "listening" : ""}`}>
            <span className="mic-ring" aria-hidden="true" />
            <span className="mic-ring second" aria-hidden="true" />
            <button
              id="btn-mic"
              type="button"
              className={`mic-btn ${listening ? "listening" : ""} ${busy ? "busy" : ""}`}
              onClick={toggleMic}
              aria-label={listening ? "Stop listening" : "Start voice command"}
              aria-pressed={listening}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0" />
                <path d="M12 18v3M8 21h8" />
              </svg>
            </button>
          </div>

          <div className="transcript-box" aria-live="polite">
            <div className={`transcript-text ${transcript ? "" : "placeholder"}`}>
              {transcript || "Try “play attention in youtube” or “యూట్యూబ్‌లో అటెన్షన్ ప్లే చేయి”"}
            </div>
            <div className={`feedback-line ${feedback.tone === "idle" ? "" : feedback.tone}`}>
              {feedback.text}
            </div>
          </div>

          {mediaCard && (
            <div className="media-card" role="region" aria-label={`${mediaCard.appLabel} playback options`}>
              <div className="media-card-head">
                <div className="media-card-meta">
                  <span className="media-card-app">{mediaCard.appLabel}</span>
                  <span className="media-card-title">
                    {mediaCard.title || `Search: "${mediaCard.query}"`}
                  </span>
                  {(mediaCard.channel || mediaCard.duration) && (
                    <span className="media-card-sub">
                      {[mediaCard.channel, mediaCard.duration].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="media-card-close"
                  onClick={() => setMediaCard(null)}
                  aria-label="Dismiss media card"
                >
                  ×
                </button>
              </div>

              <p className="media-card-note">{mediaCard.note}</p>

              <div className="media-card-actions">
                {mediaCard.app === "youtube" && mediaCard.videoId && (
                  <>
                    <button
                      type="button"
                      className="media-action-btn primary"
                      disabled={busy}
                      onClick={() =>
                        handleQuickButton({
                          type: "key",
                          key: "KEY_ENTER",
                          repeat: 1,
                          label: "Confirm OK",
                        })
                      }
                    >
                      OK (Play)
                    </button>
                    {config.mode === "capacitor-tizen" && (
                      <button
                        type="button"
                        className="media-action-btn"
                        disabled={busy}
                        onClick={() =>
                          void handlePlayYouTubeMatch(
                            {
                              videoId: mediaCard.videoId!,
                              title: mediaCard.title || mediaCard.query,
                              channel: mediaCard.channel ?? undefined,
                              duration: mediaCard.duration ?? undefined,
                            },
                            mediaCard.method === "dial" ? "ws_deeplink" : "dial"
                          )
                        }
                      >
                        {mediaCard.method === "dial" ? "Try Deep Link" : "Try DIAL"}
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className={`media-action-btn ${mediaCard.videoId ? "" : "primary"}`}
                  disabled={busy}
                  onClick={() => void handleOpenMediaInBrowser(mediaCard)}
                >
                  {mediaCard.app === "youtube"
                    ? "YT in Browser"
                    : `Search ${mediaCard.appLabel} in Browser`}
                </button>
              </div>

              {mediaCard.app === "youtube" && mediaCard.results.length > 1 && (
                <div className="media-alt-list" aria-label="More YouTube matches">
                  {mediaCard.results
                    .filter((item) => item.videoId !== mediaCard.videoId)
                    .slice(0, 3)
                    .map((item) => (
                      <button
                        key={item.videoId}
                        type="button"
                        className="media-alt-chip"
                        disabled={busy}
                        onClick={() => void handlePlayYouTubeMatch(item, "auto")}
                        title={item.title}
                      >
                        ▶ {item.title}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          <form className="command-form" onSubmit={handleTextSubmit}>
            <label htmlFor="cmd-input" className="sr-only">
              Type a voice command in English or Telugu
            </label>
            <input
              id="cmd-input"
              type="text"
              className="command-input"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder="Type English, తెలుగు, or Tenglish…"
              autoComplete="off"
            />
            <button id="btn-cmd-send" type="submit" className="send-btn" disabled={busy}>
              Send
            </button>
          </form>

          <div className="chip-strip" aria-label="Sample voice commands">
            {QUICK_PHRASE_SUGGESTIONS.map((item) => (
              <button
                key={item.phrase}
                type="button"
                className="phrase-chip"
                onClick={() => void submitVoiceText(item.phrase, item.lang)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <RemotePad onAction={handleQuickButton} disabled={busy} />
      </section>

      <section className="history-card" aria-label="Recent commands">
        <div className="history-header">
          <span className="history-title">Command Log</span>
          {history.length > 0 && (
            <button
              type="button"
              className="history-clear"
              onClick={() => setHistory([])}
            >
              Clear
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <div className="history-empty">No commands sent yet.</div>
        ) : (
          <div className="history-list">
            {history.map((entry) => (
              <div key={entry.id} className="history-item">
                <span className="history-phrase">{entry.phrase}</span>
                <span
                  className="history-action"
                  style={entry.ok ? undefined : { color: "var(--status-danger)" }}
                >
                  {entry.summary} · {entry.source}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {settingsOpen && (
        <SettingsSheet
          config={config}
          aiAvailable={aiAvailable}
          onSave={persistConfig}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {keyboardOpen && (
        <KeyboardSheet
          value={kbText}
          onChange={setKbText}
          statusText={kbStatus.text}
          statusTone={kbStatus.tone}
          voiceActive={kbVoiceActive}
          onDictate={handleKeyboardDictate}
          onSendText={(text) => void handleKeyboardSendText(text)}
          onOpenSearch={(target) => void handleKeyboardOpenSearch(target)}
          onSendKey={handleKeyboardKey}
          onClose={() => setKeyboardOpen(false)}
        />
      )}
    </main>
  );
}

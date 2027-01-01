import { getAppCandidateIds, TV_APPS, type TizenKey, type TvCommandAction } from "./commands.ts";

export type TransportMode = "simulator" | "capacitor-tizen";

export interface TvConnectionConfig {
  mode: TransportMode;
  tvIp: string;
  tvPort: number;
  tvMac: string;
  deviceName: string;
  pairingToken: string;
}

export const DEFAULT_TV_CONFIG: TvConnectionConfig = {
  mode: "simulator",
  tvIp: "192.168.55.104",
  tvPort: 8002,
  tvMac: "",
  deviceName: "SmartVoice",
  pairingToken: "",
};

export interface TransportResponse {
  ok: boolean;
  latencyMs: number;
  message: string;
  newToken?: string;
}

export function buildTizenWsKeyPayload(key: TizenKey): string {
  return JSON.stringify({
    method: "ms.remote.control",
    params: {
      Cmd: "Click",
      DataOfCmd: key,
      Option: "false",
      TypeOfRemote: "SendRemoteKey",
    },
  });
}

export function buildTizenAppLaunchPayload(appId: string): string {
  return JSON.stringify({
    method: "ms.channel.emit",
    params: {
      event: "ed.apps.launch",
      to: "host",
      data: {
        action_type: "NATIVE_LAUNCH",
        appId,
      },
    },
  });
}

function encodeBase64Utf8(value: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(value, "utf-8").toString("base64");
  }
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function buildTizenTextPayload(text: string): string {
  return JSON.stringify({
    method: "ms.remote.control",
    params: {
      Cmd: encodeBase64Utf8(text),
      DataOfCmd: "base64",
      TypeOfRemote: "SendInputString",
    },
  });
}

export function buildTizenInputEndPayload(): string {
  return JSON.stringify({
    method: "ms.remote.control",
    params: {
      TypeOfRemote: "SendInputEnd",
    },
  });
}

export function expandActionToKeys(action: TvCommandAction): TizenKey[] {
  if (action.type === "key") {
    return Array.from({ length: action.repeat ?? 1 }, () => action.key);
  }
  if (action.type === "power_off") {
    return ["KEY_POWER"];
  }
  if (action.type === "channel_number") {
    return action.channel
      .split("")
      .map((digit) => `KEY_${digit}` as TizenKey)
      .concat(["KEY_ENTER"]);
  }
  return [];
}

interface CapacitorSamsungTvPlugin {
  connect(opts: {
    ip: string;
    port: number;
    name: string;
    token?: string;
  }): Promise<{ ok: boolean; token?: string; message?: string }>;
  sendKey(opts: { key: string }): Promise<{ ok: boolean; message?: string }>;
  sendText?(opts: {
    text: string;
    end?: boolean;
  }): Promise<{ ok: boolean; message?: string; imeActive?: boolean; lastEvent?: string }>;
  openUrl?(opts: { url: string }): Promise<{ ok: boolean; message?: string }>;
  getImeState?(): Promise<{ ok: boolean; imeActive?: boolean; lastEvent?: string; connected?: boolean }>;
  launchApp(opts: {
    appId: string;
    appIds?: string[];
    nameHints?: string[];
  }): Promise<{ ok: boolean; appId?: string; method?: string; message?: string }>;
  playYouTube?(opts: {
    videoId: string;
    mode?: "auto" | "dial" | "ws_deeplink";
  }): Promise<{ ok: boolean; method?: string; videoId?: string; mayNeedConfirm?: boolean; message?: string }>;
  wakeOnLan(opts: { mac: string; broadcastIp?: string }): Promise<{ ok: boolean; message?: string }>;
  listenVoice?(opts: { lang: string }): Promise<{ ok: boolean; text?: string; message?: string }>;
}

function getSubnetBroadcast(ip: string): string {
  const parts = ip.trim().split(".");
  if (parts.length === 4) {
    return `${parts[0]}.${parts[1]}.${parts[2]}.255`;
  }
  return "255.255.255.255";
}

declare global {
  interface Window {
    Capacitor?: {
      Plugins?: {
        SamsungTv?: CapacitorSamsungTvPlugin;
      };
    };
  }
}

export function getNativeSamsungTvPlugin(): CapacitorSamsungTvPlugin | null {
  if (typeof window === "undefined") return null;
  return window.Capacitor?.Plugins?.SamsungTv ?? null;
}

export async function dispatchToNativeTizen(
  actions: TvCommandAction[],
  config: TvConnectionConfig
): Promise<TransportResponse> {
  const started = performance.now();
  const plugin = getNativeSamsungTvPlugin();

  if (!plugin) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message:
        "Native Capacitor bridge not detected. Running in a web browser? Use Simulator mode here, or install the SmartVoice Android APK to reach wss://" +
        `${config.tvIp}:${config.tvPort}.`,
    };
  }

  let newToken: string | undefined;
  try {
    const needsWake = actions.some((a) => a.type === "wake");
    if (needsWake) {
      await plugin.wakeOnLan({
        mac: config.tvMac,
        broadcastIp: getSubnetBroadcast(config.tvIp),
      });
    }

    const nonWakeActions = actions.filter((a) => a.type !== "wake");
    if (nonWakeActions.length > 0) {
      const conn = await plugin.connect({
        ip: config.tvIp,
        port: config.tvPort,
        name: config.deviceName,
        token: config.pairingToken || undefined,
      });
      if (!conn.ok) {
        return {
          ok: false,
          latencyMs: Math.round(performance.now() - started),
          message: conn.message || "Could not connect to TV. Accept the Allow prompt on TV.",
        };
      }
      if (conn.token && conn.token !== config.pairingToken) {
        newToken = conn.token;
      }

      for (const action of nonWakeActions) {
        if (action.type === "launch_app") {
          const def = TV_APPS[action.app];
          const appIds = getAppCandidateIds(action.app);
          const launchRes = await plugin.launchApp({
            appId: action.appId || appIds[0] || "",
            appIds,
            nameHints: def?.installedNameHints,
          });
          if (!launchRes.ok) {
            return {
              ok: false,
              latencyMs: Math.round(performance.now() - started),
              message: launchRes.message || `Could not launch ${def?.label ?? action.app}`,
              newToken,
            };
          }
        } else {
          const keys = expandActionToKeys(action);
          for (const key of keys) {
            await plugin.sendKey({ key });
            await new Promise((r) => setTimeout(r, 140));
          }
        }
      }
    }

    return {
      ok: true,
      latencyMs: Math.round(performance.now() - started),
      message: `Sent ${actions.map((a) => a.label).join(" → ")} over LAN`,
      newToken,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: err instanceof Error ? err.message : "TV transport failed",
    };
  }
}

export async function sendTextToNativeTizen(
  text: string,
  config: TvConnectionConfig,
  options: { end?: boolean } = {}
): Promise<TransportResponse> {
  const started = performance.now();
  const plugin = getNativeSamsungTvPlugin();

  if (!plugin) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: "Install SmartVoice v1.3 APK to type onto your real TV.",
    };
  }

  if (!plugin.sendText) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: "Update to SmartVoice v1.3 APK to use the fixed Live Keyboard.",
    };
  }

  try {
    const conn = await plugin.connect({
      ip: config.tvIp,
      port: config.tvPort,
      name: config.deviceName,
      token: config.pairingToken || undefined,
    });
    if (!conn.ok) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        message: conn.message || "Could not connect to TV.",
      };
    }

    const res = await plugin.sendText({
      text,
      end: options.end ?? true,
    });
    return {
      ok: res.ok,
      latencyMs: Math.round(performance.now() - started),
      message: res.message || (res.ok ? "Sent to TV" : "Text send failed"),
      newToken: conn.token && conn.token !== config.pairingToken ? conn.token : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: err instanceof Error ? err.message : "Live keyboard send failed",
    };
  }
}

export async function openUrlOnNativeTizen(
  url: string,
  config: TvConnectionConfig
): Promise<TransportResponse> {
  const started = performance.now();
  const plugin = getNativeSamsungTvPlugin();

  if (!plugin?.openUrl) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: "Update to SmartVoice v1.3 APK to launch YT/Web search on your TV.",
    };
  }

  try {
    const conn = await plugin.connect({
      ip: config.tvIp,
      port: config.tvPort,
      name: config.deviceName,
      token: config.pairingToken || undefined,
    });
    if (!conn.ok) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        message: conn.message || "Could not connect to TV.",
      };
    }
    const res = await plugin.openUrl({ url });
    return {
      ok: res.ok,
      latencyMs: Math.round(performance.now() - started),
      message: res.message || (res.ok ? "Opened in TV Browser" : "Failed to open URL"),
      newToken: conn.token && conn.token !== config.pairingToken ? conn.token : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: err instanceof Error ? err.message : "Failed to open URL on TV",
    };
  }
}

export async function playYouTubeOnNativeTizen(
  videoId: string,
  config: TvConnectionConfig,
  mode: "auto" | "dial" | "ws_deeplink" = "auto"
): Promise<TransportResponse & { method?: string }> {
  const started = performance.now();
  const plugin = getNativeSamsungTvPlugin();

  if (!plugin?.playYouTube) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: "Update to SmartVoice v1.4 APK to play videos directly inside the YouTube TV app.",
    };
  }

  try {
    const conn = await plugin.connect({
      ip: config.tvIp,
      port: config.tvPort,
      name: config.deviceName,
      token: config.pairingToken || undefined,
    });
    if (!conn.ok) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        message: conn.message || "Could not connect to TV.",
      };
    }

    const res = await plugin.playYouTube({ videoId, mode });
    return {
      ok: res.ok,
      method: res.method,
      latencyMs: Math.round(performance.now() - started),
      message: res.message || (res.ok ? "Launched YouTube video" : "YouTube launch failed"),
      newToken: conn.token && conn.token !== config.pairingToken ? conn.token : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      message: err instanceof Error ? err.message : "Failed to play YouTube video on TV",
    };
  }
}


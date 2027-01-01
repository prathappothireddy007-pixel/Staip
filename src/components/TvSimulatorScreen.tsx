"use client";

import { TV_APPS, type AppSlug } from "@/lib/commands";

export interface SimulatedTvState {
  powerOn: boolean;
  volume: number;
  muted: boolean;
  channel: number;
  activeApp: AppSlug | "home" | "livetv";
  source: "Live TV" | "HDMI 1" | "HDMI 2";
  playing: boolean;
  lastKeyLabel: string;
  cursorHint: string;
  typedText?: string;
  nowPlaying?: string;
}

export const INITIAL_SIM_TV_STATE: SimulatedTvState = {
  powerOn: true,
  volume: 18,
  muted: false,
  channel: 101,
  activeApp: "home",
  source: "Live TV",
  playing: true,
  lastKeyLabel: "READY",
  cursorHint: "Home Hub",
  typedText: "",
  nowPlaying: "",
};

interface TvSimulatorScreenProps {
  state: SimulatedTvState;
}

export function TvSimulatorScreen({ state }: TvSimulatorScreenProps) {
  const isApp = state.activeApp !== "home" && state.activeApp !== "livetv";
  const appInfo = isApp ? TV_APPS[state.activeApp as AppSlug] : null;

  const screenTitle = appInfo
    ? appInfo.label
    : state.activeApp === "livetv"
    ? `Channel ${state.channel}`
    : "Smart Hub";

  const screenSub = state.nowPlaying
    ? state.nowPlaying
    : appInfo
    ? `${appInfo.teluguLabel} · Running on Tizen`
    : state.activeApp === "livetv"
    ? `${state.source} · Full HD`
    : state.cursorHint;

  return (
    <div className="tv-bezel" aria-label="Simulated Samsung UA43T5450AKXXL TV screen">
      <div
        className={`tv-screen ${state.powerOn ? "" : "power-off"}`}
        style={
          state.powerOn && appInfo
            ? {
                background: `linear-gradient(135deg, ${appInfo.accent}33 0%, #101318 60%, #0e1014 100%)`,
              }
            : undefined
        }
      >
        {!state.powerOn ? (
          <div className="tv-standby-view">
            <span className="standby-led" />
            <span>STANDBY · UA43T5450</span>
          </div>
        ) : (
          <>
            <div className="tv-top-row">
              <span className="tv-badge">SIMULATOR · {state.source}</span>
              <span className="tv-badge">CH {state.channel}</span>
            </div>

            <div className="tv-center-content">
              <div>
                <div className="tv-app-name">{screenTitle}</div>
                <div className="tv-app-sub">{screenSub}</div>
                {state.typedText ? (
                  <div className="tv-ime-preview">TV INPUT: {state.typedText}</div>
                ) : null}
              </div>
              <div className="tv-play-state">
                {state.muted ? "MUTED" : state.playing ? "PLAYING" : "PAUSED"}
              </div>
            </div>

            <div className="tv-bottom-bar">
              <div className="tv-vol-wrap">
                <span className="tv-vol-label">
                  {state.muted ? "MUTE" : `VOL ${state.volume}`}
                </span>
                <div className="tv-vol-track">
                  <div
                    className={`tv-vol-fill ${state.muted ? "muted" : ""}`}
                    style={{ width: `${state.muted ? 0 : Math.min(100, state.volume)}%` }}
                  />
                </div>
              </div>
              <span className="tv-last-key">{state.lastKeyLabel}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

"use client";

import { TV_APPS, type AppSlug, type TvCommandAction } from "@/lib/commands";

interface RemotePadProps {
  onAction: (action: TvCommandAction) => void;
  disabled?: boolean;
}

const FEATURED_APPS: AppSlug[] = ["youtube", "netflix", "prime", "hotstar"];

export function RemotePad({ onAction, disabled }: RemotePadProps) {
  const press = (action: TvCommandAction) => {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate(14);
    }
    onAction(action);
  };

  return (
    <>
      <div className="utility-row">
        <button
          id="btn-power"
          type="button"
          className="hw-btn power"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_POWER", repeat: 1, label: "Power" })}
          aria-label="Power"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 3v8" />
            <path d="M6.4 6.4a8 8 0 1 0 11.2 0" />
          </svg>
          <span>Power</span>
        </button>

        <button
          id="btn-source"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_SOURCE", repeat: 1, label: "Source" })}
          aria-label="Source"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="5" width="18" height="12" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
          <span>Source</span>
        </button>

        <button
          id="btn-home"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_HOME", repeat: 1, label: "Home" })}
          aria-label="Home"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9.5V20h14V9.5" />
          </svg>
          <span>Home</span>
        </button>

        <button
          id="btn-mute"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_MUTE", repeat: 1, label: "Mute" })}
          aria-label="Mute"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11 5 6 9H3v6h3l5 4V5Z" />
            <path d="m22 9-6 6M16 9l6 6" />
          </svg>
          <span>Mute</span>
        </button>
      </div>

      <div className="nav-grid">
        <div className="rocker" aria-label="Volume control">
          <button
            id="btn-vol-up"
            type="button"
            className="rocker-half"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_VOLUP", repeat: 1, label: "Volume Up" })}
            aria-label="Volume Up"
          >
            +
          </button>
          <div className="rocker-label">VOL</div>
          <button
            id="btn-vol-down"
            type="button"
            className="rocker-half"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_VOLDOWN", repeat: 1, label: "Volume Down" })}
            aria-label="Volume Down"
          >
            −
          </button>
        </div>

        <div className="dpad-ring" role="group" aria-label="Navigation D-pad">
          <button
            id="btn-up"
            type="button"
            className="dpad-dir up"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_UP", repeat: 1, label: "Up" })}
            aria-label="Up"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>
          <button
            id="btn-left"
            type="button"
            className="dpad-dir left"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_LEFT", repeat: 1, label: "Left" })}
            aria-label="Left"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 6-6 6 6 6" />
            </svg>
          </button>
          <button
            id="btn-ok"
            type="button"
            className="dpad-ok"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_ENTER", repeat: 1, label: "OK" })}
            aria-label="OK"
          >
            OK
          </button>
          <button
            id="btn-right"
            type="button"
            className="dpad-dir right"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_RIGHT", repeat: 1, label: "Right" })}
            aria-label="Right"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>
          <button
            id="btn-down"
            type="button"
            className="dpad-dir down"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_DOWN", repeat: 1, label: "Down" })}
            aria-label="Down"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>

        <div className="rocker" aria-label="Channel control">
          <button
            id="btn-ch-up"
            type="button"
            className="rocker-half"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_CHUP", repeat: 1, label: "Channel Up" })}
            aria-label="Channel Up"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>
          <div className="rocker-label">CH</div>
          <button
            id="btn-ch-down"
            type="button"
            className="rocker-half"
            disabled={disabled}
            onClick={() => press({ type: "key", key: "KEY_CHDOWN", repeat: 1, label: "Channel Down" })}
            aria-label="Channel Down"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
      </div>

      <div className="media-row">
        <button
          id="btn-back"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_RETURN", repeat: 1, label: "Back" })}
          aria-label="Back"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 14 4 9l5-5" />
            <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
          </svg>
          <span>Back</span>
        </button>

        <button
          id="btn-rewind"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_REWIND", repeat: 1, label: "Rewind" })}
          aria-label="Rewind"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 19 2 12 11 5 11 19" />
            <polygon points="22 19 13 12 22 5 22 19" />
          </svg>
          <span>Rew</span>
        </button>

        <button
          id="btn-play"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_PLAY", repeat: 1, label: "Play" })}
          aria-label="Play"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="6 4 20 12 6 20 6 4" />
          </svg>
          <span>Play</span>
        </button>

        <button
          id="btn-pause"
          type="button"
          className="hw-btn"
          disabled={disabled}
          onClick={() => press({ type: "key", key: "KEY_PAUSE", repeat: 1, label: "Pause" })}
          aria-label="Pause"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
          <span>Pause</span>
        </button>
      </div>

      <div className="app-row" aria-label="Quick app launch">
        {FEATURED_APPS.map((slug) => {
          const app = TV_APPS[slug];
          return (
            <button
              key={slug}
              id={`btn-app-${slug}`}
              type="button"
              className="app-btn"
              disabled={disabled}
              onClick={() =>
                press({
                  type: "launch_app",
                  app: slug,
                  appId: app.defaultAppId,
                  label: `Open ${app.label}`,
                })
              }
            >
              <span className="app-swatch" style={{ background: app.accent }} />
              {slug === "hotstar" ? "Hotstar" : slug === "prime" ? "Prime" : app.label}
            </button>
          );
        })}
      </div>
    </>
  );
}

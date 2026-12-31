"use client";

import { useEffect, useRef } from "react";
import { type TizenKey } from "@/lib/commands";

interface KeyboardSheetProps {
  value: string;
  onChange: (next: string) => void;
  statusText: string;
  statusTone: "idle" | "ok" | "err";
  voiceActive: boolean;
  onDictate: () => void;
  onSendText: (text: string) => void;
  onOpenSearch: (target: "youtube" | "web") => void;
  onSendKey: (key: TizenKey, label: string) => void;
  onClose: () => void;
}

export function KeyboardSheet({
  value,
  onChange,
  statusText,
  statusTone,
  voiceActive,
  onDictate,
  onSendText,
  onOpenSearch,
  onSendKey,
  onClose,
}: KeyboardSheetProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onOpenSearch("youtube");
  };

  return (
    <div
      className="sheet-backdrop kb-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kb-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="sheet-panel kb-sheet" onSubmit={handleSubmit}>
        <div className="sheet-head">
          <div>
            <h2 id="kb-title">TV Keyboard &amp; Search</h2>
            <p className="kb-subtitle">English · తెలుగు · Type or Dictate</p>
          </div>
          <button
            id="btn-kb-close"
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close TV keyboard"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="kb-input-wrap">
          <input
            ref={inputRef}
            id="kb-input"
            type="text"
            className="kb-input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Type song, movie, URL, or తెలుగు…"
            autoComplete="off"
            enterKeyHint="search"
          />
          <button
            id="btn-kb-mic"
            type="button"
            className={`kb-mic-btn ${voiceActive ? "listening" : ""}`}
            onClick={onDictate}
            aria-label="Dictate text"
            title="Speak English or Telugu"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0" />
              <path d="M12 18v3M8 21h8" />
            </svg>
          </button>
        </div>

        <div className={`kb-status ${statusTone === "idle" ? "" : statusTone}`} aria-live="polite">
          {statusText}
        </div>

        <div className="kb-search-row">
          <button
            id="btn-kb-yt"
            type="button"
            className="sheet-save-btn kb-submit-btn"
            onClick={() => onOpenSearch("youtube")}
            disabled={!value.trim()}
          >
            YT Search
          </button>
          <button
            id="btn-kb-web"
            type="button"
            className="hw-btn kb-btn"
            onClick={() => onOpenSearch("web")}
            disabled={!value.trim()}
          >
            Web / URL
          </button>
          <button
            id="btn-kb-send"
            type="button"
            className="hw-btn kb-btn"
            onClick={() => onSendText(value)}
          >
            Send Text
          </button>
        </div>

        <div className="kb-mini-dpad" aria-label="On-screen TV keyboard navigation">
          <button type="button" className="hw-btn kb-mini-btn" onClick={() => onSendKey("KEY_LEFT", "Left")}>◀</button>
          <button type="button" className="hw-btn kb-mini-btn" onClick={() => onSendKey("KEY_UP", "Up")}>▲</button>
          <button type="button" className="hw-btn kb-mini-btn" onClick={() => onSendKey("KEY_DOWN", "Down")}>▼</button>
          <button type="button" className="hw-btn kb-mini-btn" onClick={() => onSendKey("KEY_RIGHT", "Right")}>▶</button>
          <button type="button" className="hw-btn kb-mini-btn kb-ok-mini" onClick={() => onSendKey("KEY_ENTER", "OK")}>OK</button>
          <button type="button" className="hw-btn kb-mini-btn" onClick={() => onChange("")}>Clr</button>
        </div>

        <p className="kb-tip">
          <strong>Why did &quot;a&quot; repeat before?</strong> YouTube, Netflix &amp; Prime block remote typing on Samsung TVs, so pressing Enter clicked the letter &quot;a&quot; on screen. Use <strong>YT Search</strong> / <strong>Web / URL</strong> to jump straight to results, <strong>Send Text</strong> only on Samsung Browser/Settings boxes, or steer with the mini arrows above.
        </p>
      </form>
    </div>
  );
}

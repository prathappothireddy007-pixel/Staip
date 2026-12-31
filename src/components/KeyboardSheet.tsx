"use client";

import { useEffect, useRef } from "react";

interface KeyboardSheetProps {
  value: string;
  onChange: (next: string) => void;
  liveSync: boolean;
  onToggleLiveSync: () => void;
  statusText: string;
  statusTone: "idle" | "ok" | "err";
  voiceActive: boolean;
  onDictate: () => void;
  onSend: (text: string, opts?: { end?: boolean; submit?: boolean }) => void;
  onClose: () => void;
}

export function KeyboardSheet({
  value,
  onChange,
  liveSync,
  onToggleLiveSync,
  statusText,
  statusTone,
  voiceActive,
  onDictate,
  onSend,
  onClose,
}: KeyboardSheetProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFirstRenderRef = useRef(true);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Debounced live mirror to TV IME while typing
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (!liveSync) return;
    const timer = window.setTimeout(() => {
      onSend(value, { end: false, submit: false });
    }, 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, liveSync]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSend(value, { end: true, submit: true });
  };

  const handleBackspace = () => {
    const next = value.slice(0, -1);
    onChange(next);
    if (!liveSync) {
      onSend(next, { end: false, submit: false });
    }
    inputRef.current?.focus();
  };

  const handleClear = () => {
    onChange("");
    onSend("", { end: false, submit: false });
    inputRef.current?.focus();
  };

  return (
    <div
      className="sheet-backdrop"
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
            <h2 id="kb-title">Live TV Keyboard</h2>
            <p className="kb-subtitle">English · తెలుగు · Symbols · Paste</p>
          </div>
          <div className="kb-head-actions">
            <button
              id="btn-kb-live-toggle"
              type="button"
              className={`kb-live-pill ${liveSync ? "active" : ""}`}
              onClick={onToggleLiveSync}
              aria-pressed={liveSync}
            >
              <span className="kb-live-dot" />
              Live {liveSync ? "ON" : "OFF"}
            </button>
            <button
              id="btn-kb-close"
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close live keyboard"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>

        <div className="kb-input-wrap">
          <input
            ref={inputRef}
            id="kb-input"
            type="text"
            className="kb-input"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="Type here to mirror on TV…"
            autoComplete="off"
            enterKeyHint="search"
          />
          <button
            id="btn-kb-mic"
            type="button"
            className={`kb-mic-btn ${voiceActive ? "listening" : ""}`}
            onClick={onDictate}
            aria-label="Dictate text to TV keyboard"
            title="Speak English or Telugu to type on TV"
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

        <div className="kb-action-row">
          <button id="btn-kb-clear" type="button" className="hw-btn kb-btn" onClick={handleClear}>
            Clear
          </button>
          <button id="btn-kb-backspace" type="button" className="hw-btn kb-btn" onClick={handleBackspace} aria-label="Backspace">
            ⌫
          </button>
          <button
            id="btn-kb-done"
            type="button"
            className="hw-btn kb-btn"
            onClick={() => onSend(value, { end: true, submit: false })}
          >
            Done
          </button>
          <button id="btn-kb-submit" type="submit" className="sheet-save-btn kb-submit-btn">
            Search ↵
          </button>
        </div>

        <p className="kb-tip">
          Select a text box on your TV first (Browser URL, Smart Hub search, Settings). Note: YouTube &amp; Netflix sometimes use their own custom keyboard.
        </p>
      </form>
    </div>
  );
}

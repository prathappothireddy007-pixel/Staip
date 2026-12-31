"use client";

import { useState } from "react";
import { type TvConnectionConfig } from "@/lib/tv-transport";

interface SettingsSheetProps {
  config: TvConnectionConfig;
  aiAvailable: boolean | null;
  onSave: (next: TvConnectionConfig) => void;
  onClose: () => void;
}

export function SettingsSheet({ config, aiAvailable, onSave, onClose }: SettingsSheetProps) {
  const [draft, setDraft] = useState<TvConnectionConfig>(config);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <form className="sheet-panel" onSubmit={handleSubmit}>
        <div className="sheet-head">
          <h2 id="settings-title">TV Connection & Setup</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="field">
          <label htmlFor="cfg-mode">Transport Mode</label>
          <select
            id="cfg-mode"
            value={draft.mode}
            onChange={(e) =>
              setDraft({ ...draft, mode: e.target.value as TvConnectionConfig["mode"] })
            }
          >
            <option value="simulator">Simulator (Browser / Antigravity Test)</option>
            <option value="capacitor-tizen">Real TV (Android APK · LAN wss://:8002)</option>
          </select>
        </div>

        <div className="field-grid">
          <div className="field">
            <label htmlFor="cfg-ip">TV Local IP Address</label>
            <input
              id="cfg-ip"
              type="text"
              placeholder="192.168.1.50"
              value={draft.tvIp}
              onChange={(e) => setDraft({ ...draft, tvIp: e.target.value.trim() })}
            />
          </div>
          <div className="field">
            <label htmlFor="cfg-port">Port</label>
            <input
              id="cfg-port"
              type="number"
              value={draft.tvPort}
              onChange={(e) => setDraft({ ...draft, tvPort: Number(e.target.value) || 8002 })}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="cfg-mac">TV MAC Address (for Wake-on-LAN)</label>
          <input
            id="cfg-mac"
            type="text"
            placeholder="AA:BB:CC:DD:EE:FF"
            value={draft.tvMac}
            onChange={(e) => setDraft({ ...draft, tvMac: e.target.value.trim() })}
          />
        </div>

        <div className="field">
          <label htmlFor="cfg-token">Saved Pairing Token (auto-filled after Allow)</label>
          <input
            id="cfg-token"
            type="text"
            placeholder="Auto-saved on first Allow popup"
            value={draft.pairingToken}
            onChange={(e) => setDraft({ ...draft, pairingToken: e.target.value.trim() })}
          />
        </div>

        <div className="sheet-note">
          Find IP &amp; MAC on your <strong>UA43T5450AKXXL</strong>:<br />
          <code>Settings → General → Network → Network Status → IP Settings</code>
          <br />
          <br />
          Gemini AI fallback on Vercel:{" "}
          <strong>
            {aiAvailable === null
              ? "Checked on first command"
              : aiAvailable
              ? "Active"
              : "Not configured (rules mode active)"}
          </strong>
        </div>

        <button id="btn-save-settings" type="submit" className="sheet-save-btn">
          Save Settings
        </button>
      </form>
    </div>
  );
}

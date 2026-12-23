"use client";

import type { PlatformSettings } from "@/lib/types";
import {
  ALL_LANGUAGE_OPTIONS,
  isLanguageChecked,
  toggleLanguageSelection,
} from "./types";

interface AdminSettingsTabProps {
  settings: PlatformSettings;
  onChangeSettings: (next: PlatformSettings) => void;
  busyAction: string | null;
  onSaveSettings: () => void | Promise<void>;
}

export function AdminSettingsTab({
  settings,
  onChangeSettings,
  busyAction,
  onSaveSettings,
}: AdminSettingsTabProps) {
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">CONFIGURATION</div>
          <h1>Settings</h1>
          <p className="sub">Configure active languages for isolated sandbox judging.</p>
        </div>
      </div>

      <div className="panel">
        <h3>Supported programming languages</h3>
        <p className="hint">Executed via OnlineCompiler.io isolated gVisor sandboxes.</p>
        <div className="actions">
          {ALL_LANGUAGE_OPTIONS.map((lang) => (
            <label className="checkbox-pill" key={lang}>
              <input
                type="checkbox"
                checked={isLanguageChecked(settings.supported_languages, lang)}
                onChange={(e) =>
                  onChangeSettings({
                    ...settings,
                    supported_languages: toggleLanguageSelection(
                      settings.supported_languages,
                      lang,
                      e.target.checked
                    ),
                  })
                }
              />
              {lang}
            </label>
          ))}
        </div>
        <div className="actions" style={{ marginTop: 18 }}>
          <button
            type="button"
            className="btn primary"
            onClick={onSaveSettings}
            disabled={busyAction === "save-settings"}
          >
            {busyAction === "save-settings" ? "Saving..." : "Save settings"}
          </button>
        </div>
      </div>

      <div className="panel">
        <h3>Active judging &amp; rank ladder</h3>
        <p className="hint" style={{ marginTop: 4 }}>
          Submissions are graded 100% by test cases (Easy = 5 pts, Medium = 10 pts, Hard = 15 pts; practice re-solves = 0 pts). Ranks promote automatically from total points and completed items:
        </p>
        <div className="actions" style={{ marginTop: 10, flexWrap: "wrap", gap: 8 }}>
          <span className="pill">Beginner · 0+ pts</span>
          <span className="pill">Apprentice · 40+ pts &amp; 2+ items</span>
          <span className="pill">Specialist · 100+ pts &amp; 5+ items</span>
          <span className="pill">Expert · 200+ pts &amp; 10+ items</span>
          <span className="pill">Grandmaster · 300+ pts &amp; 15+ items</span>
        </div>
      </div>
    </>
  );
}

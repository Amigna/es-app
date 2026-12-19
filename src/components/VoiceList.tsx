"use client";

import { useEffect, useState } from "react";
import { bestVoice, speak, voiceRank } from "@/lib/speech";

interface Report {
  supported: boolean;
  voices: { name: string; lang: string; local: boolean; isDefault: boolean }[];
  chosen: string | null;
  userAgent: string;
  checkedAt: string;
}

function readVoices(): Report {
  const supported = "speechSynthesis" in window;
  const voices = supported ? window.speechSynthesis.getVoices() : [];
  return {
    supported,
    voices: voices.map((v) => ({ name: v.name, lang: v.lang, local: v.localService, isDefault: v.default })),
    chosen: bestVoice(voices)?.name ?? null,
    userAgent: navigator.userAgent,
    checkedAt: new Date().toLocaleTimeString(),
  };
}

/** What the browser's speech API reports, read again as voices arrive, since some browsers load them late. */
export default function VoiceList() {
  const [report, setReport] = useState<Report | null>(null);

  useEffect(() => {
    const refresh = () => setReport(readVoices());
    refresh();
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.addEventListener("voiceschanged", refresh);
    // The same late looks the Listen buttons make, plus a longer one.
    const timers = [250, 1000, 3000, 10000].map((ms) => setTimeout(refresh, ms));
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", refresh);
      timers.forEach(clearTimeout);
    };
  }, []);

  if (!report) return <p className="text-stone-500">Checking…</p>;

  const spanish = report.voices.filter((v) => voiceRank(v.lang) !== null);
  let summary: string;
  if (!report.supported) summary = "This browser has no speech support at all, so Listen buttons can't work here.";
  else if (report.voices.length === 0) summary = "Speech is supported, but the browser reports no voices, so Listen buttons stay hidden.";
  else if (spanish.length === 0) {
    const count = report.voices.length === 1 ? "1 voice, but it doesn't" : `${report.voices.length} voices, but none`;
    summary = `The browser has ${count} speak Spanish, so Listen buttons stay hidden.`;
  }
  else summary = `Listen buttons should show here, using ${report.chosen}.`;

  return (
    <div className="space-y-4">
      <p className="rounded-xl border border-stone-200 bg-white p-4 text-lg font-medium dark:border-stone-800 dark:bg-stone-900">{summary}</p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setReport(readVoices())}
          className="h-11 rounded-xl border border-stone-300 px-5 font-medium transition hover:border-accent-600 dark:border-stone-700"
        >
          Check again
        </button>
        {report.chosen && (
          <button
            type="button"
            onClick={() => speak("Hola, ¿cómo estás?")}
            className="h-11 rounded-xl bg-accent-700 px-5 font-medium text-white transition hover:bg-accent-800"
          >
            Try the Spanish voice
          </button>
        )}
      </div>
      {report.voices.length > 0 && (
        <table className="w-full text-left text-sm">
          <thead className="text-stone-500">
            <tr>
              <th className="py-1 pr-3 font-medium">Voice</th>
              <th className="py-1 pr-3 font-medium">Language</th>
              <th className="py-1 font-medium">Where</th>
            </tr>
          </thead>
          <tbody>
            {report.voices.map((v) => (
              <tr key={`${v.name}|${v.lang}`} className={`border-t border-stone-200 dark:border-stone-800 ${v.name === report.chosen ? "font-semibold" : ""}`}>
                <td className="py-1 pr-3">
                  {v.name}
                  {v.isDefault && " (default)"}
                  {v.name === report.chosen && " ← used for Spanish"}
                </td>
                <td className="py-1 pr-3">{v.lang}</td>
                <td className="py-1">{v.local ? "On the device" : "Online"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="break-all text-sm text-stone-500">
        Browser: {report.userAgent}. Last checked {report.checkedAt}.
      </p>
    </div>
  );
}

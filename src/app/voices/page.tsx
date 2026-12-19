import type { Metadata } from "next";
import VoiceList from "@/components/VoiceList";

// A check for browsers where the Listen buttons don't show, like a car's. Not linked from anywhere.
export const metadata: Metadata = { title: "Voices on this device", robots: { index: false, follow: false } };

export default function VoicesPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">Voices on this device</h1>
      <p className="text-stone-600 dark:text-stone-400">
        Listen buttons use the voices your browser already has, and only show when one of them speaks Spanish. This lists what this browser
        reports.
      </p>
      <VoiceList />
    </div>
  );
}

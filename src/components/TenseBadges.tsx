import type { TenseId } from "@/lib/conjugation/types";
import { tenseLevel } from "@/lib/level";
import { TENSE_USE, USE_LABELS, type TenseUse } from "@/lib/tense-use";

const USE_STYLES: Record<TenseUse, string> = {
  everyday: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  common: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  less: "bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
  rare: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
};

/** The level a tense is usually taught at and how often it's used. Shared by the drill's tense picker and the verb pages. */
export default function TenseBadges({ id }: { id: TenseId }) {
  return (
    <>
      <span className="rounded border border-stone-300 px-1 text-xs font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">
        {tenseLevel(id)}
      </span>
      <span className={`rounded px-1.5 text-xs font-medium ${USE_STYLES[TENSE_USE[id].use]}`}>{USE_LABELS[TENSE_USE[id].use]}</span>
    </>
  );
}

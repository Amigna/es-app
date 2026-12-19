import { newItemOrder } from "./card-decks";
import { COMMON_COUNT } from "./drill";
import { levelInfo, type Level } from "./level";
import { saveProgress } from "./progress-queue";
import { loadToday } from "./progress-store";
import { pickToday } from "./schedule";
import { VERBS } from "./verbs";

// Works out today's review. Imported on demand, because it brings in Firebase and the word lists.

const SAVE_WAIT_MS = 5000;

/** The verbs that may be asked from their meaning at a level, or undefined for any. No level chosen counts as the most common ones. */
export function recallVerbsFor(level: Level | null): Set<string> | undefined {
  const count = level ? levelInfo(level).recallVerbs : COMMON_COUNT;
  return count === undefined ? undefined : new Set(VERBS.slice(0, count).map((v) => v.inf));
}

/** Null when nobody is signed in. */
export async function prepareToday(rare: Set<string>, level: Level | null) {
  // Answers still waiting to be saved change what's due. Offline, a write waits for the connection, so don't wait forever.
  await Promise.race([saveProgress(), new Promise((resolve) => setTimeout(resolve, SAVE_WAIT_MS))]);
  const data = await loadToday();
  return data && pickToday(data, newItemOrder(rare), { recallVerbs: recallVerbsFor(level) });
}

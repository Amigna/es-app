import { useCallback, useMemo, useSyncExternalStore } from "react";
import { TENSES, type TenseId } from "./conjugation/types";
import type { VerbPool } from "./drill";

export type Mode = "review" | "conjugation" | "vocabulary" | "flashcards" | "study" | "writing" | "listening" | "blanks" | "grammar" | "numbers";
/** Numbers drill questions: numerals to words, with a noun, words to numerals, ordinals, dates, dates with a year, times. */
export type NumberKind = "words" | "noun" | "digits" | "ordinal" | "date" | "year" | "time";
/** The largest number asked. */
export type NumberMax = 100 | 1000 | 1000000;
export const NUMBER_KINDS: NumberKind[] = ["words", "noun", "digits", "ordinal", "date", "year", "time"];
export const NUMBER_MAXES: NumberMax[] = [100, 1000, 1000000];
export type VocabKind = "toSpanish" | "toEnglish" | "gender" | "agreement";
export type WordType = "noun" | "adjective" | "adverb" | "small";
/** Phrases are flashcards only: typing a whole sentence exactly is a test of punctuation more than memory. */
export type CardType = WordType | "phrase";
export type FlashSide = "toEnglish" | "toSpanish";
/** How the verb forms drill names the verb: the Spanish infinitive, only its English meaning (recall the verb too), or either. */
export type VerbCue = "spanish" | "english" | "mixed";
/** How many questions a drill session runs. "standard" is the mode's own length (endless for some). */
export type SessionLength = "standard" | "10" | "20" | "50" | "endless";
export const SESSION_LENGTHS: SessionLength[] = ["standard", "10", "20", "50", "endless"];

/** Learning cards can also mix which side comes first. */
export type StudySide = FlashSide | "mixed";

/** Listed here so the setup screen doesn't have to load the word lists. A test keeps this in step with the data. */
export const NOUN_TOPICS = [
  "amounts",
  "animals",
  "arts",
  "body",
  "clothes",
  "countries and continents",
  "family",
  "feelings",
  "food",
  "free time",
  "home",
  "ideas",
  "money",
  "nature",
  "people",
  "places",
  "school",
  "society",
  "tech",
  "things",
  "time",
  "travel",
  "weather",
  "work",
];

export interface DrillSettings {
  mode: Mode;
  pool: VerbPool;
  tenses: TenseId[];
  kinds: VocabKind[];
  wordTypes: WordType[];
  /** Empty means every topic. */
  topics: string[];
  /** Guide slugs for the grammar drill; empty means every guide. */
  guides: string[];
  /** Which way flashcards are asked. */
  flashSide: FlashSide;
  flashTypes: CardType[];
  /** Which ways sentences are translated in the writing drill. */
  writingSides: FlashSide[];
  /** Which side of a learning card shows first. */
  studySide: StudySide;
  numberKinds: NumberKind[];
  numberMax: NumberMax;
  verbCue: VerbCue;
  length: SessionLength;
}

export const DEFAULT_SETTINGS: DrillSettings = {
  mode: "conjugation",
  pool: "common",
  tenses: ["present", "preterite", "imperfect"],
  kinds: ["toSpanish", "gender"],
  wordTypes: ["noun", "adjective", "adverb", "small"],
  topics: [],
  guides: [],
  flashSide: "toEnglish",
  flashTypes: ["noun", "adjective", "adverb", "small", "phrase"],
  writingSides: ["toEnglish", "toSpanish"],
  studySide: "mixed",
  numberKinds: ["words", "noun", "ordinal", "date", "time"],
  numberMax: 1000,
  verbCue: "spanish",
  length: "standard",
};

const MODES: Mode[] = ["review", "conjugation", "vocabulary", "flashcards", "study", "writing", "listening", "blanks", "grammar", "numbers"];
const POOLS: VerbPool[] = ["common", "irregular", "all"];
const KINDS: VocabKind[] = ["toSpanish", "toEnglish", "gender", "agreement"];
const WORD_TYPES: WordType[] = ["noun", "adjective", "adverb", "small"];
const FLASH_SIDES: FlashSide[] = ["toEnglish", "toSpanish"];
const STUDY_SIDES: StudySide[] = [...FLASH_SIDES, "mixed"];
const VERB_CUES: VerbCue[] = ["spanish", "english", "mixed"];
const CARD_TYPES: CardType[] = [...WORD_TYPES, "phrase"];
const TENSE_IDS = TENSES.map((t) => t.id);

const oneOf = <T,>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const someOf = <T,>(value: unknown, allowed: readonly T[], fallback: T[]): T[] =>
  Array.isArray(value) ? allowed.filter((a) => value.includes(a)) : fallback;

/** Saved data can be old or hand-edited, so anything unrecognized falls back to the default. */
export function parseSettings(raw: string | null): DrillSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const saved = JSON.parse(raw) as Partial<Record<keyof DrillSettings, unknown>>;
    return {
      mode: oneOf(saved.mode, MODES, DEFAULT_SETTINGS.mode),
      pool: oneOf(saved.pool, POOLS, DEFAULT_SETTINGS.pool),
      tenses: someOf(saved.tenses, TENSE_IDS, DEFAULT_SETTINGS.tenses),
      kinds: someOf(saved.kinds, KINDS, DEFAULT_SETTINGS.kinds),
      wordTypes: someOf(saved.wordTypes, WORD_TYPES, DEFAULT_SETTINGS.wordTypes),
      topics: someOf(saved.topics, NOUN_TOPICS, DEFAULT_SETTINGS.topics),
      guides: Array.isArray(saved.guides) ? saved.guides.filter((g) => typeof g === "string") : DEFAULT_SETTINGS.guides,
      flashSide: oneOf(saved.flashSide, FLASH_SIDES, DEFAULT_SETTINGS.flashSide),
      flashTypes: someOf(saved.flashTypes, CARD_TYPES, DEFAULT_SETTINGS.flashTypes),
      writingSides: someOf(saved.writingSides, FLASH_SIDES, DEFAULT_SETTINGS.writingSides),
      studySide: oneOf(saved.studySide, STUDY_SIDES, DEFAULT_SETTINGS.studySide),
      numberKinds: someOf(saved.numberKinds, NUMBER_KINDS, DEFAULT_SETTINGS.numberKinds),
      numberMax: oneOf(saved.numberMax, NUMBER_MAXES, DEFAULT_SETTINGS.numberMax),
      verbCue: oneOf(saved.verbCue, VERB_CUES, DEFAULT_SETTINGS.verbCue),
      length: oneOf(saved.length, SESSION_LENGTHS, DEFAULT_SETTINGS.length),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const KEY = "drill-settings";
const listeners = new Set<() => void>();
// Settings still work for the visit when storage is blocked.
let memory: string | null = null;

function read(): string | null {
  try {
    return localStorage.getItem(KEY) ?? memory;
  } catch {
    return memory;
  }
}

function write(value: string) {
  memory = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // Private windows can refuse storage; the in-memory copy covers this visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Reads localStorage without a hydration mismatch: the server renders defaults, then saved values take over. */
export function useDrillSettings(): [DrillSettings, (patch: Partial<DrillSettings>) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  const settings = useMemo(() => parseSettings(raw), [raw]);
  const update = useCallback(
    (patch: Partial<DrillSettings>) => write(JSON.stringify({ ...parseSettings(read()), ...patch })),
    [],
  );
  return [settings, update];
}

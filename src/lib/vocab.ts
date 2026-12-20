import adjectivesRaw from "../data/vocab/adjectives.json";
import adverbsRaw from "../data/vocab/adverbs.json";
import levelsRaw from "../data/vocab/levels.json";
import nounsRaw from "../data/vocab/nouns.json";
import phrasesRaw from "../data/vocab/phrases.json";
import placesRaw from "../data/vocab/places.json";
import smallWordsRaw from "../data/vocab/small-words.json";
import { nuclei, setStress, stressIndex } from "./conjugation/accent";
import type { Level } from "./level";
import { LEVEL_ORDER, atOrBelow } from "./level-order";

export interface Example {
  es: string;
  en: string;
}

export interface Noun {
  es: string;
  gender: "m" | "f";
  en: string;
  topic: string;
  ex: Example;
  /** Irregular plural, or the same word for lunes-type nouns. */
  plural?: string;
  /** El before a feminine noun with stressed a (el agua), los for words used in the plural (los lentes), or the shown article where gender is no drill: el dentista is also la dentista. */
  article?: string;
  /** Shown on the browse page, for words that mean something else in some countries. */
  note?: string;
  /**
   * Where this is the usual word for its meaning, for regional words like guagua or heladera. Left off for words used
   * everywhere, and for warnings like "vulgar in Cuba", which say where to avoid a word, not where it's used.
   */
  where?: Region[];
}

/** The values `where` can take. Central America is for words used across much of it, where each country can't be vouched for. */
export const REGIONS = [
  "Argentina",
  "Bolivia",
  "Chile",
  "Colombia",
  "Costa Rica",
  "Cuba",
  "Dominican Republic",
  "Ecuador",
  "El Salvador",
  "Guatemala",
  "Honduras",
  "Mexico",
  "Nicaragua",
  "Panama",
  "Paraguay",
  "Peru",
  "Puerto Rico",
  "Spain",
  "Uruguay",
  "Venezuela",
  "Central America",
] as const;
export type Region = (typeof REGIONS)[number];

export interface Adjective {
  es: string;
  en: string;
  ex: Example;
  /** Feminine form when it isn't just -o -> -a or unchanged: trabajadora. */
  feminine?: string;
  /** Only ever said of women, like embarazada: kept out of the agreement drill, which would ask for embarazados. */
  feminineOnly?: boolean;
}

export interface Adverb {
  es: string;
  en: string;
  ex: Example;
}

/** Prepositions, conjunctions, pronouns, question words, articles and numbers. */
export interface SmallWord {
  es: string;
  en: string;
  topic: string;
  ex: Example;
  note?: string;
  /** Other forms, shown when browsing: esta, estos, estas, or "plural sus". */
  forms?: string;
  /**
   * Other Spanish answers accepted when this word is asked from English: contra for "against, opposed to".
   * Picked by hand, since matching glosses also pairs words that aren't swappable, like ante and antes de for "before".
   */
  also?: string[];
}

/** The spellings in a small word's forms, without the "plural" label: "plural sus" -> ["sus"]. */
export const smallWordForms = (w: SmallWord): string[] =>
  (w.forms ?? "")
    .split(",")
    .map((f) => f.trim().replace(/^plural /, ""))
    .filter(Boolean);

export interface Phrase {
  es: string;
  en: string;
  topic: string;
  note?: string;
  /** Countries where the phrase is mostly heard, like a noun's `where`. Left off for phrases used everywhere. */
  where?: Region[];
}

export const NOUNS = nounsRaw as Noun[];
export const ADJECTIVES = adjectivesRaw as Adjective[];
export const ADVERBS = adverbsRaw as Adverb[];
export const SMALL_WORDS = smallWordsRaw as SmallWord[];
export const PHRASES = phrasesRaw as Phrase[];

/** Cities and landmarks in the readings. Lookup only: a place name isn't worth drilling, so they never reach a drill. */
export interface Place {
  es: string;
  en: string;
}
export const PLACES = placesRaw as Place[];

/** The lists that have levels. Phrases don't: they're everyday expressions, open to everyone. */
export type LeveledType = "noun" | "adjective" | "adverb" | "small";

// Judged by frequency and by the topics beginners learn first, from levels.json. Each level includes the ones before.
const WORD_LEVELS = levelsRaw as Record<LeveledType, Record<Level, string[]>>;
const levelOf = new Map(
  Object.entries(WORD_LEVELS).flatMap(([type, levels]) =>
    Object.entries(levels).flatMap(([level, words]) => words.map((es) => [`${type}|${es}`, level as Level] as const)),
  ),
);

/** Words missing from levels.json count as the hardest, so a new word never lands in a beginner's drill by accident. */
export const wordLevel = (type: LeveledType, es: string): Level => levelOf.get(`${type}|${es}`) ?? "B2";

/** Whether a word is at or below the level. With no level, every word is. */
export const upToLevel = (level: Level | null | undefined, type: LeveledType, es: string): boolean =>
  atOrBelow(wordLevel(type, es), level);

/** For sorting easiest first. */
export const levelRank = (type: LeveledType, es: string): number => LEVEL_ORDER.indexOf(wordLevel(type, es));

/** Regular plural, keeping the stress on the same syllable: joven -> jóvenes, camión -> camiones, lápiz -> lápices. */
export function pluralOf(word: string): string {
  if (/[aeiouáéó]$/.test(word)) return word + "s";
  const stress = stressIndex(word);
  // Unstressed final -s doesn't change: el lunes, los lunes; gratis.
  if (word.endsWith("s") && stress < nuclei(word).length - 1) return word;
  const stem = word.endsWith("z") ? word.slice(0, -1) + "c" : word;
  return setStress(stem + "es", stress);
}

export const nounPlural = (n: Noun) => n.plural ?? pluralOf(n.es);
export const nounArticle = (n: Noun) => n.article ?? (n.gender === "m" ? "el" : "la");
export const isPluralOnly = (n: Noun) => /^l[ao]s$/.test(nounArticle(n));

export const GEO_TOPIC = "countries and continents";
/**
 * Countries, continents and regions are names: capitalized, with no plural, and without an article unless the name usually
 * takes one (la India, el Caribe), which goes in `article`. They still have a gender, which adjectives agree with:
 * Colombia es preciosa.
 */
export const isGeoName = (n: Noun) => n.topic === GEO_TOPIC;
/** The noun as it's shown and spoken: la casa, los lentes, México. */
export const nounHeadword = (n: Noun) => (isGeoName(n) && !n.article ? n.es : `${nounArticle(n)} ${n.es}`);
/** Whether the noun has a plural worth showing. */
export const hasPlural = (n: Noun) => !isPluralOnly(n) && !isGeoName(n);
/** Whether "el or la?" is a fair question: not when the article is fixed (el agua, el dentista), plural-only, or a place name. */
export const inGenderDrill = (n: Noun) => !n.article && !isPluralOnly(n) && !isGeoName(n);

/** Masculine, feminine, masculine plural, feminine plural. */
export function adjectiveForms(a: Adjective): [string, string, string, string] {
  const feminine = a.feminine ?? (a.es.endsWith("o") ? a.es.slice(0, -1) + "a" : a.es);
  return [a.es, feminine, pluralOf(a.es), pluralOf(feminine)];
}

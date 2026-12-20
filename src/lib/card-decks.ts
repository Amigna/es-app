import { alsoAccepted, conjugate } from "./conjugation/engine";
import { TENSES, type TenseId } from "./conjugation/types";
import { COMMON_COUNT, CORE_TENSES, conjugationCard, englishAnswers, makeQuestion, recallCard, personLabel, rareKey, tenseTable, verbForms, verbTrack, type Card } from "./drill";
import type { CardType, FlashSide, StudySide, VocabKind, WordType } from "./drill-settings";
import { shuffled } from "./quiz";
import { lessNaturalVariants } from "./usage-notes";
import { blankOut, findForm, sentencesFor, type SentenceBank } from "./sentences";
import { VERBS, findVerb, type Verb } from "./verbs";
import type { Level } from "./level";
import {
  ADJECTIVES,
  ADVERBS,
  NOUNS,
  PHRASES,
  SMALL_WORDS,
  adjectiveForms,
  inGenderDrill,
  levelRank,
  nounArticle,
  nounHeadword,
  smallWordForms,
  upToLevel,
  type Adjective,
  type Example,
  type Noun,
  type Phrase,
  type SmallWord,
} from "./vocab";

// Decks for the vocabulary and fill-in-the-blank drills. Imported on demand because it pulls in the word lists.

export interface VocabOptions {
  kinds: VocabKind[];
  wordTypes: WordType[];
  /** Noun topics to include; empty means all of them. */
  topics: string[];
  /** Only words at or below this level; none means every word. */
  level?: Level | null;
}

type Random = () => number;
const pick = <T,>(list: T[], random: Random): T => list[Math.floor(random() * list.length)];

interface Word {
  es: string;
  en: string;
  type: CardType;
  accepted: string[];
  shown: string;
  ex?: Example;
  note?: string;
  gender?: "m" | "f";
}

const nounWord = (n: Noun): Word => ({
  es: n.es,
  en: n.en,
  type: "noun",
  gender: n.gender,
  accepted: [...new Set([n.es, nounHeadword(n)])],
  shown: nounHeadword(n),
  ex: n.ex,
  note: n.note,
});

const plainWord =
  (type: CardType) =>
  (w: { es: string; en: string; ex?: Example; note?: string }): Word => ({ es: w.es, en: w.en, type, accepted: [w.es], shown: w.es, ex: w.ex, note: w.note });

/** A small word, taking its `also` answers too: contra for "against, opposed to". */
const smallWord = (w: SmallWord): Word => ({ ...plainWord("small")(w), accepted: [w.es, ...(w.also ?? [])] });

/** Bonita is as right as bonito for "pretty", so the feminine is accepted too. The list's masculine form is shown. */
const adjectiveWord = (a: Adjective): Word => ({ ...plainWord("adjective")(a), accepted: [...new Set(adjectiveForms(a).slice(0, 2))] });

/** A phrase's note with where it's heard, since cards don't show `where` on its own: "Informal. Used in Mexico." */
export function phraseNote(phrase: Phrase): string | undefined {
  if (!phrase.where) return phrase.note;
  const used = `Used in ${phrase.where.join(", ")}.`;
  if (!phrase.note) return used;
  return `${phrase.note}${/[.!?…]$/.test(phrase.note) ? "" : "."} ${used}`;
}

const phraseWord = (p: Phrase): Word => ({ ...plainWord("phrase")(p), note: phraseNote(p) });

const CHOICES = 4;

/**
 * A phrase as a multiple-choice question, for review: phrases have no single typed answer, and grading yourself on a
 * flashcard flatters. The wrong options are other phrases, from the same topic first so they're plausible. It shares
 * its item with the phrase's flashcard, so either one moves the same schedule.
 */
export function phraseChoiceCard(phrase: Phrase, side: FlashSide, random: Random = Math.random): Card {
  const toEnglish = side === "toEnglish";
  const text = (p: Phrase) => (toEnglish ? p.en : p.es);
  const answer = text(phrase);
  const others = PHRASES.filter((p) => text(p) !== answer);
  const same = shuffled(others.filter((p) => p.topic === phrase.topic), random);
  const rest = shuffled(others.filter((p) => p.topic !== phrase.topic), random);
  const wrong = [...new Set([...same, ...rest].map(text))].slice(0, CHOICES - 1);
  return {
    id: `choice:${side}:phrase:${phrase.es}`,
    badge: "Phrase",
    title: toEnglish ? phrase.es : phrase.en,
    titleIsSpanish: toEnglish,
    ask: toEnglish ? "What does it mean?" : "How do you say it in Spanish?",
    answers: [answer],
    shown: answer,
    choices: shuffled([answer, ...wrong], random),
    ...(phraseNote(phrase) ? { explain: phraseNote(phrase) } : {}),
    track: vocabTrack("phrase", phrase.es, side),
  };
}

/** Includes the word type because some spellings are two words: mañana is both "morning" and "tomorrow". */
const vocabTrack = (type: CardType, es: string, kind: VocabKind) => ({ item: `vocab:${type}:${es}:${kind}` });

const allWords = () => [
  ...NOUNS.map(nounWord),
  ...ADJECTIVES.map(adjectiveWord),
  ...ADVERBS.map(plainWord("adverb")),
  ...SMALL_WORDS.map(smallWord),
];

const FORM_NAMES = ["masculine singular", "feminine singular", "masculine plural", "feminine plural"];

/** Adjectives worth drilling: ones where the forms actually differ, and all four make sense (no embarazados). */
const agreeingAdjectives = () => ADJECTIVES.filter((a) => !a.feminineOnly && new Set(adjectiveForms(a)).size > 1);

function toSpanishCard(word: Word, everyWord: Word[]): Card {
  // Any word sharing a core meaning is correct: "bus" can't tell the learner whether autobús or guagua is meant.
  // Small words are the exception: "you (formal)" can't take tú, and the gloss is what tells them apart.
  // A gloss that names a gender, like "cousin (female)", asks for that one: primo isn't right for it.
  const meanings = englishAnswers(word.en);
  const gender = /\((?:fe)?male\)/.test(word.en) ? word.gender : undefined;
  const sameMeaning = everyWord.filter((w) =>
    word.type === "small"
      ? w.type === "small" && w.en === word.en
      : englishAnswers(w.en).some((m) => meanings.includes(m)) && !(gender && w.gender && w.gender !== gender),
  );
  return {
    id: `es:${word.es}`,
    badge: "English to Spanish",
    title: word.en,
    titleIsSpanish: false,
    ask: "In Spanish",
    answers: sameMeaning.flatMap((w) => w.accepted),
    shown: word.shown,
    track: vocabTrack(word.type, word.es, "toSpanish"),
    lookalikes: allSpellings(),
    ...(word.ex ? { missedExample: word.ex } : {}),
    ...(word.type === "noun" && word.shown !== word.es ? { articleHint: true } : {}),
  };
}

let spellings: string[] | null = null;

/** Every word in the lists, built once and shared by every card: papa is a word, so it isn't a slip for papá. */
function allSpellings(): string[] {
  spellings ??= [
    ...NOUNS.map((n) => n.es),
    ...ADJECTIVES.flatMap(adjectiveForms),
    ...ADVERBS.map((a) => a.es),
    ...SMALL_WORDS.flatMap((w) => [w.es, ...smallWordForms(w)]),
  ].filter(Boolean);
  return spellings;
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** Number glosses also take the digits: 19 is as right as nineteen for diecinueve. */
const DIGITS: Record<string, string[]> = {
  ...Object.fromEntries(ONES.map((w, i) => [w, [String(i)]])),
  ...Object.fromEntries(TENS.map((w, i) => [w, [String(20 + i * 10)]])),
  hundred: ["100"],
  "one hundred": ["100"],
  thousand: ["1000", "1,000"],
  "one thousand": ["1000", "1,000"],
};

function toEnglishCard(word: Word, everyWord: Word[]): Card {
  // The card shows only the spelling, so every word spelled the same counts: mañana is "tomorrow" as well as "morning".
  const answers = everyWord.filter((w) => w.es === word.es).flatMap((w) => englishAnswers(w.en));
  return {
    id: `en:${word.es}`,
    badge: "Spanish to English",
    title: word.es,
    titleIsSpanish: true,
    ask: "In English",
    answers: [...new Set([...answers, ...answers.flatMap((a) => DIGITS[a] ?? [])])],
    shown: word.en,
    english: true,
    track: vocabTrack(word.type, word.es, "toEnglish"),
    ...(word.ex ? { missedExample: word.ex } : {}),
  };
}

function genderCard(noun: Noun): Card {
  return {
    id: `gender:${noun.es}`,
    badge: "Noun gender",
    title: noun.es,
    titleIsSpanish: true,
    subtitle: noun.en,
    ask: "Which article?",
    answers: [nounArticle(noun)],
    shown: `${nounArticle(noun)} ${noun.es}`,
    choices: ["el", "la"],
    track: vocabTrack("noun", noun.es, "gender"),
  };
}

function agreementCard(adjective: Adjective, random: Random): Card {
  const forms = adjectiveForms(adjective);
  const slot = Math.floor(random() * forms.length);
  return {
    id: `agree:${adjective.es}:${slot}`,
    badge: "Adjective agreement",
    form: { label: FORM_NAMES[slot], gender: slot % 2 === 0 ? "m" : "f" },
    title: adjective.es,
    titleIsSpanish: true,
    subtitle: adjective.en,
    ask: `Change the ending, don't translate: ${FORM_NAMES[slot]}`,
    answers: [forms[slot]],
    shown: forms[slot],
    // Typing the meaning is the usual slip on a quick review, so say what the card wanted.
    wrongNotes: [{ answers: englishAnswers(adjective.en), note: `This one asks for a form, not a translation: ${adjective.es} made ${FORM_NAMES[slot]}.` }],
    track: vocabTrack("adjective", adjective.es, "agreement"),
  };
}

export function vocabDeck({ kinds, wordTypes, topics, level }: VocabOptions, random: Random = Math.random): () => Card | null {
  const has = (type: WordType) => wordTypes.includes(type);
  const leveled = <T extends { es: string }>(type: WordType, list: T[]) => (has(type) ? list.filter((w) => upToLevel(level, type, w.es)) : []);
  const nouns = leveled("noun", NOUNS).filter((n) => topics.length === 0 || topics.includes(n.topic));
  const adjectives = leveled("adjective", ADJECTIVES);
  const adverbs = leveled("adverb", ADVERBS);
  const smallWords = leveled("small", SMALL_WORDS);

  const words = [
    ...nouns.map(nounWord),
    ...adjectives.map(adjectiveWord),
    ...adverbs.map(plainWord("adverb")),
    ...smallWords.map(smallWord),
  ];
  const everyWord = allWords();
  const genderNouns = nouns.filter(inGenderDrill);
  const agreeing = has("adjective") ? agreeingAdjectives().filter((a) => upToLevel(level, "adjective", a.es)) : [];

  // Drop question types with nothing to ask, e.g. noun gender with only adverbs selected.
  const usable = kinds.filter((k) => {
    if (k === "gender") return genderNouns.length > 0;
    if (k === "agreement") return agreeing.length > 0;
    return words.length > 0;
  });

  return () => {
    if (usable.length === 0) return null;
    const kind = pick(usable, random);
    if (kind === "toSpanish") return toSpanishCard(pick(words, random), everyWord);
    if (kind === "toEnglish") return toEnglishCard(pick(words, random), everyWord);
    if (kind === "gender") return genderCard(pick(genderNouns, random));
    return agreementCard(pick(agreeing, random), random);
  };
}

/** Shares its item with the typed question, so either one moves the same schedule. */
function flashcard(word: Word, side: FlashSide): Card {
  const toEnglish = side === "toEnglish";
  const shown = toEnglish ? word.en : word.shown;
  return {
    id: `flash:${side}:${word.type}:${word.es}`,
    badge: "Flashcard",
    title: toEnglish ? word.shown : word.en,
    titleIsSpanish: toEnglish,
    ask: toEnglish ? "What does it mean?" : "How do you say it in Spanish?",
    answers: [shown],
    shown,
    english: toEnglish,
    flashcard: { example: word.ex, note: word.note },
    track: vocabTrack(word.type, word.es, side),
  };
}

export interface FlashcardOptions {
  side: FlashSide;
  types: CardType[];
  /** Noun topics to include; empty means all of them. */
  topics: string[];
  /** Only words at or below this level; none means every word. Phrases are always included. */
  level?: Level | null;
}

function chosenWords(types: CardType[], topics: string[], level: Level | null | undefined): Word[] {
  const has = (type: CardType) => types.includes(type);
  const leveled = <T extends { es: string }>(type: WordType, list: T[]) => (has(type) ? list.filter((w) => upToLevel(level, type, w.es)) : []);
  return [
    ...leveled("noun", NOUNS)
      .filter((n) => topics.length === 0 || topics.includes(n.topic))
      .map(nounWord),
    ...leveled("adjective", ADJECTIVES).map(adjectiveWord),
    ...leveled("adverb", ADVERBS).map(plainWord("adverb")),
    ...leveled("small", SMALL_WORDS).map(smallWord),
    ...(has("phrase") ? PHRASES.map(phraseWord) : []),
  ];
}

/** Each chosen word once, in random order. The deck runs out, which ends the session. */
export function flashcardDeck({ side, types, topics, level }: FlashcardOptions, random: Random = Math.random): () => Card | null {
  const order = shuffled(chosenWords(types, topics, level), random);
  let next = 0;
  return () => (next < order.length ? flashcard(order[next++], side) : null);
}

const TYPE_NAMES: Record<CardType, string> = { noun: "Noun", adjective: "Adjective", adverb: "Adverb", small: "Small word", phrase: "Phrase" };

/** A card to flip with nothing graded or saved. Either side can come first. */
export interface StudyCard {
  id: string;
  type: string;
  front: { text: string; spanish: boolean };
  back: { text: string; spanish: boolean };
  example?: Example;
  note?: string;
}

export interface StudyOptions {
  side: StudySide;
  types: CardType[];
  /** Noun topics to include; empty means all of them. */
  topics: string[];
  /** Only words at or below this level; none means every word. Phrases are always included. */
  level?: Level | null;
}

/** Every chosen word in random order. The learner pages through them, so the whole list is handed over. */
export function studyCards({ side, types, topics, level }: StudyOptions, random: Random = Math.random): StudyCard[] {
  return shuffled(chosenWords(types, topics, level), random).map((word) => {
    const spanish = { text: word.shown, spanish: true };
    const english = { text: word.en, spanish: false };
    const spanishFirst = side === "mixed" ? random() < 0.5 : side === "toEnglish";
    return {
      id: `study:${word.type}:${word.es}`,
      type: TYPE_NAMES[word.type],
      front: spanishFirst ? spanish : english,
      back: spanishFirst ? english : spanish,
      example: word.ex,
      note: word.note,
    };
  });
}

// In me gustan los perros, the subject is the dogs. "ellos / ustedes" reads as "they like", so these say what they agree with.
const LIKE_GUSTAR = new Set(["gustar", "encantar", "interesar", "importar", "molestar", "faltar", "doler"]);

function agreesWithThing(inf: string, person: number): string | null {
  if (!LIKE_GUSTAR.has(inf)) return null;
  return person === 2 ? "agreeing with one thing" : person === 4 ? "agreeing with more than one thing" : null;
}

/** The example sentence with its verb removed, or null when the tense has no usable sentence. */
export function blankCard(bank: SentenceBank, verb: Verb, tense: TenseId, random: Random = Math.random): Card | null {
  const sentences = sentencesFor(bank, verb.inf, tense);
  if (sentences.length === 0) return null;
  const sentence = pick(sentences, random);
  const conjugation = conjugate(verb);
  const form = conjugation.tenses[tense]?.forms[sentence.person];
  const hit = form ? findForm(sentence.es, form) : null;
  if (!hit) return null;
  const meta = TENSES.find((t) => t.id === tense)!;
  const answer = sentence.es.slice(hit.start, hit.end);
  const person = agreesWithThing(verb.inf, sentence.person) ?? personLabel(tense, sentence.person);
  return {
    id: `blank:${verb.inf}:${tense}:${sentence.person}`,
    badge: meta.name,
    context: meta.hint,
    person,
    title: blankOut(sentence.es, form!),
    titleIsSpanish: true,
    subtitle: sentence.en,
    sentence: sentence.es,
    ask: `${verb.inf}, ${person}`,
    answers: [answer, ...alsoAccepted(conjugation, answer)],
    shown: answer.toLowerCase(),
    table: tenseTable(verb, tense, sentence.person, sentences, sentence),
    track: verbTrack(verb.inf, tense),
    lookalikes: verbForms(verb),
  };
}

/** Cards built from a verb and tense, which can come back null for a tense with no sentence. */
function sentenceDeck(verbs: Verb[], tenses: TenseId[], build: (verb: Verb, tense: TenseId) => Card | null, random: Random): () => Card | null {
  return () => {
    if (verbs.length === 0 || tenses.length === 0) return null;
    // Rare tenses have no sentence, so a random pick can miss.
    for (let i = 0; i < 40; i++) {
      const card = build(pick(verbs, random), pick(tenses, random));
      if (card) return card;
    }
    for (const verb of verbs) {
      for (const tense of tenses) {
        const card = build(verb, tense);
        if (card) return card;
      }
    }
    return null;
  };
}

export function blankDeck(bank: SentenceBank, verbs: Verb[], tenses: TenseId[], random: Random = Math.random): () => Card | null {
  return sentenceDeck(verbs, tenses, (verb, tense) => blankCard(bank, verb, tense, random), random);
}

/**
 * Practice on one verb, from its page or a weak spot: verb forms and fill in the blank in turn, with no question asked
 * twice. One verb only has 30 core forms, so random picks would repeat a lot. Fewer than `size` if it runs out.
 */
export function verbPracticeDeck(verb: Verb, bank: SentenceBank, tenses: TenseId[], rare: Set<string>, size: number, random: Random = Math.random): () => Card | null {
  const kinds = [
    () => {
      const q = makeQuestion([verb], tenses, rare, random);
      return q && conjugationCard(q, sentencesFor(bank, q.verb.inf, q.tense));
    },
    blankDeck(bank, [verb], tenses, random),
  ];
  const cards = new Map<string, Card>();
  // The prompt counts too, since a verb's sentences for one person share an ID.
  for (let tries = 0; cards.size < size && tries < size * 8; tries++) {
    const card = kinds[tries % kinds.length]();
    if (!card) continue;
    const key = `${card.id}|${card.title}`;
    if (!cards.has(key)) cards.set(key, card);
  }
  const left = [...cards.values()];
  return () => left.shift() ?? null;
}

// Not before a word that leans on the pronoun: Ella y yo, Yo mismo, Ellos dos.
const SUBJECT = /^([¿¡]?)(yo|tú|él|ella|usted|nosotros|nosotras|ellos|ellas|ustedes) (?!(?:y|e|o|ni|mism[oa]s?|dos|tres|tod[oa]s|sol[oa]s?),? )(\S)/i;
/** Who a form could be for, by person. */
const WHO = [["yo"], ["tú"], ["él", "ella", "usted"], ["nosotros"], ["ellos", "ellas", "ustedes"]];
const PERSON_OF: Record<string, number> = { yo: 0, tú: 1, él: 2, ella: 2, usted: 2, nosotros: 3, nosotras: 3, ellos: 4, ellas: 4, ustedes: 4 };

/**
 * Spanish usually leaves out a subject pronoun, so a sentence starting with one is also right without it. When the
 * form is shared with another person (yo and él in llegaba), the answer says why the pronoun helps.
 */
function withoutPronoun(answers: string[], verb: Verb, tense: TenseId, person: number) {
  const dropped = answers.flatMap((a) => {
    const m = a.match(SUBJECT);
    return m ? [a.replace(SUBJECT, (_, mark: string, _p: string, next: string) => mark + next.toUpperCase())] : [];
  }).filter((a) => !answers.includes(a));
  if (!dropped.length) return { extra: [] };
  const forms = conjugate(verb).tenses[tense]?.forms ?? [];
  const form = forms[person];
  const sharing = forms.flatMap((f, p) => (f && f === form ? [p] : []));
  // The pronoun may belong to another verb, like yo in Yo quería que se llamara Rosa; then there's nothing to say.
  const pronoun = answers[0].match(SUBJECT)?.[2]?.toLowerCase();
  if (!form || sharing.length < 2 || !pronoun || PERSON_OF[pronoun] !== person) return { extra: dropped };
  const people = sharing.flatMap((p) => WHO[p]);
  const who = `${people.slice(0, -1).join(", ")} or ${people.at(-1)}`;
  const note = `This works, but ${form} could be ${who}, so ${pronoun} makes it clear who it is.`;
  return { extra: dropped, note: { answers: dropped, note } };
}

/**
 * Nosotros forms of -ar and -ir verbs are the same in the present and the preterite (vivimos, hablamos), so a Spanish
 * sentence in one could be read as the other. The answer says which tense the card is, since the form can't.
 */
function sharedTenseNote(verb: Verb, tense: TenseId, person: number): string | undefined {
  if (tense !== "present" && tense !== "preterite") return undefined;
  const tenses = conjugate(verb).tenses;
  const present = tenses.present?.forms[person];
  if (!present || present !== tenses.preterite?.forms[person]) return undefined;
  return `${present} is the same in the present and the preterite, so it could be either. This card is in the ${tense}.`;
}

/** One saved item per direction: translations aren't scheduled, so there's nothing to keep per sentence. */
export function writingCard(bank: SentenceBank, verb: Verb, tense: TenseId, side: FlashSide, random: Random = Math.random): Card | null {
  const sentences = sentencesFor(bank, verb.inf, tense);
  if (sentences.length === 0) return null;
  const sentence = pick(sentences, random);
  const toEnglish = side === "toEnglish";
  const shown = toEnglish ? sentence.en : sentence.es;
  // The sentence's own translation is the one shown; `alt` and `altEs` list others that are just as good.
  const answers = [shown, ...((toEnglish ? sentence.alt : sentence.altEs) ?? [])];
  const pronounless = toEnglish ? { extra: [] } : withoutPronoun(answers, verb, tense, sentence.person);
  // Understood but less natural, like hablaron a la maestra: accepted, with a note on the better way.
  const looser = toEnglish ? [] : answers.flatMap(lessNaturalVariants).filter((v) => !answers.includes(v.answer));
  const rightNotes = [
    ...("note" in pronounless && pronounless.note ? [pronounless.note] : []),
    ...looser.flatMap((v) => (v.note ? [{ answers: [v.answer], note: v.note }] : [])),
  ];
  return {
    id: `write:${side}:${verb.inf}:${tense}:${sentence.person}`,
    badge: toEnglish ? "Spanish to English" : "English to Spanish",
    context: TENSES.find((t) => t.id === tense)!.name,
    title: toEnglish ? sentence.es : sentence.en,
    titleIsSpanish: toEnglish,
    ask: toEnglish ? "Write it in English" : "Write it in Spanish",
    answers: [...answers, ...pronounless.extra, ...looser.map((v) => v.answer)],
    ...(rightNotes.length ? { rightNotes } : {}),
    ...(toEnglish && sharedTenseNote(verb, tense, sentence.person) ? { explain: sharedTenseNote(verb, tense, sentence.person) } : {}),
    shown,
    english: toEnglish,
    writing: true,
    track: { item: `writing:${side}` },
    ...(toEnglish ? {} : { lookalikes: verbForms(verb) }),
  };
}

export function writingDeck(bank: SentenceBank, verbs: Verb[], tenses: TenseId[], sides: FlashSide[], random: Random = Math.random): () => Card | null {
  if (sides.length === 0) return () => null;
  return sentenceDeck(verbs, tenses, (verb, tense) => writingCard(bank, verb, tense, pick(sides, random), random), random);
}

/** A spoken number can be typed as a word or as digits, so those sentences are left out. */
const dictationSentences = (bank: SentenceBank, inf: string, tense: TenseId) => sentencesFor(bank, inf, tense).filter((s) => !/\d/.test(s.es));

/** One saved item for all of dictation: like writing, the sentences aren't scheduled. */
export function dictationCard(bank: SentenceBank, verb: Verb, tense: TenseId, random: Random = Math.random): Card | null {
  const sentences = dictationSentences(bank, verb.inf, tense);
  if (sentences.length === 0) return null;
  const sentence = pick(sentences, random);
  return {
    id: `listen:${verb.inf}:${tense}:${sentence.person}`,
    badge: "Dictation",
    context: TENSES.find((t) => t.id === tense)!.name,
    title: "Listen, then type what you hear",
    titleIsSpanish: false,
    ask: "In Spanish, as you heard it",
    answers: [sentence.es],
    shown: sentence.es,
    dictation: { en: sentence.en },
    track: { item: "listening:dictation" },
    lookalikes: verbForms(verb),
  };
}

export function dictationDeck(bank: SentenceBank, verbs: Verb[], tenses: TenseId[], random: Random = Math.random): () => Card | null {
  return sentenceDeck(verbs, tenses, (verb, tense) => dictationCard(bank, verb, tense, random), random);
}

function vocabReviewCard(type: string, es: string, kind: string, random: Random): Card | null {
  if (type === "phrase") {
    const phrase = PHRASES.find((p) => p.es === es);
    return phrase ? flashcard(phraseWord(phrase), kind === "toSpanish" ? "toSpanish" : "toEnglish") : null;
  }
  const noun = type === "noun" ? NOUNS.find((n) => n.es === es) : undefined;
  const adjective = type === "adjective" ? ADJECTIVES.find((a) => a.es === es) : undefined;
  if (kind === "agreement") return adjective && agreeingAdjectives().includes(adjective) ? agreementCard(adjective, random) : null;
  if (kind === "gender") return noun ? genderCard(noun) : null;
  const everyWord = allWords();
  const word = everyWord.find((w) => w.type === type && w.es === es);
  if (!word) return null;
  return kind === "toSpanish" ? toSpanishCard(word, everyWord) : toEnglishCard(word, everyWord);
}

/**
 * The same word asked the other way round, for a missed word to come back as: English to Spanish after Spanish to
 * English, and the reverse. A flashcard gives a flashcard. Null for anything that isn't a word's meaning, like gender.
 */
export function otherWay(card: Card): Card | null {
  const [source, type, es, kind] = card.track?.item.split(":") ?? [];
  if (source !== "vocab" || (kind !== "toEnglish" && kind !== "toSpanish")) return null;
  const side = kind === "toEnglish" ? "toSpanish" : "toEnglish";
  if (type === "phrase" && !card.flashcard) {
    const phrase = PHRASES.find((p) => p.es === es);
    return phrase ? phraseChoiceCard(phrase, side) : null;
  }
  if (!card.flashcard || type === "phrase") return vocabReviewCard(type, es, side, Math.random);
  const word = allWords().find((w) => w.type === type && w.es === es);
  return word ? flashcard(word, side) : null;
}

/**
 * A card for one word from a hand-picked list, like a course chapter's, written `type:es`. A flashcard shares its item
 * with the typed question, as in the flashcard drill. Null when the word is no longer in the lists, or the question
 * doesn't fit it: gender is only for nouns, agreement only for adjectives, and phrases are flashcards only.
 */
export function listedWordCard(id: string, kind: "flashcard" | "toSpanish" | "gender" | "agreement", random: Random = Math.random): Card | null {
  const [type, es] = id.split(":");
  if (type === "phrase") return kind === "flashcard" ? vocabReviewCard(type, es, "toEnglish", random) : null;
  if (kind === "gender") {
    const noun = type === "noun" ? NOUNS.find((n) => n.es === es) : undefined;
    return noun && inGenderDrill(noun) ? genderCard(noun) : null;
  }
  if (kind === "agreement") {
    const adjective = type === "adjective" ? agreeingAdjectives().find((a) => a.es === es) : undefined;
    return adjective ? agreementCard(adjective, random) : null;
  }
  if (kind === "toSpanish") return vocabReviewCard(type, es, "toSpanish", random);
  const word = allWords().find((w) => w.type === type && w.es === es);
  return word ? flashcard(word, "toEnglish") : null;
}

/**
 * Rebuilds a card from a saved item ID, or null when its verb or word is no longer in the data. `recall` asks a verb
 * tense from the verb's meaning, for ones already well learned (see RECALL_STABILITY).
 */
export function reviewCard(item: string, bank: SentenceBank, rare: Set<string>, random: Random = Math.random, recall = false): Card | null {
  const [source, ...parts] = item.split(":");
  if (source === "vocab" && parts[0] === "phrase") {
    const phrase = PHRASES.find((p) => p.es === parts[1]);
    return phrase ? phraseChoiceCard(phrase, parts[2] === "toSpanish" ? "toSpanish" : "toEnglish", random) : null;
  }
  if (source === "vocab") return vocabReviewCard(parts[0], parts[1], parts[2], random);
  if (source !== "verb") return null;
  const [inf, tense] = parts as [string, TenseId];
  const verb = findVerb(inf);
  if (verb?.inf !== inf) return null;
  const question = makeQuestion([verb], [tense], rare, random);
  if (!question) return null;
  if (recall) return recallCard(question, sentencesFor(bank, inf, tense), VERBS);
  // Either kind of question works the same item, so mix them.
  const blank = random() < 0.5 ? blankCard(bank, verb, tense, random) : null;
  return blank ?? conjugationCard(question, sentencesFor(bank, inf, tense));
}

/** Skips anything that can't be rebuilt, so one removed word doesn't end the session. */
export function reviewDeck(items: string[], bank: SentenceBank, rare: Set<string>, random: Random = Math.random, recall: ReadonlySet<string> = new Set()): () => Card | null {
  let next = 0;
  return () => {
    while (next < items.length) {
      const item = items[next++];
      const card = reviewCard(item, bank, rare, random, recall.has(item));
      if (card) return card;
    }
    return null;
  };
}

/** Haber has no commands, for example, and that isn't marked rare because there's nothing to mark. */
const drillable = (verb: Verb, tense: TenseId, rare: Set<string>) =>
  !rare.has(rareKey(verb.inf, tense)) && !!conjugate(verb).tenses[tense]?.forms.some(Boolean);

function verbItems(rare: Set<string>): string[] {
  const otherTenses = TENSES.map((t) => t.id).filter((t) => !CORE_TENSES.includes(t));
  const common = VERBS.slice(0, COMMON_COUNT);
  const rest = VERBS.slice(COMMON_COUNT);
  const stages: [Verb[], TenseId[]][] = [
    [common, CORE_TENSES],
    [rest, CORE_TENSES],
    [VERBS, otherTenses],
  ];
  return stages.flatMap(([verbs, tenses]) =>
    tenses.flatMap((tense) => verbs.filter((v) => drillable(v, tense, rare)).map((v) => verbTrack(v.inf, tense).item)),
  );
}

function wordItems(): string[] {
  // Easiest level first. The sort is stable, so each level keeps the lists' order.
  const easiestFirst = <T extends { es: string }>(type: WordType, list: T[]) => [...list].sort((a, b) => levelRank(type, a.es) - levelRank(type, b.es));
  const lists: [WordType, { es: string }[]][] = [
    ["noun", easiestFirst("noun", NOUNS)],
    ["adjective", easiestFirst("adjective", ADJECTIVES)],
    ["adverb", easiestFirst("adverb", ADVERBS)],
    ["small", easiestFirst("small", SMALL_WORDS)],
  ];
  const meanings = (kind: VocabKind) => {
    const longest = Math.max(...lists.map(([, list]) => list.length));
    return Array.from({ length: longest }, (_, i) =>
      lists.flatMap(([type, list]) => (list[i] ? [vocabTrack(type, list[i].es, kind).item] : [])),
    ).flat();
  };
  const gender = easiestFirst("noun", NOUNS)
    .filter(inGenderDrill)
    .map((n) => vocabTrack("noun", n.es, "gender").item);
  const agreement = easiestFirst("adjective", agreeingAdjectives()).map((a) => vocabTrack("adjective", a.es, "agreement").item);
  return [...meanings("toEnglish"), ...meanings("toSpanish"), ...gender, ...agreement];
}

/** The order new items are introduced: common verbs in the everyday tenses, taking turns with words. */
export function newItemOrder(rare: Set<string>): string[] {
  const verbs = verbItems(rare);
  const words = wordItems();
  const order: string[] = [];
  for (let i = 0; i < Math.max(verbs.length, words.length); i++) {
    if (verbs[i]) order.push(verbs[i]);
    if (words[i]) order.push(words[i]);
  }
  return order;
}

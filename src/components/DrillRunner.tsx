"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { TenseCard, moodHue } from "@/components/ConjugationView";
import { RuleCard } from "@/components/GuideSections";
import ReportProblem from "@/components/ReportProblem";
import SpeakButton from "@/components/SpeakButton";
import { GENDER_HUES } from "@/components/WordList";
import { conjugate } from "@/lib/conjugation/engine";
import { markVerb } from "@/lib/conjugation/regular";
import { TENSES } from "@/lib/conjugation/types";
import {
  accentTrap,
  gradeCard,
  otherMeanings,
  rightNote,
  wordDiff,
  wrongNote,
  type Card,
  type Grade,
  type TenseTable,
} from "@/lib/drill";
import BadgeArt from "@/components/Badge";
import StruggleList from "@/components/Struggles";
import { streakBadge, type Badge } from "@/lib/badges";
import { usageNote } from "@/lib/usage-notes";
import type { PracticeTarget } from "@/lib/practice";
import type { Tally } from "@/lib/progress";
import {
  drillStreak,
  progressEnabled,
  recordAnswer,
  recordStreak,
  saveProgress,
  syncDrillStreak,
} from "@/lib/progress-queue";
import { SLOW_RATE, speak } from "@/lib/speech";
import { schedulable } from "@/lib/schedule";
import { addTally, drillStruggles, missNudge } from "@/lib/struggles";

// What the results screen lists as still going wrong in this drill.
const RESULT_VERBS = 2;
const RESULT_ITEMS = 5;

type Saved = { items: Record<string, Tally>; verbs: Record<string, Tally> };

const tallyFor = (g: Grade): Tally => ({
  right: g === "correct" ? 1 : 0,
  accent: g === "accent" ? 1 : 0,
  wrong: g === "wrong" ? 1 : 0,
});

const SPECIAL_LETTERS = ["á", "é", "í", "ó", "ú", "ñ", "ü"];

// A missed question comes back after this many others.
const RETRY_GAP = 3;
/** Room kept for the answer, what was typed and the card ID within a report's 300 characters. */
const REPORT_SENTENCE = 140;
// A missed word also comes back the other way round after this many, so it's practiced both ways while it's fresh.
const OTHER_WAY_GAP = 7;

/**
 * When a miss comes back: the same question soon, and for a word's meaning, the other way round a little later. A miss
 * on a question that already came back only brings that one back again, so one word can't fill the drill.
 */
function comebacks(
  card: Card,
  answered: number,
  isRetry: boolean,
  otherWay?: (card: Card) => Card | null,
): { card: Card; dueAt: number }[] {
  const again = { card, dueAt: answered + RETRY_GAP };
  const reverse = isRetry ? null : (otherWay?.(card) ?? null);
  return reverse
    ? [again, { card: reverse, dueAt: answered + OTHER_WAY_GAP }]
    : [again];
}

/** The sentence with each word marked by whether it was caught. */
function DictationAnswer({
  input,
  card,
}: Readonly<{ input: string; card: Card }>) {
  const marks = {
    ok: "",
    accent: "underline decoration-amber-500 decoration-2 underline-offset-4",
    missed:
      "font-bold underline decoration-red-500 decoration-wavy decoration-2 underline-offset-4",
  };
  // Words keep their place in the sentence, so the position is a stable key.
  const words = wordDiff(input, card.shown).map((w, i) => ({ ...w, at: i }));
  return (
    <p lang="es" className="mt-1 text-lg">
      {words.map((w) => (
        <span key={w.at}>
          {w.at > 0 && " "}
          <span className={marks[w.mark]}>{w.word}</span>
        </span>
      ))}
    </p>
  );
}

/** What the feedback adds about a miss coming back. */
function comeBackNote(retry: boolean, bothWays: boolean): string {
  if (!retry) return "";
  return bothWays
    ? " This word will come back, and then the other way round."
    : " This one will come back.";
}

function dictationHeadline(result: Grade, comesBack: string): string {
  if (result === "correct") return "Correct!";
  if (result === "accent")
    return "Right words, mind the accents underlined. This doesn't count against you.";
  return `Not quite. Words you missed are underlined.${comesBack}`;
}

/** How a report describes the grade of what was typed. */
const GRADED: Record<Grade, string> = {
  correct: "marked right",
  accent: "accent slip",
  wrong: "marked wrong",
};

function scoreHeading(score: number): string {
  if (score >= 90) return "¡Excelente!";
  if (score >= CELEBRATE_SCORE) return "¡Muy bien!";
  if (score >= 60) return "¡Vas bien!";
  return "¡Sigue practicando!";
}

function Feedback({
  result,
  card,
  input,
  speak,
  retry,
  bothWays,
  nudge,
}: Readonly<{
  result: Grade;
  card: Card;
  input: string;
  speak?: string;
  retry: boolean;
  /** Whether a miss also brings the word back the other way round. */
  bothWays: boolean;
  /** Says this keeps going wrong. Text only: a link here could end the drill with a stray tap. */
  nudge?: string | null;
}>) {
  const comesBack = comeBackNote(retry, bothWays);
  const styles = {
    correct:
      "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
    accent:
      "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200",
    wrong:
      "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200",
  };
  // Only on a miss: an accent that turns the answer into another real word is why it's wrong.
  const trap = result === "wrong" ? accentTrap(card, input) : null;
  // A known mistake, like quinientos y seis, gets the note on the rule it breaks instead of the general one.
  // An accepted answer can carry a note too, like a sentence with its subject pronoun left out.
  const note =
    (result === "wrong" ? wrongNote(card, input) : rightNote(card, input)) ??
    card.explain;
  const others = result === "correct" ? otherMeanings(card, input) : [];
  const trapNote = trap && (
    <p className="mt-1">
      <span lang="es" className="font-semibold">
        {trap}
      </span>{" "}
      is a different word, so here the accent changes the meaning.
    </p>
  );
  return (
    <div // NOSONAR S6819: <output> only allows inline content, and this box holds paragraphs
      role="status"
      className={`rounded-lg border px-4 py-3 ${styles[result]} ${result === "wrong" ? "animate-shake" : "animate-pop-in"}`}
    >
      <div className="flex items-start justify-between gap-2">
        {card.dictation ? (
          <div>
            <p className="font-medium">
              {dictationHeadline(result, comesBack)}
            </p>
            <DictationAnswer input={input} card={card} />
            <p className="mt-1 opacity-80">{card.dictation.en}</p>
            {trapNote}
          </div>
        ) : (
          <div>
            {result === "correct" && <p className="font-medium">Correct!</p>}
            {result === "accent" && (
              <p>
                <span className="font-medium">
                  Right letters, mind the accent:
                </span>{" "}
                <span lang="es" className="font-semibold">
                  {card.shown}
                </span>
                . This doesn&apos;t count against you.
              </p>
            )}
            {result === "wrong" && (
              <p>
                <span className="font-medium">The answer is</span>{" "}
                <span className="font-semibold">{card.shown}</span>.{comesBack}
              </p>
            )}
            {trapNote}
          </div>
        )}
        {speak && <SpeakButton text={speak} />}
      </div>
      {note && <p className="mt-1">{note}</p>}
      {result === "wrong" && nudge && (
        <p className="mt-2 font-medium">{nudge}</p>
      )}
      {/* A noun typed without its article is right, but the article is part of the word, so show it. Not when another word was typed (enfermera for enfermero), since the article shown would be for a different word. */}
      {result === "correct" &&
        card.articleHint &&
        input.trim().toLowerCase() ===
          card.shown.toLowerCase().replace(/^\S+ /, "") && (
          <p className="mt-2">
            <span className="opacity-80">With the article:</span>{" "}
            <span lang="es" className="font-semibold">
              {card.shown.charAt(0).toUpperCase() + card.shown.slice(1)}
            </span>
          </p>
        )}
      {result === "correct" && others.length > 0 && (
        <p className="mt-2">
          <span className="opacity-80">Also accepted:</span> {others.join(", ")}
        </p>
      )}
      {/* Seeing the word in a sentence helps it stick, whatever the result, in both directions. */}
      {card.missedExample && (
        <div className="mt-3 flex items-start justify-between gap-2 border-l-2 border-current/30 pl-3">
          <p>
            <span lang="es" className="block font-medium">
              {card.missedExample.es}
            </span>
            <span className="opacity-80">{card.missedExample.en}</span>
          </p>
          <SpeakButton text={card.missedExample.es} />
        </div>
      )}
    </div>
  );
}

/** The missed tense in full, as the verb page shows it. Nothing in it links away, so a stray tap can't end the drill. */
function MissedTense({
  table,
}: Readonly<{
  table: Pick<TenseTable, "verb" | "tense"> &
    Partial<Pick<TenseTable, "person" | "sentence">>;
}>) {
  const { verb, tense, person, sentence } = table;
  const meta = TENSES.find((t) => t.id === tense)!;
  const conjugation = conjugate(verb);
  const forms = conjugation.tenses[tense];
  if (!forms) return null;
  return (
    <div style={moodHue(meta.mood)} className="animate-pop-in">
      <TenseCard
        infinitive={conjugation.infinitive}
        meta={meta}
        forms={forms}
        marks={markVerb(verb, conjugation)[tense]}
        voseo={false}
        sentence={sentence}
        highlight={person}
        report={false}
      />
    </div>
  );
}

/** Warms from marigold to red as the streak grows. */
function StreakChip({ streak }: Readonly<{ streak: number }>) {
  const hue = Math.max(25, 85 - streak * 6);
  return (
    <span
      key={streak}
      style={{ "--hue": hue } as CSSProperties}
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium tabular-nums ${
        streak === 0
          ? "bg-stone-100 text-stone-500 dark:bg-stone-800"
          : "animate-bump bg-accent-100 text-accent-800 dark:bg-accent-950 dark:text-accent-200"
      }`}
    >
      Streak {streak}
    </span>
  );
}

// Spread out by index rather than at random, so every render places them the same way.
const CONFETTI = Array.from({ length: 48 }, (_, i) => ({
  id: i,
  style: {
    "--x": `${(i * 37) % 100}%`,
    "--drift": `${((i * 53) % 21) - 10}vw`,
    "--delay": `${((i * 29) % 12) / 10}s`,
    "--spin": `${((i * 71) % 4) * 180 + 180}deg`,
    "--hue": [180, 35, 75, 135, 235, 350, 300, 270, 205, 325][i % 10],
  } as CSSProperties,
}));

function Confetti() {
  return (
    <div aria-hidden className="confetti">
      {CONFETTI.map(({ id, style }) => (
        <span key={id} style={style} />
      ))}
    </div>
  );
}

/** The score from which the results screen throws confetti and says ¡Muy bien! */
const CELEBRATE_SCORE = 80;

/** How long a badge earned mid-drill stays on screen. */
const CELEBRATION_MS = 4000;

/** A badge earned mid-drill: confetti and a short note at the top that doesn't take focus, so typing carries on. */
function BadgeToast({ badge }: Readonly<{ badge: Badge }>) {
  return (
    <>
      <Confetti />
      <div // NOSONAR S6819: <output> only allows inline content, and this box holds paragraphs
        role="status"
        className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4"
      >
        <div className="animate-pop-in flex items-center gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 shadow-lg dark:border-stone-700 dark:bg-stone-900">
          <BadgeArt badge={badge} size={44} />
          <p>
            <span className="block font-semibold">You earned a badge!</span>
            <span className="block text-sm text-stone-600 dark:text-stone-400">
              {badge.title}
            </span>
          </p>
        </div>
      </div>
    </>
  );
}

/** How far through the session's questions the learner is. Without a plan (an endless drill) it's only a count. */
function SessionProgress({
  done,
  planned,
}: Readonly<{ done: number; planned?: number }>) {
  if (!planned)
    return done > 0 ? (
      <p className="-mt-3 text-sm text-stone-500">{done} answered</p>
    ) : null;
  const shown = Math.min(done, planned);
  return (
    <div className="-mt-3">
      <div // NOSONAR S6819: a native <progress> can not be styled or animated like this bar
        role="progressbar"
        aria-label="Session progress"
        aria-valuemin={0}
        aria-valuemax={planned}
        aria-valuenow={shown}
        aria-valuetext={`${shown} of ${planned} questions`}
        className="h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800"
      >
        <div
          className="h-full rounded-full bg-accent-600 transition-[width] duration-300"
          style={{ width: `${(shown / planned) * 100}%` }}
        />
      </div>
      <p className="mt-1 text-sm text-stone-500">
        {shown} of {planned}
      </p>
    </div>
  );
}

const PRIMARY_BUTTON =
  "h-11 rounded-xl bg-accent-700 font-medium text-white transition hover:bg-accent-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600";
const SECONDARY_BUTTON =
  "h-11 rounded-xl border border-stone-300 font-medium transition hover:border-accent-600 dark:border-stone-700";

/** The question: tense and person badges, the title, and the example sentence or dictation controls. */
function CardPrompt({
  card,
  titleSentence,
  exampleSentence,
  canGiveUp,
}: Readonly<{
  card: Card;
  titleSentence?: string;
  exampleSentence?: string;
  canGiveUp: boolean;
}>) {
  const tenseMood = TENSES.find((t) => t.id === card.track?.tense)?.mood;
  // Only Spanish that's already on screen: speaking the answer early would give it away.
  let titleSpeech: string | undefined;
  if (titleSentence) titleSpeech = titleSentence;
  else if (canGiveUp && card.titleIsSpanish) titleSpeech = card.title;
  return (
    <>
      {card.badge ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-stone-500">
          {/* A tense takes its mood's color, as on the verb pages, so a change of tense stands out from card to card. */}
          <span
            style={tenseMood ? moodHue(tenseMood) : undefined}
            className="rounded-md bg-accent-100 px-2.5 py-1 text-lg font-bold text-accent-900 dark:bg-accent-950 dark:text-accent-200"
          >
            {card.badge}
          </span>
          {card.person && (
            <span className="rounded-md border border-stone-300 px-2.5 py-1 text-lg font-bold text-stone-800 dark:border-stone-600 dark:text-stone-100">
              {card.person}
            </span>
          )}
          {/* A form to write, in the word lists' gender colors, so it doesn't read as one more translation on a fast review. */}
          {card.form && (
            <span
              style={{ "--hue": GENDER_HUES[card.form.gender] } as CSSProperties}
              className="rounded-md bg-accent-600 px-2.5 py-1 text-lg font-bold text-white dark:bg-accent-500 dark:text-stone-950"
            >
              {card.form.label}
            </span>
          )}
          {card.context}
        </p>
      ) : (
        <p className="text-sm text-stone-500">{card.context}</p>
      )}
      <div className="mt-3 flex items-start justify-between gap-2">
        <h2
          lang={card.titleIsSpanish ? "es" : "en"}
          className="text-2xl font-semibold tracking-tight"
        >
          {titleSentence ?? card.title}
        </h2>
        {titleSpeech && <SpeakButton text={titleSpeech} />}
      </div>
      {card.subtitle && (
        <p className="text-stone-600 dark:text-stone-400">{card.subtitle}</p>
      )}
      {card.dictation && (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => speak(card.answers[0])}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-accent-600 px-5 font-medium text-accent-800 transition hover:bg-accent-50 dark:text-accent-300 dark:hover:bg-accent-950"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="size-4"
            >
              <path d="M7 4v16l13-8z" />
            </svg>
            Play
          </button>
          <button
            type="button"
            onClick={() => speak(card.answers[0], SLOW_RATE)}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-stone-300 px-5 font-medium transition hover:border-accent-600 dark:border-stone-700"
          >
            Slower
          </button>
        </div>
      )}
      {card.example && (
        <div className="mt-3 flex items-start justify-between gap-2 border-l-2 border-stone-300 pl-3 text-stone-600 dark:border-stone-700 dark:text-stone-400">
          <p>
            <span
              lang="es"
              className="block font-medium text-stone-800 dark:text-stone-200"
            >
              {exampleSentence ?? card.example.es}
            </span>
            {card.example.en}
          </p>
          {exampleSentence && <SpeakButton text={exampleSentence} />}
        </div>
      )}
      <p className="mt-4 text-lg font-medium">{card.ask}</p>
    </>
  );
}

/** A flashcard: Show answer, then the answer and the learner's own call. */
function FlashcardArea({
  card,
  revealed,
  onReveal,
  onGrade,
  showRef,
  knewRef,
  about,
}: Readonly<{
  card: Card & { flashcard: NonNullable<Card["flashcard"]> };
  revealed: boolean;
  onReveal: () => void;
  onGrade: (knew: boolean) => void;
  showRef: RefObject<HTMLButtonElement | null>;
  knewRef: RefObject<HTMLButtonElement | null>;
  about: string;
}>) {
  if (!revealed) {
    return (
      <div className="mt-4 space-y-3">
        <button
          ref={showRef}
          type="button"
          onClick={onReveal}
          className={`${PRIMARY_BUTTON} w-full`}
        >
          Show answer
        </button>
      </div>
    );
  }
  return (
    <div className="mt-4 space-y-3">
      <div // NOSONAR S6819: <output> only allows inline content, and this box holds paragraphs
        role="status"
        className="rounded-lg border border-stone-200 px-4 py-3 dark:border-stone-700"
      >
        <p className="flex items-center justify-between gap-2">
          <span
            lang={card.english ? "en" : "es"}
            className="text-xl font-semibold"
          >
            {card.shown}
          </span>
          {!card.english && <SpeakButton text={card.shown} />}
        </p>
        {card.flashcard.note && (
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
            {card.flashcard.note}
          </p>
        )}
        {card.flashcard.example && (
          <div className="mt-3 flex items-start justify-between gap-2 border-l-2 border-stone-300 pl-3 text-stone-600 dark:border-stone-700 dark:text-stone-400">
            <p>
              <span
                lang="es"
                className="block font-medium text-stone-800 dark:text-stone-200"
              >
                {card.flashcard.example.es}
              </span>
              {card.flashcard.example.en}
            </p>
            <SpeakButton text={card.flashcard.example.es} />
          </div>
        )}
      </div>
      {card.flashcard.tables?.map((table) => (
        <MissedTense key={table.tense} table={table} />
      ))}
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onGrade(false)}
          className={SECONDARY_BUTTON}
        >
          Didn&apos;t know
        </button>
        <button
          ref={knewRef}
          type="button"
          onClick={() => onGrade(true)}
          className={PRIMARY_BUTTON}
        >
          Knew it
        </button>
      </div>
      <ReportProblem key={card.id} about={about} />
    </div>
  );
}

function ChoiceButtons({
  choices,
  chosen,
  answered,
  onChoose,
}: Readonly<{
  choices: string[];
  chosen: string;
  answered: boolean;
  onChoose: (choice: string) => void;
}>) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-3">
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          disabled={answered}
          onClick={() => onChoose(choice)}
          className={`min-h-12 rounded-xl border px-3 py-2 text-lg font-medium transition hover:border-accent-600 disabled:cursor-not-allowed disabled:opacity-60 dark:border-stone-700 ${
            chosen === choice ? "border-accent-600" : "border-stone-300"
          }`}
        >
          {choice}
        </button>
      ))}
    </div>
  );
}

/** The typed answer, with buttons for the letters English keyboards lack. `locked` once graded or being compared. */
function AnswerForm({
  card,
  input,
  locked,
  inputRef,
  onInput,
  onSubmit,
  onInsert,
}: Readonly<{
  card: Card;
  input: string;
  locked: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onInput: (value: string) => void;
  onSubmit: () => void;
  onInsert: (letter: string) => void;
}>) {
  return (
    <form
      className="mt-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label htmlFor="drill-answer" className="sr-only">
        Your answer
      </label>
      <input
        id="drill-answer"
        ref={inputRef}
        lang={card.english ? "en" : "es"}
        type="text"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={input}
        readOnly={locked}
        // A phone's autocorrect can land after Enter. Once graded, the box keeps what was graded, so the screen
        // and any report show that instead of a correction that came too late.
        onChange={(e) => {
          if (!locked) onInput(e.target.value);
        }}
        className="h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-lg outline-none transition focus:border-accent-600 focus:ring-2 focus:ring-accent-600/30 dark:border-stone-700 dark:bg-stone-950"
      />
      {!card.english && (
        <div className="grid grid-cols-7 gap-1.5">
          {SPECIAL_LETTERS.map((letter) => (
            <button
              key={letter}
              type="button"
              disabled={locked}
              onClick={() => onInsert(letter)}
              aria-label={`Insert ${letter}`}
              className="h-11 rounded-lg border border-stone-200 font-medium transition hover:border-accent-600 disabled:opacity-40 dark:border-stone-700"
            >
              {letter}
            </button>
          ))}
        </div>
      )}
      {!locked && (
        <button
          type="submit"
          disabled={!input.trim()}
          className="h-11 w-full rounded-xl bg-accent-700 font-medium text-white transition hover:bg-accent-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Check
        </button>
      )}
    </form>
  );
}

/** A translation that didn't match: one good answer next to the learner's, who decides whether theirs works. */
function WritingCompare({
  card,
  input,
  usage,
  onGrade,
  about,
}: Readonly<{
  card: Card;
  input: string;
  usage?: string | null;
  onGrade: (knew: boolean) => void;
  about: string;
}>) {
  const trap = card.english ? null : accentTrap(card, input);
  return (
    <div className="mt-4 space-y-3">
      <div // NOSONAR S6819: <output> only allows inline content, and this box holds paragraphs
        role="status"
        className="rounded-lg border border-stone-200 px-4 py-3 dark:border-stone-700"
      >
        <p className="text-sm text-stone-500">One good answer</p>
        {card.english ? (
          <p lang="en" className="text-lg font-semibold">
            {card.shown}
          </p>
        ) : (
          // In Spanish the difference is often one word or an accent, so the words that differ are underlined.
          <div className="flex items-start justify-between gap-2 font-semibold">
            <DictationAnswer input={input} card={card} />
            <SpeakButton text={card.shown} />
          </div>
        )}
        {trap && (
          <p className="mt-1 text-sm">
            <span lang="es" className="font-semibold">
              {trap}
            </span>{" "}
            is a different word, so here the accent changes the meaning.
          </p>
        )}
        {usage && <p className="mt-1 text-sm">{usage}</p>}
      </div>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Yours doesn&apos;t match exactly
        {card.english
          ? ""
          : ". Words that differ from this answer are underlined"}
        , but it can still be right. Count it if it means the same thing.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onGrade(false)}
          className={SECONDARY_BUTTON}
        >
          Missed it
        </button>
        <button
          type="button"
          onClick={() => onGrade(true)}
          className={PRIMARY_BUTTON}
        >
          Mine works
        </button>
      </div>
      <ReportProblem key={card.id} about={about} />
    </div>
  );
}

/** The results screen at the end of a session. */
function ResultsScreen({
  right,
  total,
  slips,
  bestStreak,
  earned,
  retry,
  struggles,
  onPractice,
  onStop,
}: Readonly<{
  right: number;
  total: number;
  slips: number;
  bestStreak: number;
  earned: Badge[];
  retry: boolean;
  struggles: ReturnType<typeof drillStruggles> | null;
  onPractice?: (target: PracticeTarget) => void;
  onStop: () => void;
}>) {
  // Accent slips are left out of the score, the same way /progress counts accuracy.
  const counted = total - slips;
  const score = counted ? Math.round((right / counted) * 100) : 100;
  // Celebrate a strong score or a new badge, not every finished drill.
  const celebrate = score >= CELEBRATE_SCORE || earned.length > 0;
  const hasStruggles =
    !!struggles && struggles.verbs.length + struggles.items.length > 0;
  // The confetti sits outside the card: the card's pop-in transform would otherwise trap it inside.
  return (
    <>
      {celebrate && <Confetti />}
      <section className="animate-pop-in mx-auto max-w-xl space-y-4 rounded-xl border border-t-4 border-stone-200 border-t-accent-500 bg-white p-6 text-center dark:border-stone-800 dark:bg-stone-900">
        <h2 className="font-display text-3xl font-semibold tracking-tight text-accent-800 dark:text-accent-300">
          {scoreHeading(score)}
        </h2>
        <p className="font-display text-5xl font-semibold tabular-nums text-accent-700 dark:text-accent-300">
          {score}%
        </p>
        <p className="text-lg">
          {right} of {counted} answers correct
        </p>
        {slips > 0 && (
          <p className="text-amber-800 dark:text-amber-300">
            {slips} accent {slips === 1 ? "slip" : "slips"}, not counted in the
            score
          </p>
        )}
        {bestStreak >= 3 && (
          <p className="text-stone-600 dark:text-stone-400">
            Best streak: {bestStreak} in a row
          </p>
        )}
        {earned.length > 0 && (
          <div className="space-y-2 rounded-xl border border-stone-200 p-3 text-left dark:border-stone-700">
            <p className="font-semibold">
              {earned.length === 1
                ? "You earned a badge!"
                : "You earned new badges!"}
            </p>
            <ul className="space-y-2">
              {earned.map((badge) => (
                <li key={badge.id} className="flex items-center gap-3">
                  <BadgeArt badge={badge} size={44} />
                  <span>
                    <span className="block font-medium">{badge.title}</span>
                    <span className="block text-sm text-stone-500">
                      {badge.detail}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {right < counted && retry && (
          <p className="text-sm text-stone-500">
            Questions you missed came back, so they count more than once.
          </p>
        )}
        {hasStruggles && (
          <div className="space-y-2 pt-2">
            <h3 className="text-left font-semibold">Keeps tripping you up</h3>
            <StruggleList
              verbs={struggles.verbs}
              items={struggles.items}
              onPractice={onPractice}
            />
          </div>
        )}
        <button
          type="button"
          onClick={onStop}
          className={`${PRIMARY_BUTTON} px-6`}
        >
          Done
        </button>
      </section>
    </>
  );
}

export default function DrillRunner({
  first,
  next,
  onStop,
  onFinish,
  onPractice,
  badges = [],
  retry = true,
  stopLabel = "Change settings",
  saves = !!first.track,
  otherWay,
  planned,
}: Readonly<{
  first: Card;
  next: () => Card | null;
  onStop: () => void;
  /** Starts a practice session from the results screen in place. Without it, practice links go to /drill. */
  onPractice?: (target: PracticeTarget) => void;
  /** Badges the session earned as a whole, like a passed checkpoint's, shown on the results screen. */
  badges?: Badge[];
  /** Called once when the last card is answered, with the score as the results screen shows it. */
  onFinish?: (score: number) => void;
  /** Off for a test, where a miss shouldn't come back and the score is a first try. */
  retry?: boolean;
  stopLabel?: string;
  /**
   * Whether the session saves answers, for the streak and repeated-mistake nudges. Worked out from the first card
   * unless given, for a session that opens with cards that aren't saved, like a chapter's new-verb flashcards.
   */
  saves?: boolean;
  /**
   * A missed word asked the other way round, which comes back a few questions after the word itself. Passed in by
   * drills that ask words, so the word lists stay out of pages that don't.
   */
  otherWay?: (card: Card) => Card | null;
  /** How many questions the session plans to ask, for a progress bar. Without it, only a count of answers shows. */
  planned?: number;
}>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  const knewRef = useRef<HTMLButtonElement>(null);

  const [card, setCard] = useState(first);
  const [input, setInput] = useState("");
  const [result, setResult] = useState<Grade | null>(null);
  const [right, setRight] = useState(0);
  const [slips, setSlips] = useState(0);
  const [total, setTotal] = useState(0);
  // Questions answered for the first time. Retries of a miss don't move the bar, so it can't pass full and then slip back.
  const [done, setDone] = useState(0);
  // Drills that save progress carry on today's streak from the last one, on any device.
  const [streak, setStreak] = useState(() => (saves ? drillStreak() : 0));
  const [bestStreak, setBestStreak] = useState(0);
  const answeredRef = useRef(false);
  const [retries, setRetries] = useState<{ card: Card; dueAt: number }[]>([]);
  const [finished, setFinished] = useState(false);
  const [isRetry, setIsRetry] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // Counts cards shown, so a card that comes straight back still plays its sentence again.
  const [turn, setTurn] = useState(0);
  // Repeated mistakes: saved totals loaded when the drill starts, plus this drill's first tries. Not in tests, where
  // misses don't come back, and only for signed-in drills that save.
  const nudges = retry && saves;
  const [saved, setSaved] = useState<Saved | null>(null);
  const [tallies, setTallies] = useState<Record<string, Tally>>({});
  const nudgedRef = useRef(new Set<string>());
  const [nudge, setNudge] = useState<string | null>(null);
  // The longest streak ever saved, loaded once the carried streak is synced, so a new streak badge can be celebrated.
  // Null until then, and for anyone signed out, whose streak badges aren't kept.
  const [streakRecord, setStreakRecord] = useState<number | null>(null);
  const [celebration, setCelebration] = useState<{
    badge: Badge;
    at: number;
  } | null>(null);
  // Streak badges earned in this drill, listed again on the results screen.
  const [streakBadges, setStreakBadges] = useState<Badge[]>([]);
  const isVocab = !!card.track?.item.startsWith("vocab:");
  const canGiveUp = isVocab || !!card.writing;
  // The whole sentence replaces the blanked one only once the card is answered, so hearing it can't give the answer away.
  const answeredSentence = result ? card.sentence : undefined;
  const exampleSentence = card.example ? answeredSentence : undefined;
  const titleSentence = card.example ? undefined : answeredSentence;
  // A Spanish answer that doesn't match may have a known slip, like queríamos a comprar.
  const usage =
    card.writing && !card.english && revealed
      ? card.answers.map((a) => usageNote(input, a)).find(Boolean)
      : null;

  // A dictation card starts by playing its sentence. Some phones only allow that after a first tap on Play.
  useEffect(() => {
    if (card.dictation) speak(card.answers[0]);
  }, [card, turn]);

  // Keeps the keyboard flow going: type, Enter to check, Enter for the next one.
  useEffect(() => {
    if (card.flashcard) (revealed ? knewRef : showRef).current?.focus();
    // Stays put while comparing a translation, so a second Enter can't count it before it's been read.
    else if (revealed) return;
    else if (result) nextRef.current?.focus();
    else inputRef.current?.focus();
  }, [card, result, revealed]);

  // Save what's left when the session ends.
  useEffect(() => () => void saveProgress(), []);

  // A streak carried on another device arrives after the first render, and only replaces this one before any answer.
  useEffect(() => {
    if (!saves) return;
    syncDrillStreak()
      .then((carried) => {
        if (!answeredRef.current) setStreak(carried);
        // After the sync, so today's best from earlier drills is already in the saved record.
        return progressEnabled() ? import("@/lib/progress-store") : null;
      })
      .then((store) => store?.loadStreakRecord() ?? null)
      .then((saved) => {
        if (saved !== null) setStreakRecord((now) => Math.max(saved, now ?? 0));
      })
      .catch((err) => console.error("Couldn't load the streak record", err));
    // Only when the session starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Two reads when the drill starts, none per card. A failure just means no nudges.
  useEffect(() => {
    if (!nudges || !progressEnabled()) return;
    let current = true;
    import("@/lib/progress-store")
      .then(({ loadDrillStruggles }) => loadDrillStruggles())
      .then((loaded) => {
        if (current && loaded) setSaved(loaded);
      })
      .catch((err) => console.error("Couldn't load repeated mistakes", err));
    return () => {
      current = false;
    };
    // Only when the session starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(null), CELEBRATION_MS);
    return () => clearTimeout(timer);
  }, [celebration]);

  // After the render that finished, so the counts include the last answer.
  useEffect(() => {
    if (!finished) return;
    const counted = total - slips;
    onFinish?.(counted ? Math.round((right / counted) * 100) : 100);
    // Only when the session ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  /**
   * What a problem report says the card was: the question as shown (person, title and the example sentence, blanked as
   * on screen), the answer, and once something was typed, that and how it was graded, so a report of a missing synonym
   * can be told apart from a typo. The card ID goes last, where the 300-character limit cuts first.
   */
  function reportAbout(typed?: string) {
    const label = [card.badge, card.person].filter(Boolean).join(", ");
    const sentence =
      card.example?.es ?? (card.titleIsSpanish ? "" : card.subtitle);
    const question = [card.title, sentence?.slice(0, REPORT_SENTENCE)]
      .filter(Boolean)
      .join(" / ");
    const parts = [`${label}: ${question}`, `answer "${card.shown}"`];
    if (typed !== undefined)
      parts.push(
        `typed "${typed.trim() || "didn't know"}", ${result ? GRADED[result] : "not matched"}`,
      );
    return [...parts, card.id].join(" | ");
  }

  /** What gets saved about a miss. Dictation leaves the prompt out, since the sentence is the answer. */
  function mistake(given: string) {
    const prompt = card.dictation
      ? ""
      : [card.title, card.ask].filter(Boolean).join(" · ");
    return {
      label: card.badge ?? "",
      prompt,
      given: given.trim(),
      answer: card.shown,
    };
  }

  /**
   * Returns the new counts, for a flashcard that moves straight on before state updates. `given` is what was typed,
   * and is left out for self-graded cards where nothing was. `selfGraded` is for the learner's own call, which leaves
   * the streak alone either way: it counts answers the app checked.
   */
  function record(g: Grade, given?: string, selfGraded = false) {
    // An accent slip shows the right spelling but doesn't come back or end the streak. It's counted on its own.
    const ok = g !== "wrong";
    const answeredNow = total + 1;
    const missed =
      ok || !retry
        ? retries
        : [...retries, ...comebacks(card, answeredNow, isRetry, otherWay)];
    setResult(g);
    setTotal(answeredNow);
    if (!isRetry) setDone(done + 1);
    // Only the first try counts, so a retry can't inflate progress.
    if (!isRetry) saveFirstTry(g, given);
    if (g === "correct") setRight(right + 1);
    if (g === "accent") setSlips(slips + 1);
    answeredRef.current = true;
    if (!selfGraded) countStreak(ok, answeredNow);
    setRetries(missed);
    return { answeredNow, missed };
  }

  /** Saves a first try and, for a scheduled item, keeps its tally for the repeated-mistake nudge. */
  function saveFirstTry(g: Grade, given?: string) {
    if (!card.track) return;
    recordAnswer(
      card.track,
      g,
      given === undefined ? undefined : mistake(given),
    );
    const item = card.track.item;
    if (!nudges || !schedulable(item)) return;
    const mine = addTally(tallies[item], tallyFor(g));
    setTallies({ ...tallies, [item]: mine });
    // Once per item per drill, and only once the saved totals have arrived, so the count is all-time.
    const line =
      g === "wrong" && saved && !nudgedRef.current.has(item)
        ? missNudge(item, addTally(saved.items[item], mine))
        : null;
    if (line) nudgedRef.current.add(item);
    setNudge(line);
  }

  /** Moves the streak on an answer the app checked, and celebrates a new streak badge. */
  function countStreak(ok: boolean, answeredNow: number) {
    const now = ok ? streak + 1 : 0;
    setStreak(now);
    if (ok) setBestStreak(Math.max(bestStreak, now));
    // Drills that save progress count toward the record, the same streak that's on screen.
    if (!card.track) return;
    if (now !== streak) recordStreak(now);
    if (streakRecord === null || now <= streakRecord) return;
    const badge = streakBadge(now, streakRecord);
    if (badge) {
      // Keyed by the answer it came on, so a second badge in one drill replays the confetti.
      setCelebration({ badge, at: answeredNow });
      setStreakBadges([...streakBadges, badge]);
    }
    setStreakRecord(now);
  }

  function submit(value: string) {
    if (result || revealed || !value.trim()) return;
    const g = gradeCard(card, value);
    setInput(value);
    // A translation that doesn't match may still be right, so the learner decides.
    if (card.writing && g === "wrong") setRevealed(true);
    else record(g, value);
  }

  function selfGrade(knew: boolean) {
    // "Mine works" on a translation that didn't match goes to a list for review, to find answers worth accepting.
    // Only signed-in people's are kept, like reports, and a failure to send never gets in the way of the drill.
    if (knew && card.writing && input.trim() && progressEnabled()) {
      import("@/lib/report")
        .then(({ sendMineWorks }) =>
          sendMineWorks(card.id, card.title, input.trim(), card.shown),
        )
        .catch((err) => console.error("Mine works not saved", err));
    }
    const { answeredNow, missed } = record(
      knew ? "correct" : "wrong",
      card.writing ? input : undefined,
      true,
    );
    advance(answeredNow, missed);
  }

  function advance(done = total, waiting = retries) {
    const due = waiting.find((r) => r.dueAt <= done);
    const fresh = due ? null : next();
    // A deck that runs out still finishes its missed questions before ending.
    const retry = due ?? (fresh ? undefined : waiting[0]);
    if (retry) setRetries(waiting.filter((r) => r !== retry));
    const following = retry?.card ?? fresh;
    if (!following) {
      setFinished(true);
      void saveProgress();
      return;
    }
    setIsRetry(!!retry);
    setTurn(turn + 1);
    setCard(following);
    setInput("");
    setResult(null);
    setRevealed(false);
    setNudge(null);
  }

  function insertLetter(letter: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? input.length;
    const end = el?.selectionEnd ?? input.length;
    setInput(input.slice(0, start) + letter + input.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + 1, start + 1);
    });
  }

  if (finished) {
    return (
      <ResultsScreen
        right={right}
        total={total}
        slips={slips}
        bestStreak={bestStreak}
        earned={[...badges, ...streakBadges]}
        retry={retry}
        struggles={
          saved
            ? drillStruggles(saved, tallies, {
                verbs: RESULT_VERBS,
                items: RESULT_ITEMS,
              })
            : null
        }
        onPractice={onPractice}
        onStop={onStop}
      />
    );
  }

  const locked = !!result || revealed;
  let answerArea;
  if (card.flashcard) {
    answerArea = (
      <FlashcardArea
        card={{ ...card, flashcard: card.flashcard }}
        revealed={revealed}
        onReveal={() => setRevealed(true)}
        onGrade={selfGrade}
        showRef={showRef}
        knewRef={knewRef}
        about={reportAbout()}
      />
    );
  } else if (card.choices) {
    answerArea = (
      <ChoiceButtons
        choices={card.choices}
        chosen={input}
        answered={!!result}
        onChoose={submit}
      />
    );
  } else {
    answerArea = (
      <AnswerForm
        card={card}
        input={input}
        locked={locked}
        inputRef={inputRef}
        onInput={setInput}
        onSubmit={() => submit(input)}
        onInsert={insertLetter}
      />
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {celebration && (
        <BadgeToast key={celebration.at} badge={celebration.badge} />
      )}
      <div className="flex items-center justify-between text-sm text-stone-500">
        <span className="flex items-center gap-2">
          {right} of {total - slips} correct
          {slips > 0 && (
            <span className="text-amber-800 dark:text-amber-300">
              · {slips} accent
            </span>
          )}
          <StreakChip streak={streak} />
        </span>
        <button type="button" onClick={onStop} className="min-h-10 underline">
          {stopLabel}
        </button>
      </div>
      <SessionProgress done={done} planned={planned} />

      <section className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
        <CardPrompt
          card={card}
          titleSentence={titleSentence}
          exampleSentence={exampleSentence}
          canGiveUp={canGiveUp}
        />

        {answerArea}

        {card.writing && revealed && (
          <WritingCompare
            card={card}
            input={input}
            usage={usage}
            onGrade={selfGrade}
            about={reportAbout(input)}
          />
        )}

        {!result && !revealed && !card.flashcard && canGiveUp && (
          <button
            type="button"
            onClick={() => record("wrong", "")}
            className="mt-3 min-h-10 w-full text-sm text-stone-600 underline dark:text-stone-400"
          >
            I don&apos;t know this
          </button>
        )}

        {result && (
          <div className="mt-4 space-y-3">
            <Feedback
              result={result}
              card={card}
              input={input}
              retry={retry}
              bothWays={!isRetry && !!otherWay?.(card)}
              nudge={nudge}
              speak={
                (canGiveUp || card.dictation) && !card.english
                  ? card.shown
                  : undefined
              }
            />
            <button
              ref={nextRef}
              type="button"
              onClick={() => advance()}
              className="h-11 w-full rounded-xl bg-accent-700 font-medium text-white transition hover:bg-accent-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600"
            >
              Next
            </button>
            <ReportProblem
              key={card.id}
              about={reportAbout(card.flashcard ? undefined : input)}
            />
          </div>
        )}
      </section>

      {result === "wrong" && card.table && (
        <MissedTense key={card.id} table={card.table} />
      )}
      {result === "wrong" && card.lesson && (
        <div key={card.id} className="animate-pop-in">
          <RuleCard rule={card.lesson} />
        </div>
      )}
    </div>
  );
}

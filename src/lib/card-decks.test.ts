import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { blankCard, blankDeck, listedWordCard, otherWay, dictationCard, dictationDeck, flashcardDeck, studyCards, newItemOrder, phraseChoiceCard, reviewCard, reviewDeck, verbPracticeDeck, vocabDeck, writingCard, writingDeck, type VocabOptions } from "./card-decks";
import { accentTrap, englishAnswers, englishCore, gradeCard, otherMeanings, rightNote, wrongNote, type Card } from "./drill";
import { DEFAULT_SETTINGS, NOUN_TOPICS, parseSettings } from "./drill-settings";
import { schedulable } from "./schedule";
import { SENTENCE_BANK } from "./sentence-data";
import { VERBS, findVerb } from "./verbs";
import { ADJECTIVES, ADVERBS, NOUNS, PHRASES, SMALL_WORDS } from "./vocab";

const verb = (inf: string) => {
  const v = findVerb(inf);
  assert.ok(v, inf);
  return v;
};

const options = (patch: Partial<VocabOptions>): VocabOptions => ({
  kinds: ["toSpanish", "toEnglish", "gender", "agreement"],
  wordTypes: ["noun", "adjective", "adverb"],
  topics: [],
  ...patch,
});

/** Draws cards until one matches, failing if it never comes up. */
function draw(next: () => Card | null, match: (c: Card) => boolean): Card {
  for (let i = 0; i < 20000; i++) {
    const card = next();
    assert.ok(card);
    if (match(card)) return card;
  }
  assert.fail("card never came up");
}

describe("otherWay", () => {
  it("asks a missed word the other way round, the same kind of card", () => {
    const cases: [string, string, string][] = [
      ["noun:casa", "toEnglish", "toSpanish"],
      ["noun:casa", "toSpanish", "toEnglish"],
      ["adjective:rojo", "toEnglish", "toSpanish"],
    ];
    for (const [id, from, to] of cases) {
      const [type, es] = id.split(":");
      const card = reviewCard(`vocab:${type}:${es}:${from}`, SENTENCE_BANK, new Set())!;
      const back = otherWay(card)!;
      assert.equal(back.track?.item, `vocab:${type}:${es}:${to}`);
      assert.equal(!!back.flashcard, false);
      assert.equal(otherWay(back)!.track?.item, card.track?.item);
    }
    const flash = listedWordCard("noun:casa", "flashcard")!;
    const flipped = otherWay(flash)!;
    assert.ok(flipped.flashcard);
    assert.equal(flipped.track?.item, "vocab:noun:casa:toSpanish");
    // The English it showed is now the prompt.
    assert.equal(flipped.title, flash.shown);
  });

  it("has nothing for questions that aren't a word's meaning", () => {
    const gender = reviewCard("vocab:noun:casa:gender", SENTENCE_BANK, new Set())!;
    assert.equal(otherWay(gender), null);
    const verbCard = reviewCard("verb:hablar:present", SENTENCE_BANK, new Set())!;
    assert.equal(otherWay(verbCard), null);
  });
});

describe("English answers", () => {
  it("reduces glosses to their core", () => {
    assert.equal(englishCore("To Say."), "say");
    assert.equal(englishCore("the house"), "house");
    assert.deepEqual(englishAnswers("to say, to tell"), ["say", "tell"]);
    assert.deepEqual(englishAnswers("to want; to love"), ["want", "love"]);
    assert.deepEqual(englishAnswers("fish (as food)"), ["fish"]);
    assert.deepEqual(englishAnswers("work, job (Argentina, Uruguay)"), ["work", "job"]);
    assert.deepEqual(englishAnswers("window (of a car, plane or ticket counter)"), ["window"]);
  });
});

describe("vocabDeck", () => {
  it("makes answerable cards of every kind", () => {
    const next = vocabDeck(options({}));
    for (let i = 0; i < 500; i++) {
      const card = next();
      assert.ok(card);
      assert.ok(card.answers.length > 0, card.id);
      assert.ok(card.answers.every(Boolean), card.id);
      if (!card.english) assert.equal(gradeCard(card, card.answers[0]), "correct", card.id);
      if (card.choices) assert.ok(card.choices.includes(card.answers[0]), card.id);
    }
  });

  it("accepts a noun with or without its article", () => {
    const card = draw(vocabDeck(options({ kinds: ["toSpanish"] })), (c) => c.shown.startsWith("la "));
    assert.equal(gradeCard(card, card.shown), "correct");
    assert.equal(gradeCard(card, card.shown.slice(3)), "correct");
  });

  it("accepts the meaning of any word spelled the same in Spanish to English", () => {
    const morning = reviewCard("vocab:noun:mañana:toEnglish", SENTENCE_BANK, new Set())!;
    assert.equal(gradeCard(morning, "tomorrow"), "correct");
    assert.equal(gradeCard(morning, "morning"), "correct");
    assert.equal(morning.shown, "morning");
  });

  it("accepts regional synonyms in both directions", () => {
    const next = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"], topics: ["travel"] }));
    const bus = draw(next, (c) => c.title === "bus");
    assert.equal(gradeCard(bus, "autobús"), "correct");
    assert.equal(gradeCard(bus, "guagua"), "correct");
    const guagua = draw(next, (c) => c.title === "bus (Caribbean)");
    assert.equal(gradeCard(guagua, "guagua"), "correct");
    assert.equal(gradeCard(guagua, "autobús"), "correct");
  });

  it("keeps to the gender a gloss names", () => {
    const family = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"], topics: ["family"] }));
    const prima = draw(family, (c) => c.title === "cousin (female)");
    assert.equal(gradeCard(prima, "prima"), "correct");
    assert.equal(gradeCard(prima, "primo"), "wrong");
    const primo = draw(family, (c) => c.title === "cousin (male)");
    assert.equal(gradeCard(primo, "prima"), "wrong");
    const english = vocabDeck(options({ kinds: ["toEnglish"], wordTypes: ["noun"], topics: ["family"] }));
    assert.equal(gradeCard(draw(english, (c) => c.title === "prima"), "cousin"), "correct");
  });

  it("accepts the plain word for an affectionate one, and the other way round", () => {
    const people = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"], topics: ["people"] }));
    const grandpa = draw(people, (c) => c.title === "grandpa, grandfather");
    assert.equal(gradeCard(grandpa, "abuelito"), "correct");
    assert.equal(gradeCard(grandpa, "abuelo"), "correct");
    const abuelito = draw(vocabDeck(options({ kinds: ["toEnglish"], wordTypes: ["noun"], topics: ["people"] })), (c) => c.title === "abuelito");
    assert.equal(gradeCard(abuelito, "grandpa"), "correct");
    assert.equal(gradeCard(abuelito, "grandfather"), "correct");
    const family = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"], topics: ["family"] }));
    assert.equal(gradeCard(draw(family, (c) => c.title === "mother"), "mamá"), "correct");
    assert.equal(gradeCard(draw(family, (c) => c.title === "mom, mother"), "madre"), "correct");
  });

  it("keeps small words exact, so a gloss can't take a similar word", () => {
    const next = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["small"] }));
    const formal = draw(next, (c) => c.title === "you (formal)");
    assert.equal(gradeCard(formal, "usted"), "correct");
    assert.equal(gradeCard(formal, "tú"), "wrong");
    const sino = draw(next, (c) => c.title === "but rather (after a negative)");
    assert.equal(gradeCard(sino, "sino"), "correct");
    assert.equal(gradeCard(sino, "pero"), "wrong");
  });

  it("treats a question word without its accent as a different word", () => {
    const card = draw(vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["small"] })), (c) => c.shown === "dónde");
    assert.equal(gradeCard(card, "donde"), "wrong");
    assert.equal(accentTrap(card, "donde"), "donde");
  });

  it("takes digits for a number", () => {
    const next = vocabDeck(options({ kinds: ["toEnglish"], wordTypes: ["small"] }));
    const nineteen = draw(next, (c) => c.title === "diecinueve");
    assert.equal(gradeCard(nineteen, "19"), "correct");
    assert.equal(gradeCard(nineteen, "nineteen"), "correct");
    assert.equal(gradeCard(nineteen, "18"), "wrong");
    assert.equal(gradeCard(draw(next, (c) => c.title === "cien"), "100"), "correct");
    assert.equal(gradeCard(draw(next, (c) => c.title === "mil"), "1,000"), "correct");
  });

  it("takes un poco for a little", () => {
    const next = vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["adverb"] }));
    assert.equal(gradeCard(draw(next, (c) => c.title === "a little, a bit"), "un poco"), "correct");
  });

  it("limits nouns to the chosen topics", () => {
    const foods = new Set(NOUNS.filter((n) => n.topic === "food").map((n) => n.es));
    const next = vocabDeck(options({ kinds: ["gender"], wordTypes: ["noun"], topics: ["food"] }));
    for (let i = 0; i < 200; i++) assert.ok(foods.has(next()!.title));
  });

  it("respects word types", () => {
    const next = vocabDeck(options({ kinds: ["toEnglish"], wordTypes: ["adverb"] }));
    const adverbs = new Set(ADVERBS.map((a) => a.es));
    for (let i = 0; i < 200; i++) assert.ok(adverbs.has(next()!.title));
  });

  it("returns nothing when no question fits", () => {
    assert.equal(vocabDeck(options({ kinds: [] }))(), null);
    assert.equal(vocabDeck(options({ kinds: ["gender"], wordTypes: ["adverb"] }))(), null);
    assert.equal(vocabDeck(options({ kinds: ["agreement"], wordTypes: ["noun"] }))(), null);
  });
});

describe("adjectives in Spanish", () => {
  it("accept the feminine form, and show the masculine", () => {
    const card = listedWordCard("adjective:bonito", "toSpanish")!;
    assert.equal(gradeCard(card, "bonita"), "correct");
    assert.equal(gradeCard(card, "bonito"), "correct");
    assert.equal(gradeCard(card, "bonitos"), "wrong");
    assert.equal(card.shown, "bonito");
    assert.equal(gradeCard(listedWordCard("adjective:trabajador", "toSpanish")!, "trabajadora"), "correct");
  });
});

describe("small words' extra answers", () => {
  it("accept contra for en contra de, but not the reverse or a made-up mix", () => {
    const card = listedWordCard("small:en contra de", "toSpanish")!;
    assert.equal(gradeCard(card, "contra"), "correct");
    assert.equal(gradeCard(card, "en contra de"), "correct");
    assert.equal(gradeCard(card, "contra de"), "wrong");
    assert.equal(card.shown, "en contra de");
    assert.equal(gradeCard(listedWordCard("small:contra", "toSpanish")!, "en contra de"), "wrong");
  });

  it("only name other small words", () => {
    const spellings = new Set(SMALL_WORDS.map((w) => w.es));
    for (const w of SMALL_WORDS) for (const a of w.also ?? []) assert.ok(spellings.has(a), `${w.es}: ${a}`);
  });
});

describe("adjective agreement", () => {
  it("tags the form asked in its gender, and says so when the meaning is typed instead", () => {
    const plural = listedWordCard("adjective:bonito", "agreement", () => 0.6)!;
    assert.deepEqual(plural.form, { label: "masculine plural", gender: "m" });
    assert.equal(gradeCard(plural, "bonitos"), "correct");
    assert.match(wrongNote(plural, "pretty") ?? "", /not a translation/);
    assert.equal(wrongNote(plural, "bonitas"), null);
    assert.equal(listedWordCard("adjective:bonito", "agreement", () => 0.3)!.form?.gender, "f");
  });

  it("leaves out words only said of women", () => {
    assert.equal(listedWordCard("adjective:embarazado", "agreement"), null);
    assert.equal(reviewCard("vocab:adjective:embarazado:agreement", SENTENCE_BANK, new Set()), null);
    const next = vocabDeck(options({ kinds: ["agreement"], wordTypes: ["adjective"] }), () => 0.5);
    for (let i = 0; i < 300; i++) assert.notEqual(next()!.title, "embarazado");
    for (const a of ADJECTIVES.filter((x) => x.feminineOnly)) assert.equal(listedWordCard(`adjective:${a.es}`, "toSpanish")!.answers.includes(a.es), true);
  });
});

describe("writing alternatives", () => {
  const sentence = { person: 2, es: "Mi hermano va a cumplir quince años.", en: "My brother is going to turn fifteen.", alt: ["My brother is turning fifteen years old."] };
  const bank = { ir: { present: [sentence] } };
  it("accept a sentence's alt translations in English, and still show the main one", () => {
    const card = writingCard(bank, findVerb("ir")!, "present", "toEnglish")!;
    assert.equal(gradeCard(card, "My brother is turning fifteen years old"), "correct");
    assert.equal(gradeCard(card, "my brother is going to turn fifteen"), "correct");
    assert.equal(gradeCard(card, "My brother is fifteen."), "wrong");
    assert.equal(card.shown, sentence.en);
  });
  it("don't turn English alternatives into Spanish answers", () => {
    const card = writingCard(bank, findVerb("ir")!, "present", "toSpanish")!;
    assert.deepEqual(card.answers, [sentence.es]);
  });
  it("accept a sentence's altEs translations in Spanish, and keep them out of English answers", () => {
    const spanish = { person: 4, es: "Ellos trabajaron sin descanso.", en: "They worked without rest.", altEs: ["Trabajaron sin descanso."] };
    const withEs = { trabajar: { preterite: [spanish] } };
    const toSpanish = writingCard(withEs, findVerb("trabajar")!, "preterite", "toSpanish")!;
    assert.equal(gradeCard(toSpanish, "trabajaron sin descanso"), "correct");
    assert.equal(gradeCard(toSpanish, "ellos trabajaron sin descanso"), "correct");
    assert.equal(toSpanish.shown, spanish.es);
    const toEnglish = writingCard(withEs, findVerb("trabajar")!, "preterite", "toEnglish")!;
    assert.deepEqual(toEnglish.answers, [spanish.en]);
  });
  it("accept a Spanish sentence without its subject pronoun, saying why it helps when the form is shared", () => {
    const yo = { person: 0, es: "Yo llegaba tarde a clase todos los días.", en: "I got to class late every day." };
    const card = writingCard({ llegar: { imperfect: [yo] } }, findVerb("llegar")!, "imperfect", "toSpanish")!;
    assert.equal(gradeCard(card, "Llegaba tarde a clase todos los días"), "correct");
    assert.equal(gradeCard(card, "Yo llegaba tarde a clase todos los días."), "correct");
    assert.equal(card.shown, yo.es);
    assert.equal(rightNote(card, "llegaba tarde a clase todos los dias"), "This works, but llegaba could be yo, él, ella or usted, so yo makes it clear who it is.");
    assert.equal(rightNote(card, "Yo llegaba tarde a clase todos los días"), null);

    // Llegué is only yo, so leaving out the pronoun needs no comment.
    const preterite = { person: 0, es: "¿Yo llegué tarde?", en: "Was I late?" };
    const plain = writingCard({ llegar: { preterite: [preterite] } }, findVerb("llegar")!, "preterite", "toSpanish")!;
    assert.equal(gradeCard(plain, "¿Llegué tarde?"), "correct");
    assert.equal(plain.rightNotes, undefined);

    // Nor does English, or a sentence with no pronoun to drop.
    assert.deepEqual(writingCard({ llegar: { imperfect: [yo] } }, findVerb("llegar")!, "imperfect", "toEnglish")!.answers, [yo.en]);
    const none = { person: 2, es: "Mi abuela llegaba temprano.", en: "My grandmother arrived early." };
    assert.deepEqual(writingCard({ llegar: { imperfect: [none] } }, findVerb("llegar")!, "imperfect", "toSpanish")!.answers, [none.es]);

    // A pronoun that leans on the next word stays: Y yo llegábamos would be wrong.
    const pair = { person: 3, es: "Ella y yo llegábamos juntos.", en: "She and I used to arrive together." };
    assert.deepEqual(writingCard({ llegar: { imperfect: [pair] } }, findVerb("llegar")!, "imperfect", "toSpanish")!.answers, [pair.es]);

    // Yo is quería's subject, not llamara's, so leaving it out is fine but says nothing about llamara.
    const other = { person: 2, es: "Yo quería que la niña se llamara Rosa.", en: "I wanted the girl to be named Rosa." };
    const card2 = writingCard({ llamarse: { subjImperfect: [other] } }, findVerb("llamarse")!, "subjImperfect", "toSpanish")!;
    assert.equal(gradeCard(card2, "Quería que la niña se llamara Rosa."), "correct");
    assert.equal(card2.rightNotes, undefined);
  });
});

describe("word cards", () => {
  it("carry the word's example sentence for after a miss, in both directions", () => {
    const candado = NOUNS.find((n) => n.es === "candado")!;
    const toSpanish = reviewCard("vocab:noun:candado:toSpanish", SENTENCE_BANK, new Set())!;
    const toEnglish = reviewCard("vocab:noun:candado:toEnglish", SENTENCE_BANK, new Set())!;
    assert.deepEqual(toSpanish.missedExample, candado.ex);
    assert.deepEqual(toEnglish.missedExample, candado.ex);
  });

  it("flag a noun asked in Spanish so a correct answer without its article can show it", () => {
    const toSpanish = reviewCard("vocab:noun:investigación:toSpanish", SENTENCE_BANK, new Set())!;
    assert.equal(toSpanish.articleHint, true);
    assert.equal(toSpanish.shown, "la investigación");
    assert.equal(gradeCard(toSpanish, "investigación"), "correct");
    assert.equal(gradeCard(toSpanish, "la investigación"), "correct");
    assert.equal(reviewCard("vocab:noun:investigación:toEnglish", SENTENCE_BANK, new Set())!.articleHint, undefined);
    assert.equal(reviewCard("vocab:adjective:grande:toSpanish", SENTENCE_BANK, new Set())?.articleHint, undefined);
  });
});

describe("other meanings", () => {
  it("list the rest of an English gloss after a correct answer, and nothing for a single meaning", () => {
    const card = reviewCard("vocab:noun:excursión:toEnglish", SENTENCE_BANK, new Set())!;
    assert.equal(gradeCard(card, "excursion"), "correct");
    assert.deepEqual(otherMeanings(card, "excursion"), ["outing", "day trip", "field trip", "trip"]);
    const one = reviewCard("vocab:noun:candado:toEnglish", SENTENCE_BANK, new Set())!;
    assert.deepEqual(otherMeanings(one, "padlock"), []);
    assert.deepEqual(otherMeanings(reviewCard("vocab:noun:excursión:toSpanish", SENTENCE_BANK, new Set())!, "la excursión"), []);
  });
});

describe("progress IDs", () => {
  const itemIds = (type: VocabOptions["wordTypes"][number], count: number) =>
    Array.from({ length: count }, (_, n) => {
      const next = vocabDeck({ kinds: ["toEnglish"], wordTypes: [type], topics: [] }, () => (n + 0.5) / count);
      return next()!.track!.item;
    });

  it("gives every word its own ID that Firestore accepts", () => {
    const ids = [
      ...itemIds("noun", NOUNS.length),
      ...itemIds("adjective", ADJECTIVES.length),
      ...itemIds("adverb", ADVERBS.length),
      ...itemIds("small", SMALL_WORDS.length),
    ];
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids.filter((id) => id.includes("/")), []);
  });
});

describe("blankCard", () => {
  it("blanks out exactly the conjugated form", () => {
    const card = blankCard(SENTENCE_BANK, verb("tener"), "present", () => 0);
    assert.ok(card);
    assert.equal(card.title, "_____ dos hermanas en Santo Domingo.");
    assert.equal(gradeCard(card, "tengo"), "correct");
    assert.equal(card.shown, "tengo");
    assert.equal(card.sentence, "Tengo dos hermanas en Santo Domingo.");
  });

  it("accepts the other participle in a fill-in-the-blank", () => {
    const card = blankCard(SENTENCE_BANK, verb("imprimir"), "pluperfect", () => 0);
    assert.ok(card);
    assert.equal(card.shown, "había impreso");
    assert.equal(gradeCard(card, "había imprimido"), "correct");
  });

  it("uses sentences for every person a verb has them for", () => {
    const seen = new Set<string>();
    for (let n = 0; n < 5; n++) seen.add(blankCard(SENTENCE_BANK, verb("tener"), "present", () => (n + 0.5) / 5)!.ask);
    assert.equal(seen.size, 5);
  });

  it("keeps a pronoun inside the blank for negative commands", () => {
    const card = blankCard(SENTENCE_BANK, verb("recordar"), "impNegative");
    assert.ok(card);
    assert.ok(card.title.includes("_____"));
    assert.equal(gradeCard(card, "no me recuerdes"), "correct");
  });

  it("skips tenses marked rare", () => {
    assert.equal(blankCard(SENTENCE_BANK, verb("saber"), "impAffirmative"), null);
  });

  it("can blank every sentence in the data", () => {
    let total = 0;
    for (const v of VERBS) {
      for (const tense of ["present", "preterite", "subjPresent", "impNegative"] as const) {
        if (blankCard(SENTENCE_BANK, v, tense)) total++;
      }
    }
    assert.ok(total > 800, `only ${total}`);
    const next = blankDeck(SENTENCE_BANK, VERBS.slice(0, 10), ["present"]);
    assert.ok(next()?.title.includes("_____"));
  });
});

describe("verbPracticeDeck", () => {
  const CORE = ["present", "preterite", "imperfect", "future", "conditional", "subjPresent"] as const;
  const drain = (next: () => Card | null) => {
    const cards: Card[] = [];
    for (let card = next(); card; card = next()) cards.push(card);
    return cards;
  };

  it("mixes verb forms and blanks for one verb, with no repeats", () => {
    const cards = drain(verbPracticeDeck(verb("hablar"), SENTENCE_BANK, [...CORE], new Set(), 15));
    assert.equal(cards.length, 15);
    assert.equal(new Set(cards.map((c) => `${c.id}|${c.title}`)).size, 15);
    assert.ok(cards.every((c) => c.track?.item?.startsWith("verb:hablar:")));
    const blanks = cards.filter((c) => c.title.includes("_____")).length;
    assert.ok(blanks > 0 && blanks < 15, `${blanks} blanks`);
  });

  it("gives fewer cards rather than repeating when the verb runs out", () => {
    const cards = drain(verbPracticeDeck(verb("hablar"), {}, ["present"], new Set(), 15));
    assert.equal(cards.length, 5);
  });
});

describe("today's review", () => {
  const rare = new Set<string>();
  for (const [inf, tenses] of Object.entries(SENTENCE_BANK)) {
    for (const [tense, entry] of Object.entries(tenses)) if (entry && "rare" in entry) rare.add(`${inf}:${tense}`);
  }
  const order = newItemOrder(rare);

  it("can rebuild a card for every item it would ever introduce", () => {
    const broken = order.filter((item) => {
      const card = reviewCard(item, SENTENCE_BANK, rare);
      return card?.track?.item !== item;
    });
    assert.deepEqual(broken, []);
    assert.equal(new Set(order).size, order.length);
  });

  it("starts with common verbs in the present, taking turns with words", () => {
    assert.ok(order[0].startsWith("verb:") && order[0].endsWith(":present"));
    assert.ok(order[1].startsWith("vocab:"));
  });

  it("leaves rare tenses out", () => {
    assert.ok(!order.some((item) => rare.has(item.slice("verb:".length))));
  });

  it("uses both kinds of verb question", () => {
    const blank = reviewCard("verb:tener:present", SENTENCE_BANK, rare, () => 0)!;
    const typed = reviewCard("verb:tener:present", SENTENCE_BANK, rare, () => 0.9)!;
    assert.ok(blank.title.includes("_____"));
    assert.equal(typed.title, "tener");
  });

  it("asks a well-learned verb tense from its meaning, on the same item, and leaves the rest as they were", () => {
    const next = reviewDeck(["verb:tener:present", "verb:volver:preterite", "vocab:noun:candado:toSpanish"], SENTENCE_BANK, rare, () => 0.9, new Set(["verb:volver:preterite", "vocab:noun:candado:toSpanish"]));
    assert.equal(next()?.title, "tener");
    const recall = next()!;
    assert.equal(recall.title, verb("volver").en);
    assert.equal(recall.titleIsSpanish, false);
    assert.equal(recall.track?.item, "verb:volver:preterite");
    assert.match(recall.explain!, /Also accepted: .*regresar/);
    // Recall only changes verb cards.
    assert.equal(next()?.track?.item, "vocab:noun:candado:toSpanish");
  });

  it("skips items whose word is gone instead of ending the session", () => {
    const next = reviewDeck(["vocab:noun:nope:gender", "verb:nope:present", "quiz:ser:0", "verb:tener:present"], SENTENCE_BANK, rare);
    assert.equal(next()?.track?.item, "verb:tener:present");
    assert.equal(next(), null);
  });
});

describe("drill settings", () => {
  it("lists exactly the noun topics in the data", () => {
    assert.deepEqual([...new Set(NOUNS.map((n) => n.topic))].sort(), NOUN_TOPICS);
  });

  it("falls back to defaults for missing or broken data", () => {
    assert.deepEqual(parseSettings(null), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings("not json"), DEFAULT_SETTINGS);
    assert.deepEqual(parseSettings("{}"), DEFAULT_SETTINGS);
  });

  it("keeps a valid session length and drops an unknown one", () => {
    assert.equal(parseSettings(JSON.stringify({ length: "50" })).length, "50");
    assert.equal(parseSettings(JSON.stringify({ length: "endless" })).length, "endless");
    assert.equal(parseSettings(JSON.stringify({ length: "7" })).length, "standard");
  });

  it("keeps valid choices and drops unknown ones", () => {
    const s = parseSettings(
      JSON.stringify({ mode: "vocabulary", pool: "nope", tenses: ["future", "madeUp"], kinds: [], topics: ["food", "zzz"] }),
    );
    assert.equal(s.mode, "vocabulary");
    assert.equal(s.pool, DEFAULT_SETTINGS.pool);
    assert.deepEqual(s.tenses, ["future"]);
    assert.deepEqual(s.kinds, []);
    assert.deepEqual(s.topics, ["food"]);
  });

  it("keeps how the verb is shown, defaulting to the Spanish verb", () => {
    assert.equal(DEFAULT_SETTINGS.verbCue, "spanish");
    assert.equal(parseSettings(JSON.stringify({ verbCue: "english" })).verbCue, "english");
    assert.equal(parseSettings(JSON.stringify({ verbCue: "sideways" })).verbCue, "spanish");
  });

  it("keeps flashcard choices and drops unknown ones", () => {
    const s = parseSettings(JSON.stringify({ mode: "flashcards", flashSide: "sideways", flashTypes: ["phrase", "verb"] }));
    assert.equal(s.mode, "flashcards");
    assert.equal(s.flashSide, DEFAULT_SETTINGS.flashSide);
    assert.deepEqual(s.flashTypes, ["phrase"]);
  });

  it("keeps writing directions and drops unknown ones", () => {
    assert.deepEqual(parseSettings(JSON.stringify({ writingSides: ["toSpanish", "nope"] })).writingSides, ["toSpanish"]);
    assert.deepEqual(parseSettings(JSON.stringify({ writingSides: [] })).writingSides, []);
    assert.equal(parseSettings(JSON.stringify({ mode: "writing" })).mode, "writing");
  });
});

describe("flashcardDeck", () => {
  const all = (next: () => Card | null) => {
    const cards: Card[] = [];
    for (let card = next(); card; card = next()) cards.push(card);
    return cards;
  };

  it("asks each chosen word once, then runs out", () => {
    const cards = all(flashcardDeck({ side: "toEnglish", types: ["phrase"], topics: [] }));
    assert.equal(cards.length, PHRASES.length);
    assert.equal(new Set(cards.map((c) => c.id)).size, PHRASES.length);
  });

  it("shares its item with the typed question", () => {
    const card = flashcardDeck({ side: "toSpanish", types: ["noun"], topics: [] })();
    assert.ok(card?.flashcard);
    assert.match(card.track?.item ?? "", /^vocab:noun:.+:toSpanish$/);
    assert.equal(reviewCard(card.track!.item, SENTENCE_BANK, new Set())?.flashcard, undefined);
  });

  it("hides the Spanish on the front going to Spanish, and shows it going to English", () => {
    const toSpanish = all(flashcardDeck({ side: "toSpanish", types: ["noun"], topics: ["family"] })).find((c) => c.shown === "la madre");
    assert.equal(toSpanish?.title, "mother");
    assert.equal(toSpanish?.flashcard?.example?.es, "Mi madre vive en Santiago.");
    const toEnglish = all(flashcardDeck({ side: "toEnglish", types: ["noun"], topics: ["family"] })).find((c) => c.shown === "mother");
    assert.equal(toEnglish?.title, "la madre");
  });

  it("limits nouns by topic and leaves other word types alone", () => {
    const cards = all(flashcardDeck({ side: "toEnglish", types: ["noun", "adverb"], topics: ["family"] }));
    const family = NOUNS.filter((n) => n.topic === "family").length;
    assert.equal(cards.length, family + ADVERBS.length);
  });

  it("is empty with nothing chosen", () => {
    assert.equal(flashcardDeck({ side: "toEnglish", types: [], topics: [] })(), null);
  });

  it("brings phrases back in review as multiple choice, graded by the app, on the same item as the flashcard", () => {
    for (const side of ["toEnglish", "toSpanish"] as const) {
      for (const card of all(flashcardDeck({ side, types: ["phrase"], topics: [] }))) {
        const rebuilt = reviewCard(card.track!.item, SENTENCE_BANK, new Set());
        assert.ok(rebuilt?.choices && !rebuilt.flashcard, card.id);
        assert.deepEqual(rebuilt.track, card.track);
        assert.equal(rebuilt.choices.length, 4);
        assert.equal(new Set(rebuilt.choices).size, 4);
        assert.ok(rebuilt.choices.includes(rebuilt.shown));
        assert.equal(gradeCard(rebuilt, rebuilt.shown), "correct");
        for (const wrong of rebuilt.choices.filter((c) => c !== rebuilt.shown)) assert.equal(gradeCard(rebuilt, wrong), "wrong");
      }
    }
    assert.equal(reviewCard("vocab:phrase:gone:toEnglish", SENTENCE_BANK, new Set()), null);
  });

  it("brings a missed phrase back the other way as multiple choice too, but a flashcard as a flashcard", () => {
    const choice = reviewCard("vocab:phrase:¿Qué bolá?:toEnglish", SENTENCE_BANK, new Set())!;
    const flipped = otherWay(choice)!;
    assert.equal(flipped.track?.item, "vocab:phrase:¿Qué bolá?:toSpanish");
    assert.ok(flipped.choices && !flipped.flashcard);
    const flash = all(flashcardDeck({ side: "toEnglish", types: ["phrase"], topics: [] })).find((c) => c.title === "¿Qué bolá?")!;
    assert.ok(otherWay(flash)?.flashcard);
  });

  it("carries a phrase's note to the answer side", () => {
    const card = all(flashcardDeck({ side: "toEnglish", types: ["phrase"], topics: [] })).find((c) => c.title === "¿Qué bolá?");
    assert.equal(card?.flashcard?.note, "Slang, very informal. Used in Cuba.");
  });

  it("says where a phrase is heard, with or without a note, on flashcards and review choices", () => {
    const flash = (es: string) => all(flashcardDeck({ side: "toEnglish", types: ["phrase"], topics: [] })).find((c) => c.title === es);
    assert.equal(flash("¡Wepa!")?.flashcard?.note, "Used in Puerto Rico.");
    assert.equal(flash("Me choca.")?.flashcard?.note, "Chocar is to crash, and in Mexico also to annoy: me choca esperar. Used in Mexico.");
    assert.equal(flash("Gracias.")?.flashcard?.note, undefined);
    const choice = phraseChoiceCard(PHRASES.find((p) => p.es === "¡Pura vida!")!, "toEnglish", () => 0);
    assert.match(choice.explain ?? "", /Used in Costa Rica\.$/);
  });
});

describe("shared present and preterite forms", () => {
  const nosotros = { person: 3, es: "Vivimos en un apartamento cerca del malecón.", en: "We live in an apartment near the seawall." };
  it("say which tense a Spanish to English card is in, since the form is the same in both", () => {
    const card = writingCard({ vivir: { present: [nosotros] } }, findVerb("vivir")!, "present", "toEnglish", () => 0)!;
    assert.equal(card.explain, "vivimos is the same in the present and the preterite, so it could be either. This card is in the present.");
  });
  it("say nothing when the forms differ, or for English to Spanish", () => {
    const yo = { person: 0, es: "Vivo en un apartamento.", en: "I live in an apartment." };
    assert.equal(writingCard({ vivir: { present: [yo] } }, findVerb("vivir")!, "present", "toEnglish", () => 0)!.explain, undefined);
    assert.equal(writingCard({ vivir: { present: [nosotros] } }, findVerb("vivir")!, "present", "toSpanish", () => 0)!.explain, undefined);
    const irregular = { person: 3, es: "Tenemos un perro.", en: "We have a dog." };
    assert.equal(writingCard({ tener: { present: [irregular] } }, findVerb("tener")!, "present", "toEnglish", () => 0)!.explain, undefined);
  });
});

describe("writingDeck", () => {
  const verbs = VERBS.slice(0, 10);
  const toSpanish = writingCard(SENTENCE_BANK, verb("tener"), "present", "toSpanish", () => 0)!;
  const toEnglish = writingCard(SENTENCE_BANK, verb("tener"), "present", "toEnglish", () => 0)!;

  it("shows one language and expects the other", () => {
    assert.equal(toSpanish.title, toEnglish.shown);
    assert.equal(toEnglish.title, toSpanish.shown);
    assert.equal(toSpanish.titleIsSpanish, false);
    assert.equal(toEnglish.titleIsSpanish, true);
    assert.ok(toSpanish.writing && toEnglish.writing);
  });

  it("accepts the model answer, with or without punctuation", () => {
    assert.equal(gradeCard(toSpanish, toSpanish.shown), "correct");
    assert.equal(gradeCard(toSpanish, toSpanish.shown.replace(/[.?!¿¡]/g, "").toUpperCase()), "correct");
    assert.equal(gradeCard(toEnglish, toEnglish.shown.replace(/[.?!]/g, "")), "correct");
  });

  it("treats a phone's curly apostrophe as a plain one", () => {
    const card = { ...toEnglish, answers: ["I'm tired."], shown: "I'm tired." };
    assert.equal(gradeCard(card, "I’m tired"), "correct");
  });

  it("flags a missing accent in Spanish, and doesn't care in English", () => {
    const spanish = { ...toSpanish, answers: ["Ella está aquí."] };
    assert.equal(gradeCard(spanish, "Ella está aqui."), "accent");
    // Esta is a word of its own, so that one is a different word.
    assert.equal(gradeCard(spanish, "Ella esta aquí."), "wrong");
    const english = { ...toEnglish, answers: ["We drove to Bogotá."] };
    assert.equal(gradeCard(english, "We drove to Bogota"), "correct");
  });

  it("leaves a different wording to the learner", () => {
    assert.equal(gradeCard(toEnglish, "something else entirely"), "wrong");
  });

  it("stays out of the schedule, and saves one item per direction", () => {
    assert.equal(toSpanish.track?.item, "writing:toSpanish");
    assert.equal(toEnglish.track?.item, "writing:toEnglish");
    assert.equal(schedulable(toSpanish.track!.item), false);
    assert.equal(toSpanish.track?.tense, undefined);
  });

  it("uses both directions when both are chosen, and only one otherwise", () => {
    const seen = new Set<string>();
    const next = writingDeck(SENTENCE_BANK, verbs, ["present"], ["toEnglish", "toSpanish"]);
    for (let i = 0; i < 100; i++) seen.add(next()?.badge ?? "");
    assert.deepEqual([...seen].sort(), ["English to Spanish", "Spanish to English"]);
    assert.equal(writingDeck(SENTENCE_BANK, verbs, ["present"], ["toSpanish"])()?.badge, "English to Spanish");
  });

  it("is empty with nothing to ask", () => {
    assert.equal(writingDeck(SENTENCE_BANK, verbs, ["present"], [])(), null);
    assert.equal(writingDeck(SENTENCE_BANK, verbs, [], ["toEnglish"])(), null);
    assert.equal(writingDeck(SENTENCE_BANK, [], ["present"], ["toEnglish"])(), null);
  });

  it("skips tenses with no sentence", () => {
    assert.equal(writingCard(SENTENCE_BANK, verb("oponer"), "present", "toEnglish"), null);
    assert.ok(writingDeck(SENTENCE_BANK, [verb("oponer")], ["present", "preterite"], ["toEnglish"])());
  });
});

describe("dictation", () => {
  const verbs = VERBS.slice(0, 20);

  it("plays a whole sentence and takes it back typed loosely", () => {
    const next = dictationDeck(SENTENCE_BANK, verbs, ["present", "preterite"]);
    for (let i = 0; i < 100; i++) {
      const card = next();
      assert.ok(card?.dictation, "dictation card");
      assert.equal(gradeCard(card, card.answers[0]), "correct", card.id);
      // Punctuation and capitals don't count.
      assert.equal(gradeCard(card, card.answers[0].replace(/[¿¡.,!?]/g, "").toUpperCase()), "correct", card.id);
      assert.ok(!/\d/.test(card.answers[0]), card.id);
    }
  });

  it("tells an accent slip from a wrong word", () => {
    const card = dictationCard(SENTENCE_BANK, verb("ser"), "present", () => 0.3);
    assert.ok(card);
    assert.equal(card.answers[0], "¿De dónde eres?");
    assert.equal(gradeCard(card, "de dónde éres"), "accent");
    assert.equal(gradeCard(card, "de donde eres"), "wrong");
    assert.equal(gradeCard(card, "de dónde es"), "wrong");
  });

  it("stays out of the schedule", () => {
    const card = dictationDeck(SENTENCE_BANK, verbs, ["present"])();
    assert.equal(card?.track?.item, "listening:dictation");
    assert.equal(schedulable(card!.track!.item), false);
  });
});

describe("studyCards", () => {
  it("shows each chosen word once, with its two sides", () => {
    const cards = studyCards({ side: "toEnglish", types: ["adverb"], topics: [] });
    assert.equal(cards.length, ADVERBS.length);
    assert.equal(new Set(cards.map((c) => c.id)).size, cards.length);
    assert.ok(cards.every((c) => c.front.spanish && !c.back.spanish));
  });

  it("puts English first, or mixes", () => {
    assert.ok(studyCards({ side: "toSpanish", types: ["adverb"], topics: [] }).every((c) => !c.front.spanish && c.back.spanish));
    const mixed = studyCards({ side: "mixed", types: ["noun", "adjective"], topics: [] });
    assert.ok(mixed.some((c) => c.front.spanish) && mixed.some((c) => !c.front.spanish));
  });

  it("shows nouns with their article, and keeps to the chosen topics", () => {
    const cards = studyCards({ side: "toEnglish", types: ["noun"], topics: ["food"] });
    assert.equal(cards.length, NOUNS.filter((n) => n.topic === "food").length);
    assert.ok(cards.every((c) => /^(el|la|los|las) /.test(c.front.text)), "articles");
  });

  it("is empty with nothing chosen", () => {
    assert.deepEqual(studyCards({ side: "mixed", types: [], topics: [] }), []);
  });
});

describe("settings for the new modes", () => {
  it("keeps a saved learning side and falls back from a bad one", () => {
    assert.equal(parseSettings(JSON.stringify({ mode: "study", studySide: "toSpanish" })).studySide, "toSpanish");
    assert.equal(parseSettings(JSON.stringify({ mode: "listening" })).mode, "listening");
    assert.equal(parseSettings(JSON.stringify({ studySide: "sideways" })).studySide, DEFAULT_SETTINGS.studySide);
  });
});

describe("accent slips in vocabulary", () => {
  it("counts a different word as wrong and a slip as a slip", () => {
    const papa = draw(vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"] })), (c) => c.answers.includes("papá"));
    assert.equal(gradeCard(papa, "papa"), "wrong");
    assert.equal(gradeCard(papa, "el papa"), "wrong");
    const cancion = draw(vocabDeck(options({ kinds: ["toSpanish"], wordTypes: ["noun"] })), (c) => c.answers.includes("canción"));
    assert.equal(gradeCard(cancion, "cancion"), "accent");
  });
});

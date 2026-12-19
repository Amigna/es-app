import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Answer } from "./progress";
import {
  MASTERED_DAYS,
  PILE_DAYS,
  RECALL_SHARE,
  RECALL_STABILITY,
  RECALL_VERB_ANSWERS,
  addDays,
  daysBetween,
  pickToday,
  pileExcess,
  planReviews,
  reviewItem,
  schedulable,
  spreadPile,
  type Schedule,
  type TodayData,
} from "./schedule";

const answer = (item: string, grade: Answer["grade"], day: string): Answer => ({ item, grade, day });

describe("dates", () => {
  it("adds days across months, years and clock changes", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(addDays("2027-03-13", 2), "2027-03-15");
    assert.equal(daysBetween("2026-12-31", "2027-01-02"), 2);
    assert.equal(daysBetween("2027-03-13", "2027-03-15"), 2);
  });
});

describe("reviewItem", () => {
  it("brings a missed new item back tomorrow", () => {
    assert.equal(reviewItem(undefined, "wrong", "2026-11-01").due, "2026-11-02");
  });

  it("waits longer after a correct answer than an accent slip", () => {
    const good = reviewItem(undefined, "correct", "2026-11-01");
    const accent = reviewItem(undefined, "accent", "2026-11-01");
    assert.equal(good.due, "2026-11-03");
    assert.ok(accent.due < good.due);
  });

  it("spreads reviews out as an item keeps being remembered", () => {
    const first = reviewItem(undefined, "correct", "2026-11-01");
    const second = reviewItem(first, "correct", first.due);
    const third = reviewItem(second, "correct", second.due);
    assert.ok(daysBetween(second.last, second.due) > daysBetween(first.last, first.due));
    assert.ok(daysBetween(third.last, third.due) > daysBetween(second.last, second.due));
  });

  it("brings a forgotten item back soon", () => {
    const known = reviewItem(reviewItem(undefined, "correct", "2026-11-01"), "correct", "2026-11-03");
    assert.equal(reviewItem(known, "wrong", known.due).due, addDays(known.due, 2));
  });
});

describe("planReviews", () => {
  it("leaves quiz questions out", () => {
    assert.equal(schedulable("quiz:ser-estar:0"), false);
    assert.deepEqual(planReviews([answer("quiz:ser-estar:0", "correct", "2026-11-01")], {}).schedules, {});
  });

  it("counts only the first answer each day", () => {
    const plan = planReviews(
      [answer("verb:ir:present", "wrong", "2026-11-01"), answer("verb:ir:present", "correct", "2026-11-01")],
      {},
    );
    assert.equal(plan.schedules["verb:ir:present"].due, "2026-11-02");
    assert.deepEqual(plan.fresh, ["verb:ir:present"]);
    const { newItems, reviews } = plan.perDay["2026-11-01"];
    assert.deepEqual({ newItems, reviews }, { newItems: 1, reviews: 0 });
  });

  it("doesn't move a schedule when a batch is sent twice", () => {
    const answers = [answer("verb:ir:present", "correct", "2026-11-03")];
    const first = planReviews(answers, { "verb:ir:present": reviewItem(undefined, "correct", "2026-11-01") });
    const again = planReviews(answers, first.schedules);
    assert.deepEqual(again.schedules, {});
    assert.deepEqual(again.perDay, {});
  });

  it("separates new items from reviews", () => {
    const stored = { "verb:ir:present": reviewItem(undefined, "correct", "2026-11-01") };
    const plan = planReviews([answer("verb:ir:present", "correct", "2026-11-03"), answer("verb:ser:present", "correct", "2026-11-03")], stored);
    const { newItems, reviews } = plan.perDay["2026-11-03"];
    assert.deepEqual({ newItems, reviews }, { newItems: 1, reviews: 1 });
    assert.deepEqual(plan.fresh, ["verb:ser:present"]);
  });

  it("counts recall only for items that had come due, by how they went", () => {
    const learned = reviewItem(undefined, "correct", "2026-11-01");
    const stored = {
      "verb:ir:present": learned,
      "verb:ser:present": learned,
      "verb:ver:present": learned,
      "verb:dar:present": learned,
    };
    const due = learned.due;
    const plan = planReviews(
      [
        answer("verb:ir:present", "correct", due),
        answer("verb:ser:present", "accent", due),
        answer("verb:ver:present", "wrong", addDays(due, 2)),
        // A second answer the same day doesn't count again.
        answer("verb:ir:present", "wrong", due),
      ],
      stored,
    );
    assert.deepEqual(plan.perDay[due].recall, { right: 1, accent: 1, wrong: 0 });
    assert.deepEqual(plan.perDay[addDays(due, 2)].recall, { right: 0, accent: 0, wrong: 1 });
    // Practiced before its due day: a review, but not a test of memory.
    const before = addDays(due, -1);
    assert.ok(before > learned.last, "the item needs a day between its last review and its due day");
    const practiced = planReviews([answer("verb:dar:present", "correct", before)], stored).perDay[before];
    assert.equal(practiced.reviews, 1);
    assert.deepEqual(practiced.recall, { right: 0, accent: 0, wrong: 0 });
    // A new item isn't a recall either.
    assert.deepEqual(planReviews([answer("verb:tener:present", "correct", due)], stored).perDay[due].recall, { right: 0, accent: 0, wrong: 0 });
  });

  it("counts items crossing into mastered and falling out, by day, once", () => {
    const day = "2026-11-21";
    const schedule = (stability: number): Schedule => ({ stability, difficulty: 5, due: addDays(day, -1), last: addDays(day, -20) });
    const stored = { "verb:ir:present": schedule(MASTERED_DAYS - 3), "verb:ser:present": schedule(MASTERED_DAYS + 30), "verb:ver:present": schedule(MASTERED_DAYS + 30) };
    const plan = planReviews(
      [
        answer("verb:ir:present", "correct", day),
        answer("verb:ser:present", "wrong", day),
        answer("verb:ver:present", "correct", day),
        answer("verb:dar:present", "correct", day),
      ],
      stored,
    );
    // Preconditions: ir crosses up, ser falls out, ver stays mastered, dar is new.
    assert.ok(plan.schedules["verb:ir:present"].stability >= MASTERED_DAYS);
    assert.ok(plan.schedules["verb:ser:present"].stability < MASTERED_DAYS);
    assert.equal(plan.perDay[day].mastered, 0, "one up and one down");
    assert.equal(planReviews([answer("verb:ir:present", "correct", day)], stored).perDay[day].mastered, 1);
    // A batch sent twice doesn't count again.
    const saved = { ...stored, "verb:ir:present": plan.schedules["verb:ir:present"] };
    assert.deepEqual(planReviews([answer("verb:ir:present", "correct", day)], saved).perDay, {});
  });

  it("handles days in a backlog in order", () => {
    const plan = planReviews([answer("verb:ir:present", "correct", "2026-11-01"), answer("verb:ir:present", "correct", "2026-11-03")], {});
    assert.equal(plan.schedules["verb:ir:present"].last, "2026-11-03");
    assert.deepEqual(plan.fresh, ["verb:ir:present"]);
  });
});

describe("pickToday", () => {
  const data: TodayData = { due: ["a", "b"], seen: ["a", "b", "c"], newDone: 0, reviewsDone: 0, reviewsPerDay: 50, newPerDay: 2, wanted: [] };
  const order = ["a", "c", "d", "e", "f"];

  it("puts wanted items first among new ones, within the daily limit", () => {
    assert.deepEqual(pickToday({ ...data, wanted: ["f"] }, order).fresh, ["f", "d"]);
    assert.deepEqual(pickToday({ ...data, wanted: ["f", "e", "d"], newDone: 1 }, order).fresh, ["f"]);
  });

  it("skips wanted items already started or not in the order", () => {
    assert.deepEqual(pickToday({ ...data, wanted: ["c", "gone"] }, order).fresh, ["d", "e"]);
  });

  it("takes what's due plus new items that haven't started", () => {
    assert.deepEqual(pickToday(data, order), { reviews: ["a", "b"], fresh: ["d", "e"], paused: false, recall: [] });
  });

  it("asks well-learned verb tenses of well-known verbs from the meaning, and nothing else", () => {
    const due = ["verb:volver:preterite", "verb:ir:present", "vocab:noun:casa:gender", "verb:ser:present"];
    const stability = { "verb:volver:preterite": RECALL_STABILITY, "verb:ir:present": RECALL_STABILITY - 1, "vocab:noun:casa:gender": 90 };
    const verbAnswers = { volver: RECALL_VERB_ANSWERS, ir: 500 };
    assert.deepEqual(pickToday({ ...data, due, stability, verbAnswers }, order).recall, ["verb:volver:preterite"]);
  });

  it("keeps the infinitive for a verb answered right too few times, however stable the tense", () => {
    const due = ["verb:volver:preterite"];
    const stability = { "verb:volver:preterite": 60 };
    assert.deepEqual(pickToday({ ...data, due, stability, verbAnswers: { volver: RECALL_VERB_ANSWERS - 1 } }, order).recall, []);
    assert.deepEqual(pickToday({ ...data, due, stability }, order).recall, []);
  });

  it("asks at most a fifth of the reviews from the meaning, the most stable first", () => {
    const due = Array.from({ length: 10 }, (_, i) => `verb:v${i}:present`);
    const stability = Object.fromEntries(due.map((item, i) => [item, RECALL_STABILITY + i]));
    const verbAnswers = Object.fromEntries(due.map((_, i) => [`v${i}`, 50]));
    assert.equal(RECALL_SHARE, 0.2);
    assert.deepEqual(pickToday({ ...data, due, stability, verbAnswers }, order).recall, ["verb:v9:present", "verb:v8:present"]);
  });

  it("keeps the infinitive for verbs the level doesn't ask from the meaning", () => {
    const due = ["verb:volver:preterite", "verb:ser:present", "a", "b", "c"];
    const stability = { "verb:volver:preterite": 60, "verb:ser:present": 30 };
    const verbAnswers = { volver: 50, ser: 50 };
    const today = pickToday({ ...data, due, stability, verbAnswers }, order, { recallVerbs: new Set(["ser"]) });
    assert.deepEqual(today.recall, ["verb:ser:present"]);
  });

  it("counts new items already done today", () => {
    assert.deepEqual(pickToday({ ...data, newDone: 1 }, order).fresh, ["d"]);
    assert.deepEqual(pickToday({ ...data, newDone: 5 }, order).fresh, []);
  });

  it("stops at the daily review limit", () => {
    assert.deepEqual(pickToday({ ...data, reviewsDone: 49 }, order).reviews, ["a"]);
    assert.deepEqual(pickToday({ ...data, reviewsDone: 50 }, order).reviews, []);
    assert.deepEqual(pickToday({ ...data, reviewsPerDay: 1 }, order).reviews, ["a"]);
  });

  describe("pausing new items while the pile is bigger than a day's limit", () => {
    const pile = (n: number) => Array.from({ length: n }, (_, i) => `due${i}`);

    it("pauses them, wanted ones included, when more is due than the limit", () => {
      const today = pickToday({ ...data, due: pile(51), wanted: ["f"] }, order);
      assert.equal(today.paused, true);
      assert.deepEqual(today.fresh, []);
      assert.equal(today.reviews.length, 50);
    });

    it("keeps them when exactly a day's worth is due", () => {
      const today = pickToday({ ...data, due: pile(50) }, order);
      assert.equal(today.paused, false);
      assert.deepEqual(today.fresh, ["d", "e"]);
    });

    it("counts reviews already done today against the limit", () => {
      assert.equal(pickToday({ ...data, due: pile(21), reviewsDone: 30 }, order).paused, true);
      assert.equal(pickToday({ ...data, due: pile(20), reviewsDone: 30 }, order).paused, false);
      // The limit is used up and some are still due: tomorrow starts behind, so nothing new today either.
      assert.equal(pickToday({ ...data, due: pile(1), reviewsDone: 50 }, order).paused, true);
    });

    it("lets a pile of 343 shrink by the limit each day, and resumes new items once it fits", () => {
      // The real account: 343 due, 50 a day. Leaving out reviewed items that come due again, it fits on day 7.
      let due = 343;
      const days: boolean[] = [];
      while (due > 0) {
        const today = pickToday({ ...data, due: pile(Math.min(due, 101)) }, order);
        days.push(today.paused);
        due -= today.reviews.length;
      }
      assert.deepEqual(days, [true, true, true, true, true, true, false]);
    });
  });
});

describe("capping the pile after a break", () => {
  it("keeps at most PILE_DAYS of the daily limit overdue", () => {
    assert.equal(PILE_DAYS, 2);
    assert.equal(pileExcess(343, 50), 243);
    assert.equal(pileExcess(PILE_DAYS * 50, 50), 0);
    assert.equal(pileExcess(10, 50), 0);
  });

  it("spreads the rest over the coming days at half the limit, most overdue first", () => {
    const items = Array.from({ length: 60 }, (_, i) => `due${i}`);
    const days = spreadPile(items, "2026-12-30", 50);
    assert.equal(days.due0, "2026-12-31");
    assert.equal(days.due24, "2026-12-31");
    assert.equal(days.due25, "2027-01-01");
    assert.equal(days.due59, "2027-01-02");
    assert.equal(Object.keys(days).length, 60);
  });

  it("brings new items back on day 3 of a 343 pile done at 50 a day, not day 7", () => {
    // Leaving out reviewed items that come due again, and anything coming due on its own.
    const start = "2026-12-01";
    const data: TodayData = { due: [], seen: [], newDone: 0, reviewsDone: 0, reviewsPerDay: 50, newPerDay: 10, wanted: [] };
    const comingBack = new Map<string, number>();
    let due = 343;
    const paused: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      const day = addDays(start, i);
      due += comingBack.get(day) ?? 0;
      const excess = pileExcess(due, 50);
      for (const back of Object.values(spreadPile(Array.from({ length: excess }, (_, n) => `x${n}`), day, 50))) {
        comingBack.set(back, (comingBack.get(back) ?? 0) + 1);
      }
      due -= excess;
      const today = pickToday({ ...data, due: Array.from({ length: Math.min(due, 101) }, (_, n) => `due${n}`) }, ["new"]);
      paused.push(today.paused);
      due -= today.reviews.length;
    }
    // 100 stay overdue and 243 come back 25 a day, so from day 3 a day's reviews fit the limit.
    assert.deepEqual(paused, [true, true, false, false, false, false]);
  });
});

describe("flashcards on the schedule", () => {
  it("schedules a phrase like a word, so knowing it pushes it further out than missing it", () => {
    const item = "vocab:phrase:Mucho gusto.:toEnglish";
    const knew = planReviews([{ item, grade: "correct", day: "2026-11-01" }], {});
    const missed = planReviews([{ item, grade: "wrong", day: "2026-11-01" }], {});
    assert.deepEqual(knew.fresh, [item]);
    assert.ok(knew.schedules[item].due > missed.schedules[item].due);
  });
});

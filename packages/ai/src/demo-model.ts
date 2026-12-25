import type { Locale } from "@ai-quotes/domain";
import { DETAIL, Draft, hasAny, type Remark, type Task } from "./demo-draft.ts";
import {
  ideasOf, namesSomething, nounsOf, readHeight, readNotes, readRoom, roomOfAll, withoutHeight,
  type Clause, type Ideas, type Names, type Room, type Sentence,
} from "./demo-reading.ts";
import { ACTION_WORDS, ANOTHER, CORRECTION, DAMAGED, REDO, ROOM, UNKNOWN_ORDER, withOneWord } from "./demo-words.ts";
import { hasSeveralSizes, plainText, statedNumbers } from "./measures-in-text.ts";
import type { DraftModel, DraftRequest, RawProposal } from "./model.ts";

const NOTHING: Names = new Set();
const INSTALL: Names = new Set(["install"]);
/** Whoever is installing or building goes on doing it. Whoever takes the carpet out does not put the toilet in. */
const BUILDING: Names = new Set(["install", "replace", "build", "frame"]);
const TRADES: Names = new Set(["plumber", "electrician", "carpenter", "labor"]);
/** What a detail may be without being work of its own: a vanity has sinks, and a hood has a light. */
const PARTS: Names = new Set(["sink", "light", "faucet", "glass", "tile", "door"]);

/** "Replace the carpet with laminate" is taking one out and putting the other in. */
const REPLACED_BY = /\b(?:replac\w+|chang\w+|swap\w*|switch\w*|cambi\w+|reempla[cz]\w+|sustitu\w+)\b(.*?[^\d ]) (?:with|for|to|por|con) (.*)$/u;
/** What for: "remove the wall to build a closet". */
const PURPOSE = / (?:to|para) \p{L}+.*$/u;
const EVERY_ROOM = /\b(?:both|amb[oa]s|(?:each|every) room|all (?:the )?rooms|(?:todos los|cada) cuartos?)\b/u;

const countIn = (plain: string) => statedNumbers(plain).find(({ tag }) => tag === "none");
/** The first verb as it was written, or nothing. */
const verbOf = (words: string) => words.split(/\s+/u).find((word) => ACTION_WORDS.has(plainText(word))) ?? "";

/** Goes through the notes in order, and works out what each piece asks for. */
class Listener {
  private readonly job: string;
  private readonly locale: Locale;
  private readonly draft: Draft;
  private readonly sentences: readonly Sentence[];
  private readonly hasSizes: boolean;
  private readonly remarks: Remark[] = [];
  private room: Room | null;
  private height: number | null = null;
  private isRoomPainted = false;
  /** The last thing that was spoken of, and the last work that was understood. */
  private before: Clause | null = null;
  private last: Task | null = null;

  // What only lasts for one sentence.
  /** "Paint the walls and the ceiling": the second one is painted too. */
  private inherited: { readonly actions: Names; readonly verb: string } = { actions: NOTHING, verb: "" };
  /** "The walls and the ceiling are damaged" says it of both. */
  private half: Remark | null = null;
  private lastHere: Task | null = null;
  /** "No wait": what comes now takes the place of what was said. */
  private isCorrected = false;

  constructor(request: DraftRequest) {
    this.job = request.job;
    this.locale = request.locale;
    this.draft = new Draft(request);
    this.sentences = readNotes(request.job, request.locale);
    this.hasSizes = hasSeveralSizes(plainText(request.job));
    this.room = roomOfAll(this.sentences, request.locale);
  }

  listen(): RawProposal {
    for (const { plain, clauses } of this.sentences) {
      // "Bedroom 12x15 and office 10x10, carpet in both": the demo does not add rooms up, it asks.
      const room = hasSeveralSizes(plain) ? null : (readRoom(plain) ?? this.room);
      // "The room is 12x15. The ceilings are 9 ft."
      this.height = readHeight(plain) ?? this.height;
      this.room = room === null ? null : { ...room, height: room.height ?? this.height };
      this.inherited = { actions: NOTHING, verb: "" };
      this.half = this.lastHere = null;
      this.isCorrected = false;
      clauses.forEach((clause, index) => { this.hear(clause, clauses, index); });
    }
    return this.draft.finish(this.remarks, this.isRoomPainted);
  }

  private hear(clause: Clause, clauses: readonly Clause[], index: number): void {
    const { ideas, plain, start, end } = clause;
    const next = clauses[index + 1];
    if (this.isRemark(clause, next)) return;
    const main = this.withoutDetails(clause);
    if (ideas.actions.size > 0) this.inherited = { actions: main.ideas.actions, verb: verbOf(this.job.slice(start, end)) };
    const [first = ""] = /\p{L}+/u.exec(plain) ?? [];
    if (ideas.actions.size === 0 && this.locale === "es" && ideas.unknown.includes(first) && UNKNOWN_ORDER.test(first)) {
      this.draft.unlisted({ said: ideas, start, end, plain });
      return;
    }
    const isCorrection = this.last !== null && (this.isCorrected || CORRECTION.test(plain));
    if (this.isRepeated(clause, isCorrection) || this.isSharedWithNext(clause, next)) return;

    const { before } = this;
    const meant = this.meaningOf(main, clauses.slice(index + 1));
    if (namesSomething(ideas.things)) this.before = main;
    if (meant === null) {
      this.unknown(clause);
      return;
    }
    const asked = this.inPlaceOf(meant, clause);
    // "The floor is 5 by 8, she wants tile": of all the tile, the one for the floor.
    const task = before === null ? asked : { ...asked, said: this.draft.toldApart(asked.said, nounsOf(before.ideas.things)) };
    // "Two rooms, 10x12 and 11x14": each size is one of them.
    const known = this.hasSizes && EVERY_ROOM.test(plain) ? null : this.room ?? this.sizeOf(plain);
    const size = known !== null && next?.isSize === true ? { ...known, count: null } : known;
    if (this.draft.quote(task, size)) {
      if (isCorrection) this.draft.correct();
      this.last = this.lastHere = task;
    } else this.withoutPrice(task, clause, size);
  }

  /** What only says how things are is kept, to ask about it if nothing else answers it. */
  private isRemark(clause: Clause, next: Clause | undefined): boolean {
    const { ideas, plain, start, end } = clause;
    const isNamed = namesSomething(ideas.things);
    if (!isNamed && REDO.test(plain) && ROOM.test(plain)) {
      this.remarks.push({ start, end, things: ideas.things, linesBefore: this.draft.count });
      return true;
    }
    const remark = { start: this.half?.start ?? start, end, things: new Set([...(this.half?.things ?? []), ...ideas.things]) };
    if (!clause.isRemark) {
      const isHalf = isNamed && next?.isRemark === true && ideas.actions.size === 0 && this.inherited.actions.size === 0;
      if (isHalf) this.half = remark;
      return isHalf;
    }
    const isSize = statedNumbers(plain).some(({ tag }) => tag !== "none");
    if (isNamed) this.before = clause;
    if (isNamed ? !isSize : DAMAGED.test(plain) && ideas.unknown.length > 0) this.remarks.push(remark);
    this.half = null;
    return true;
  }

  /** "Paint two rooms, 10x12 and 11x14", "4 in the hall", "no wait, make it 5": the same work with another size or number. */
  private isRepeated({ ideas, plain, start, end, which, isSize, isShare }: Clause, isCorrection: boolean): boolean {
    const hasNumber = statedNumbers(plain).length > 0;
    const isUnnamed = !namesSomething(ideas.things);
    this.isCorrected = isCorrection && isUnnamed && !hasNumber;
    const isAnother = isUnnamed && which === null && hasNumber && ideas.actions.size === 0 && (isCorrection || (isShare && ideas.unknown.length === 0));
    const task = isAnother ? this.last : isSize ? this.lastHere : null;
    if (task === null) return false;
    if (isSize && !isAnother && ROOM.test(plain) && !/^(?:in|en) /u.test(plain)) {
      // "Carpet in the bedroom, 10x12, the hall 4x12": it may be for the same, or for nothing yet.
      if (task.said.actions.has("paint")) return false;
      this.remarks.push({ start, end, things: NOTHING });
      return true;
    }
    const isDone = this.draft.quote({ ...task, start, end, plain, isShare }, isSize ? this.sizeOf(plain) : this.room);
    if (isDone && isCorrection) this.draft.correct();
    return true;
  }

  /** "Patch and paint the walls": they are patched too. "Remove and replace" is one job, unless the list has both. */
  private isSharedWithNext(clause: Clause, next: Clause | undefined): boolean {
    const { ideas, start, end } = clause;
    if (next === undefined || !this.isOnlyVerb(clause) || this.speaksOfBefore(clause) || !next.startsWithAction || !namesSomething(next.ideas.things)) return false;
    const theirs = this.job.slice(next.start, next.end);
    const verb = verbOf(theirs);
    const task: Task = {
      said: { ...ideas, things: next.ideas.things }, start, end: next.end, plain: next.plain,
      name: `${this.job.slice(start, end)} ${theirs.slice(theirs.indexOf(verb) + verb.length).trim()}`,
    };
    if (!this.draft.quote(task, this.room) && !(ideas.actions.has("remove") && next.ideas.actions.has("replace"))) this.draft.unlisted(task);
    return true;
  }

  private readonly speaksOfBefore = ({ speaksOfBefore, plain }: Clause) => speaksOfBefore || ANOTHER.test(plain);
  private readonly isOnlyVerb = ({ ideas, plain }: Clause) =>
    ideas.actions.size > 0 && ideas.things.size === 0 && ideas.unknown.length === 0 && !ROOM.test(withOneWord(plain));

  /** @returns what a clause asks for with what was said around it, or `null` when it asks for nothing. */
  private meaningOf(clause: Clause, rest: readonly Clause[]): Task | null {
    const { ideas, plain, start, end, which, isShare } = clause;
    const { before } = this;
    const isNamed = namesSomething(ideas.things);
    const said: Ideas = { ...ideas, actions: this.inherited.actions };
    const task: Task = { said, start, end, plain, isShare };
    // "Patch two small holes and one large": also a hole.
    if (which !== null && before !== null && said.actions.size > 0) return { ...task, said: { ...said, things: new Set([...nounsOf(before.ideas.things), which]) } };
    if (!isNamed && said.actions.has("paint") && !ideas.things.has("exterior") && ROOM.test(withOneWord(plain))) {
      // "Paint the living room": its walls, and the question about the rest.
      this.isRoomPainted = true;
      return { ...task, said: { ...said, things: new Set(["wall"]) }, isGuess: true };
    }
    if (!isNamed && before !== null && ideas.actions.size > 0 && (this.isOnlyVerb(clause) || this.speaksOfBefore(clause))) {
      // "Paint them", "put in a new one": what was said before.
      const same: Ideas = { ...ideas, things: new Set([...before.ideas.things, ...ideas.things]) };
      // "Hang drywall and paint": the walls, not the drywall.
      const isWalls = ideas.actions.has("paint") && !clause.speaksOfBefore && !this.draft.has(same);
      const meant = isWalls ? { ...ideas, things: new Set(["wall"]) } : same;
      if (countIn(plain) !== undefined) return { ...task, said: meant };
      return { said: meant, start: start - before.end < 200 ? before.start : start, end, plain: `${before.plain} ${plain}` };
    }
    if (said.actions.size > 0) return task;
    // "Walls and ceiling need two coats of paint": the verb comes later.
    const later = isNamed ? rest.find((each) => each.ideas.actions.size > 0) : undefined;
    const borrowed = { ...ideas, actions: later?.ideas.actions ?? NOTHING };
    if (later !== undefined && (!later.startsWithAction || later.ideas.things.size === 0) && this.draft.has(borrowed)) return { ...task, said: borrowed };
    return this.draft.has(ideas) ? { ...task, isGuess: true } : null;
  }

  /** "Replace the tub with a shower": one comes out, and the task is the other. */
  private inPlaceOf(task: Task, { plain }: Clause): Task {
    const [, old = "", fresh = ""] = REPLACED_BY.exec(plain) ?? [];
    const [gone, put] = [ideasOf(old, this.locale), ideasOf(fresh, this.locale)];
    if (!namesSomething(gone.things) || put.things.size === 0 || hasAny(put.things, gone.things)) return task;
    this.draft.takeOut({ ...task, said: { ...gone, actions: new Set(["remove"]) } }, this.room);
    return { ...task, said: { ...put, actions: INSTALL } };
  }

  /** Leaves the thing itself, without what it comes with or what it is for. */
  private withoutDetails(clause: Clause): Clause {
    const { ideas, plain, start, end } = clause;
    if (!namesSomething(ideas.things) || clause.which !== null || REPLACED_BY.test(plain)) return clause;
    const whole = plain.replace(DETAIL, "");
    const aim = ideasOf(withoutHeight(whole.replace(PURPOSE, "")), this.locale);
    const isAim = (aim.actions.size > 0 && namesSomething(aim.things)) || hasAny(aim.things, TRADES);
    const main = isAim ? aim : { ...ideasOf(withoutHeight(whole), this.locale), actions: ideas.actions };
    if (!namesSomething(main.things)) return clause;
    const detail = new RegExp(DETAIL, "iu").exec(this.job.slice(start, end));
    if (detail !== null) {
      const { things } = ideasOf(withoutHeight(plainText(detail[0])), this.locale);
      const from = start + detail.index + 1;
      if (nounsOf(things).some((thing) => !PARTS.has(thing) && !main.things.has(thing))) this.remarks.push({ start: from, end: from + detail[0].length - 1, things });
    }
    return { ...clause, ideas: main };
  }

  /** "12 outlets and a dimmer": also what the demo does not know, when it is one more thing of a list. */
  private unknown({ ideas, plain, start, end }: Clause): void {
    if (this.lastHere === null || ideas.things.size > 0 || ideas.unknown.length === 0 || plain.split(" ").length > 4) return;
    if (/^(?:an?|\d+|unos|unas) /u.test(plain) || /^\p{L}+[^s]s$/u.test(plain)) {
      this.draft.unlisted({ said: ideas, start, end, plain, name: `${this.inherited.verb} ${this.job.slice(start, end)}`.trim() });
    }
  }

  /** Nothing like it is in the list. */
  private withoutPrice(task: Task, clause: Clause, size: Room | null): void {
    const { ideas, plain, start, end } = clause;
    const { said } = task;
    const alone: Ideas = { ...ideas, actions: NOTHING };
    if (ideas.actions.size > 0) {
      if (said.things.size > 0 || said.unknown.length > 0 || ROOM.test(withOneWord(plain))) this.draft.unlisted(task);
    } else if (namesSomething(ideas.things) && said.actions.size > 0) {
      // "Frame 60 ft of walls, 10 outlets": nobody frames outlets.
      if ([...said.actions].every((action) => BUILDING.has(action)) && this.draft.has(alone)) this.draft.quote({ ...task, said: alone, isGuess: true }, size);
      // "Remove the carpet and the toilet": also what the list does not have.
      else this.draft.unlisted({ ...task, name: `${this.inherited.verb} ${this.job.slice(start, end)}`.trim() });
    } else this.unknown(clause);
  }

  private sizeOf(plain: string): Room | null {
    const room = hasSeveralSizes(plain) ? null : readRoom(plain);
    return room === null ? null : { ...room, height: room.height ?? this.height };
  }
}

/**
 * A stand-in for a real model, for the demo and the tests: fixed rules and a
 * short vocabulary. The same text always gives the same draft, nothing leaves
 * the machine and nothing is charged. It does not look at photos.
 */
export const demoModel: DraftModel = {
  id: "demo-rules",
  kind: "demo",
  seesPhotos: false,
  maxCostMicros: () => 0,
  propose: (request) =>
    Promise.resolve({ output: new Listener(request).listen(), usage: { inputTokens: 0, outputTokens: 0, costMicros: 0 } }),
};

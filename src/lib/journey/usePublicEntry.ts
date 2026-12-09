/**
 * usePublicEntry — the WORKINGS of „a visitor makes one entry“, without a single pixel
 * (public-page-design, shape `entry`).
 *
 * What the page sends is the plan's, never a surface's decision: the visitor's typed fields
 * from the form; the reference to the record the page SHOWS (`shownRef` — the linked event's
 * one active question) from the record shown or picked here; the reference to the linked
 * record (`linkRef`) from the link unless the door presets it; the submission's key (one per
 * send, renewed by `another()`); the device code. The shown record is the subject list
 * narrowed IN CODE to the linked record and the plan's filter, and it is read FRESH before
 * every send — a record that is no longer active is never sent for.
 *
 *   const entry = usePublicEntry({ port, spec: ENTRIES['<slug>'], linkedId, draftKey: '<slug>' });
 *
 * `ENTRIES` (`@/config/entries`) is generated from plan + structure (`orchestrator/entries.py`).
 *   switch (entry.status) { case 'form': …; case 'done': …; case 'empty': …; … }
 *
 * What this device sent stays across a reload (as `useOptionVote` does): kept per page and
 * linked record, with the record the entry answered — a reload shows the sent state with the
 * device code and „another“; once the page shows ANOTHER record (the active question moved on)
 * the form is open again for it. `another()` forgets it.
 *
 * Steps (`steps`, the design's, checked against the page before the code): each step's check is
 * the fields of THAT step (and, on the first, the pick of the record the entry answers) — never
 * a field another step shows. The send checks the steps in order and goes to the first that is
 * not complete, so an error is always next to its input.
 *
 * Several records in one send (stage 2, `spec.parent` / `spec.children`): the record the main one
 * references is created FIRST (the contact before the request), then the main record with the link,
 * then each of the 1..n children with a link to it (the positions of the order). The plan runner keeps
 * the steps that succeeded: a failure midway shows which part is saved, and „Erneut senden“ sends only
 * the rest — never a second contact. The public door cannot delete, so a send abandoned midway leaves
 * the parts that succeeded; the page says so.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { tx } from '@/i18n';
import { clearJourneyDraft, sentStorageKey } from './draft';
import { takenIdsFrom, type OccupancyRange } from './occupancy';
import { fieldRef, fieldText, refersTo } from './fields';
import { newRecordKey } from './ownSubmissions';
import { isIncompleteList, type JourneyPort, type JourneyRecord, type ReadPort } from './port';
import { readSent, refuseIncomplete, UNCERTAIN_TEXT, writeSent, type EntrySent } from './publicSend';
import { displayNameOf, entityLabel, isEmptyValue, optionsOf, type EntityKey } from './rules';
import { useChildList, type ChildList } from './useChildList';
import { readableValues, usePickRecords, type DisplayBlockContract } from './pageFrame';
import { holds, useBookingSection, useComputedValues, useEntryChildren, useEntryChoices, useEntryOverview, useEntrySubject } from './useEntrySections';
import type { JourneySubmit, PlanStep } from './useJourneySubmit';
import { usePageSend } from './usePageSend';
import { useLiveList } from './useLiveList';
import { useStepForm, type StepForm, type SummaryItem } from './useStepForm';
import { latestOwnRecord, ownRecordIds, useVisitorKey } from './visitorKey';

/** One entry page's pattern, generated from plan + structure (`@/config/entries`). */
export interface EntrySpec {
  /** the entity one send creates */
  entity: string;
  /** the visitor's typed fields, in the plan's order, with the page's required flag; `when`: the field is
   *  asked (and sent) only while its condition holds (gap b, F5 — `EntryWhen`) */
  /** K2: `pick` = a plain choice among the records of a list the page reads (drawn by the record's name); one
   *  narrowed by another choice is a `records` choice of `choices` */
  /** `stock`: custom-block spec, step 1 — the values a page setting allows (the hall's rows): a choice, never typed */
  fields: Array<{ key: string; required: boolean; when?: EntryWhen; pick?: { entity: string; title: string | null }; stock?: string[];
    /** V2 on 0.0.673: the date's window from now (the plan's custom check with `earliest`/`latest`) */
    window?: { earliestHours?: number; latestDays?: number };
    /** a `unique` the page holds before the send: the same value together with `with` is taken unless its status frees it */
    taken?: { with: string[]; statusField?: string; free?: string[] } }>;
  /** → the record the link names; `preset`: the record's door fills it in (never sent) */
  linkRef: { field: string; preset: boolean } | null;
  /** → the record the page shows (the subject) */
  shownRef: string | null;
  /** the records the page shows: of the linked record (`parentRef`), holding the plan's filter */
  subject: {
    entity: string;
    parentRef: string | null;
    mode: 'all' | 'any';
    conditions: Array<{ field: string; value: string | boolean }>;
    /** 1 = the page shows the first one; otherwise several are offered for a pick */
    maxRecords: number | null;
    title: string | null;
    body: string[];
    scopedByDoor: boolean;
    /** the grant cuts this list at `maxRecords` — its one page is the list (read as one page, never whole) */
    onePage?: boolean;
    /** the shown record IS the one the link names (the plan's booking or capacity rule hangs on it) */
    self?: boolean;
    /** V2 on 0.0.673: only the records whose `field` holds the visitor's answer to `answer` (a choice of the entry) */
    answers?: Array<{ field: string; answer: string }>;
  } | null;
  /** the submission's secret key field (EF-50) */
  keyField: string | null;
  /** fields the device fills (its code) */
  deviceFields: string[];
  /** the entries so far: the listed columns and how they are narrowed */
  entries: { columns: string[]; by: 'shown' | 'link' | 'none'; ref: string | null } | null;
  /** entity → fields the code reads (the declaration's projection carries them) */
  reads: Record<string, string[]>;
  /** fields the SERVER sets (a stamp tool, a grant preset) — never asked, never sent */
  systemFields?: Array<{ key: string; source: string }>;
  /** the one field whose value is several records of a list the page shows (checkboxes) */
  multiRef?: { key: string; entity: string; title: string | null } | null;
  /** stage 2: the record created FIRST, which the main record references through `ref` */
  parent?: EntryPart | null;
  /** stage 2: the kind created 1..n times, each referencing the main record through `ref` */
  children?: EntryPart | null;
  /** A4: a SECOND kind one send creates several times — a plain list beside the children (`useChildList`) */
  also?: EntryPart | null;
  /** gap c: values the page SHOWS before the send (a tool sets them after) — the runtime's spec tree over
   *  the visitor's fields and the shown record's columns (`applookup(<shownRef>, <column>)`) */
  previews?: Array<{ field: string; tree: unknown }>;
  /** custom-block spec, step 1: values the page COMPUTES from the visitor's other inputs and SENDS — never asked
   *  (`count()` / `count(<field>, <value>)` / `sum(…)` run over the entries created beside the main record) */
  derived?: Array<{ field: string; tree: unknown }>;
  /** custom-block spec, step 3: the parts of the page the agent draws (each over its generator fallback) */
  customBlocks?: Array<{ id: string; kind: 'input' | 'display'; binds: string; fields: string[]; uses: string[]; place: 'before' | 'after' }>;
  /** `picked:own_earlier`, narrow: an optional reference the page sets to the newest record this device
   *  created that the page's list still shows — never asked, nothing sent for a first-time visitor */
  ownRef?: { field: string; entity: string } | null;
  /** S2-3: the listed children as a count source (what the declaration reads — reference, status, keys) */
  countSource?: { entity: string; per: string; reads: string[]; readsAlso: string[] } | null;
  /** gap g: another list the plan's occupancy rule is about — shown as busy periods with their count, never who */
  overview?: { entity: string; from: string; to: string; statusField: string | null; freeKeys: string[] } | null;
  /** BASIS-INVENTAR step 1: the page's choices as ONE model — what the visitor chooses from × which records
   *  occupy a unit × how many (`orchestrator/choices.py`): the booked period (stage 3), the slot (gap a), the
   *  places (gap d/e, counted on the children S2-3, a waiting list), the units (S2-3), a choice narrowed by
   *  another (K2), at most n per send */
  choices?: EntryChoice[];
}

/** One choice: `source` what is chosen (shown records · key combinations on the children · records of a list ·
 *  a period) · `taken` which records occupy a unit, counted `per` the shown record (null = nothing occupies) ·
 *  `max` how many (`each` once · a `stock` count|stock · `perSend` at most n in one send). */
export type EntryChoice = {
  id: string;
  on: { part: 'main' | 'children'; field: string | null };
  source:
    | { kind: 'shown' }
    | { kind: 'keys'; fields: string[] }
    | { kind: 'records'; entity: string; title: string | null; narrow: { via: string; on: string } | null }
    | { kind: 'period'; from: string; to: string; unit: 'night' | 'time' };
  taken: {
    entity: string; per: string | null; keys: string[];
    period?: { from: string; to: string };
    free: { statusField: string; freeKeys: string[] } | null;
    skip: { field: string; value: unknown } | null;
  } | null;
  max: {
    each: 1 | null;
    stock: { field: string; mode: 'count' | 'stock'; quantity: string | null; waitlist: { field: string; value: unknown; always?: boolean } | null } | null;
    perSend: number | null;
    /** A4: places per period — the resource's number field: how many bookings may overlap (absent: one) */
    places?: string;
    /** A4: a full period takes the booking onto the waiting list (sent with this value) instead of refusing it */
    waitlist?: { field: string; value: unknown; always?: boolean };
  };
};

/** gap b + F5/F6: a field's condition — a field of the same record (`of` absent) or of the record the page
 *  shows (`of: 'subject'`); `op` in (option keys) · filled · empty · lt/lte/gt/gte (one number or ISO date) */
type EntryWhen = { field: string; values: string[]; op?: 'in' | 'filled' | 'empty' | 'lt' | 'lte' | 'gt' | 'gte'; of?: 'subject' };

/** A value as a condition compares it — a lookup's key, a list of keys, a yes/no as „true“/„false“. */
function condValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(condValue);
  if (v && typeof v === 'object' && 'key' in (v as object)) return String((v as { key: unknown }).key);
  return typeof v === 'boolean' ? String(v) : v;
}

/** Does the condition hold for this value? */
function whenHolds(w: EntryWhen, raw: unknown): boolean {
  const v = condValue(raw);
  const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
  const op = w.op ?? 'in';
  if (op === 'filled') return !empty;
  if (op === 'empty') return empty;
  if (empty) return false;
  if (op === 'in') return (Array.isArray(v) ? v : [v]).some(x => w.values.includes(String(x)));
  const bound = w.values[0] ?? '';
  const a = Number(String(v).replace(',', '.')), b = Number(bound.replace(',', '.'));
  const cmp = Number.isFinite(a) && Number.isFinite(b) ? a - b : String(v).localeCompare(bound);
  return op === 'lt' ? cmp < 0 : op === 'lte' ? cmp <= 0 : op === 'gt' ? cmp > 0 : cmp >= 0;
}

/** Is `key` asked? Its condition holds — and, for a chain, the field it hangs on is asked too. */
function whenShown(whenOf: (key: string) => EntryWhen | undefined, key: string, vals: Record<string, unknown>,
  subject: Record<string, unknown> | null, depth = 0): boolean {
  const w = whenOf(key);
  if (!w || depth > 8) return true;
  if (w.of === 'subject') return whenHolds(w, subject?.[w.field]);
  return whenHolds(w, vals[w.field]) && whenShown(whenOf, w.field, vals, subject, depth + 1);
}

/** A second kind of record in the same send (not exported: the lanes' index stays one read). */
export interface EntryPart {
  entity: string;
  /** the link to/from the main record; null = K3: created in the same send without a link to it */
  ref: string | null;
  /** K3: the children's link to the record created BEFORE the main one */
  parentRef?: string;
  /** S2-3: the children's reference to the record the page shows — set by the page, never asked */
  subjectRef?: string;
  fields: Array<{ key: string; required: boolean; when?: EntryWhen; pick?: { entity: string; title: string | null }; stock?: string[] }>;
  systemFields: Array<{ key: string; source: string }>;
  deviceFields: string[];
  keyField: string | null;
}

/** F16: a part's pick of a list the page shows — the choice control's binding and its options. */
export type EntryPick = { id: string; value: string | null; onChange: (id: string | null) => void; invalid: boolean; options: Array<{ key: string; label: string }>; required?: boolean;
  /** what to say instead of / under the options: still loading · choose the other first · nothing belongs to it */
  note?: string };

/** custom-block spec, step 3 — the CONTRACT of a block bound to the entries a page takes several times (a seat
 *  map). The block only draws and reports what the visitor chose; the page holds every rule: it takes only values
 *  of the stock, never a taken or doubled unit, never more than `max`, and says why in `rejected`. */
export interface UnitsBlockContract {
  /** the block's id in the plan */
  id: string;
  /** the fields the block chooses, in order (the seat's row and number) */
  fields: string[];
  /** per field the values it may take, in order (from the page's settings) — [] = any */
  stock: Record<string, string[]>;
  /** the units taken already by earlier entries — draw them as not selectable */
  taken: Array<Record<string, string>>;
  /** what this visitor chose so far, in order */
  value: Array<Record<string, string>>;
  /** at most this many entries (null = no limit) */
  max: number | null;
  /** what the page refused of the last change, with the sentence why */
  rejected: Array<{ value: Record<string, string>; reason: string }>;
  /** true while the page sends — the block takes no input */
  locked: boolean;
  /** the visitor's new choice — the WHOLE list; the page keeps what holds and refuses the rest */
  onChange(next: Array<Record<string, string>>): void;
}

/** custom-block spec, step 3 — the CONTRACT of a block bound to ONE field of the main record. The page holds
 *  the rule: a value outside `options` (when there are options) is refused with the sentence why. */
export interface FieldBlockContract {
  id: string;
  field: string;
  /** the values the field may take, with their words — [] = any text */
  options: Array<{ key: string; label: string }>;
  value: string | null;
  rejected: Array<{ value: string; reason: string }>;
  locked: boolean;
  onChange(next: string | null): void;
}

// the DISPLAY block's contract is the frame's (any designed page shows one) — re-exported: blocks import contracts from here
export type { DisplayBlockContract } from './pageFrame';

/** The children's list editor — the shape `ListEntries` takes. */
interface EntryChildren {
  form: StepForm;
  fields: string[];
  pickOf: (key: string) => EntryPick | null;
  /** `line`: the record as ONE row („Platzbelegung 1 — Reihe D · Sitznummer 5 · Preisart Erwachsene“) for the review and the thanks */
  entries: { id: string; rows: SummaryItem[]; line: SummaryItem }[];
  count: number;
  label: string;
  add(): boolean;
  remove(id: string): void;
  edit(id: string): void;
  /** S2-3: the units of the shown record that are taken already (seats), as the visitor reads them */
  taken?: string[];
  /** custom-block spec, step 3: the contract of a block bound to these entries (a seat map) — null without one */
  block?: UnitsBlockContract | null;
  /** the fields every entry still needs when a block chose it (asked per entry under the block) */
  rest?: string[];
  /** sets one field of one entry (the fields a block does not choose) */
  setEntryValue?(id: string, key: string, value: unknown, label?: string): void;
  /** the entries' values, for the fields asked per entry */
  valuesOf?(id: string): Record<string, unknown>;
}

export interface UsePublicEntryOptions {
  /** The page's door (`usePublicPage(slug).port`). */
  port: JourneyPort | null | undefined;
  /** The page's pattern: `ENTRIES['<slug>']`. */
  spec: EntrySpec;
  /** The record the page's link names, null for a page without one. */
  linkedId?: string | null;
  /** Keeps a half-sent submission across a reload (the plan runner's draft). */
  draftKey: string;
  /** The form in steps: the visitor fields per step (the design's); absent or [] = one form. */
  steps?: string[][];
  /** A last step „Alles richtig?“ before the send (the design's `review`). */
  review?: boolean;
}

/** The form in steps — the step shown, the way between them, the check of one step. */
export interface EntryWizard {
  /** the visitor fields per step, every field in exactly one */
  steps: string[][];
  /** 1-based */
  step: number;
  go: (step: number) => void;
  /** the current step's check (for StepNav's onNext): true = complete, a sentence = what is missing, false = a field is marked */
  check: () => boolean | string;
  /** the draft key the send keeps the entry under — the shell must keep its steps under the same one */
  draftKey: string;
  /** a last step „Alles richtig?“ follows the input steps; its confirm sends */
  review: boolean;
  /** what each input step asks: the record created first, the main record, the children */
  kinds: Array<'parent' | 'main' | 'children' | 'also'>;
  /** the step that holds the pick of the record the entry answers (the first main step) */
  pickStep: number;
}

export interface PublicEntryView {
  /** loading · error (the shown records could not be read) · empty (nothing to answer) · form · done (this device sent — for the record shown) */
  status: 'loading' | 'error' | 'empty' | 'form' | 'done';
  uncertain: string | null;
  reload: () => void;
  spec: EntrySpec;
  /** the records the visitor may answer about (after narrowing); one = it is shown, several = pick one */
  subjects: JourneyRecord[];
  /** the shown or picked record, null while several wait for a pick (or without a subject) */
  subject: JourneyRecord | null;
  /** several candidates: the visitor picks one before sending */
  needsPick: boolean;
  /** the candidates wait for an answer of the visitor („Bitte zuerst „Instrument“ wählen.“) — show it where they stand */
  subjectNote: string | null;
  picked: string | null;
  pick: (id: string) => void;
  // ── the visitor's input ──
  form: StepForm;
  /** gap d: the free places of a shown record (null = no limit), and whether a full one takes waiting entries */
  capacity: { free: (r: JourneyRecord) => number | null; waitlist: boolean; stock: boolean } | null;
  /** gap g: busy periods of the occupancy the page shows (how many, never who), null without one */
  overview: Array<{ from: string; to: string; count: number }> | null;
  /** gap c: the values shown before the send, null while they cannot be computed yet */
  previews: Array<{ field: string; value: number | null }>;
  /** custom-block spec, step 1: the values the page computes and sends along (never asked) */
  derived: Array<{ field: string; value: number | null }>;
  /** custom-block spec, step 3: the contract of the block bound to a main-record field, null for any other field */
  fieldBlock(key: string): FieldBlockContract | null;
  /** custom-block spec, step 3: the display blocks of the page with their contracts and places */
  displayBlocks: Array<{ contract: DisplayBlockContract; place: 'before' | 'after'; uses: string[] }>;
  /** the typed fields, in the plan's order */
  fields: string[];
  /** a send was tried: what is missing may be marked */
  tried: boolean;
  send: (e?: FormEvent) => Promise<void>;
  submit: JourneySubmit;
  // ── after sending ──
  /** the typed answers as sent (kept across a reload) */
  sent: SummaryItem[];
  /** the sent entry is on the waiting list (what the record really carries) — never a promised place */
  waiting: boolean;
  /** the device code the entry carries (a page shows it so the visitor finds it again), null without one */
  code: string | null;
  another: () => void;
  /** the entries so far (the plan's list of the created entity), newest first; [] when the page lists none */
  entries: JourneyRecord[];
  /** the form in steps, null for one form */
  wizard: EntryWizard | null;
  /** the records the visitor may tick for the page's several-records field, with their names */
  choices: { key: string; items: Array<{ id: string; label: string }> } | null;
  /** K2: a main-record field that is a plain choice among a list's records (null for any other field) */
  pickOf: (key: string) => EntryPick | null;
  /** stage 2: the form of the record created first */
  parent: { form: StepForm; fields: string[]; label: string; pickOf: (key: string) => EntryPick | null } | null;
  /** stage 2: the children's list editor */
  children: EntryChildren | null;
  /** A4: the second kind's list editor */
  also: ChildList | null;
  /** a send failed after some parts were saved: what is saved (the retry sends only the rest) */
  partial: string[];
  /** „at least one entry“ — said when a one-card send found the children's list empty */
  childError: string | null;
  /** V2 on 0.0.671: why the last send stopped where no field shows it (no record picked, a step's own
   *  refusal) — a view that draws one form over a stepped hook shows it next to its send, never silence */
  blocked: string | null;
  /** stage 3: the booking's period — taken periods of the chosen resource, and which resources are taken
   *  in the period chosen so far */
  booking: { from: string; to: string; blocked: OccupancyRange[]; taken: (resourceId: string) => boolean;
    /** `time`: a period by the hour — two date-time inputs, no night calendar; `busy` = the chosen
     *  resource's taken periods on the chosen day, in order */
    unit: 'night' | 'time'; busy: OccupancyRange[];
    /** A4: a full period stays choosable and the booking goes onto the waiting list — `full` = those periods
     *  (drawn marked, never refused), `waiting` = the period chosen now is one of them */
    waitlist: boolean; full: OccupancyRange[]; waiting: boolean } | null;
}

function newestFirst(a: JourneyRecord, b: JourneyRecord): number {
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '') || b.id.localeCompare(a.id);
}

const NO_STEPS: string[][] = [];
// one value as the list and the form both say it: a reference by its id, a time to the minute, a lookup by its key
function norm(v: unknown): string {
  if (v && typeof v === 'object' && !Array.isArray(v)) return norm((v as { key?: unknown; url?: unknown }).key ?? (v as { url?: unknown }).url ?? '');
  const t = String(v ?? '').trim();
  const id = /([0-9a-f]{24})\/?$/.exec(t);
  if (id) return id[1];
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t)) return t.slice(0, 16);
  return t.toLowerCase();
}
function sameValue(a: unknown, b: unknown): boolean {
  return norm(a) === norm(b);
}

const NO_KEYS: string[] = [];
const NO_ROWS: JourneyRecord[] = [];
// before the page's door exists: nothing to read

export interface ChildItem { id: string; values: Record<string, unknown>; rows: SummaryItem[] }

export function usePublicEntry({ port, spec, linkedId, draftKey, steps: stepsIn = NO_STEPS, review = false }: UsePublicEntryOptions): PublicEntryView {
  const E = spec.entity as EntityKey;
  const S = spec.subject;
  const visitor = useVisitorKey();
  // corpus X2 (04.12.2026): a shown list the grant cuts (`onePage`, „the active question“) is read as its one
  // page — read whole, „one, then nothing“ could not be told from a list the platform cut, and the page said it
  // could not load. Uncut (the code narrows to the linked record) it is read whole as before.
  const subjectList = useLiveList(port, (S?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(S),
    ...(S?.onePage && S.maxRecords ? { list: { limit: S.maxRecords } } : {}) });
  const entryList = useLiveList(port, E, { enabled: Boolean(spec.entries) });
  const M = spec.multiRef ?? null;
  const multiList = useLiveList(port, (M?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(M) });
  const choices = useMemo(() => (M ? {
    key: M.key,
    items: multiList.records.map(r => ({ id: r.id, label: (M.title ? fieldText(r, M.title) : '') || '—' })),
  } : null), [M, multiList.records]);

  // what this device sent here — the sent state holds while the page shows the record it answered
  const storeKey = useMemo(() => sentStorageKey('entry', draftKey, linkedId), [draftKey, linkedId]);
  const [memory, setMemory] = useState<EntrySent | null>(() => readSent(storeKey));
  useEffect(() => { setMemory(readSent(storeKey)); }, [storeKey]);

  // stage 2: the record created first (P) and the kind created several times (C)
  const P = spec.parent ?? null;
  const C = spec.children ?? null;
  // F16: a part's pick of a list the page shows (the article of a position) — one list per part, its records
  // the choice, the picked record's name kept with the value (the review never shows an id)
  const pPickList = useLiveList(port, (P?.fields.find(f => f.pick)?.pick?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(P?.fields.some(f => f.pick)) });
  const cPickList = useLiveList(port, (C?.fields.find(f => f.pick)?.pick?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(C?.fields.some(f => f.pick)) });

  // BASIS-INVENTAR step 1: the page's choices and what is left of them — their own section (A3)
  const counting = useEntryChoices({ port, E, choices: spec.choices, pickRecords: cPickList.records });
  const { CH, SL, CAP, STOCK, COUNTED, CAP_KIDS, U, PER_SEND, mainOn, kidOn, mainOcc, kidOcc, occReload, occupants, occFields,
    taken, unitRows, UNIT_PICK, unitKey, unitText, takenUnits, freeOf } = counting;
  // this device's own earlier record (`ownRef`): read the list only when the device remembers one
  const OWN = spec.ownRef ?? null;
  const ownList = useLiveList(port, (OWN?.entity ?? E) as EntityKey, { enabled: Boolean(OWN) && ownRecordIds(OWN?.entity ?? '').length > 0 });
  const ownEarlier = OWN ? latestOwnRecord(OWN.entity, ownList.records) : null;
  const ownRefNow = useRef<string | null>(ownEarlier);
  ownRefNow.current = ownEarlier;
  // the records this page may be about and the one it shows — their own section (A3)
  // the visitor's answers the shown list narrows by — one render behind the choice, like `cond` below
  const [answered, setAnswered] = useState<Record<string, string>>({});
  const { subjects, picked, setPicked, needsPick, remembered, subject, subjectRef, waitsFor } = useEntrySubject({
    S, records: subjectList.records, linkedId, taken, memory, STOCK, freeOf, draftKey, answers: answered });
  // stage 3: the booked period — its own section (A3): the taken periods, places per period, the waiting list
  const booking = useBookingSection({ port, E, choice: CH.find(c => c.source.kind === 'period') ?? null, records: subjectList.records, subject, subjectRef });
  const { B, occ } = booking;
  // the waiting value a full send carries — the places' (gap d) or the period's (A4), never both
  const WAIT = STOCK?.waitlist ?? B?.waitlist ?? null;

  // ── the visitor's input ──────────────────────────────────────────────────────
  // gap b: a conditional field is asked, checked and sent only while its condition holds — `cond` mirrors
  // the condition fields' values (one render behind the choice, before any click can send)
  const [cond, setCond] = useState<Record<string, unknown>>({});
  const subjectFields = (subject?.fields ?? null) as Record<string, unknown> | null;
  const shownIn = useCallback((key: string, vals: Record<string, unknown>): boolean =>
    whenShown(k => spec.fields.find(f => f.key === k)?.when, key, vals, subjectFields), [spec.fields, subjectFields]);
  const fields = useMemo(() => spec.fields.map(f => f.key).filter(k => shownIn(k, cond)), [spec.fields, shownIn, cond]);
  const required = useMemo(() => Object.fromEntries(spec.fields.map(f => [f.key, f.required && shownIn(f.key, cond)])), [spec.fields, shownIn, cond]);
  // the input steps: the design's, or — for a review or a second record without steps — all fields on one step
  const stepped = stepsIn.length > 1 || review;
  const steps = useMemo(() => (stepsIn.length > 1 ? stepsIn : stepped ? [spec.fields.map(f => f.key)] : NO_STEPS), [stepsIn, stepped, spec.fields]);
  // field → its step: the form's error summary and „Ändern“ read it, the shell's draft keeps it
  const stepOf = useMemo(
    () => (stepped ? Object.fromEntries(steps.flatMap((keys, i) => keys.map(k => [k, i + 1]))) : undefined),
    [steps, stepped],
  );
  const form = useStepForm(E, { fields, required, autoComplete: true, ...(stepOf ? { steps: stepOf } : {}) });
  const condNow = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const f of spec.fields) {
      if (!f.when || f.when.of === 'subject') continue;
      out[f.when.field] = condValue(form.values[f.when.field]) ?? '';
    }
    return out;
  }, [spec.fields, form.values]);
  const condSig = JSON.stringify(condNow);
  useEffect(() => { setCond(prev => (JSON.stringify(prev) === condSig ? prev : condNow)); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [condSig]);
  const answersNow = useMemo(() => {
    const out: Record<string, string> = {};
    for (const a of S?.answers ?? []) {
      const v = condValue(form.values[a.answer]);
      if (v !== null && v !== undefined && v !== '') out[a.answer] = String(v);
    }
    return out;
  }, [S, form.values]);
  const answersSig = JSON.stringify(answersNow);
  useEffect(() => { setAnswered(prev => (JSON.stringify(prev) === answersSig ? prev : answersNow)); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [answersSig]);
  // stage 2: the record created first, and the children's editor
  // F6: the parent's and the children's own conditions — on their own values, one render behind like `cond`
  const [pCond, setPCond] = useState<Record<string, unknown>>({});
  const [cCond, setCCond] = useState<Record<string, unknown>>({});
  const partShown = (part: EntryPart | null, vals: Record<string, unknown>) => (key: string): boolean =>
    !part || whenShown(k => part.fields.find(f => f.key === k)?.when, key, vals, null);
  const pKeys = useMemo(() => (P ? P.fields.map(f => f.key).filter(partShown(P, pCond)) : NO_KEYS), [P, pCond]);
  const cKeys = useMemo(() => (C ? C.fields.map(f => f.key).filter(partShown(C, cCond)) : NO_KEYS), [C, cCond]);
  const parentForm = useStepForm((P?.entity ?? spec.entity) as EntityKey, {
    fields: pKeys, required: Object.fromEntries((P?.fields ?? []).filter(f => pKeys.includes(f.key)).map(f => [f.key, f.required])), autoComplete: true });
  const childForm = useStepForm((C?.entity ?? spec.entity) as EntityKey, {
    fields: cKeys, required: Object.fromEntries((C?.fields ?? []).filter(f => cKeys.includes(f.key)).map(f => [f.key, f.required])) });
  const partCond = (part: EntryPart | null, values: Record<string, unknown>): string =>
    JSON.stringify(Object.fromEntries((part?.fields ?? []).filter(f => f.when).map(f => [f.when!.field, condValue(values[f.when!.field]) ?? ''])));
  // custom-block spec, step 1: a field whose values a page setting gives (the hall's rows, the seats per row) is a
  // choice of those values; for a unit (a seat: row + number) a value whose unit is taken — by an earlier
  // reservation or an entry of this send — is not offered. The send still reads the units fresh.
  const stockPick = (f: { key: string; required: boolean; stock?: string[] }, of: StepForm, unitsOf: boolean): EntryPick | null => {
    if (!f.stock) return null;
    const vals = of.values as Record<string, unknown>;
    const taken = new Set<string>(unitsOf && U && subjectRef.current ? takenUnits(unitRows, subjectRef.current.id).keys() : []);
    if (unitsOf) for (const it of itemsRef.current) taken.add(unitKey(it.values as Record<string, unknown>));
    const keys = U?.taken?.keys ?? NO_KEYS;
    const free = (v: string) => !(unitsOf && U && keys.includes(f.key) && keys.every(k => k === f.key || !isEmptyValue(vals[k]))
      && taken.has(unitKey({ ...vals, [f.key]: v })));
    const options = f.stock.filter(free).map(v => ({ key: v, label: v }));
    const rec = of.record(f.key);
    const now = vals[f.key];
    const num = of.rules[f.key]?.kind === 'number';
    return {
      ...rec, options, required: f.required, value: isEmptyValue(now) ? null : String(now),
      ...(options.length === 0 ? { note: tx('Hier ist nichts mehr frei. Bitte wähle oben etwas anderes.') } : {}),
      onChange: v => (of.set as unknown as (k: string, v: unknown) => void)(f.key, v === null ? null : num ? Number(v) : v),
    };
  };
  const pickOf = (part: EntryPart | null, of: StepForm, records: JourneyRecord[]) => (key: string): EntryPick | null => {
    const field = part?.fields.find(f => f.key === key);
    if (field?.stock) return stockPick(field, of, part === C && Boolean(U) && part?.entity === U?.taken?.entity);
    const pk = field?.pick;
    if (!pk) return null;
    // step 1d: the seat a child takes once per shown record — a taken one, or one already in this send, is not offered
    const gone = part === C && UNIT_PICK?.key === key ? new Set<string>([
      ...(subjectRef.current ? takenUnits(unitRows, subjectRef.current.id).keys() : []),
      ...itemsRef.current.map(it => unitKey(it.values as Record<string, unknown>))]) : null;
    const options = records.filter(r => !gone || !gone.has(r.id))
      .map(r => ({ key: r.id, label: (pk.title ? fieldText(r, pk.title) : '') || '—' }));
    const rec = of.record(key);
    return { ...rec, options, onChange: id => { rec.onChange(id); if (id) of.set(key, id, options.find(o => o.key === id)?.label); } };
  };
  // K2: the main record's plain choices, by the name of the record (the review never shows an id)
  const pickRecords = usePickRecords(port ?? null, spec.fields.flatMap(f => (f.pick ? [f.pick.entity] : [])));
  // custom-block spec, step 3: display blocks read the lists they show (through the page's door, as text)
  const DB = useMemo(() => (spec.customBlocks ?? []).filter(b => b.kind === 'display'), [spec.customBlocks]);
  const displayRecords = usePickRecords(port ?? null, DB.flatMap(b => b.uses));
  // fleet 0.0.643 (X5, live): a display block's booking named its room as the record URL — a reference reads as
  // the name of the record the page read (the subject's list, the display lists), never as its address
  const recordNames = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of subjectList.records) {
      const name = (S?.title ? fieldText(r, S.title) : '') || displayNameOf((S?.entity ?? spec.entity) as EntityKey, r.fields ?? {});
      if (name) m.set(r.id, name);
    }
    for (const [ent, rows] of Object.entries(displayRecords)) {
      for (const r of rows ?? []) {
        const name = displayNameOf(ent as EntityKey, r.fields ?? {});
        if (name && !m.has(r.id)) m.set(r.id, name);
      }
    }
    return m;
  }, [subjectList.records, displayRecords, S, spec.entity]);
  const [fieldRejected, setFieldRejected] = useState<Record<string, FieldBlockContract['rejected']>>({});
  // a choice that belongs to another: the other's record (the shown record, or another choice's value) and its name
  const parentOf = (on: string): { id: string; name: string } | null => {
    if (on === 'subject') return subject ? { id: subject.id, name: (S?.title ? fieldText(subject, S.title) : '') || entityLabel(S?.entity as EntityKey) } : null;
    const id = form.values[on as keyof typeof form.values];
    if (typeof id !== 'string' || !id) return null;
    const pk = spec.fields.find(x => x.key === on)?.pick;
    const rec = pk ? (pickRecords[pk.entity] ?? []).find(r => r.id === id) : undefined;
    return { id, name: (rec && pk?.title ? fieldText(rec, pk.title) : '') || form.titleOf(on) };
  };
  // the record the entry is about by the entry's own field (one „Lehrkraft“), never by its list's name (V2 on 0.0.673)
  const parentLabel = (on: string): string => (on === 'subject'
    ? (spec.shownRef ? form.titleOf(spec.shownRef) : entityLabel(S?.entity as EntityKey)) : form.titleOf(on));
  // a choice of records that belong to another choice (`source.narrow`: `via` their reference, `on` the other)
  const narrowOf = (key: string): { via: string; on: string } | null => {
    const c = CH.find(x => x.on.part === 'main' && x.on.field === key && x.source.kind === 'records');
    return c && c.source.kind === 'records' ? c.source.narrow : null;
  };
  // the other choice changed: a dependent choice that no longer belongs to it is emptied (never a pair that does not exist)
  const depSig = spec.fields.filter(f => narrowOf(f.key)).map(f => `${f.key}:${parentOf(narrowOf(f.key)!.on)?.id ?? ''}:${String(form.values[f.key as keyof typeof form.values] ?? '')}`).join('|');
  useEffect(() => {
    for (const f of spec.fields) {
      const dep = narrowOf(f.key);
      const chosen = form.values[f.key as keyof typeof form.values];
      const rows = f.pick ? pickRecords[f.pick.entity] : undefined;
      if (!dep || typeof chosen !== 'string' || !chosen || !rows) continue;
      const rec = rows.find(r => r.id === chosen);
      if (!rec || !refersTo(rec, dep.via, parentOf(dep.on)?.id ?? null)) (form.set as unknown as (k: string, v: unknown) => void)(f.key, null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depSig, pickRecords]);
  const mainPickOf = (key: string): EntryPick | null => {
    const f = spec.fields.find(x => x.key === key);
    if (f?.stock) return stockPick(f, form, false);
    if (!f?.pick) return null;
    const pk = f.pick;
    const loaded = pickRecords[pk.entity];
    const dep = narrowOf(key);
    const parent = dep ? parentOf(dep.on) : null;
    const rows = (loaded ?? []).filter(r => !dep || (parent !== null && refersTo(r, dep.via, parent.id)));
    const options = rows.map(r => ({ key: r.id, label: (pk.title ? fieldText(r, pk.title) : '') || '—' }));
    const rec = form.record(key);
    const note = !loaded ? tx('Wird geladen …')
      : dep && !parent ? tx('Bitte zuerst „{label}“ wählen.').replace('{label}', parentLabel(dep.on))
        : dep && parent && options.length === 0 ? tx('Für „{name}“ gibt es hier nichts zur Auswahl.').replace('{name}', parent.name)
          : undefined;
    return { ...rec, options, required: f.required, ...(note ? { note } : {}), onChange: id => { rec.onChange(id); if (id) (form.set as unknown as (k: string, v: unknown, label?: string) => void)(key, id, options.find(o => o.key === id)?.label); } };
  };
  const pSig = partCond(P, parentForm.values as Record<string, unknown>);
  const cSig = partCond(C, childForm.values as Record<string, unknown>);
  useEffect(() => { setPCond(prev => (JSON.stringify(prev) === pSig ? prev : JSON.parse(pSig))); }, [pSig]);
  useEffect(() => { setCCond(prev => (JSON.stringify(prev) === cSig ? prev : JSON.parse(cSig))); }, [cSig]);
  // the children's editor: the entries, their units and the block bound to them — its own section (A3)
  const { items, setItems, itemsRef, addChild, childLabel, childLine, sendMax, UB, keyOfValue, restKeys, blockRejected,
    takenNow, chooseUnits, setEntryValue, checkChildren, childError, setChildError } = useEntryChildren({
    C, cKeys, childForm, customBlocks: spec.customBlocks, draftKey, linkedId, counting, subjectRef });
  // A4: the second kind created several times — its own list, sent after the children
  const A2 = spec.also ?? null;
  const also = useChildList(A2, spec.entity, draftKey, `also:${linkedId ?? ''}`);
  const [sendSoon, setSendSoon] = useState(false);
  const extrasOf = (x: EntryPart): Record<string, unknown> => ({
    ...(x.keyField ? { [x.keyField]: keyRef.current } : {}),
    ...Object.fromEntries(x.deviceFields.map(k => [k, visitor])),
  });
  const [step, setStep] = useState(1);
  const [blocked, setBlocked] = useState<string | null>(null);
  const pick = useCallback((id: string) => { setPicked(id); setBlocked(null); }, [setPicked]);
  const keyRef = useRef<string>(newRecordKey());
  const waitRef = useRef(false);

  const plan: PlanStep[] = useMemo(() => [
    // the record the main one references comes FIRST (its id is linked into the main record)
    ...(P ? [{ key: 'parent', entity: P.entity as EntityKey, form: parentForm, values: () => extrasOf(P) } as PlanStep] : []),
    {
      key: 'entry',
      entity: E,
      form,
      primary: true,
      values: () => ({
        ...(spec.shownRef && subjectRef.current && !(spec.linkRef?.preset && spec.linkRef.field === spec.shownRef) ? { [spec.shownRef]: subjectRef.current.id } : {}),
        ...(spec.linkRef && !spec.linkRef.preset && linkedId ? { [spec.linkRef.field]: linkedId } : {}),
        ...(spec.keyField ? { [spec.keyField]: keyRef.current } : {}),
        ...Object.fromEntries(spec.deviceFields.map(k => [k, visitor])),
        ...(OWN && ownRefNow.current ? { [OWN.field]: ownRefNow.current } : {}),
        // custom-block spec, step 1: the declared derivations, computed from exactly what this send carries
        ...derivedNow(),
        // gap d: an entry that no longer fits goes onto the waiting list (decided at the send's fresh count)
        ...(waitRef.current && WAIT ? { [WAIT.field]: WAIT.value } : {}),
      }),
      ...(P?.ref ? { link: { [P.ref]: 'parent' } } : {}),
    },
    // the children after the main record, each with its link — keyed by entry, so a retry skips the done ones
    ...(C ? items.map(it => ({
      key: `child-${it.id}`, entity: C.entity as EntityKey,
      values: () => ({ ...it.values, ...extrasOf(C),
        // S2-3: the children's own reference to the shown record — the page's, never asked
        ...(C.subjectRef && subjectRef.current ? { [C.subjectRef]: subjectRef.current.id } : {}) }),
      link: { ...(C.ref ? { [C.ref]: 'entry' } : {}), ...(C.parentRef ? { [C.parentRef]: 'parent' } : {}) },
      // no `review` here: the designed page lists each entry in its review itself, with its „Ändern“ step — the
      // step's own rows stood there a second time (live theater build 3: two seats read as four blocks)
    } as PlanStep)) : []),
    // A4: the second kind's records, each with its link to the main record (or the one created first)
    ...(A2 && also ? also.items.map(it => ({
      key: `also-${it.id}`, entity: A2.entity as EntityKey,
      values: () => ({ ...it.values, ...extrasOf(A2) }),
      link: { ...(A2.ref ? { [A2.ref]: 'entry' } : {}), ...(A2.parentRef ? { [A2.parentRef]: 'parent' } : {}) },
    } as PlanStep)) : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [E, spec, linkedId, visitor, items, also?.items]);

  // the send (A3): the plan, the fresh check, and what this page keeps once sent — the rest is usePageSend's
  const { submit, tried, setTried, renew } = usePageSend({
    port: port as JourneyPort | null, plan, draftKey, keyRef,
    entityOf: key => String(plan.find(st => st.key === key)?.entity ?? E),
    submission: spec.keyField ? { entity: E, linkedId: linkedId ?? null } : null,
    onSent: () => {
      const next: EntrySent = { subject: subjectRef.current?.id ?? null,
        sent: [...(P ? parentForm.summary() : []), ...form.summary(), ...itemsRef.current.map((it, i) => childLine(it.rows, i)),
          ...(also ? also.entries.map(en => en.line) : [])],
        at: new Date().toISOString(),
        ...(WAIT && (waitRef.current || WAIT.always) ? { waiting: true } : {}) };
      writeSent(storeKey, next);
      setMemory(next);
      if (spec.entries) void entryList.reload();
      if (mainOn) void mainOcc.reload();
      if (kidOn) void kidOcc.reload();
      if (CAP && !COUNTED) void subjectList.reload();
    },
    // read fresh at every send and resend: the shown record must still be the linked record's
    // and still hold the filter — never send for a record that changed meanwhile. A failed
    // read throws: offline is the layer's way (saved, sent when back online)
    check: refuseIncomplete(async () => {
      const shown = subjectRef.current;
      // ONE fresh read per entity the choices count on (the fields of all of them) — never the page's copy
      const freshReads = new Map<string, Promise<JourneyRecord[]>>();
      const freshRows = (c: EntryChoice): Promise<JourneyRecord[]> => {
        const ent = c.taken?.entity ?? E;
        if (!freshReads.has(ent)) {
          const fields = [...new Set(CH.filter(x => x.taken && !x.taken.period && x.taken.entity === ent).flatMap(occFields))];
          freshReads.set(ent, port ? port.list(ent as EntityKey, { fields }) : Promise.resolve(NO_ROWS));
        }
        return freshReads.get(ent)!;
      };
      if (port && B) {
        // the period must still be free when it is sent (the booking section's fresh read)
        const period = await booking.fresh(form.payload() as Record<string, unknown>, shown);
        waitRef.current = period.wait;
        if (period.refuse) return period.refuse;
      }
      if (port && SL?.taken && shown) {
        // the slot must still be free when it is sent — read who points at it again
        if (takenIdsFrom({ entity: E, field: SL.taken.keys[0] }, occupants(SL, await freshRows(SL), null)).has(shown.id)) {
          occReload(SL);
          return tx('Dieser Termin ist inzwischen vergeben. Bitte wähle einen anderen.');
        }
      }
      if (port && CAP && STOCK && shown && spec.shownRef) {
        // the places must still be there when it is sent — count the entries again (gap e: read the stock again)
        const rows = COUNTED ? await freshRows(CAP) : NO_ROWS;
        const fresh = COUNTED || !S ? shown : (await port.get(S.entity as EntityKey, shown.id)) ?? shown;
        const free = freeOf(fresh, rows);
        const want = CAP_KIDS ? itemsRef.current.length : STOCK.quantity ? Number((form.payload() as Record<string, unknown>)[STOCK.quantity]) || 0 : 1;
        waitRef.current = false;
        if (free !== null && want > free) {
          occReload(CAP);
          if (!COUNTED) void subjectList.reload();
          if (STOCK.waitlist) waitRef.current = true;
          else if (free === 0) return COUNTED ? tx('Inzwischen ausgebucht. Bitte wähle etwas anderes.') : tx('Inzwischen ausverkauft. Bitte wähle etwas anderes.');
          else return (COUNTED ? tx('Es sind nur noch {n} Plätze frei.') : tx('Es sind nur noch {n} vorrätig.')).replace('{n}', String(free));
        }
      }
      if (port && U && shown) {
        // S2-3: every unit of this send must still be free — read the taken ones again, never the page's copy
        const gone = takenUnits(await freshRows(U), shown.id);
        const hit = itemsRef.current.find(it => gone.has(unitKey(it.values as Record<string, unknown>)));
        if (hit) {
          occReload(U);
          return tx('„{unit}“ ist inzwischen vergeben. Bitte wähle etwas anderes.').replace('{unit}', unitText(hit.values as Record<string, unknown>));
        }
      }
      if (port) {
        // V2 on 0.0.675: a value someone already has (the same time with the same teacher) is refused BEFORE the
        // send — the guard tool removed the later booking only after „Danke, gebucht“
        const sent = form.payload() as Record<string, unknown>;
        for (const f of spec.fields) {
          const t = f.taken;
          const mine = sent[f.key];
          if (!t || mine == null || mine === '') continue;
          const want = (k: string): unknown => (k === spec.shownRef && shown ? shown.id : sent[k]);
          const rows = await port.list(E, { fields: [f.key, ...t.with, ...(t.statusField ? [t.statusField] : [])] as never });
          const hit = rows.some(r => {
            const v = (r.fields as Record<string, unknown>);
            if (t.statusField && t.free?.length) {
              const st = v[t.statusField];
              const key = st && typeof st === 'object' ? String((st as { key?: unknown }).key ?? '') : String(st ?? '');
              if (t.free.includes(key)) return false;
            }
            return sameValue(v[f.key], mine) && t.with.every(k => sameValue(v[k], want(k)));
          });
          if (hit) {
            // said where the send was pressed (the review's error), like a slot taken meanwhile — „Ändern“ leads back
            return tx('„{label}“ ist schon vergeben. Bitte wähle etwas anderes.').replace('{label}', form.titleOf(f.key));
          }
        }
      }
      for (const f of spec.fields) {
        // a dependent choice must still belong to the other choice when it is sent — read it again, never the page's copy
        const dep = narrowOf(f.key);
        const chosen = (form.payload() as Record<string, unknown>)[f.key];
        if (!port || !dep || !f.pick || typeof chosen !== 'string' || !chosen) continue;
        const want = dep.on === 'subject' ? shown?.id ?? null : (form.payload() as Record<string, unknown>)[dep.on] ?? null;
        const rows = await port.list(f.pick.entity as EntityKey, { fields: [dep.via] });
        const rec = rows.find(r => r.id === chosen);
        if (!rec || !refersTo(rec, dep.via, typeof want === 'string' ? want : null)) {
          (form.set as unknown as (k: string, v: unknown) => void)(f.key, null);
          return tx('„{label}“ passt nicht mehr zur übrigen Auswahl. Bitte wähle neu.').replace('{label}', form.titleOf(f.key));
        }
      }
      if (!port || !S || !shown) return null;
      const now = await port.get(S.entity as EntityKey, shown.id);
      if (now && holds(now, S, linkedId, answersNow)) return null;
      void subjectList.reload();
      return tx('Das ist inzwischen nicht mehr aktiv. Die Seite wurde aktualisiert.');
    }),
  });


  const pickMissing = tx('Bitte wähle zuerst aus, worauf sich dein Eintrag bezieht.');
  // the shown list waits for an answer: the visitor reads which one, at the choice and at a stopped send
  const subjectNote = waitsFor ? tx('Bitte zuerst „{label}“ wählen.').replace('{label}', form.titleOf(waitsFor)) : null;
  // the input steps of the wizard: the record created first, the main record's steps, the children
  const kinds = useMemo<Array<'parent' | 'main' | 'children' | 'also'>>(
    () => [...(P ? ['parent' as const] : []), ...steps.map(() => 'main' as const), ...(C ? ['children' as const] : []),
      ...(A2 ? ['also' as const] : [])],
    [P, C, A2, steps]);
  const alsoKeys = also?.fields ?? NO_KEYS;
  const wizardSteps = useMemo(() => [...(P ? [pKeys] : []), ...steps, ...(C ? [cKeys] : []), ...(A2 ? [alsoKeys] : [])],
    [P, C, A2, steps, pKeys, cKeys, alsoKeys]);
  const pickStep = P ? 2 : 1;
  // one step's check: its own fields, the pick on the first main step, the children's list on theirs
  const periodTaken = (): boolean => booking.periodTaken(form.values as Record<string, unknown>, subjectRef.current);
  // V2 on 0.0.673: a date outside the plan's window (at least 48 hours ahead, at most 6 weeks) — the sentence, else null
  const outOfWindow = (keys: string[]): string | null => {
    for (const k of keys) {
      const w = spec.fields.find(f => f.key === k)?.window;
      const raw = (form.values as Record<string, unknown>)[k];
      if (!w || typeof raw !== 'string' || !raw) continue;
      const at = new Date(raw.length <= 10 ? `${raw}T23:59:59` : raw);
      if (Number.isNaN(at.getTime())) continue;
      const now = new Date();
      const early = w.earliestHours != null && at.getTime() < now.getTime() + w.earliestHours * 3600_000;
      const last = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (w.latestDays ?? 0), 23, 59, 59);
      const late = w.latestDays != null && at.getTime() > last.getTime();
      if (!early && !late) continue;
      const label = form.titleOf(k);
      return (w.earliestHours != null && w.latestDays != null
        ? tx('„{label}“ geht frühestens {h} Stunden und höchstens {d} Tage im Voraus.')
        : w.earliestHours != null ? tx('„{label}“ geht frühestens {h} Stunden im Voraus.')
          : tx('„{label}“ geht höchstens {d} Tage im Voraus.'))
        .replace('{label}', label).replace('{h}', String(w.earliestHours ?? '')).replace('{d}', String(w.latestDays ?? ''));
    }
    return null;
  };
  const checkStep = (n: number): boolean | string => {
    const kind = kinds[n - 1];
    if (kind === 'parent') return parentForm.validate(pKeys);
    if (kind === 'children') return checkChildren();
    if (kind === 'also') return also ? also.check() : true;
    const keys = wizardSteps[n - 1] ?? [];
    const ok = form.validate(keys.filter(k => fields.includes(k)));
    if (!ok) return false;
    if (n === pickStep && S && !subjectRef.current) { setTried(true); return subjectNote ?? pickMissing; }
    const outside = outOfWindow(keys.filter(k => fields.includes(k)));
    if (outside) return outside;
    if (B && !B.waitlist && (keys.includes(B.from) || keys.includes(B.to)) && periodTaken()) return tx('Diese Zeit ist schon belegt. Bitte wähle eine andere.');
    return true;
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submit.submitting || remembered) return;
    setTried(true);
    setBlocked(null);
    const before = itemsRef.current.length + (also ? also.size() : 0);
    if (stepped) {
      // every step in order — the first incomplete one is shown, its error next to its input; a sentence
      // of its own (no pick, a taken time) is said as `blocked`, also where the view draws no steps
      for (let n = 1; n <= wizardSteps.length; n++) {
        const r = checkStep(n);
        if (r !== true) { setStep(n); if (typeof r === 'string') setBlocked(r); return; }
      }
    } else {
      const okParent = P ? parentForm.validate(pKeys) : true;
      const ok = form.validate();
      const kids = checkChildren();
      const okAlso = also ? also.check() : true;
      // a refusal of the editor (a taken unit, no place left) keeps its own sentence
      if (typeof kids === 'string') setChildError(kids);
      if (S && !subjectRef.current) setBlocked(subjectNote ?? pickMissing);
      const outside = ok ? outOfWindow(fields) : null;
      if (outside) setBlocked(outside);
      if (!okParent || !ok || kids !== true || !okAlso || (S && !subjectRef.current) || outside) return;
    }
    setChildError(null);
    // a child taken from the editor just now is in the plan only after the next render
    if (itemsRef.current.length + (also ? also.size() : 0) !== before) { setSendSoon(true); return; }
    await submit.run();
  };
  useEffect(() => {
    if (!sendSoon) return;
    setSendSoon(false);
    void submit.run();
  }, [sendSoon, submit]);

  const another = useCallback(() => {
    renew();
    form.reset();
    parentForm.reset();
    childForm.reset();
    itemsRef.current = [];
    setItems([]);
    also?.clear();
    // a fresh entry: the steps' draft of the last one is never restored into it
    clearJourneyDraft(draftKey);
    writeSent(storeKey, null);
    setMemory(null);
    setStep(1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit, form, storeKey, draftKey]);

  const entries = useMemo(() => {
    const by = spec.entries;
    if (!by) return [];
    const want = by.by === 'shown' ? subject?.id ?? null : by.by === 'link' ? linkedId ?? null : null;
    const rows = by.ref && by.by !== 'none' ? entryList.records.filter(r => want !== null && fieldRef(r, by.ref as string) === want) : entryList.records;
    return [...rows].sort(newestFirst);
  }, [entryList.records, spec.entries, subject, linkedId]);

  // gap g: the busy periods the page shows; gap c: the values it computes before and with the send (A3: own sections)
  const overview = useEntryOverview(port, spec);
  const { derived, previews, derivedNow } = useComputedValues({
    spec, subject, subjectRef, pickKey: C?.fields.find(f => f.pick)?.key, pickRecords: cPickList.records, items, itemsRef,
    editor: C && cKeys.some(k => !isEmptyValue(childForm.values[k])) ? childForm.values as Record<string, unknown> : null,
    values: form.values as Record<string, unknown>, payload: () => form.payload() as Record<string, unknown>,
  });

  const status: PublicEntryView['status'] =
    !port ? 'loading'
      : S && subjectList.loading && !subjectList.loaded ? 'loading'
        // a slot page never offers a record before it knows which are taken
        : mainOn && mainOcc.loading && !mainOcc.loaded ? 'loading'
        : kidOn && kidOcc.loading && !kidOcc.loaded ? 'loading'
        : S && subjectList.error && !subjectList.loaded ? 'error'
          : remembered ? 'done'
            : S && subjects.length === 0 && !waitsFor ? 'empty' : 'form';

  // F3 (`uncertain` of the view): a counting list (taken slots, places, occupancy) could not be read whole —
  // the sentence to show instead of the form; null while the page can count
  const uncertain = (mainOn && isIncompleteList(mainOcc.error)) || (kidOn && isIncompleteList(kidOcc.error))
    || (B && occ.incomplete) ? tx(UNCERTAIN_TEXT) : null;

  return {
    status,
    uncertain,
    reload: () => { void subjectList.reload(); void entryList.reload(); },
    spec, subjects, subject, needsPick, subjectNote, picked, pick,
    fieldBlock: (key: string): FieldBlockContract | null => {
      const b = (spec.customBlocks ?? []).find(x => x.kind === 'input' && x.binds === `${spec.entity}.${key}`);
      if (!b) return null;
      const stock = spec.fields.find(f => f.key === key)?.stock;
      const options = stock && stock.length ? stock.map(v => ({ key: v, label: v })) : optionsOf(E, key);
      const raw = (form.values as Record<string, unknown>)[key];
      const now = raw && typeof raw === 'object' && 'key' in (raw as object) ? String((raw as { key: unknown }).key) : isEmptyValue(raw) ? null : String(raw);
      return {
        id: b.id, field: key, options, value: now, rejected: fieldRejected[key] ?? [], locked: submit.submitting,
        onChange: (next: string | null) => {
          if (next !== null && options.length > 0 && !options.some(o => o.key === next)) {
            setFieldRejected(r => ({ ...r, [key]: [{ value: next, reason: tx('„{value}“ gibt es hier nicht.').replace('{value}', next) }] }));
            return;
          }
          setFieldRejected(r => ({ ...r, [key]: [] }));
          const label = options.find(o => o.key === next)?.label;
          (form.set as unknown as (k: string, v: unknown, l?: string) => void)(key, next, label);
        },
      };
    },
    displayBlocks: DB.map(b => ({
      place: b.place, uses: b.uses,
      contract: { id: b.id, lists: Object.fromEntries(b.uses.map(ent => [ent, (displayRecords[ent] ?? []).map(r => ({
        id: r.id, values: readableValues(r, recordNames),
      }))])) },
    })),
    form, fields, tried, send, submit, previews, derived, overview, pickOf: mainPickOf,
    capacity: STOCK ? { free: (r: JourneyRecord) => freeOf(r), waitlist: Boolean(STOCK.waitlist), stock: !COUNTED } : null,
    sent: remembered && memory ? memory.sent : [], waiting: Boolean(remembered && memory?.waiting), code: spec.deviceFields.length ? visitor : null, another,
    entries,
    wizard: stepped ? { steps: wizardSteps, step, go: setStep, check: () => checkStep(step), draftKey, review, kinds, pickStep } : null,
    choices,
    parent: P ? { form: parentForm, fields: pKeys, label: entityLabel(P.entity as EntityKey), pickOf: pickOf(P, parentForm, pPickList.records) } : null,
    children: C ? {
      form: childForm, fields: cKeys, pickOf: pickOf(C, childForm, cPickList.records), entries: items.map((it, i) => ({ id: it.id, rows: it.rows, line: childLine(it.rows, i) })), count: items.length, label: childLabel,
      ...(U && subject ? { taken: [...takenUnits(unitRows, subject.id).values()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) } : {}),
      ...(UB ? {
        block: {
          id: UB.id, fields: UB.fields,
          stock: Object.fromEntries(UB.fields.map(k => [k, C.fields.find(f => f.key === k)?.stock ?? []])),
          taken: takenNow(),
          value: items.map(it => Object.fromEntries(UB.fields.map(k => [k, keyOfValue(it.values[k])]))),
          max: sendMax(subject && CAP_KIDS ? freeOf(subject) : null),
          rejected: blockRejected, locked: submit.submitting, onChange: chooseUnits,
        } as UnitsBlockContract,
        rest: restKeys, setEntryValue,
        valuesOf: (id: string) => itemsRef.current.find(it => it.id === id)?.values ?? {},
      } : {}),
      add: () => { const ok = addChild(); if (ok) setChildError(null); return ok; },
      remove: id => { itemsRef.current = itemsRef.current.filter(it => it.id !== id); setItems(itemsRef.current); },
      edit: id => {
        const it = itemsRef.current.find(x => x.id === id);
        if (!it) return;
        itemsRef.current = itemsRef.current.filter(x => x.id !== id);
        setItems(itemsRef.current);
        childForm.reset(it.values as never);
      },
    } : null,
    also,
    partial: submit.error && submit.doneCount > 0
      ? plan.slice(0, submit.doneCount).map(st => (st.entity ? entityLabel(st.entity) : st.key))
      : [],
    childError,
    blocked,
    booking: booking.view(form.values as Record<string, unknown>, subject),
  };
}

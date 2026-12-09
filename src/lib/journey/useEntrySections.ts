/**
 * The SECTIONS of an entry page that read and compute on their own (A3 of the sections draft): the booked period
 * (stage 3, places per period, a waiting list), the busy periods the page shows (gap g) and the values it computes — shown before the send (previews, derived values) and sent
 * with it (`derivedNow`). `usePublicEntry` composes them; each takes exactly what it reads.
 *
 * Not in the `@/lib/journey` barrel: entry pages only.
 */
import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { tx } from '@/i18n';
import { rangeIsFree } from '@/components/blocks/AvailabilityRangePicker';
import { evalComputed, type Computed } from '@/config/form-enhancements/types';
import { nounOne } from '@/config/plan';
import { readJourneyExtra, writeJourneyExtra } from './draft';
import { newRecordKey } from './ownSubmissions';
import { fieldLookup, fieldLookups, fieldRef, fieldText } from './fields';
import { isFreed, occupancyFor, periodIsFree, takenIdsFrom, type OccupancyRange } from './occupancy';
import type { JourneyRecord, ReadPort } from './port';
import { foldCounts, foldSums, type EntrySent } from './publicSend';
import { entityLabel, isEmptyValue, labelOf, optionsOf, type EntityKey } from './rules';
import { useLiveList, type LiveListState } from './useLiveList';
import { useOccupancy, type Occupancy } from './useOccupancy';
import type { StepForm, SummaryItem } from './useStepForm';
import type { ChildItem, EntryChoice, EntryPart, EntrySpec, PublicEntryView, UnitsBlockContract } from './usePublicEntry';

const NO_TAKEN: Set<string> = new Set();
const NO_CHOICES: EntryChoice[] = [];
const NO_ROWS: JourneyRecord[] = [];
const NO_KEYS: string[] = [];

export type OverviewRow = { from: string; to: string; count: number };

/** gap g: the busy periods of the occupancy list — grouped by period, counted, never named */
export function useEntryOverview(port: ReadPort | null | undefined, spec: EntrySpec): OverviewRow[] | null {
  const OV = spec.overview ?? null;
  const ovList = useLiveList(port, (OV?.entity ?? spec.entity) as EntityKey, { enabled: Boolean(OV) });
  return useMemo(() => {
    if (!OV) return null;
    const counts = new Map<string, number>();
    for (const r of ovList.records) {
      const f = r.fields as Record<string, unknown>;
      const st = OV.statusField ? String(fieldLookup(r, OV.statusField)?.key ?? f[OV.statusField] ?? '') : '';
      if (st && OV.freeKeys.includes(st)) continue;
      const a = String(f[OV.from] ?? '').slice(0, 10);
      const b = String(f[OV.to] ?? '').slice(0, 10);
      if (!a || !b) continue;
      counts.set(`${a}|${b}`, (counts.get(`${a}|${b}`) ?? 0) + 1);
    }
    return [...counts.entries()].map(([k, count]) => { const [from, to] = k.split('|'); return { from, to, count }; })
      .sort((x, y) => x.from.localeCompare(y.from));
  }, [OV, ovList.records]);
}

export interface ComputedInputs {
  spec: EntrySpec;
  /** the shown record (its fields are the formula's `applookup` side) */
  subject: JourneyRecord | null;
  subjectRef: MutableRefObject<JourneyRecord | null>;
  /** the children's pick field and the records it picks from (a sum reads their fields) */
  pickKey: string | undefined;
  pickRecords: JourneyRecord[];
  /** the entries taken beside the main record, and the editor's values when it is filled (it counts as one more) */
  items: Array<{ values: Record<string, unknown> }>;
  itemsRef: MutableRefObject<Array<{ values: Record<string, unknown> }>>;
  editor: Record<string, unknown> | null;
  /** the visitor's values now, and what the send carries */
  values: Record<string, unknown>;
  payload: () => Record<string, unknown>;
}

export interface ComputedValues {
  derived: Array<{ field: string; value: number | null }>;
  previews: Array<{ field: string; value: number | null }>;
  /** the derived values computed from exactly what this send carries — the send's, never the shown copy */
  derivedNow: () => Record<string, unknown>;
}

/** gap c + custom-block spec, step 1: the expected values — the visitor's fields and the shown record, evaluated
 *  like a dialog's computed field. One evaluation for previews and derived values. */
export function useComputedValues({ spec, subject, subjectRef, pickKey, pickRecords, items, itemsRef, editor, values, payload }: ComputedInputs): ComputedValues {
  // `rows` are the entries created beside the main record
  const computeTree = (t: unknown, rows: Array<Record<string, unknown>>, vals: Record<string, unknown>): number | null => {
    const shown = subjectRef.current && spec.shownRef ? { [spec.shownRef]: `record/${subjectRef.current.id}` } : {};
    const lists = subjectRef.current && spec.shownRef ? { [spec.shownRef]: [{ record_id: subjectRef.current.id, fields: subjectRef.current.fields }] } : {};
    const kidLists = pickKey ? { [pickKey]: pickRecords.map(r => ({ record_id: r.id, fields: r.fields })) } : {};
    const tree = foldSums(foldCounts(t, rows), inner => rows.reduce((sum, row) => {
      const refs = pickKey && row[pickKey] ? { [pickKey]: `record/${String(row[pickKey])}` } : {};
      return sum + (evalComputed(inner as Computed, { ...row, ...refs }, { lookupLists: kidLists }) ?? 0);
    }, 0));
    return evalComputed(tree as Computed, { ...vals, ...shown }, { lookupLists: lists });
  };
  // F17: a sum over the positions — every entry taken plus the editor when it is filled (it counts as one more)
  const liveRows = [...items.map(it => it.values), ...(editor ? [editor] : [])];
  // the derived values as the visitor sees them now; the send computes them again from what it sends
  const derived = useMemo(() => (spec.derived ?? []).map(d => ({ field: d.field, value: computeTree(d.tree, liveRows, values) })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [spec.derived, spec.shownRef, subject, values, items, editor, pickRecords]);
  // a preview may read what the page computes (live theater build 3: the total from the counted price categories)
  const previews = useMemo(() => {
    const vals = { ...values, ...Object.fromEntries(derived.map(d => [d.field, d.value])) } as Record<string, unknown>;
    return (spec.previews ?? []).map(p => ({ field: p.field, value: computeTree(p.tree, liveRows, vals) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.previews, spec.shownRef, subject, values, items, editor, pickRecords, derived]);
  const derivedNow = (): Record<string, unknown> => Object.fromEntries((spec.derived ?? []).map(d => [
    d.field, computeTree(d.tree, itemsRef.current.map(it => it.values), payload()) ?? 0]));
  return { derived, previews, derivedNow };
}

const NO_RANGES: OccupancyRange[] = [];
const NO_PORT = { list: async () => [], count: async () => null, get: async () => null } as unknown as ReadPort;

export interface BookingRule {
  from: string; to: string; unit: 'night' | 'time' | string; resource: string | null; statusField: string | null;
  places: string | null; waitlist: { field: string; value: unknown; always?: boolean } | null;
}

export interface BookingSection {
  /** the booking's rule — null on a page that books nothing */
  B: BookingRule | null;
  occ: Occupancy;
  /** how many bookings the resource takes at once (its number field; empty or no number = one) */
  placesOf: (id: string | null) => number;
  /** a period by the hour that is taken already, for the record chosen now */
  periodTaken: (values: Record<string, unknown>, shown: JourneyRecord | null) => boolean;
  /** the fresh read before the send: the sentence that refuses, and whether a full period takes the waiting list */
  fresh: (values: Record<string, unknown>, shown: JourneyRecord | null) => Promise<{ refuse: string | null; wait: boolean }>;
  /** what the surface draws of the period */
  view: (values: Record<string, unknown>, shown: JourneyRecord | null) => PublicEntryView['booking'];
}

/** stage 3: the taken periods of the chosen resource (the whole entity without a resource) — the calendar, „is it
 *  free“, the resource pick, the hour's busy list and the fresh read before the send all read the same */
export function useBookingSection({ port, E, choice, records, subject, subjectRef }: {
  port: ReadPort | null | undefined; E: EntityKey; choice: EntryChoice | null; records: JourneyRecord[];
  subject: JourneyRecord | null; subjectRef: MutableRefObject<JourneyRecord | null>;
}): BookingSection {
  const BK = choice;
  const B: BookingRule | null = BK && BK.source.kind === 'period'
    ? { from: BK.source.from, to: BK.source.to, unit: BK.source.unit, resource: BK.taken?.per ?? null, statusField: BK.taken?.free?.statusField ?? null,
        places: BK.max.places ?? null, waitlist: BK.max.waitlist ?? null }
    : null;
  // A4 (places per period): how many bookings the resource takes at once — its number field; empty or no
  // number reads as one, the plan's „no overlap“
  const placesOf = useCallback((id: string | null): number => {
    if (!B?.places || !id) return 1;
    const rec = records.find(r => r.id === id) ?? (subjectRef.current?.id === id ? subjectRef.current : null);
    const n = Number((rec?.fields as Record<string, unknown> | undefined)?.[B.places]);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [B?.places, records]);
  const occ = useOccupancy((port ?? NO_PORT) as ReadPort, E, { resource: B?.resource ? subject?.id ?? null : null, ...(B?.places ? { placesOf } : {}) });

  // the period the visitor typed is taken already — said when they leave the step that asks it, not
  // only at the send (live 03.12.2026: three steps filled, then „inzwischen belegt“ for a period
  // that was taken from the start). The send's fresh read stays the guard against a race.
  const periodTaken = (values: Record<string, unknown>, shown: JourneyRecord | null): boolean => {
    if (!B || B.unit !== 'time') return false;
    const f = values[B.from], t = values[B.to];
    if (!f || !t || (B.resource && !shown)) return false;
    const a = String(f).slice(0, 16), b = String(t).slice(0, 16);
    return a < b && !periodIsFree(a, b, occupancyFor(E, occ.records, { resource: B.resource ? shown?.id ?? null : null, times: true,
      places: placesOf(shown?.id ?? null) }));
  };

  const fresh = async (values: Record<string, unknown>, shown: JourneyRecord | null): Promise<{ refuse: string | null; wait: boolean }> => {
    if (!port || !B) return { refuse: null, wait: false };
    // the period must still be free when it is sent — read the taken periods again, never the page's copy
    const from = String(values[B.from] ?? ''), to = String(values[B.to] ?? '');
    const rows = await port.list(E, { fields: [B.from, B.to, B.resource, B.statusField].filter((f): f is string => Boolean(f)) });
    const taken = occupancyFor(E, rows, { resource: B.resource ? shown?.id ?? null : null, times: B.unit === 'time',
      places: B.places && shown ? placesOf(shown.id) : 1 });
    if (B.unit === 'time' && from && to && !(from.slice(0, 16) < to.slice(0, 16))) {
      return { refuse: tx('Das Ende muss nach dem Beginn liegen.'), wait: false };
    }
    if (from && to && !(B.unit === 'time' ? periodIsFree(from, to, taken) : rangeIsFree(from, to, taken))) {
      void occ.reload();
      // A4: a full period takes the booking onto the waiting list — decided here, at the fresh read
      if (B.waitlist) return { refuse: null, wait: true };
      return { refuse: tx('Dieser Zeitraum ist inzwischen belegt. Bitte wähle einen anderen.'), wait: false };
    }
    return { refuse: null, wait: false };
  };

  const view = (values: Record<string, unknown>, shown: JourneyRecord | null): PublicEntryView['booking'] => (B ? {
    from: B.from, to: B.to, unit: B.unit === 'time' ? 'time' : 'night',
    // A4: with a waiting list nothing is refused — the full periods are drawn marked and stay choosable
    blocked: B.waitlist ? NO_RANGES : occ.blocked, full: B.waitlist ? occ.blocked : NO_RANGES, waitlist: Boolean(B.waitlist),
    waiting: Boolean(B.waitlist) && (B.unit === 'time' ? periodTaken(values, shown)
      : Boolean(values[B.from] && values[B.to]) && !occ.isFree(String(values[B.from]), String(values[B.to]), shown?.id ?? null)),
    taken: (resourceId: string) => {
      const f = values[B.from], t = values[B.to];
      if (!f || !t) return false;
      if (B.unit === 'time') {
        const a = String(f).slice(0, 16), b = String(t).slice(0, 16);
        return a < b && !periodIsFree(a, b, occupancyFor(E, occ.records, { resource: B.resource ? resourceId : null, times: true, places: placesOf(resourceId) }));
      }
      return !occ.isFree(String(f), String(t), resourceId);
    },
    // a period by the hour: what is taken on the chosen day, for the chosen resource
    busy: B.unit === 'time' && values[B.from]
      ? occupancyFor(E, occ.records, { resource: B.resource ? shown?.id ?? null : null, times: true, places: placesOf(shown?.id ?? null) })
        .filter(p => p.start.slice(0, 10) <= String(values[B.from]).slice(0, 10) && String(values[B.from]).slice(0, 10) <= String(p.end ?? p.start).slice(0, 10))
        .sort((x, y) => x.start.localeCompare(y.start))
      : [],
  } : null);

  return { B, occ, placesOf, periodTaken, fresh, view };
}

export interface EntryChoices {
  CH: EntryChoice[];
  SL: EntryChoice | null;
  CAP: EntryChoice | null;
  STOCK: NonNullable<EntryChoice['max']['stock']> | null;
  COUNTED: boolean;
  CAP_KIDS: boolean;
  U: EntryChoice | null;
  PER_SEND: number | null;
  KID_E: EntityKey;
  mainOn: boolean;
  kidOn: boolean;
  mainOcc: LiveListState;
  kidOcc: LiveListState;
  occRows: (c: EntryChoice | null) => JourneyRecord[];
  occReload: (c: EntryChoice | null) => void;
  occupants: (c: EntryChoice | null, rows: JourneyRecord[], perId: string | null) => JourneyRecord[];
  occFields: (c: EntryChoice) => string[];
  taken: Set<string>;
  unitRows: JourneyRecord[];
  UNIT_PICK: { key: string; title: string | null } | null;
  unitKey: (values: Record<string, unknown>) => string;
  unitText: (values: Record<string, unknown>) => string;
  takenUnits: (rows: JourneyRecord[], id: string) => Map<string, string>;
  usedOf: (rows: JourneyRecord[], id: string) => number;
  freeOf: (rec: JourneyRecord, rows?: JourneyRecord[]) => number | null;
}

/**
 * The page's choices and what is left of them (BASIS-INVENTAR step 1, A3): ONE model (source × taken × max),
 * ONE reader per entity the choices count on, ONE availability computation. `pickRecords` are the children's
 * pick list (a seat's name).
 */
export function useEntryChoices({ port, E, choices = NO_CHOICES, pickRecords }: {
  port: ReadPort | null | undefined; E: EntityKey; choices?: EntryChoice[]; pickRecords: JourneyRecord[];
}): EntryChoices {
  // BASIS-INVENTAR step 1: the page's choices are ONE model (source × taken × max) with ONE availability
  // computation — who occupies a unit is `occupants`, read once per entity, never who it was
  const CH = choices;
  // gap a: the shown record is taken once an entry points at it
  const SL = CH.find(c => c.source.kind === 'shown' && c.max.each === 1 && c.taken) ?? null;
  // gap d: the shown record's places; gap e: a stock a tool counts down IS what is left — nothing occupies
  const CAP = CH.find(c => c.source.kind === 'shown' && c.max.stock) ?? null;
  const STOCK = CAP?.max.stock ?? null;
  const COUNTED = Boolean(CAP?.taken);
  // S2-3: the places may be taken by the CHILDREN (a seat each) — counted by their reference
  const CAP_KIDS = CAP?.on.part === 'children';
  // S2-3: units taken once per shown record — typed keys (seats: row + number) or ONE record of a list (the seat)
  const U = CH.find(c => c.on.part === 'children' && c.max.each === 1 && c.taken) ?? null;
  // at most n in one send (a page setting)
  const PER_SEND = CH.find(c => c.on.part === 'children' && c.max.perSend)?.max.perSend ?? null;
  // ONE reader per entity the choices count on — the page's own entries and the children's
  const KID_E = (CH.find(c => c.taken && !c.taken.period && c.taken.entity !== E)?.taken?.entity ?? E) as EntityKey;
  const mainOn = CH.some(c => c.taken && !c.taken.period && c.taken.entity === E);
  const kidOn = KID_E !== E;
  const mainOcc = useLiveList(port, E, { enabled: mainOn });
  const kidOcc = useLiveList(port, KID_E, { enabled: kidOn });
  const occRows = useCallback((c: EntryChoice | null): JourneyRecord[] => (!c?.taken ? NO_ROWS : c.taken.entity === E ? mainOcc.records : kidOcc.records),
    [E, mainOcc.records, kidOcc.records]);
  const occReload = (c: EntryChoice | null): void => { if (c?.taken) void (c.taken.entity === E ? mainOcc.reload() : kidOcc.reload()); };
  /** the records that occupy under a choice — counted per the shown record, never a freed or a waiting one */
  const occupants = useCallback((c: EntryChoice | null, rows: JourneyRecord[], perId: string | null): JourneyRecord[] => {
    const t = c?.taken;
    if (!t) return NO_ROWS;
    return rows.filter(r => (!t.per || fieldRef(r, t.per) === perId)
      && !(t.free && isFreed(r, t.free))
      && !(t.skip && (r.fields as Record<string, unknown>)[t.skip.field] === t.skip.value));
  }, []);
  /** the fields a fresh read of a choice's occupants needs */
  const occFields = (c: EntryChoice): string[] => (c.taken
    ? [c.taken.per, ...c.taken.keys, c.taken.free?.statusField, c.taken.skip?.field, c.taken.entity === E ? c.max.stock?.quantity : null] : [])
    .filter((f): f is string => Boolean(f));
  const taken = useMemo(
    () => (SL?.taken ? takenIdsFrom({ entity: E, field: SL.taken.keys[0] }, occupants(SL, occRows(SL), null)) : NO_TAKEN),
    [SL, E, occRows, occupants],
  );
  const unitRows = occRows(U);
  // step 1d (live theater build 5): the unit may be ONE record a child picks (the seat) — its key is the record's id,
  // whether the value is a picked id, a `{key, label}` or the stored reference; its words are the record's name
  const UNIT_PICK = U?.source.kind === 'records' ? { key: U.on.field ?? '', title: U.source.title } : null;
  const unitKey = useCallback((values: Record<string, unknown>): string => (U?.taken ? U.taken.keys.map(k => {
    const v = values[k];
    const raw = String((v && typeof v === 'object' && 'key' in (v as object) ? (v as { key: unknown }).key : v) ?? '').trim();
    if (UNIT_PICK?.key === k) return /([0-9a-f]{24})\/?$/.exec(raw)?.[1] ?? raw;
    return raw.toLowerCase();
  }).join('\u0001') : ''), [U, UNIT_PICK?.key]);
  const unitText = useCallback((values: Record<string, unknown>): string => (U?.taken ? U.taken.keys.map(k => {
    const v = values[k];
    if (UNIT_PICK?.key === k) {
      const id = unitKey({ [k]: v });
      const rec = pickRecords.find(r => r.id === id);
      const name = (rec && UNIT_PICK.title ? fieldText(rec, UNIT_PICK.title) : '')
        || String((v && typeof v === 'object' && 'label' in (v as object) ? (v as { label: unknown }).label : '') ?? '');
      return `${labelOf(KID_E, k)} ${name || '—'}`;
    }
    const raw = v && typeof v === 'object' && 'label' in (v as object) ? (v as { label: unknown }).label : v;
    return `${labelOf(KID_E, k)} ${String(raw ?? '').trim()}`;
  }).join(', ') : ''), [U, KID_E, UNIT_PICK?.key, UNIT_PICK?.title, unitKey, pickRecords]);
  const takenUnits = useCallback((rows: JourneyRecord[], id: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const r of occupants(U, rows, id)) out.set(unitKey(r.fields as Record<string, unknown>), unitText(r.fields as Record<string, unknown>));
    return out;
  }, [U, occupants, unitKey, unitText]);
  // what the entries take of a shown record: each its `quantity`, else one (F2: a cancelled entry, a waiting one: none)
  const usedOf = useCallback((rows: JourneyRecord[], id: string): number => occupants(CAP, rows, id)
    .reduce((n, r) => n + (STOCK?.quantity && !CAP_KIDS ? Number((r.fields as Record<string, unknown>)[STOCK.quantity]) || 0 : 1), 0),
  [CAP, STOCK, CAP_KIDS, occupants]);
  // free places of a shown record — null when it names no capacity (no limit)
  const freeOf = useCallback((rec: JourneyRecord, rows: JourneyRecord[] = occRows(CAP)): number | null => {
    if (!STOCK) return null;
    const raw = (rec.fields as Record<string, unknown>)[STOCK.field];
    const total = typeof raw === 'number' ? raw : Number(raw);
    if (raw === null || raw === undefined || raw === '' || !Number.isFinite(total)) return null;
    return Math.max(0, COUNTED ? total - usedOf(rows, rec.id) : total);
  }, [CAP, STOCK, COUNTED, occRows, usedOf]);

  return { CH, SL, CAP, STOCK, COUNTED, CAP_KIDS, U, PER_SEND, KID_E, mainOn, kidOn, mainOcc, kidOcc, occRows, occReload,
    occupants, occFields, taken, unitRows, UNIT_PICK, unitKey, unitText, takenUnits, usedOf, freeOf };
}

/** V2 on 0.0.673: does a record hold the visitor's answers its list narrows by (the instrument's teachers)?
 *  `answers` = the visitor's choice per answered field; an unanswered one holds nothing. */
export function holdsAnswers(rec: JourneyRecord, spec: NonNullable<EntrySpec['subject']>, answers: Record<string, string>): boolean {
  return (spec.answers ?? []).every(a => {
    const want = answers[a.answer];
    return Boolean(want) && fieldLookups(rec, a.field).some(v => v.key === want);
  });
}

/** Does a record hold the page's subject rule — the linked record's, the plan's filter, the visitor's answers? */
export function holds(rec: JourneyRecord, spec: NonNullable<EntrySpec['subject']>, linkedId: string | null | undefined,
  answers?: Record<string, string>): boolean {
  if (answers && !holdsAnswers(rec, spec, answers)) return false;
  if (spec.parentRef && linkedId && fieldRef(rec, spec.parentRef) !== linkedId) return false;
  if (spec.self && linkedId && rec.id !== linkedId) return false;
  if (spec.conditions.length === 0) return true;
  const ok = spec.conditions.map(c => {
    const v = (rec.fields as Record<string, unknown>)[c.field];
    if (typeof c.value === 'boolean') return (v === true || v === 'true' || v === 1) === c.value;
    return fieldLookup(rec, c.field)?.key === c.value;
  });
  return spec.mode === 'any' ? ok.some(Boolean) : ok.every(Boolean);
}

export interface EntrySubject {
  subjects: JourneyRecord[];
  picked: string | null;
  setPicked: (id: string | null) => void;
  needsPick: boolean;
  /** this device sent here, for the record shown now */
  remembered: boolean;
  subject: JourneyRecord | null;
  subjectRef: MutableRefObject<JourneyRecord | null>;
  /** the field whose answer the list still waits for („Bitte zuerst „Instrument“ wählen.“), null when none */
  waitsFor: string | null;
}

/** The records an entry page may be about and the one it shows: offered, picked (kept with the draft) or remembered. */
export function useEntrySubject({ S, records, linkedId, taken, memory, STOCK, freeOf, draftKey, answers }: {
  S: EntrySpec['subject'] | undefined; records: JourneyRecord[]; linkedId: string | null | undefined; taken: Set<string>;
  memory: EntrySent | null; STOCK: EntryChoices['STOCK']; freeOf: EntryChoices['freeOf']; draftKey: string;
  /** the visitor's answers the list narrows by (field → chosen key) */
  answers: Record<string, string>;
}): EntrySubject {
  const waitsFor = S ? (S.answers ?? []).find(a => !answers[a.answer])?.answer ?? null : null;
  // the records this page may be about: the linked record's, holding the plan's filter — and on a slot
  // page not taken (the one this device took stays, so its sent state still shows it)
  const mine = memory?.subject ?? null;
  const subjects = useMemo(() => {
    if (!S) return [];
    const rows = records.filter(r => holds(r, S, linkedId, answers) && (!taken.has(r.id) || r.id === mine)
      // gap d: a full record is not offered — unless a waiting list takes the entry
      && (!STOCK || STOCK.waitlist || r.id === mine || freeOf(r) !== 0));
    return S.maxRecords === 1 ? rows.slice(0, 1) : rows;
  }, [records, S, linkedId, taken, mine, STOCK, freeOf, answers]);
  // the chosen record belongs to the draft: a reload (or a remount) keeps it like every typed value —
  // before, it lived only here, and a page that lost it sent without its reference (live 03.12.2026)
  const subjectDraft = `subject:${linkedId ?? ''}`;
  const [picked, setPickedState] = useState<string | null>(() => readJourneyExtra<string>(draftKey, subjectDraft));
  const setPicked = useCallback((id: string | null) => {
    setPickedState(id);
    writeJourneyExtra(draftKey, subjectDraft, id);
  }, [draftKey, subjectDraft]);
  // a list that waits for an answer is a choice still to come — never „one record shown“, never „nothing here“
  const needsPick = subjects.length > 1 || Boolean(waitsFor);
  // what this device sent is recognised without the answers that narrowed the list (they are gone after the send)
  const sentOn = memory?.subject && S ? (subjects.find(r => r.id === memory.subject)
    ?? records.find(r => r.id === memory.subject && holds(r, S, linkedId)) ?? null) : null;
  const remembered = memory !== null && (!S || sentOn !== null);
  const subject = !S ? null
    : remembered ? sentOn
      : needsPick ? subjects.find(r => r.id === picked) ?? null : subjects[0] ?? null;
  const subjectRef = useRef<JourneyRecord | null>(subject);
  subjectRef.current = subject;
  return { subjects, picked, setPicked, needsPick, remembered, subject, subjectRef, waitsFor };
}

export interface EntryChildren {
  items: ChildItem[];
  setItems: (next: ChildItem[]) => void;
  itemsRef: MutableRefObject<ChildItem[]>;
  addChild: () => boolean;
  childLabel: string;
  childLine: (rows: SummaryItem[], i: number) => SummaryItem;
  sendMax: (free: number | null) => number | null;
  UB: NonNullable<EntrySpec['customBlocks']>[number] | null;
  keyOfValue: (v: unknown) => string;
  restKeys: string[];
  blockRejected: UnitsBlockContract['rejected'];
  takenNow: () => Array<Record<string, string>>;
  chooseUnits: (next: Array<Record<string, string>>) => void;
  setEntryValue: (id: string, key: string, value: unknown, label?: string) => void;
  /** the children's part of a check: a filled editor counts as one more entry, at least one entry */
  checkChildren: () => boolean | string;
  childError: string | null;
  setChildError: (e: string | null) => void;
}

/**
 * The children's editor of an entry page (stage 2, S2-3, custom-block spec step 3): the entries of this send (kept
 * with the draft), each unit taken once, at most n per send, no more than the places left — typed one by one or
 * chosen in a block bound to them (the seat map), whose rest the page asks per entry.
 */
export function useEntryChildren({ C, cKeys, childForm, customBlocks, draftKey, linkedId, counting, subjectRef }: {
  C: EntryPart | null; cKeys: string[]; childForm: StepForm; customBlocks: EntrySpec['customBlocks']; draftKey: string;
  linkedId: string | null | undefined; counting: EntryChoices; subjectRef: MutableRefObject<JourneyRecord | null>;
}): EntryChildren {
  const { U, unitKey, unitText, takenUnits, unitRows, PER_SEND, CAP_KIDS, freeOf, occupants } = counting;
  const [childError, setChildError] = useState<string | null>(null);
  // the entries taken so far live in the draft too (live theater build 3, 03.12.2026: after a reload name and
  // performance came back, the chosen seats did not — the seat map stood empty under a review that counted 0)
  const itemsDraft = `items:${linkedId ?? ''}`;
  const [items, setItemsState] = useState<ChildItem[]>(() => {
    const kept = readJourneyExtra<ChildItem[]>(draftKey, itemsDraft);
    return Array.isArray(kept) ? kept.filter(it => it && typeof it.id === 'string' && it.values && Array.isArray(it.rows)) : [];
  });
  const setItems = useCallback((next: ChildItem[]) => {
    setItemsState(next);
    writeJourneyExtra(draftKey, itemsDraft, next.length ? next : null);
  }, [draftKey, itemsDraft]);
  const itemsRef = useRef<ChildItem[]>(items);
  itemsRef.current = items;
  const childFilled = () => cKeys.some(k => !isEmptyValue(childForm.values[k]));
  const addChild = (): boolean => {
    if (!C) return false;
    if (!childForm.validate(cKeys)) { setChildError(null); return false; }
    // snapshot BEFORE the updater (EF-41): the editor is reset right after
    const item: ChildItem = { id: newRecordKey(), values: childForm.payload(), rows: childForm.summary() };
    const shownNow = subjectRef.current;
    if (U) {
      // S2-3: a unit is taken once — not twice in this list, not one somebody else holds
      const key = unitKey(item.values as Record<string, unknown>);
      const said = unitText(item.values as Record<string, unknown>);
      if (itemsRef.current.some(it => unitKey(it.values as Record<string, unknown>) === key)) {
        setChildError(tx('„{unit}“ steht schon in deiner Liste.').replace('{unit}', said));
        return false;
      }
      if (shownNow && takenUnits(unitRows, shownNow.id).has(key)) {
        setChildError(tx('„{unit}“ ist schon vergeben. Bitte wähle etwas anderes.').replace('{unit}', said));
        return false;
      }
    }
    if (PER_SEND && itemsRef.current.length + 1 > PER_SEND) {
      setChildError(capSaid);
      return false;
    }
    if (CAP_KIDS && shownNow) {
      // S2-3: each entry takes a place — no more entries than places left
      const free = freeOf(shownNow);
      if (free !== null && itemsRef.current.length + 1 > free) {
        setChildError(free === 0 ? tx('Ausgebucht — es ist kein Platz mehr frei.') : tx('Es sind nur noch {n} Plätze frei.').replace('{n}', String(free)));
        return false;
      }
    }
    itemsRef.current = [...itemsRef.current, item];
    setItems(itemsRef.current);
    childForm.reset();
    return true;
  };
  const childLabel = C ? entityLabel(C.entity as EntityKey) : '';
  // one row per record of the send — three rows a seat made the review a scroll (live theater build 8, 04.12.2026)
  const childLine = (rows: SummaryItem[], i: number): SummaryItem => ({
    ...rows[0], key: `child-${i}`, label: `${C ? nounOne(C.entity, childLabel) : childLabel} ${i + 1}`,
    value: rows.filter(r => r.value && r.value !== '—').map(r => `${r.label} ${r.value}`).join(' · ') || '—',
  });
  // live theater build 4 (04.12.2026): „höchstens 8 pro Reservierung“ — a page setting caps one send
  const capSaid = tx('Es gehen höchstens {n} auf einmal.').replace('{n}', String(PER_SEND ?? ''));
  const sendMax = (free: number | null): number | null => (PER_SEND ? (free === null ? PER_SEND : Math.min(free, PER_SEND)) : free);
  const childrenMissing = tx('Bitte mindestens einen Eintrag „{label}“ hinzufügen.').replace('{label}', childLabel);
  // custom-block spec, step 3: a block bound to these entries (the seat map) chooses `UB.fields`; the page asks
  // the rest per entry and holds every rule of the units itself
  const UB = (customBlocks ?? []).find(b => b.kind === 'input' && C !== null && b.binds === C.entity) ?? null;
  const keyOfValue = (v: unknown): string => String((v && typeof v === 'object' && 'key' in (v as object) ? (v as { key: unknown }).key : v) ?? '').trim();
  const restKeys = UB && C ? C.fields.map(f => f.key).filter(k => !UB.fields.includes(k)) : NO_KEYS;
  const [blockRejected, setBlockRejected] = useState<UnitsBlockContract['rejected']>([]);
  const rowsOf = (values: Record<string, unknown>): SummaryItem[] => (C ? C.fields.map(f => f.key)
    .filter(k => !isEmptyValue(values[k]))
    .map(k => ({ key: k, label: labelOf(C.entity as EntityKey, k), value: wordOf(k, values[k]) })) : []);
  // live theater build 4: a choice the entry holds as its KEY („ermaessigt“) is said with its word
  const wordOf = (k: string, v: unknown): string => {
    if (v && typeof v === 'object' && 'label' in (v as object)) return String((v as { label: unknown }).label ?? '');
    const key = String(v ?? '');
    return (C ? optionsOf(C.entity as EntityKey, k).find(o => o.key === key)?.label : undefined) ?? key;
  };
  const takenNow = (): Array<Record<string, string>> => {
    const shown = subjectRef.current;
    if (!UB || !U || !shown) return [];
    return occupants(U, unitRows, shown.id)
      .map(r => Object.fromEntries(UB.fields.map(k => [k, keyOfValue((r.fields as Record<string, unknown>)[k])])));
  };
  const chooseUnits = (next: Array<Record<string, string>>) => {
    if (!UB || !C) return;
    const shown = subjectRef.current;
    const free = shown && CAP_KIDS ? freeOf(shown) : null;
    const max = sendMax(free);
    const taken = new Set(takenNow().map(u => unitKey(u)));
    const seen = new Set<string>();
    const keep: ChildItem[] = [];
    const refused: UnitsBlockContract['rejected'] = [];
    for (const raw of next) {
      const unit = Object.fromEntries(UB.fields.map(k => [k, keyOfValue(raw?.[k])]));
      const key = unitKey(unit);
      const stockBad = UB.fields.find(k => { const st = C.fields.find(f => f.key === k)?.stock; return !unit[k] || (st && st.length > 0 && !st.includes(unit[k])); });
      const said = unitText(unit);
      const why = stockBad ? tx('„{unit}“ gibt es hier nicht.').replace('{unit}', said)
        : U && taken.has(key) ? tx('„{unit}“ ist schon vergeben. Bitte wähle etwas anderes.').replace('{unit}', said)
          : seen.has(key) ? tx('„{unit}“ steht schon in deiner Liste.').replace('{unit}', said)
            : max !== null && keep.length + 1 > max ? (max === 0 ? tx('Ausgebucht — es ist kein Platz mehr frei.') : max !== free ? capSaid : tx('Es sind nur noch {n} Plätze frei.').replace('{n}', String(max)))
              : null;
      if (why) { refused.push({ value: unit, reason: why }); continue; }
      seen.add(key);
      const before = itemsRef.current.find(it => unitKey(Object.fromEntries(UB.fields.map(k => [k, keyOfValue(it.values[k])]))) === key);
      const values = before ? before.values : { ...unit };
      keep.push(before ?? { id: newRecordKey(), values, rows: rowsOf(values) });
    }
    itemsRef.current = keep;
    setItems(keep);
    setBlockRejected(refused);
  };
  const setEntryValue = (id: string, key: string, value: unknown, label?: string) => {
    const shownValue = label !== undefined && value !== null && value !== '' ? { key: value, label } : value;
    itemsRef.current = itemsRef.current.map(it => (it.id === id ? { ...it, values: { ...it.values, [key]: shownValue }, rows: rowsOf({ ...it.values, [key]: shownValue }) } : it));
    setItems(itemsRef.current);
  };
  const restMissing = (): string | null => {
    if (!UB || !C) return null;
    const required = C.fields.filter(f => restKeys.includes(f.key) && f.required).map(f => f.key);
    const gap = itemsRef.current.find(it => required.some(k => isEmptyValue(it.values[k])));
    if (!gap) return null;
    const k = required.find(x => isEmptyValue(gap.values[x]))!;
    return tx('Bitte bei „{unit}“ noch „{field}“ angeben.').replace('{unit}', unitText(gap.values)).replace('{field}', labelOf(C.entity as EntityKey, k));
  };
  /** the children's part of a check: a filled editor counts as one more entry, at least one entry */
  const checkChildren = (): boolean | string => {
    if (!C) return true;
    if (childFilled() && !addChild()) return false;
    if (itemsRef.current.length === 0) return childrenMissing;
    return restMissing() ?? true;
  };
  return { items, setItems, itemsRef, addChild, childLabel, childLine, sendMax, UB, keyOfValue, restKeys, blockRejected,
    takenNow, chooseUnits, setEntryValue, checkChildren, childError, setChildError };
}

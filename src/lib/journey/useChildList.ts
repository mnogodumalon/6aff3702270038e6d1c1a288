/**
 * useChildList — A4 of the sections draft (`docs/public-pages/ABSCHNITTE-ENTWURF.md`): the list editor of a
 * SECOND kind one send creates several times (the companions beside the participants, the notes beside the
 * positions). What the visitor types per record, the records so far (kept in the page's draft, so a reload
 * keeps them), add · remove · edit. A plain list: no rule hangs on it (`entries._rules_first` gives every rule
 * to the other kind), so it holds no count, no unit, no pick. Zero records are fine — the plan says
 * „several“, not „at least one“; the entry hook sends each record after the main record, with its link.
 *
 * Called once, unconditionally, by the entry hook (a page without a second kind passes `null`).
 */
import { useMemo, useRef, useState } from 'react';
import { nounOne } from '@/config/plan';
import { readJourneyExtra, writeJourneyExtra } from './draft';
import { newRecordKey } from './ownSubmissions';
import { entityLabel, isEmptyValue, type EntityKey } from './rules';
import { useStepForm, type StepForm, type SummaryItem } from './useStepForm';

export interface ChildListPart { entity: string; fields: Array<{ key: string; required: boolean }> }
export interface ChildListItem { id: string; values: Record<string, unknown>; rows: SummaryItem[] }

export interface ChildList {
  entity: string;
  form: StepForm;
  fields: string[];
  label: string;
  pickOf: (key: string) => null;
  /** the records so far — what the send creates */
  items: ChildListItem[];
  /** `line`: the record as ONE row for the review and the thanks */
  entries: { id: string; rows: SummaryItem[]; line: SummaryItem }[];
  count: number;
  /** how many records the list holds NOW (a record taken from the editor this very event included) */
  size(): number;
  add(): boolean;
  remove(id: string): void;
  edit(id: string): void;
  /** a filled editor counts as one more record — false while it does not validate; an empty editor is fine */
  check(): boolean;
  /** a fresh entry: no records, an empty editor */
  clear(): void;
}

const NO_KEYS: string[] = [];

export function useChildList(part: ChildListPart | null, fallback: string, draftKey: string, slot: string): ChildList | null {
  const keys = useMemo(() => (part ? part.fields.map(f => f.key) : NO_KEYS), [part]);
  const form = useStepForm((part?.entity ?? fallback) as EntityKey, {
    fields: keys, required: Object.fromEntries((part?.fields ?? []).map(f => [f.key, f.required])) });
  const [items, setItemsState] = useState<ChildListItem[]>(() => {
    const kept = part ? readJourneyExtra<ChildListItem[]>(draftKey, slot) : null;
    return Array.isArray(kept) ? kept.filter(it => it && typeof it.id === 'string' && it.values && Array.isArray(it.rows)) : [];
  });
  const ref = useRef<ChildListItem[]>(items);
  ref.current = items;
  const set = (next: ChildListItem[]) => {
    ref.current = next;
    setItemsState(next);
    writeJourneyExtra(draftKey, slot, next.length ? next : null);
  };
  if (!part) return null;
  const label = entityLabel(part.entity as EntityKey);
  const add = (): boolean => {
    if (!form.validate(keys)) return false;
    // snapshot BEFORE the reset (EF-41)
    set([...ref.current, { id: newRecordKey(), values: form.payload(), rows: form.summary() }]);
    form.reset();
    return true;
  };
  return {
    entity: part.entity, form, fields: keys, label, pickOf: () => null,
    items,
    entries: items.map((it, i) => ({
      id: it.id, rows: it.rows,
      line: { ...it.rows[0], key: `also-${i}`, label: `${nounOne(part.entity, label)} ${i + 1}`,
        value: it.rows.filter(r => r.value && r.value !== '—').map(r => `${r.label} ${r.value}`).join(' · ') || '—' },
    })),
    count: items.length,
    size: () => ref.current.length,
    add,
    remove: id => set(ref.current.filter(it => it.id !== id)),
    edit: id => {
      const it = ref.current.find(x => x.id === id);
      if (!it) return;
      set(ref.current.filter(x => x.id !== id));
      form.reset(it.values as never);
    },
    check: () => (keys.some(k => !isEmptyValue(form.values[k])) ? add() : true),
    clear: () => { set([]); form.reset(); },
  };
}

/**
 * usePageSend — the SEND of a designed public page (A3 of the sections draft): one press of the button, whatever
 * the page's sections are. The plan of creates goes through `useJourneySubmit` (the fresh check before every
 * send and resend, the draft, the offline queue); once a result is in, every record is kept as this device's own
 * under its entity, the submission under its key, and the page's own `onSent` runs ONCE for that result (its
 * memory, its reloads). `renew()` makes the next send a fresh one (new key, nothing handled, nothing tried).
 *
 * The entry and the vote section build their plan and their check; this hook owns the rest. Not in the
 * `@/lib/journey` barrel: it carries the public send.
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { JourneyPort } from './port';
import { newRecordKey, rememberSubmission } from './ownSubmissions';
import { useJourneySubmit, type JourneySubmit, type JourneySubmitOptions, type PlanStep } from './useJourneySubmit';
import { rememberOwnRecord } from './visitorKey';

export interface PageSendOptions {
  port: JourneyPort | null;
  plan: PlanStep[];
  draftKey: string;
  /** read fresh before every send and resend — the sentence that refuses, or null */
  check?: JourneySubmitOptions['check'];
  /** the key of this send (a retry keeps it; `renew` makes a new one) — the plan's values read it */
  keyRef: MutableRefObject<string>;
  /** the entity a step's record is kept under as this device's own */
  entityOf: (stepKey: string) => string;
  /** the submission the device remembers by its key — null when the page has no key field */
  submission: { entity: string; linkedId: string | null } | null;
  /** the page's own part once sent (its memory, its reloads) — called once per result, with the created ids */
  onSent: (ids: string[]) => void;
}

export interface PageSend {
  submit: JourneySubmit;
  /** the visitor pressed send (the errors may show) — cleared once sent */
  tried: boolean;
  setTried: (tried: boolean) => void;
  /** a fresh send: the submit reset, a new key, nothing handled, nothing tried */
  renew: () => void;
}

export function usePageSend({ port, plan, draftKey, check, keyRef, entityOf, submission, onSent }: PageSendOptions): PageSend {
  const submit = useJourneySubmit(port as JourneyPort, plan, { draftKey, ...(check ? { check } : {}) });
  const [tried, setTried] = useState(false);
  // the latest render's page part — the effect below runs once per result, with what the page holds now
  const sent = useRef({ entityOf, submission, onSent });
  sent.current = { entityOf, submission, onSent };
  const handled = useRef<unknown>(null);
  useEffect(() => {
    const result = submit.result;
    if (!result || handled.current === result) return;
    handled.current = result;
    const ids = Object.values(result.records).map(r => r.id).filter(Boolean);
    // each record under its OWN entity (until 0.0.625 every id of a send was kept under the main record's
    // entity — the contact's id as an „own request“). An older device's memory still holds such ids;
    // `latestOwnRecord` only ever takes an id the read list shows, so they are never used.
    for (const [key, rec] of Object.entries(result.records)) if (rec.id) rememberOwnRecord(sent.current.entityOf(key), rec.id);
    const sub = sent.current.submission;
    if (sub) rememberSubmission(sub.entity, ids, keyRef.current, { linkedId: sub.linkedId ?? null });
    sent.current.onSent(ids);
    setTried(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submit.result]);
  const renew = () => {
    submit.reset();
    keyRef.current = newRecordKey();
    handled.current = null;
    setTried(false);
  };
  return { submit, tried, setTried, renew };
}

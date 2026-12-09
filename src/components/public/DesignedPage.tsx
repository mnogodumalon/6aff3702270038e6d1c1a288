/**
 * DesignedPage — draws a planned public page from its ORDERED SECTION LIST (`PAGE_SECTIONS` in
 * `@/config/designs`, A2a of `docs/public-pages/ABSCHNITTE-ENTWURF.md`).
 *
 * The page's workings are its generated hook (`@/lib/journey/pages/<Page>`), its look the sections; a surface
 * writes nothing. The sections BEFORE the page's main part (an agent's display block placed before) and AFTER it
 * (the display lists, an agent's display block placed after) are drawn here, in their order, and handed to the
 * main part's drawer, which draws them inside its one shell — every shape (vote · entry · list) draws what stands
 * before it above its card and what stands after it below (A2d). An entry page draws its inner sections in their
 * order (A2b, its steps from its fields sections A2c); a vote and a list are one section each.
 *
 * The page's wrapper hands in the drawer of each block type IT has (`draw`) — a page never carries the code of a
 * block it does not show (a vote page loads no map). A section without a drawer draws nothing, never an error.
 */
import type { ComponentType, ReactNode } from 'react';
import { PAGE_SECTIONS, type DesignBlock, type PageSection } from '@/config/designs';
import { PAGES } from '@/config/pages';
import { PublicCard } from '@/components/PublicShell';
import { CustomSlot } from '@/components/public/CustomSlot';
import { entityLabel, type EntityKey } from '@/lib/journey/rules';
import { useDisplayBlock, type DisplayBlockContract } from '@/lib/journey/pageFrame';
import type { ReadPort } from '@/lib/journey/port';

/** What a block's drawer gets: the page's model (its hook's return), the block's design, the listed entity. */
export interface BlockProps { page: never; design: never; entity: string; before?: ReactNode; after?: ReactNode; slug?: string; sections?: PageSection[];
  /** an entry page: draws a reading part INSIDE its card where its section stands (A5b — the planner's order) */
  around?: (s: PageSection) => ReactNode;
  /** a display list drawn inside the page's card (A5b) */
  inline?: boolean }
export type BlockDrawers = Partial<Record<DesignBlock['type'], ComponentType<BlockProps>>>;

/** A part drawn around the main one: a display list, or an agent's display block. */
const AROUND = (s: PageSection) => (s.type === 'records' && s.role === 'display') || (s.type === 'custom' && s.kind === 'display');

type DisplayBlock0 = Extract<DesignBlock, { type: 'display' }>;

/** Today's order for a page the generator gave no sections (a test harness, a bundle from before A2a): the main part,
 *  then its display lists. */
function defaultSections(main: DesignBlock['type'] | undefined, displays: DisplayBlock0[]): PageSection[] {
  const first: PageSection = main === 'list' ? { type: 'records', role: 'directory' } : { type: main === 'entry' ? 'fields' : 'vote' };
  return [first, ...displays.map(d => ({ type: 'records' as const, role: 'display', source: d.entity }))];
}

interface DisplayBlock { place: 'before' | 'after'; uses: string[]; contract: DisplayBlockContract }

const NO_USES: string[] = [];

/** An agent's DISPLAY block: its slot, with a plain list of its records as the fallback until it is registered.
 *  An entry page hands in its blocks (`page.entry.displayBlocks`); any other designed page (A5: a custom section on
 *  every page) reads the section's lists through its own door (`page.base.port`). */
function CustomDisplay({ slug, section, page, inline = false }: { slug: string; section: PageSection; page: unknown; inline?: boolean }) {
  const fromEntry = (page as { entry?: { displayBlocks?: DisplayBlock[] } }).entry?.displayBlocks;
  const port = fromEntry ? null : (page as { base?: { port?: ReadPort | null } }).base?.port ?? null;
  const uses = fromEntry ? NO_USES : section.uses ?? NO_USES;
  const own = useDisplayBlock(port, section.id ?? '', uses);
  const d = fromEntry ? fromEntry.find(b => b.contract.id === section.id) : uses.length ? { contract: own, uses } : undefined;
  if (!d) return null;
  const lists = d.uses.map(ent => (
    <div key={ent} className="flex flex-col gap-2">
      <h2 className="text-base font-semibold">{entityLabel(ent as EntityKey)}</h2>
      <ul className="grid gap-1 text-sm">
        {(d.contract.lists[ent] ?? []).map(r => <li key={r.id}>{Object.values(r.values).filter(Boolean).slice(0, 3).join(' · ')}</li>)}
      </ul>
    </div>
  ));
  return (
    <CustomSlot slot={`${slug}/${d.contract.id}`} contract={d.contract} fallback={inline
      // inside the page's card where the plan's order puts it (A5b): a tinted part of the card
      ? <section className="flex flex-col gap-4 rounded-2xl bg-muted/40 p-4 sm:p-5" data-entry-display-fallback={d.contract.id}>{lists}</section>
      // a surface of its own like every list outside the card (it stood as bare text above the card, live)
      : <PublicCard as="section" strip={false} className="p-6 flex flex-col gap-4" data-entry-display-fallback={d.contract.id}>{lists}</PublicCard>} />
  );
}

export function DesignedPage({ slug, blocks, page, draw }: { slug: string; blocks: DesignBlock[] | undefined; page: unknown; draw: BlockDrawers }) {
  const entity = PAGES[slug]?.sources.find(s => s.role === 'directory')?.entity ?? '';
  // the display lists' designs travel in the block list (`PAGE_BLOCKS` = main block + DISPLAYS)
  const displays = (blocks ?? []).filter((b): b is DisplayBlock0 => b.type === 'display');
  const sections = PAGE_SECTIONS[slug] ?? defaultSections(blocks?.[0]?.type, displays);
  const first = sections.findIndex(s => !AROUND(s));
  const Display = draw.display;
  const around = (s: PageSection, n: number, inline = false): ReactNode => {
    if (s.type === 'custom') return s.id ? <CustomDisplay key={`custom-${s.id}`} slug={slug} section={s} page={page} inline={inline} /> : null;
    const d = displays.find(x => x.entity === s.source);
    return Display && d ? <Display key={`display-${n}`} page={page as never} design={d.design as never} entity={d.entity} inline={inline} /> : null;
  };
  // A5b (fleet 0.0.665, live): the planner's order holds. A reading part BEFORE the page's main part stands inside
  // the card under its head (above the card it stood over the page's title); an entry page draws one BETWEEN its
  // parts where it stands; what follows the last part stays a surface of its own below the card, as before.
  const last = sections.reduce((k, s, i) => (AROUND(s) ? k : i), -1);
  const entry = (blocks ?? []).some(b => b.type === 'entry') && Boolean(PAGE_SECTIONS[slug]);
  const before = entry || first < 0 ? null : sections.slice(0, first).map((s, n) => around(s, n, true));
  const after = entry ? sections.slice(last + 1).map((s, n) => around(s, last + 1 + n))
    : sections.slice(first < 0 ? 0 : first).filter(AROUND).map((s, n) => around(s, n));
  const inner = entry ? sections.slice(0, last + 1) : sections.filter(s => !AROUND(s));
  return (
    <>
      {(blocks ?? []).map((block, n) => {
        const Draw = draw[block.type];
        if (!Draw || !('design' in block) || block.type === 'display') return null;
        return <Draw key={n} page={page as never} design={block.design as never} entity={entity} before={before} after={after} slug={slug}
          sections={PAGE_SECTIONS[slug] ? inner : undefined} around={entry ? (s: PageSection) => around(s, sections.indexOf(s), true) : undefined} />;
      })}
    </>
  );
}

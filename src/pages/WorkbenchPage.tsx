import { useParams } from 'react-router-dom';

/**
 * Workbench section pages (PLAN C2, O6): `#/werkzeuge`, `#/dateien`,
 * `#/oeffentliche-seiten`. The SPA is a host like the platform shell: it
 * places the ReWe page widget next to the dock column (`la-dock`, closed until
 * an element sends `dock:open`), nothing else. The widgets mount the Klar
 * elements themselves (tools table, files, public pages list) — those come
 * from the embed scripts in index.html, never from this bundle.
 *
 * Same layout as the shell's `createSectionPage` (react-webcomponents,
 * content-widget/src/sectionPage.ts). The center column of Layout is the
 * scroll container, so the dock sticks inside it: top = the page padding
 * (`--la-page-vpadding`, set on <main>), height = viewport minus the header
 * bar (`--la-header-bar-height`, published by la-header-bar-widget) minus the
 * padding above and below.
 */
const APPGROUP_ID = '6aff3702270038e6d1c1a288';

function SectionLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-la-section-layout="" className="flex items-stretch gap-6 min-h-full">
      {children}
      <la-dock
        className="sticky self-start shrink-0"
        style={{
          top: 'var(--la-page-vpadding, 1.5rem)',
          height: 'calc(100dvh - var(--la-header-bar-height, 0px) - 2 * var(--la-page-vpadding, 1.5rem))',
        }}
      />
    </div>
  );
}

const PAGE_CLASS = 'block flex-1 min-w-0';

/** `#/werkzeuge`, `#/werkzeuge/:appId/:identifier[/:tab]` (B6): with an identifier the widget shows the tool detail. */
export function ToolsPage() {
  const { appId, identifier, tab } = useParams();
  return (
    <SectionLayout>
      <la-tools-page-widget
        className={PAGE_CLASS}
        appgroup-id={APPGROUP_ID}
        app-id={appId}
        identifier={identifier}
        tab={tab}
      />
    </SectionLayout>
  );
}

/** `#/dateien`, `#/dateien/:appId/:identifier` (V2): the deep link opens that file's detail (file id `<appId>:<identifier>`). */
export function FilesPage() {
  const { appId, identifier } = useParams();
  return (
    <SectionLayout>
      <la-files-page-widget
        className={PAGE_CLASS}
        appgroup-id={APPGROUP_ID}
        app-id={appId}
        file-id={appId && identifier ? `${appId}:${identifier}` : undefined}
      />
    </SectionLayout>
  );
}

/** `#/oeffentliche-seiten` (O6): the list of public pages; `#/verwaltung/oeffentliche-seiten` stays the admin page behind „Verwalten“ (B5). */
export function PublicPagesPage() {
  return (
    <SectionLayout>
      <la-public-pages-page-widget className={PAGE_CLASS} appgroup-id={APPGROUP_ID} />
    </SectionLayout>
  );
}

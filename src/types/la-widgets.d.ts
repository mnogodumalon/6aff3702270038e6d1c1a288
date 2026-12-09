/// <reference types="react" />

// Ambient-JSX-Typen für die LivingApps Web Components (Chrome der SPA:
// Header-Bar, Drawer, Nav). Die Widgets kommen über den loader.js in
// index.html und registrieren sich selbst als Custom Elements.
//
// React 18+ hält JSX unter React.JSX — `declare global { namespace JSX }`
// wäre ein stilles No-op, daher liegt die Deklaration unter dem
// React-Namespace (gleiches Muster wie altcha.d.ts).
type LaWidgetProps<T = object> = React.DetailedHTMLProps<
  React.HTMLAttributes<HTMLElement> & T,
  HTMLElement
>;

declare namespace React {
  namespace JSX {
    interface IntrinsicElements {
      'la-header-bar-widget': LaWidgetProps<{
        title?: string;
        'app-id'?: string;
        'profile-initials'?: string;
      }>;
      'la-apps-menu-widget': LaWidgetProps<{ open?: boolean; 'app-id'?: string }>;
      'la-profile-menu-widget': LaWidgetProps<{ open?: boolean }>;
      'la-feedback-form-widget': LaWidgetProps<{ open?: boolean; type?: string }>;
      'la-app-group-nav-widget': LaWidgetProps<{
        'group-id'?: string;
        'app-id'?: string;
        'show-dashboard'?: string;
      }>;
      'la-dashboard-link-widget': LaWidgetProps<{ 'app-id'?: string }>;
      /** LEGACY platform sidebar widgets (UL4 sidebar). The Workbench rows
       *  below replaced them in Layout (PLAN C1, O8); the typings stay so an
       *  agent page that still renders one keeps compiling. */
      'la-public-pages-widget': LaWidgetProps<{ 'group-id'?: string; 'app-id'?: string }>;
      'la-actions-widget': LaWidgetProps<{ 'group-id'?: string; 'app-id'?: string; 'max-items'?: string }>;
      'la-action-files-widget': LaWidgetProps<{ 'group-id'?: string; 'app-id'?: string; 'max-items'?: string }>;
      // ---- Workbench (PLAN §3, C1–C3, C9) -------------------------------
      /** ReWe page widgets: frame the section, mount the Klar elements as
       *  light-DOM children and stamp `appgroup-id` on them. */
      'la-tools-page-widget': LaWidgetProps<{
        'appgroup-id'?: string;
        'app-id'?: string;
        /** Tool identifier: detail mode (`#/werkzeuge/:appId/:identifier`). */
        identifier?: string;
        /** `laeufe` | `automatisierung` | `code`; unknown values are ignored. */
        tab?: string;
      }>;
      'la-files-page-widget': LaWidgetProps<{ 'appgroup-id'?: string; 'app-id'?: string; 'file-id'?: string }>;
      'la-public-pages-page-widget': LaWidgetProps<{ 'appgroup-id'?: string; 'app-id'?: string }>;
      /** ReWe dock column (364 px): closed until an element sends `dock:open`,
       *  its ✕ sends `dock:close`. */
      'la-dock': LaWidgetProps<{ open?: boolean; label?: string; layout?: 'fill' | 'scroll' }>;
      /** Klar elements (embeds in index.html: /actions-agent/embed/embed.js,
       *  /claude/embed/embed.js). Contract: `appgroup-id` in, `hidden` when
       *  there is nothing to show; nav rows render the host's `active`. */
      'la-klar-files-nav': LaWidgetProps<{ 'appgroup-id'?: string; active?: boolean }>;
      'la-klar-tools-nav': LaWidgetProps<{ 'appgroup-id'?: string; active?: boolean }>;
      'la-klar-flows-nav': LaWidgetProps<{ 'appgroup-id'?: string; active?: boolean }>;
      'la-klar-public-pages-nav': LaWidgetProps<{ 'appgroup-id'?: string; active?: boolean }>;
      /** Header switch „Assistent“ (slot `actions` of la-header-bar-widget). */
      'la-klar-assistant-toggle': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-klar-assistant-panel': LaWidgetProps<{ 'appgroup-id'?: string; context?: string }>;
      'la-klar-favorites-list': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-klar-flow-favorites': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-klar-files-list': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-klar-files-browser': LaWidgetProps<{ 'appgroup-id'?: string; 'file-id'?: string }>;
      'la-klar-file-detail': LaWidgetProps<{ 'appgroup-id'?: string; 'file-id'?: string }>;
      'la-klar-tools-table': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-klar-tool-detail': LaWidgetProps<{
        'appgroup-id'?: string;
        'app-id'?: string;
        identifier?: string;
        tab?: string;
      }>;
      'la-klar-public-pages-list': LaWidgetProps<{ 'appgroup-id'?: string }>;
      'la-app-group-copy-widget': LaWidgetProps<{
        open?: boolean;
        'data-grp-id'?: string;
      }>;
      'la-user-profile-widget': LaWidgetProps<{ open?: boolean }>;
      'la-security-widget': LaWidgetProps<{ open?: boolean }>;
      'la-drawer': LaWidgetProps<{
        'fixed-width'?: string;
        toggle?: string;
        collapsed?: boolean;
      }>;
      'la-nav': LaWidgetProps<{
        mode?: 'navigate' | 'select';
        'data-nav'?: string;
      }>;
      /** Klar assistant (chat + Werkzeuge + code viewer) — platform chrome,
       *  loaded via /actions-agent/embed/embed.js. `actions-open` is a state
       *  attribute: setting it opens the actions drawer, the element reflects
       *  it back on open/close. Events: dispatches assistant:data-changed
       *  (bubbles + composed) after every mutation. */
      'la-klar-assistant': LaWidgetProps<{
        'appgroup-id'?: string;
        'actions-open'?: boolean;
      }>;
      'la-nav-section': LaWidgetProps<{
        type?: 'primary' | 'secondary';
        label?: string;
        icon?: string;
        /** Kleinere Unterpunkt-Schrift: setzt --la-nav-text-size im Shadow. */
        dense?: string;
        foldable?: string;
        divider?: string;
        scroll?: boolean;
        'max-height'?: string;
        collapsed?: boolean;
      }>;
    }
  }
}

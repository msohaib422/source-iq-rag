/**
 * The SourceIQ icon language.
 *
 * One stroke family drawn with `currentColor` on a 24×24 grid, sized by CSS.
 * No external icon package: the set stays small and intentional, covering the
 * shell navigation, the brand glyph and the controls that need a symbol.
 */
import type { ReactNode } from 'react';

function IconBase({ d, children, fill = false }: { d?: string; children?: ReactNode; fill?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {d ? <path d={d} /> : null}
      {children}
    </svg>
  );
}

/* ------------------------------------------------------------- the mark -- */
/**
 * SourceIQ's mark: an aperture of four corner brackets around a solid
 * diamond - a source point held in focus. Geometric, legible at 16px, and
 * built from the same square language as the rest of the interface.
 */
export function SourceGlyph() {
  return (
    <IconBase>
      <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
      <path d="M12 7.6 16.4 12 12 16.4 7.6 12z" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

/* ------------------------------------------------------------ nav glyphs */
export function DashboardIcon() {
  return (
    <IconBase>
      <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />
    </IconBase>
  );
}

export function DocumentIcon() {
  return (
    <IconBase d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z">
      <path d="M14 2v5h5M9 13h6M9 17h4" />
    </IconBase>
  );
}

export function InboxIcon() {
  return (
    <IconBase d="M4 13h4l2 3h4l2-3h4">
      <path d="M22 13 17.5 5h-11L2 13v6h20z" />
    </IconBase>
  );
}

export function SettingsIcon() {
  return (
    <IconBase>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="15" cy="18" r="2" />
    </IconBase>
  );
}

export function EvalIcon() {
  return (
    <IconBase>
      <path d="M3 3v18h18" />
      <path d="M7 15l4-4 4 4 5-6" />
    </IconBase>
  );
}

export function ChatIcon() {
  return (
    <IconBase d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8z" />
  );
}

/* ------------------------------------------------------ statistic glyphs */
export function LayersIcon() {
  return (
    <IconBase d="m12 2 10 5.5-10 5.5L2 7.5z">
      <path d="m2 12.5 10 5.5 10-5.5" />
    </IconBase>
  );
}

export function BookIcon() {
  return (
    <IconBase d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20">
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </IconBase>
  );
}

export function ActivityIcon() {
  return <IconBase d="M22 12h-4l-3 9L9 3l-3 9H2" />;
}

export function ClockIcon() {
  return (
    <IconBase>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </IconBase>
  );
}

/* ------------------------------------------------------ theme + controls -- */
export function SunIcon() {
  return (
    <IconBase>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </IconBase>
  );
}

export function MoonIcon() {
  return <IconBase d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />;
}

export function EyeIcon() {
  return (
    <IconBase d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z">
      <circle cx="12" cy="12" r="3" />
    </IconBase>
  );
}

export function EyeOffIcon() {
  return (
    <IconBase d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22">
      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    </IconBase>
  );
}

export function SearchIcon() {
  return (
    <IconBase>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </IconBase>
  );
}

export function ArrowRightIcon() {
  return <IconBase d="M5 12h14M13 6l6 6-6 6" />;
}

export function ArrowLeftIcon() {
  return <IconBase d="M19 12H5M11 18l-6-6 6-6" />;
}

export function ChevronDownIcon() {
  return <IconBase d="m6 9 6 6 6-6" />;
}

export function UploadIcon() {
  return (
    <IconBase>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </IconBase>
  );
}

export function GlobeIcon() {
  return (
    <IconBase>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18z" />
    </IconBase>
  );
}

export function CheckIcon() {
  return <IconBase d="m4 12 5 5L20 6" />;
}

export function CloseIcon() {
  return <IconBase d="M6 6l12 12M18 6 6 18" />;
}

export function LockIcon() {
  return (
    <IconBase>
      <rect x="4" y="10" width="16" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </IconBase>
  );
}

export function UserIcon() {
  return (
    <IconBase>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </IconBase>
  );
}

export function PaletteIcon() {
  return (
    <IconBase>
      <path d="M12 3a9 9 0 1 0 0 18h1.5a2.5 2.5 0 0 0 2.5-2.5 2.5 2.5 0 0 1 2.5-2.5H21a9 9 0 0 0-9-13z" />
      <circle cx="7.5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="7" r="1" fill="currentColor" stroke="none" />
      <circle cx="17.5" cy="11" r="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function KeyIcon() {
  return (
    <IconBase>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.8 12.2 9.2-9.2M17 6l3 3M14 9l3 3" />
    </IconBase>
  );
}

export function ExternalLinkIcon() {
  return (
    <IconBase>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <path d="M15 3h6v6M10 14 21 3" />
    </IconBase>
  );
}

export function QuoteIcon() {
  return (
    <IconBase>
      <path d="M10 7H5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3v2a3 3 0 0 1-3 3M21 7h-5a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h3v2a3 3 0 0 1-3 3" />
    </IconBase>
  );
}

export function FilterIcon() {
  return <IconBase d="M3 5h18l-7 8v6l-4 2v-8z" />;
}

export function LogoutIcon() {
  return (
    <IconBase>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5M21 12H9" />
    </IconBase>
  );
}

export function SendIcon() {
  return <IconBase d="M12 19V5M6 11l6-6 6 6" />;
}

export function StopIcon() {
  return (
    <IconBase>
      <rect x="7" y="7" width="10" height="10" rx="1" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function CornerIcon() {
  return <IconBase d="M4 9V4h5M20 15v5h-5" />;
}

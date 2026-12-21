/** Small presentation helpers shared by the pages. */

/** "1 page" / "2 pages" — the count and its correctly pluralised noun. */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** First letters of a name, for monograms. Falls back to the email. */
export function initials(name: string | undefined, email: string | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (email ?? 'SQ').slice(0, 2).toUpperCase();
}

/** Compact a URL for a badge label: host + path, truncated. */
export function shortUrl(raw: string, max = 40): string {
  let label = raw;
  try {
    const u = new URL(raw);
    const path = u.pathname === '/' ? '' : u.pathname;
    label = `${u.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    /* not a URL: show it as-is */
  }
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** Short calendar date, e.g. "21 Dec 2026". */
export function formatDate(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Date and time, e.g. "21 Dec 2026, 14:05". */
export function formatDateTime(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Two-digit ordinal used throughout the interface. */
export function ordinal(n: number): string {
  return String(n).padStart(2, '0');
}

/** File size in a compact human form. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** A percentage from a 0..1 ratio, or an em dash when there is no value. */
export function asPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return `${(value * 100).toFixed(digits)}%`;
}

/** A duration in a compact human form: "820 ms", "24.7 s". */
export function formatMs(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)} s`;
}

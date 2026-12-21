/**
 * Identity marks shown beside every chat message.
 *
 * The assistant wears the SourceIQ glyph; the user gets the neutral person
 * silhouette. Both draw with `currentColor`, so the avatar containers in the
 * stylesheet own the colour.
 */
import { SourceGlyph } from './icons';

/** Default profile avatar: a neutral person silhouette for user messages. */
export function PersonIcon() {
  return (
    <svg
      className="msg-avatar-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  );
}

/**
 * The avatar container rendered beside a message. The role alone decides the
 * glyph and ordering, so user, assistant and streaming rows share one
 * implementation.
 */
export function MessageAvatar({ role }: { role: 'user' | 'assistant' }) {
  return (
    <div className="msg-avatar" aria-hidden="true">
      {role === 'user' ? (
        <PersonIcon />
      ) : (
        <span className="msg-avatar-icon">
          <SourceGlyph />
        </span>
      )}
    </div>
  );
}

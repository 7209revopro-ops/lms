/* Accents and seat defaults for the session-type pickers.
 *
 * Shared because the same two buttons appear in more than one create form, and
 * a colour that means "in-app" on one screen and "external" on another is worse
 * than no colour at all. They are the theme's own colours, so they follow light
 * and dark; tints are mixed from them where they are used.
 *
 * Green marks what runs inside our own platform. It used to sit on Google Meet
 * — the one option that does not — so Google Meet moved to amber.
 */
export const IN_APP_COLOR    = 'var(--k-green)'    // light green — In-App Stream
export const MEET_COLOR      = 'var(--k-amber)'    // amber       — Google Meet, external
export const ROOM_COLOR      = 'var(--k-violet)'   // violet      — Interactive room
export const BROADCAST_COLOR = 'var(--k-link)'      // brand blue  — Broadcast

/* Mirrors LIVEKIT_MAX_PARTICIPANTS in the LMS backend AND room.max_participants
   in infra/livekit.prod.yaml. All three must agree: the server refuses a larger
   number anyway, but the form should say so before submit rather than after. */
export const LIVEKIT_MAX_SEATS = 30

/* What an uncapped session (broadcast, or Google Meet) starts at. Sits next to
   LIVEKIT_MAX_SEATS so the two seat defaults are read together. */
export const OPEN_SEATS_DEFAULT = 500

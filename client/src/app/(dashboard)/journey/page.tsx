import { redirect } from 'next/navigation'

/* Your Journey is hidden (the user, 2026-12-30): no link leads here any more, and an old bookmark lands on
   the class schedule. The map itself (components/journey/JourneyMap.tsx) is kept, unused, so it can come back. */
export default function JourneyPage() {
  redirect('/class-bookings')
}

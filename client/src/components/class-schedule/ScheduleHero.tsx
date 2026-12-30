/* The Schedule tab's header from the mobile app: the title on teal. The "Your journey" card that sat under
   it went when that page was hidden (the user, 2026-12-30). */
export function ScheduleHero() {
  return (
    <header className="page-hero hero-teal-solid space-y-4" style={{ marginBottom: 20 }}>
      <div className="relative">
        <h1>Class schedule</h1>
        <p className="mt-1 text-[15px]">Pick a course, then book the class that suits you.</p>
      </div>
    </header>
  )
}

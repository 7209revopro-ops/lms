/* ─────────────────────────────────────────────────────────────
   december-schedule — put the mentors' December timetable (4–31 Dec 2026,
   528 classes, from "Mentors schedule december.xlsx") on the LMS.
   Online only, Google Meet, 30 seats, 90 minutes, Dubai time.

   Same engine as Import timetable (services/classImport.service.ts): the same
   checks (time off, clashes, modules) and the same duplicate protection, so
   running it again only adds what is still missing.

   RUN ON THE SERVER, from the backend folder (Google Meet is set up there).
     bun src/scripts/december-schedule.ts             preview, writes nothing
     bun src/scripts/december-schedule.ts --commit    create the classes
     bun src/scripts/december-schedule.ts --undo      remove them (a class with
                                                      a booking, or one that has
                                                      started, is kept)
   Options
     --only <day>   just that day of December, e.g. --only 4

   Nobody is messaged by this script. The engine's mentor email says "Every
   Friday …", which is wrong for a timetable of single dates, and its student
   WhatsApp goes once per import — this is many imports.
───────────────────────────────────────────────────────────── */
import mongoose from 'mongoose'

const argv = process.argv.slice(2)
const die = (msg: string): never => { console.error(`\n✖ ${msg}\n`); process.exit(1) }
const COMMIT = argv.includes('--commit')
const UNDO   = argv.includes('--undo')
const onlyAt = argv.indexOf('--only')
const ONLY   = onlyAt >= 0 ? Number(argv[onlyAt + 1]) : null
argv.forEach((a, i) => { if (!['--commit', '--undo', '--only'].includes(a) && !(onlyAt >= 0 && i === onlyAt + 1)) die(`Unknown option "${a}".`) })
if (COMMIT && UNDO) die('Use --commit or --undo, not both.')
if (UNDO && ONLY != null) die('--undo removes the whole upload; it cannot be used with --only.')
if (ONLY != null && !(Number.isInteger(ONLY) && ONLY >= 4 && ONLY <= 31)) die('--only must be a day from 4 to 31.')

const FILE = 'Mentors schedule december 2026'
/* Dubai courses. DWT n is the nth module of the course, whose titles are IM …. */
const COURSES = {
  DFD: { id: '6a3bdaa925c9f5a007590e0e', modules: ['DFD 1', 'DFD 2', 'DFD 3', 'DFD 4', 'DFD 5', 'DFD 6', 'DFD 7', 'DFD 8'] },
  DWT: { id: '6a3cfcbf62479daf447af492', modules: ['IM 1', 'IM 2', 'IM 3', 'IM 4 - PART 1', 'IM 4 - PART 2'] },
} as const
const LANGS: Record<string, { language: string; label: string }> = {
  ML: { language: 'Malayalam', label: 'MALAYALAM BATCH' },
  EN: { language: 'English', label: 'English batch' },
  HE: { language: 'Hindi/English', label: 'Hindi/English batch' },
}
const MENTORS: Record<string, string> = {
  AKH: 'akhilcp@deltainstitutions.com',           AMJ: 'amjad@deltainstitutions.com',
  ANF: 'nafeesathul.anfida@deltainstitutions.com', ARY: 'arya@deltainstitutions.com',
  FOU: 'fousiya@deltainstitutions.com',           HAF: 'haffizullakhan@deltainstitutions.com',
  JUG: 'jugal@deltainstitutions.com',             KIR: 'kiran@deltainstitutions.com',
  LIB: 'libin@deltainstitutions.com',             MID: 'midlaj@deltainstitutions.com',
  MOI: 'moiz@deltainstitutions.com',              MUJ: 'mujeebrahmanp@deltainstitutions.com',
  NAD: 'nadeem@deltainstitutions.com',            RAG: 'raghav@deltainstitutions.com',
  TON: 'tony.alexm@deltainstitutions.com',        VIS: 'vishnuprasad@deltainstitutions.com',
}

/* day of December: start (24 h, Dubai) class mentor language, … */
const SCHEDULE = `
04: 1000 DFD3 JUG ML, 1000 DFD1 MOI HE, 1000 DWT2 VIS ML, 1130 DWT3 ANF ML, 1130 DFD4 FOU ML, 1330 DWT1 ARY ML
04: 1600 DFD1 ANF ML, 1600 DFD5 FOU ML, 1600 DFD7 VIS ML, 1730 DFD6 ARY ML, 1730 DFD4 JUG ML, 1730 DFD2 MOI HE
04: 1900 DFD3 AKH ML, 1900 DFD6 LIB ML, 1900 DFD2 NAD ML, 2030 DFD7 LIB ML, 2030 DFD3 NAD ML, 2200 DFD2 AKH ML
05: 1000 DFD4 ANF ML, 1000 DFD7 FOU ML, 1000 DFD1 KIR ML, 1130 DWT3 JUG EN, 1130 DFD4 MOI HE, 1130 DFD3 VIS ML
05: 1330 DWT2 NAD ML, 1600 DFD3 HAF HE, 1600 DFD6 JUG EN, 1600 DFD8 TON EN, 1600 DFD4 VIS ML, 1730 DFD5 ANF ML
05: 1730 DFD1 FOU ML, 1730 DFD2 KIR ML, 1730 DFD6 MOI HE, 1900 DFD5 AKH ML, 1900 DFD2 LIB ML, 1900 DFD8 MUJ ML
05: 1900 DFD1 NAD ML, 2030 DFD4 HAF HE, 2030 DFD3 LIB ML, 2200 DFD6 AKH ML
06: 1000 DFD1 JUG ML, 1130 DWT4 ANF ML, 1330 DWT2 ARY ML, 1600 DFD7 ANF ML, 1600 DFD6 HAF HE, 1600 DFD8 MUJ ML
06: 1730 DFD1 AKH ML, 1730 DFD5 ARY ML, 1730 DFD2 JUG ML, 1900 DFD1 LIB ML, 1900 DFD8 TON ML, 2030 DFD7 HAF HE
06: 2030 DFD5 LIB ML, 2200 DFD2 AKH ML
07: 1000 DWT5 ARY ML, 1000 DFD6 FOU ML, 1000 DFD7 KIR ML, 1130 DFD3 MOI HE, 1130 DWT1 VIS ML, 1330 DWT3 NAD ML
07: 1600 DFD1 ARY ML, 1600 DFD5 MOI HE, 1600 DFD4 NAD ML, 1730 DFD7 FOU ML, 1730 DFD1 KIR ML, 1730 DFD2 VIS ML
08: 1000 DFD1 JUG ML, 1000 DFD6 MOI HE, 1000 DWT4 VIS ML, 1130 DFD6 ANF ML, 1130 DFD2 FOU ML, 1330 DWT3 ARY ML
08: 1330 DWT2 KIR EN, 1600 DFD7 ANF ML, 1600 DFD2 JUG ML, 1600 DFD1 MOI HE, 1600 DFD5 VIS ML, 1730 DFD1 AKH ML
08: 1730 DFD4 ARY ML, 1730 DFD3 FOU ML, 1730 DFD7 NAD ML, 1900 DFD5 HAF HE, 1900 DFD3 KIR EN, 1900 DFD4 LIB ML
08: 2030 DFD6 HAF HE, 2030 DFD5 LIB ML, 2030 DFD1 NAD ML, 2200 DFD7 AKH ML
09: 1000 DWT5 JUG EN, 1000 DFD2 MOI HE, 1000 DFD1 VIS ML, 1130 DWT3 ANF ML, 1130 DFD5 FOU ML, 1330 DWT4 NAD ML
09: 1600 DFD7 ARY ML, 1600 DFD4 JUG EN, 1600 DFD3 MOI HE, 1600 DFD2 VIS ML, 1730 DFD3 AKH ML, 1730 DFD2 ANF ML
09: 1730 DFD1 ARY ML, 1730 DFD6 FOU ML, 1900 DFD1 HAF HE, 1900 DFD6 KIR ML, 1900 DFD7 LIB ML, 1900 DFD3 NAD ML
09: 2030 DFD2 HAF HE, 2030 DFD7 KIR ML, 2030 DFD1 LIB ML, 2200 DFD4 AKH ML
10: 1000 DFD7 JUG ML, 1000 DFD4 VIS ML, 1130 DFD5 ANF ML, 1130 DFD6 MOI HE, 1330 DWT4 FOU ML, 1330 DWT2 HAF HE
10: 1330 DWT1 LIB ML, 1600 DFD3 ARY ML, 1600 DFD1 JUG ML, 1600 DFD7 MOI HE, 1600 DFD5 VIS ML, 1730 DFD7 AKH ML
10: 1730 DFD6 ANF ML, 1730 DFD4 ARY ML, 1730 DFD1 FOU ML, 1900 DFD2 KIR EN, 1900 DFD3 LIB ML, 1900 DFD6 NAD ML
10: 2030 DFD4 HAF HE, 2030 DFD3 KIR EN, 2030 DFD7 NAD ML, 2200 DFD6 AKH ML
11: 1000 DFD1 ANF ML, 1000 DFD4 FOU ML, 1130 DFD3 JUG EN, 1130 DFD7 VIS ML, 1330 DWT3 ARY ML, 1330 DWT2 KIR ML
11: 1330 DWT1 MOI HE, 1600 DFD2 ANF ML, 1600 DFD7 HAF HE, 1600 DFD4 JUG EN, 1600 DFD1 VIS ML, 1730 DFD6 ARY ML
11: 1730 DFD5 FOU ML, 1730 DFD1 MOI HE, 1730 DFD2 NAD ML, 1900 DFD2 AKH ML, 1900 DFD6 LIB ML, 1900 DFD3 NAD ML
11: 2030 DFD1 HAF HE, 2030 DFD5 KIR ML, 2030 DFD7 LIB ML, 2200 DFD3 AKH ML
12: 1000 DFD1 ANF ML, 1000 DFD4 MOI HE, 1000 DFD3 VIS ML, 1130 DWT4 JUG ML, 1130 DFD1 KIR EN, 1330 DWT5 FOU ML
12: 1600 DFD4 ANF ML, 1600 DFD7 FOU ML, 1600 DFD2 KIR EN, 1600 DFD5 MOI HE, 1600 DFD8 TON EN, 1730 DFD5 AKH ML
12: 1730 DFD6 JUG ML, 1730 DFD2 LIB ML, 1730 DFD4 VIS ML, 1900 DFD1 HAF HE, 1900 DFD5 NAD ML, 1900 DFD8 RAG ML
12: 2030 DFD4 HAF HE, 2030 DFD3 LIB ML, 2030 DFD6 NAD ML, 2200 DFD6 AKH ML
13: 1000 DFD1 JUG EN, 1130 DFD7 ANF ML, 1330 DWT3 ARY ML, 1330 DWT1 HAF HE, 1600 DFD1 ANF ML, 1600 DFD5 LIB ML
13: 1600 DFD8 MID ML, 1730 DFD5 ARY ML, 1730 DFD2 JUG EN, 1900 DFD1 AKH ML, 1900 DFD8 TON ML, 2030 DFD7 HAF HE
13: 2030 DFD6 LIB ML, 2200 DFD2 AKH ML
14: 1000 DFD7 KIR EN, 1000 DFD3 MOI HE, 1000 DWT4 NAD ML, 1130 DFD1 ARY ML, 1130 DWT1 FOU ML, 1330 DWT2 VIS ML
14: 1600 DFD6 FOU ML, 1600 DFD1 KIR EN, 1600 DFD2 VIS ML, 1730 DFD2 ARY ML, 1730 DFD5 MOI HE, 1730 DFD4 NAD ML
15: 1000 DFD6 ANF ML, 1000 DFD2 FOU ML, 1000 DWT3 MOI HE, 1130 DFD1 JUG EN, 1130 DFD5 VIS ML, 1330 DWT4 ARY ML
15: 1330 DWT3 KIR ML, 1600 DFD1 ANF ML, 1600 DFD3 FOU ML, 1600 DFD4 LIB ML, 1600 DFD6 MOI HE, 1600 DFD7 VIS ML
15: 1730 DFD7 AKH ML, 1730 DFD4 ARY ML, 1730 DFD5 HAF HE, 1730 DFD2 JUG EN, 1900 DFD3 KIR ML, 1900 DFD5 LIB ML
15: 1900 DFD7 NAD ML, 2030 DFD6 HAF HE, 2030 DFD1 NAD ML, 2200 DFD1 AKH ML
16: 1000 DFD4 JUG ML, 1000 DFD2 MOI HE, 1130 DFD5 FOU ML, 1130 DWT3 VIS ML, 1330 DWT4 ANF ML, 1330 DWT5 NAD ML
16: 1600 DFD1 ARY ML, 1600 DFD5 JUG ML, 1600 DFD7 LIB ML, 1600 DFD3 MOI HE, 1600 DFD2 VIS ML, 1730 DFD3 AKH ML
16: 1730 DFD2 ANF ML, 1730 DFD7 ARY ML, 1730 DFD6 FOU ML, 1730 DFD1 HAF HE, 1900 DFD6 KIR EN, 1900 DFD1 LIB ML
16: 1900 DFD3 NAD ML, 2030 DFD2 HAF HE, 2030 DFD7 KIR EN, 2200 DFD4 AKH ML
17: 1000 DFD6 ANF ML, 1000 DFD5 MOI HE, 1130 DWT5 FOU ML, 1130 DFD4 VIS ML, 1330 DWT4 JUG EN, 1330 DWT2 LIB ML
17: 1600 DFD3 ARY ML, 1600 DFD4 HAF HE, 1600 DFD7 JUG EN, 1600 DFD2 KIR ML, 1600 DFD5 VIS ML, 1730 DFD7 AKH ML
17: 1730 DFD5 ANF ML, 1730 DFD4 ARY ML, 1730 DFD1 FOU ML, 1730 DFD6 MOI HE, 1900 DFD5 HAF HE, 1900 DFD3 KIR ML
17: 1900 DFD6 NAD ML, 2030 DFD6 AKH ML, 2030 DFD3 LIB ML, 2030 DFD7 NAD ML
18: 1000 DFD1 ANF ML, 1000 DFD4 FOU ML, 1000 DWT2 MOI HE, 1130 DFD3 JUG ML, 1130 DFD7 VIS ML, 1330 DWT1 HAF HE
18: 1330 DWT2 KIR EN, 1600 DFD6 ARY ML, 1600 DFD4 JUG ML, 1600 DFD1 MOI HE, 1600 DFD2 VIS ML, 1730 DFD2 AKH ML
18: 1730 DFD3 ANF ML, 1730 DFD7 ARY ML, 1730 DFD5 FOU ML, 1900 DFD7 HAF HE, 1900 DFD5 KIR EN, 1900 DFD6 LIB ML
18: 1900 DFD2 NAD ML, 2030 DFD3 AKH ML, 2030 DFD7 LIB ML, 2030 DFD4 NAD ML
19: 1000 DFD1 FOU ML, 1000 DFD6 JUG EN, 1000 DFD3 VIS ML, 1130 DFD4 ANF ML, 1130 DFD1 KIR ML, 1130 DFD5 MOI HE
19: 1330 DWT1 FOU ML, 1330 DWT3 LIB ML, 1600 DFD7 JUG EN, 1600 DFD6 MOI HE, 1600 DFD8 TON EN, 1600 DFD4 VIS ML
19: 1730 DFD6 AKH ML, 1730 DFD5 ANF ML, 1730 DFD3 HAF HE, 1730 DFD2 KIR ML, 1900 DFD4 HAF HE, 1900 DFD8 MID ML
19: 1900 DFD1 NAD ML, 2030 DFD2 LIB ML, 2030 DFD5 NAD ML, 2200 DFD5 AKH ML
20: 1000 DFD1 JUG ML, 1130 DFD7 ANF ML, 1330 DWT2 HAF HE, 1330 DWT1 LIB ML, 1600 DFD1 ANF ML, 1600 DFD5 ARY ML
20: 1600 DFD8 MUJ ML, 1730 DFD1 AKH ML, 1730 DFD6 ARY ML, 1730 DFD2 JUG ML, 1900 DFD1 LIB ML, 1900 DFD8 TON ML
20: 2030 DFD6 HAF HE, 2200 DFD2 AKH ML
21: 1000 DFD7 KIR ML, 1000 DFD2 VIS ML, 1130 DFD1 ARY ML, 1130 DWT2 FOU ML, 1330 DWT1 MOI HE, 1330 DWT5 NAD ML
21: 1600 DFD6 FOU ML, 1600 DFD1 KIR ML, 1600 DFD3 VIS ML, 1730 DFD2 ARY ML, 1730 DFD3 MOI HE, 1730 DFD4 NAD ML
22: 1000 DFD1 JUG ML, 1000 DWT4 MOI HE, 1000 DFD5 VIS ML, 1130 DFD6 ANF ML, 1130 DFD2 FOU ML, 1330 DWT3 HAF HE
22: 1330 DWT4 KIR EN, 1600 DFD4 ARY ML, 1600 DFD2 JUG ML, 1600 DFD7 MOI HE, 1600 DFD6 VIS ML, 1730 DFD1 AKH ML
22: 1730 DFD7 ANF ML, 1730 DFD5 ARY ML, 1730 DFD3 FOU ML, 1900 DFD3 KIR EN, 1900 DFD4 LIB ML, 1900 DFD7 NAD ML
22: 2030 DFD6 HAF HE, 2030 DFD5 LIB ML, 2030 DFD1 NAD ML, 2200 DFD7 AKH ML
23: 1000 DFD4 JUG EN, 1000 DFD2 MOI HE, 1000 DWT4 VIS ML, 1130 DWT5 ANF ML, 1130 DFD5 FOU ML, 1330 DWT3 ARY ML
23: 1600 DFD2 HAF HE, 1600 DFD5 JUG EN, 1600 DFD6 KIR ML, 1600 DFD1 VIS ML, 1730 DFD2 ANF ML, 1730 DFD7 ARY ML
23: 1730 DFD6 FOU ML, 1730 DFD3 MOI HE, 1900 DFD4 AKH ML, 1900 DFD7 KIR ML, 1900 DFD1 LIB ML, 1900 DFD3 NAD ML
23: 2030 DFD1 HAF HE, 2030 DFD7 LIB ML, 2030 DFD4 NAD ML, 2200 DFD3 AKH ML
24: 1000 DWT5 JUG ML, 1000 DFD5 MOI HE, 1000 DFD4 VIS ML, 1130 DFD5 ANF ML, 1130 DWT1 FOU ML, 1330 DWT4 NAD ML
24: 1600 DFD4 HAF HE, 1600 DFD7 JUG ML, 1600 DFD2 KIR EN, 1600 DFD5 VIS ML, 1730 DFD6 ANF ML, 1730 DFD3 ARY ML
24: 1730 DFD1 FOU ML, 1730 DFD7 MOI HE, 1900 DFD6 AKH ML, 1900 DFD4 ARY ML, 1900 DFD3 KIR EN, 1900 DFD5 LIB ML
24: 2030 DFD5 HAF HE, 2030 DFD3 LIB ML, 2030 DFD6 NAD ML, 2200 DFD7 AKH ML
25: 1000 DWT3 JUG EN, 1000 DFD1 MOI HE, 1000 DFD7 VIS ML, 1130 DWT1 ANF ML, 1130 DFD4 FOU ML, 1330 DWT2 NAD ML
25: 1600 DFD6 ARY ML, 1600 DFD3 JUG EN, 1600 DFD2 MOI HE, 1600 DFD1 VIS ML, 1730 DFD2 AKH ML, 1730 DFD1 ANF ML
25: 1730 DFD7 ARY ML, 1730 DFD5 FOU ML, 1900 DFD7 HAF HE, 1900 DFD5 KIR ML, 1900 DFD2 NAD ML, 2030 DFD1 HAF HE
25: 2030 DFD6 KIR ML, 2200 DFD3 AKH ML
26: 1000 DFD5 ANF ML, 1000 DFD1 KIR EN, 1000 DFD4 MOI HE, 1130 DWT1 JUG ML, 1130 DFD3 VIS ML, 1330 DWT2 FOU ML
26: 1600 DFD4 ANF ML, 1600 DFD7 FOU ML, 1600 DFD2 KIR EN, 1600 DFD5 MOI HE, 1600 DFD8 TON EN, 1730 DFD5 AKH ML
26: 1730 DFD3 HAF HE, 1730 DFD6 JUG ML, 1730 DFD4 VIS ML, 1900 DFD8 AMJ ML, 1900 DFD1 NAD ML, 2030 DFD4 HAF HE
26: 2030 DFD5 NAD ML, 2200 DFD6 AKH ML
27: 1000 DFD1 JUG EN, 1130 DFD7 ANF ML, 1330 DWT3 HAF HE, 1330 DWT4 JUG EN, 1600 DFD1 ANF ML, 1600 DFD5 ARY ML
27: 1600 DFD8 MID ML, 1730 DFD1 AKH ML, 1730 DFD6 ARY ML, 1900 DFD1 HAF HE, 1900 DFD8 TON ML, 2030 DFD2 AKH ML
28: 1000 DWT2 KIR EN, 1000 DFD2 VIS ML, 1130 DFD1 ARY ML, 1130 DFD4 NAD ML, 1330 DWT3 FOU ML, 1330 DWT2 MOI HE
28: 1600 DFD6 FOU ML, 1600 DFD7 KIR EN, 1600 DFD3 VIS ML, 1730 DFD2 ARY ML, 1730 DFD3 MOI HE, 1730 DFD5 NAD ML
29: 1000 DWT1 FOU ML, 1000 DFD5 VIS ML, 1130 DFD7 ANF ML, 1130 DFD6 MOI HE, 1330 DWT5 JUG EN, 1330 DWT4 NAD ML
29: 1600 DFD4 ARY ML, 1600 DFD2 FOU ML, 1600 DFD1 JUG EN, 1600 DFD7 MOI HE, 1600 DFD6 VIS ML, 1730 DFD7 AKH ML
29: 1730 DFD1 ANF ML, 1730 DFD6 ARY ML, 1730 DFD5 HAF HE, 1900 DFD6 HAF HE, 1900 DFD3 KIR ML, 1900 DFD7 NAD ML
29: 2030 DFD1 AKH ML, 2030 DFD4 KIR ML
30: 1000 DFD2 ANF ML, 1000 DFD5 FOU ML, 1000 DWT3 MOI HE, 1130 DFD4 JUG ML, 1130 DFD1 VIS ML, 1330 DWT2 HAF HE
30: 1330 DWT3 KIR EN, 1600 DFD7 ARY ML, 1600 DFD5 JUG ML, 1600 DFD2 MOI HE, 1600 DFD3 VIS ML, 1730 DFD3 AKH ML
30: 1730 DFD4 ANF ML, 1730 DFD1 ARY ML, 1730 DFD6 FOU ML, 1900 DFD1 HAF HE, 1900 DFD6 KIR EN, 1900 DFD3 NAD ML
30: 2030 DFD4 AKH ML, 2030 DFD5 NAD ML
31: 1000 DWT4 ANF ML, 1000 DFD1 FOU ML, 1000 DFD5 MOI HE, 1130 DFD7 JUG EN, 1130 DWT3 VIS ML, 1330 DWT2 ARY ML
31: 1600 DFD6 ANF ML, 1600 DFD3 FOU ML, 1600 DFD4 HAF HE, 1600 DFD2 KIR ML, 1600 DFD5 VIS ML, 1730 DFD7 AKH ML
31: 1730 DFD3 ARY ML, 1730 DFD1 JUG EN, 1730 DFD6 MOI HE, 1900 DFD5 HAF HE, 1900 DFD3 KIR ML, 1900 DFD6 NAD ML
31: 2030 DFD6 AKH ML, 2030 DFD7 NAD ML
`
const EXPECTED = 528

type Cls = { day: number; start: string; course: 'DFD' | 'DWT'; n: number; mentor: string; lang: string }
const classes: Cls[] = SCHEDULE.trim().split('\n').flatMap(line => {
  const [d, rest] = line.split(': ')
  return rest!.split(', ').map(t => {
    const m = /^(\d{4}) (DFD|DWT)(\d) ([A-Z]{3}) (ML|EN|HE)$/.exec(t) ?? die(`Bad entry "${t}" on ${d}.`)
    return { day: Number(d), start: m[1]!, course: m[2] as Cls['course'], n: Number(m[3]), mentor: m[4]!, lang: m[5]! }
  })
})
if (classes.length !== EXPECTED) die(`Expected ${EXPECTED} classes, read ${classes.length}.`)

const hhmm = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
const rowOf = (c: Cls): Record<string, string> => {
  const start = Number(c.start.slice(0, 2)) * 60 + Number(c.start.slice(2))
  return {
    session_id: `R26D-${c.course}-${c.mentor}-12${String(c.day).padStart(2, '0')}-${c.start}`,
    day: new Date(Date.UTC(2026, 11, c.day)).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }),
    start_time: hhmm(start), end_time: hhmm(start + 90),
    mentor: c.mentor, mentor_email: MENTORS[c.mentor] ?? die(`No mentor ${c.mentor}.`),
    batch: c.course, session_number: String(c.n),
    module: COURSES[c.course].modules[c.n - 1] ?? die(`No module for ${c.course} ${c.n}.`),
    mode: 'Online Only', platform: 'Google Meet',
  }
}

const DB_URL = process.env['DATABASE_URL'] ?? die('DATABASE_URL is not set (run from the backend folder so .env loads).')
mongoose.set('autoIndex', false)
mongoose.set('autoCreate', false)
await mongoose.connect(DB_URL, { autoIndex: false, autoCreate: false })
const { UserModel, ClassImportModel, LiveClassModel } = await import('@/models/schema.ts')
const { ClassImportService } = await import('@/services/classImport.service.ts')

const svc = new ClassImportService()
/* Silent: see the note at the top. An own property wins over the class's method. */
Object.assign(svc, { sendSummaries: async () => {}, notifyStudents: async () => {} })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
async function countdown() {
  for (let i = 5; i > 0; i--) { process.stdout.write(`\r  Starting in ${i}s — Ctrl-C to cancel `); await sleep(1000) }
  process.stdout.write('\r' + ' '.repeat(40) + '\r')
}

let exitCode = 0
try {
  const admin = await UserModel.findOne({ role: 'super_admin', isActive: { $ne: false } }).sort({ createdAt: 1 }).select('_id name').lean<{ _id: unknown; name?: string }>()
  if (!admin) throw new Error('No super admin account found.')
  const actor = { id: String(admin._id), role: 'super_admin' }
  if (UNDO) await undo(actor)
  else await upload(actor)
} catch (err) {
  console.error(`\n✖ ${(err as Error).message ?? String(err)}\n`)
  exitCode = 1
} finally {
  await mongoose.disconnect()
}
process.exit(exitCode)

type Actor = { id: string; role: string }
async function upload(actor: Actor) {
  /* One import per 7 days × course × language: the engine reads weekdays, and an import has one language. */
  const groups: Array<{ settings: Parameters<typeof svc.preview>[0]; rows: Record<string, string>[]; name: string }> = []
  for (const first of [4, 11, 18, 25]) for (const course of ['DFD', 'DWT'] as const) for (const lang of Object.keys(LANGS)) {
    const mine = classes.filter(c => c.day >= first && c.day < first + 7 && c.course === course && c.lang === lang && (ONLY == null || c.day === ONLY))
    if (!mine.length) continue
    groups.push({
      name: `${first}–${first + 6} Dec · ${course} · ${LANGS[lang]!.language}`,
      rows: mine.map(rowOf),
      settings: {
        courseId: COURSES[course].id, startDate: `2026-12-${String(first).padStart(2, '0')}`, weeks: 1, capacity: 30,
        language: LANGS[lang]!.language, titleLabel: LANGS[lang]!.label, defaultPlatform: 'meet',
      },
    })
  }

  const total = { new: 0, exists: 0, conflict: 0, past: 0, blocked: 0 }
  const ready: typeof groups = []
  for (const g of groups) {
    const p = await svc.preview(g.settings, g.rows, actor)
    if (p.settingsErrors.length) throw new Error(p.settingsErrors.join(' '))
    const n = { new: 0, exists: 0, conflict: 0, past: 0 }
    for (const r of p.rows) {
      if (r.status === 'error') { total.blocked++; console.log(`  ✖ ${r.sessionId} ${r.title}: ${r.messages.join(' ')}`); continue }
      for (const o of r.occurrences) {
        n[o.state]++
        if (o.state === 'conflict') console.log(`  ! ${o.label} ${r.startLabel} ${r.title} — ${r.instructor?.name}: ${o.note}`)
      }
    }
    console.log(`${g.name.padEnd(36)} ${String(n.new).padStart(3)} to add${n.exists ? ` · ${n.exists} already there` : ''}${n.conflict ? ` · ${n.conflict} clash` : ''}${n.past ? ` · ${n.past} already past` : ''}`)
    for (const k of ['new', 'exists', 'conflict', 'past'] as const) total[k] += n[k]
    if (n.new) ready.push(g)
  }
  console.log(`\n${total.new} to add · ${total.exists} already there · ${total.conflict} clash (skipped) · ${total.past} already past (skipped) · ${total.blocked} blocked`)

  if (total.blocked) throw new Error('Some classes are blocked (above). Nothing was added.')
  if (!COMMIT) { console.log('\nPreview only — nothing was changed. Add --commit to create them.\n'); return }
  if (!total.new) { console.log('\nNothing to add.\n'); return }

  console.log(`\n▶ Creating ${total.new} classes with Google Meet links, recorded as ${await nameOf(actor.id)}. No messages are sent.`)
  await countdown()
  await LiveClassModel.collection.createIndex({ importRef: 1 }, { unique: true, partialFilterExpression: { importRef: { $type: 'string' } } })
  await LiveClassModel.collection.createIndex({ importJobId: 1 }, { sparse: true })
  await ClassImportModel.createIndexes()

  let created = 0, failed = 0
  for (const g of ready) {
    const { jobId, total: n } = await svc.start(g.settings, g.rows, actor, {}, `${FILE} · ${g.name}`)
    let last = ''
    for (;;) {
      const s = await svc.status(jobId, actor)
      const line = `  ${g.name}: ${s.done}/${n}`
      if (line !== last) { console.log(line); last = line }
      if (!s.running) {
        created += s.created; failed += s.failed
        for (const f of s.failures) console.log(`   ✖ ${f.dateKey} ${f.title} — ${f.error}`)
        break
      }
      await sleep(1500)
    }
  }
  console.log(`\n${failed ? '⚠' : '✔'} ${created} created, ${failed} failed.${failed ? ' Run the same command again to retry the failed ones.' : ''}\n`)
  if (failed) exitCode = 2
}

async function undo(actor: Actor) {
  const jobs = await ClassImportModel.find({ fileName: { $regex: `^${FILE} ·` }, status: { $ne: 'undone' } }).select('_id fileName').lean<Array<{ _id: unknown; fileName?: string }>>()
  const n = await LiveClassModel.countDocuments({ importJobId: { $in: jobs.map(j => j._id) } })
  console.log(`\n▶ Undo: ${n} classes from ${jobs.length} imports. A booked class, or one that has started, is kept.`)
  console.log('  Calendar invitations already made stay on the calendars.')
  if (!n) return
  await countdown()
  let deleted = 0, kept = 0
  for (const j of jobs) { const r = await svc.undo(String(j._id), actor); deleted += r.deleted; kept += r.kept }
  console.log(`\n✔ ${deleted} removed, ${kept} kept.\n`)
}

async function nameOf(id: string): Promise<string> {
  return (await UserModel.findById(id).select('name').lean<{ name?: string }>())?.name ?? id
}

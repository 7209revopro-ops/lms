'use client'
import { useMemo, useState } from 'react'
import { Moon, Plus, Sun } from 'lucide-react'
import {
  DataGrid, KButton, KConfirm, KDialog, KEmpty, KField, KInput, KNotice, KPageHeader, KSearch, KSegment, KSelect, KStatus, KSwitch, KTabs,
  KitRoot, setKitTheme, useKitTheme, type GridColumn, type KTone,
} from '@/components/kit'

interface Student { id: string; name: string; email: string; academy: string; mentor: string; status: string; modules: number; paid: number; joined: string; note: string }
const FIRST = ['Aisha', 'Rahul', 'Meera', 'Omar', 'Sara', 'Vikram', 'Lina', 'Yusuf', 'Anita', 'Karan'], LAST = ['Karim', 'Menon', 'Nair', 'Haddad', 'Thomas', 'Rao', 'Saleh', 'Iyer']
const MENTORS = ['Nadia Rahman', 'Omar Farouk', 'Priya Menon', ''], STATUS = ['Active', 'Paused', 'Finished']
const TONE: Record<string, KTone> = { Active: 'green', Paused: 'amber', Finished: 'grey' }
/* Fixed arithmetic, not random: the server and the browser must draw the same rows. */
const DATA: Student[] = Array.from({ length: 2000 }, (_, i) => {
  const f = FIRST[(i * 7) % 10]!, l = LAST[(i * 3 + Math.floor(i / 10)) % 8]!
  return {
    id: `s${i}`, name: `${f} ${l}`, email: `${f}.${l}${i}@example.com`.toLowerCase(), academy: i % 3 ? 'Dubai' : 'Bangalore', mentor: MENTORS[i % 4]!, status: STATUS[i % 7 === 0 ? 1 : i % 11 === 0 ? 2 : 0]!,
    modules: i % 9, paid: (i % 13) * 250, joined: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`, note: i % 5 ? '' : 'Prefers evenings',
  }
})
const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

export function DesignPreview() {
  const theme = useKitTheme()
  const [rows, setRows] = useState(DATA), [q, setQ] = useState(''), [state, setState] = useState<'rows' | 'loading' | 'error' | 'empty'>('rows')
  const [open, setOpen] = useState<Student | null>(null), [ask, setAsk] = useState(false), [on, setOn] = useState(true), [tab, setTab] = useState<'a' | 'b' | 'c'>('a')

  const columns = useMemo<GridColumn<Student>[]>(() => {
    const put = (key: keyof Student) => async (row: Student, v: string) => {
      await new Promise(r => setTimeout(r, 500))
      if (v === 'refuse') throw new Error('The server refused this value.')
      setRows(l => l.map(s => (s.id === row.id ? { ...s, [key]: key === 'paid' ? Number(v) : v } : s)))
    }
    return [
      { id: 'name', header: 'Student', main: true, width: 190, value: s => s.name, edit: { kind: 'text', check: v => (v ? null : 'A student needs a name.'), save: put('name') } },
      { id: 'email', header: 'Email', width: 260, value: s => s.email },
      { id: 'academy', header: 'Academy', width: 130, value: s => s.academy },
      { id: 'mentor', header: 'Mentor', width: 160, value: s => s.mentor, edit: { kind: 'select', options: MENTORS.map(m => ({ value: m, label: m || 'No mentor' })), save: put('mentor') } },
      { id: 'status', header: 'Status', width: 130, value: s => s.status, cell: s => <KStatus tone={TONE[s.status]!}>{s.status}</KStatus>, edit: { kind: 'select', options: STATUS.map(m => ({ value: m, label: m })), save: put('status') } },
      { id: 'modules', header: 'Modules', type: 'number', width: 120, value: s => s.modules },
      { id: 'paid', header: 'Paid (AED)', type: 'number', width: 140, value: s => s.paid, text: s => s.paid.toLocaleString('en-US'), edit: { kind: 'number', check: v => (v === '' || Number(v) < 0 ? 'Enter 0 or more.' : null), save: put('paid') } },
      { id: 'joined', header: 'Joined', type: 'date', width: 140, value: s => s.joined, text: s => DAY.format(new Date(`${s.joined}T00:00:00Z`)), edit: { kind: 'date', check: v => (v ? null : 'Pick a date.'), save: put('joined') } },
      { id: 'note', header: 'Note', width: 200, value: s => s.note, edit: { kind: 'text', save: put('note') } },
    ]
  }, [])

  return (
    <KitRoot className="min-h-dvh">
      <main className="mx-auto grid max-w-[1400px] grid-cols-[minmax(0,1fr)] gap-6 p-4 sm:p-6">
        <KPageHeader title="Design parts" note="Made-up data. This page exists in development only.">
          <KButton icon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />} onClick={() => setKitTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light' : 'Dark'}</KButton>
          <KButton tone="main" icon={<Plus size={16} />} onClick={() => setOpen(rows[0]!)}>Open a panel</KButton>
        </KPageHeader>
        <div className="flex flex-wrap items-center gap-2.5">
          <KSearch label="Search students" value={q} onChange={setQ} className="w-full sm:w-72" />
          <KSegment label="Table state" value={state} onChange={setState} options={[['rows', 'Rows'], ['loading', 'Loading'], ['error', 'Error'], ['empty', 'Empty']]} />
        </div>
        <DataGrid id="design" label="Students" rows={state === 'empty' ? [] : rows} columns={columns} rowId={s => s.id} search={q} onOpen={setOpen} exportName="students"
          loading={state === 'loading'} error={state === 'error' ? 'The server did not answer.' : undefined} onRetry={() => setState('rows')} empty={<KEmpty title="No students yet" body="Students appear here once they are added." />}
          bulk={(picked, clear) => <KButton small onClick={clear}>Message {picked.length}</KButton>} />
        <section className="grid gap-4 rounded-[14px] border border-k-line bg-k-card p-5">
          <h2 className="text-lg font-bold">Buttons, fields and words</h2>
          <div className="flex flex-wrap gap-2.5"><KButton>Plain</KButton><KButton tone="main">Main</KButton><KButton tone="quiet">Quiet</KButton><KButton tone="danger" onClick={() => setAsk(true)}>Cancel class</KButton><KButton busy>Saving</KButton><KButton disabled>Off</KButton></div>
          <div className="flex flex-wrap gap-2">{(['grey', 'blue', 'green', 'amber', 'red'] as const).map(t => <KStatus key={t} tone={t}>{t}</KStatus>)}</div>
          <div className="grid gap-4 sm:grid-cols-3">
            <KField label="Name" hint="As on the certificate"><KInput defaultValue="Aisha Karim" /></KField>
            <KField label="Email" error="Enter an email address."><KInput defaultValue="aisha@" /></KField>
            <KField label="Academy"><KSelect><option>Dubai</option><option>Bangalore</option></KSelect></KField>
          </div>
          <div className="flex items-center gap-3"><KSwitch checked={on} onChange={setOn} label="Module 1 open" />Module 1 open</div>
          <KTabs label="Student" value={tab} onChange={setTab} tabs={[['a', 'Overview'], ['b', 'Courses and modules'], ['c', 'Classes']]} />
          <KNotice tone="amber" action={<KButton small>Mark now</KButton>}>3 classes need marking.</KNotice>
        </section>
      </main>
      <KDialog side open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} footer={<KButton onClick={() => setOpen(null)}>Done</KButton>}><p className="text-k-mute">{open?.email}</p></KDialog>
      <KConfirm open={ask} onClose={() => setAsk(false)} title="Cancel this class?" body="Everyone booked is told." yes="Cancel class" onYes={() => new Promise(r => setTimeout(r, 600))} />
    </KitRoot>
  )
}

'use client'
import { useEffect, useState } from 'react'
import { KConfirm } from './overlays'

interface Question { text: string; yes: string; no?: string; answer: (yes: boolean) => void }
let show: ((q: Question) => void) | null = null

/** In place of the browser's confirm(): `if (!await ask('Delete it? This cannot be undone.', 'Delete')) return`.
    The first question is the heading, the rest goes under it. */
export function ask(text: string, yes: string, no?: string): Promise<boolean> {
  return new Promise(answer => { if (show) show({ text, yes, no, answer }); else answer(window.confirm(text)) })
}

/** Once, in Providers. */
export function AskHost() {
  const [q, setQ] = useState<Question | null>(null), [open, setOpen] = useState(false)
  useEffect(() => { show = next => { setQ(next); setOpen(true) }; return () => { show = null } }, [])
  const i = q ? q.text.indexOf('?') + 1 : 0
  /* The words stay while it leaves the screen. `answer` counts once: the no that follows a yes changes nothing. */
  return <KConfirm open={open} title={q ? q.text.slice(0, i || undefined) : ''} yes={q?.yes ?? ''} no={q?.no ?? 'Go back'} body={<p className="whitespace-pre-line">{i ? q?.text.slice(i).trim() : ''}</p>}
    onYes={() => q?.answer(true)} onClose={() => { q?.answer(false); setOpen(false) }} />
}

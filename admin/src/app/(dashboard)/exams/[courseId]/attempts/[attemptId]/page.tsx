'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, Camera, CheckCircle2, Copy, Eye, LogOut, MousePointerClick, RotateCcw, Save, User, XCircle } from 'lucide-react'
import { useCourseExam, useAttemptDetail, useGradeAttempt, useResetAttempt, type GradeInput } from '@/lib/api/exams'
import { useToast } from '@/store/ui.store'
import { csLabel } from '@/components/ui/CsTag'
import { Loading, Panel, StatTile } from '@/components/ui/pageParts'
import { KButton, KEmpty, KInput, KNotice, KPageHeader, KStatus, ask } from '@/components/kit'

function fmt(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
}

const EVENT_META: Record<string, { label: string; color: string; Icon: React.ElementType }> = {
  tab_switch:         { label: 'Left the exam tab',   color: 'text-k-amber', Icon: LogOut },
  blur:               { label: 'Window lost focus',   color: 'text-k-amber', Icon: Eye },
  visibility_hidden:  { label: 'Tab hidden',          color: 'text-k-amber', Icon: Eye },
  paste:              { label: 'Paste blocked',       color: 'text-k-red', Icon: Copy },
  copy:               { label: 'Copy blocked',        color: 'text-k-mute', Icon: Copy },
  cut:                { label: 'Cut blocked',         color: 'text-k-mute', Icon: Copy },
  right_click:        { label: 'Right-click blocked', color: 'text-k-mute', Icon: MousePointerClick },
  screenshot:         { label: 'Screenshot attempt',  color: 'text-k-red', Icon: Camera },
  printscreen:        { label: 'Screenshot attempt',  color: 'text-k-red', Icon: Camera },
}

export default function AttemptDetailPage() {
  const params = useParams()
  const router = useRouter()
  const toast = useToast()
  const courseId = String(params?.courseId ?? '')
  const attemptId = String(params?.attemptId ?? '')

  const { data: exam } = useCourseExam(courseId)
  const { data, isLoading, isError } = useAttemptDetail(exam?.id, attemptId)
  const grade = useGradeAttempt(exam?.id ?? '', attemptId)
  const reset = useResetAttempt(exam?.id ?? '', attemptId)

  /* Editable marks/feedback, hydrated from the loaded attempt */
  const [marks, setMarks] = useState<Record<string, string>>({})
  const [feedback, setFeedback] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!data) return
    const m: Record<string, string> = {}
    const f: Record<string, string> = {}
    for (const q of data.questions) {
      m[q.id] = q.marksAwarded != null ? String(q.marksAwarded) : ''
      f[q.id] = q.feedback ?? ''
    }
    setMarks(m); setFeedback(f)
  }, [data])

  const backHref = `/exams/${courseId}`

  async function onSaveGrades() {
    if (!data) return
    const grades: GradeInput[] = data.questions
      .filter(q => (marks[q.id] ?? '').trim() !== '')
      .map(q => ({
        questionId: q.id,
        marksAwarded: Math.max(0, Math.min(Number(marks[q.id]), q.maxMarks)),
        feedback: (feedback[q.id] ?? '').trim() || undefined,
      }))
    if (!grades.length) { toast.error('Nothing to save', 'Enter marks for at least one question.'); return }
    try {
      const res = await grade.mutateAsync(grades)
      toast.success('Grades saved', `${res.totalMarks} of ${res.maxMarks}, ${res.passed ? 'pass' : 'fail'}`)
    } catch (e: any) {
      toast.error('Could not save', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  async function onReset() {
    if (!await ask('Reset this attempt? The student’s answers and proctoring log will be deleted and they can retake the exam. This cannot be undone.', 'Reset attempt')) return
    try {
      await reset.mutateAsync()
      toast.success('Attempt reset', 'The student can take the exam again.')
      router.push(backHref)
    } catch (e: any) {
      toast.error('Could not reset', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  const back = <Link href={backHref} className="inline-flex min-h-9 w-fit items-center gap-1.5 font-semibold text-k-link hover:underline max-md:min-h-11"><ArrowLeft size={16} aria-hidden />Back to exam</Link>
  if (isLoading) return <Loading />
  if (isError || !data) return <div className="grid gap-5">{back}<div className="rounded-[14px] border border-k-line bg-k-card"><KEmpty title="Attempt not found" body="It may have been reset." /></div></div>

  const a = data.attempt
  const pct = a.maxMarks && a.maxMarks > 0 && a.totalMarks != null ? Math.round((a.totalMarks / a.maxMarks) * 100) : null
  const status = a.status === 'suspended' ? 'Suspended' : a.status === 'submitted' ? (a.graded ? 'Graded' : 'Submitted') : 'In progress'

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {back}
      <KPageHeader title={a.student.name} note={[a.student.email, csLabel(a.student.tetraCs) && `CS: ${csLabel(a.student.tetraCs)}`].filter(Boolean).join(', ')}>
        <KButton tone="danger" icon={<RotateCcw size={16} />} busy={reset.isPending} onClick={() => void onReset()}>Reset</KButton>
        <KButton tone="main" icon={<Save size={16} />} busy={grade.isPending} disabled={a.status === 'in_progress'} onClick={() => void onSaveGrades()}>Save grades</KButton>
      </KPageHeader>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile label="Status" value={status} />
        <StatTile label="Score" value={a.maxMarks != null ? `${a.totalMarks ?? 0} / ${a.maxMarks}` : '—'} note={[pct != null && `${pct}%`, a.passed != null && (a.passed ? 'Pass' : 'Fail')].filter(Boolean).join(', ') || undefined} />
        <StatTile label="Violations" value={a.violations} alarm={a.status === 'suspended'} />
        <StatTile label="Started" value={<span className="text-sm">{fmt(a.startedAt)}</span>} />
        <StatTile label="Submitted" value={<span className="text-sm">{fmt(a.submittedAt)}</span>} />
      </div>

      {a.status === 'suspended' && a.suspendedReason && <KNotice tone="red">{a.suspendedReason}</KNotice>}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title="Answers and grading" note={`Pass mark ${data.exam.passPercent}%`}>
          <ol className="grid divide-y divide-k-line">
            {data.questions.map((q, i) => {
              const correct = q.autoGradable && q.correctAnswer != null && q.answer === q.correctAnswer
              return (
                <li key={q.id} className="grid gap-2 py-4 first:pt-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 break-words font-semibold">{i + 1}. {q.text}</p>
                    <KStatus tone="grey">{q.autoGradable ? 'Marked by itself' : 'Marked by you'}</KStatus>
                  </div>
                  <p className="whitespace-pre-wrap break-words"><span className="text-k-mute">Answer: </span>{q.answer || <span className="text-k-mute">left blank</span>}</p>
                  {q.autoGradable && (
                    <p className="flex flex-wrap items-center gap-x-2 text-[13px]">
                      <span className={`inline-flex items-center gap-1.5 font-semibold ${correct ? 'text-k-green' : 'text-k-red'}`}>{correct ? <CheckCircle2 size={14} aria-hidden /> : <XCircle size={14} aria-hidden />}{correct ? 'Correct' : 'Incorrect'}</span>
                      <span className="text-k-mute">The right answer: {q.correctAnswer ?? '—'}</span>
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-[13px] text-k-mute">Marks
                      <KInput type="number" min={0} max={q.maxMarks} value={marks[q.id] ?? ''} onChange={e => setMarks(m => ({ ...m, [q.id]: e.target.value }))} className="w-[76px]" />of {q.maxMarks}
                    </label>
                    <KInput aria-label={`Feedback on question ${i + 1}`} value={feedback[q.id] ?? ''} onChange={e => setFeedback(f => ({ ...f, [q.id]: e.target.value }))} placeholder="Feedback (optional)" className="min-w-[180px] flex-1" />
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="flex justify-end"><KButton icon={<Save size={16} />} busy={grade.isPending} disabled={a.status === 'in_progress'} onClick={() => void onSaveGrades()}>Save grades</KButton></div>
        </Panel>

        <Panel title="Activity log" note={data.logs.length ? `${data.logs.length} ${data.logs.length === 1 ? 'event' : 'events'}` : undefined}>
          {data.logs.length === 0 ? <p className="text-k-mute">Nothing was recorded.</p> : (
            <ol className="grid gap-3">
              {data.logs.map((l, i) => {
                const m = EVENT_META[l.event] ?? { label: l.event, color: 'text-k-mute', Icon: User }
                return (
                  <li key={i} className="flex gap-3">
                    <m.Icon size={16} aria-hidden className={`mt-0.5 flex-none ${m.color}`} />
                    <div className="min-w-0"><p>{m.label}</p><p className="break-words text-xs text-k-mute">{fmt(l.timestamp)}{l.detail ? `, ${l.detail}` : ''}</p></div>
                  </li>
                )
              })}
            </ol>
          )}
        </Panel>
      </div>
    </div>
  )
}

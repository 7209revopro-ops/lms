'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, ChevronUp, Plus, Save, Trash2 } from 'lucide-react'
import {
  useCourseExam, useSaveExam, useDeleteExam, useExamAttempts,
  type ExamAttemptRow, type ExamQuestion, type ExamQuestionType, type ExamUpsertPayload, type ExamAntiCheat,
} from '@/lib/api/exams'
import { useCourse } from '@/lib/api/courses'
import { useToast } from '@/store/ui.store'
import { datetimeLocalToISO, isoToDatetimeLocal } from '@/lib/timezone'
import { CsTag, csLabel } from '@/components/ui/CsTag'
import { AREA, Loading, Panel } from '@/components/ui/pageParts'
import { DataGrid, KButton, KEmpty, KField, KIconButton, KInput, KNotice, KPageHeader, KSelect, KStatus, ask, type GridColumn, type KTone } from '@/components/kit'

/* ── Local editor state ─────────────────────────────
   A question with a stable client key so React keeps inputs focused while the
   list is reordered / filtered. `id` (when present) is the server _id we send
   back so saved student answers keep pointing at the right question. */
type EditQuestion = ExamQuestion & { _key: string }

let keySeq = 0
const newKey = () => `q_${Date.now()}_${keySeq++}`

const TYPE_LABEL: Record<ExamQuestionType, string> = {
  mcq:        'Multiple choice',
  true_false: 'True / False',
  short:      'Short answer',
  essay:      'Essay',
}

function blankQuestion(order: number): EditQuestion {
  return { _key: newKey(), text: '', type: 'mcq', choices: ['', ''], correctAnswer: '', order, maxMarks: 1 }
}

const DEFAULT_ANTICHEAT: ExamAntiCheat = {
  blockCopyPaste: true, blockRightClick: true, screenshotSuspend: true, tabSwitchSuspend: true,
}

const ATTEMPT: Record<string, { label: string; tone: KTone }> = {
  in_progress: { label: 'In progress', tone: 'amber' }, submitted: { label: 'Submitted', tone: 'blue' }, graded: { label: 'Graded', tone: 'green' }, suspended: { label: 'Suspended', tone: 'red' },
}
const attemptStatus = (a: ExamAttemptRow) => ATTEMPT[a.status === 'submitted' && a.graded ? 'graded' : a.status] ?? { label: a.status, tone: 'grey' as const }
const NO_ATTEMPTS: ExamAttemptRow[] = []

export default function ExamBuilderPage() {
  const params = useParams()
  const courseId = String(params?.courseId ?? '')
  const toast = useToast()

  const { data: course } = useCourse(courseId)
  const { data: exam, isLoading, isError, refetch } = useCourseExam(courseId)
  const save = useSaveExam(courseId)
  const del = useDeleteExam(courseId)
  const attempts = useExamAttempts(exam?.id)
  const columns = useMemo<GridColumn<ExamAttemptRow>[]>(() => [
    { id: 'student', header: 'Student', main: true, width: 210, value: a => a.student.name, cell: a => <Link href={`/exams/${courseId}/attempts/${a.attemptId}`} className="hover:text-k-link hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center max-sm:text-k-link">{a.student.name}</Link> },
    { id: 'email', header: 'Email', width: 230, value: a => a.student.email },
    { id: 'cs', header: 'CS and team', width: 190, value: a => csLabel(a.student.tetraCs), cell: a => <CsTag cs={a.student.tetraCs} variant="cell" /> },
    { id: 'status', header: 'Status', width: 130, value: a => attemptStatus(a).label, cell: a => <KStatus tone={attemptStatus(a).tone}>{attemptStatus(a).label}</KStatus> },
    { id: 'score', header: 'Score', type: 'number', width: 110, value: a => (a.maxMarks != null ? a.totalMarks ?? 0 : null), text: a => (a.maxMarks != null ? `${a.totalMarks ?? 0} / ${a.maxMarks}` : '') },
    { id: 'result', header: 'Result', width: 110, value: a => (a.passed == null ? '' : a.passed ? 'Pass' : 'Fail'), cell: a => (a.passed == null ? <span className="text-k-mute">—</span> : <KStatus tone={a.passed ? 'green' : 'red'}>{a.passed ? 'Pass' : 'Fail'}</KStatus>) },
    { id: 'violations', header: 'Violations', type: 'number', width: 120, value: a => a.violations },
  ], [courseId])

  /* Form state */
  const [title, setTitle] = useState('')
  const [instructions, setInstructions] = useState('')
  const [durationMinutes, setDuration] = useState(70)
  const [passPercent, setPassPercent] = useState(50)
  const [maxViolations, setMaxViolations] = useState(4)
  const [availableFrom, setFrom] = useState('')   // datetime-local wall clock
  const [availableTo, setTo] = useState('')
  const [antiCheat, setAntiCheat] = useState<ExamAntiCheat>(DEFAULT_ANTICHEAT)
  const [isPublished, setPublished] = useState(false)
  const [questions, setQuestions] = useState<EditQuestion[]>([blankQuestion(0)])

  /* Hydrate from the server once the exam loads */
  useEffect(() => {
    if (!exam) return
    setTitle(exam.title)
    setInstructions(exam.instructions ?? '')
    setDuration(exam.durationMinutes)
    setPassPercent(exam.passPercent)
    setMaxViolations(exam.maxViolations)
    setFrom(exam.availableFrom ? isoToDatetimeLocal(exam.availableFrom) : '')
    setTo(exam.availableTo ? isoToDatetimeLocal(exam.availableTo) : '')
    setAntiCheat({ ...DEFAULT_ANTICHEAT, ...exam.antiCheat })
    setPublished(exam.isPublished)
    setQuestions(
      [...exam.questions]
        .sort((a, b) => a.order - b.order)
        .map(q => ({ ...q, _key: newKey(), choices: q.choices ?? [] })),
    )
  }, [exam])

  const totalMarks = useMemo(
    () => questions.reduce((s, q) => s + (Number(q.maxMarks) || 0), 0),
    [questions],
  )

  /* ── Question mutations ── */
  function patchQ(key: string, patch: Partial<EditQuestion>) {
    setQuestions(qs => qs.map(q => (q._key === key ? { ...q, ...patch } : q)))
  }
  function changeType(key: string, type: ExamQuestionType) {
    setQuestions(qs => qs.map(q => {
      if (q._key !== key) return q
      const next: EditQuestion = { ...q, type }
      if (type === 'mcq') { next.choices = q.choices.length >= 2 ? q.choices : ['', '']; }
      else if (type === 'true_false') { next.choices = ['True', 'False']; next.correctAnswer = q.correctAnswer === 'False' ? 'False' : 'True' }
      else { next.choices = []; next.correctAnswer = undefined }
      return next
    }))
  }
  function addQuestion() {
    setQuestions(qs => [...qs, blankQuestion(qs.length)])
  }
  function removeQuestion(key: string) {
    setQuestions(qs => qs.filter(q => q._key !== key).map((q, i) => ({ ...q, order: i })))
  }
  function move(key: string, dir: -1 | 1) {
    setQuestions(qs => {
      const idx = qs.findIndex(q => q._key === key)
      const j = idx + dir
      if (idx < 0 || j < 0 || j >= qs.length) return qs
      const copy = [...qs]
      ;[copy[idx], copy[j]] = [copy[j], copy[idx]]
      return copy.map((q, i) => ({ ...q, order: i }))
    })
  }
  function setChoice(key: string, ci: number, val: string) {
    setQuestions(qs => qs.map(q => {
      if (q._key !== key) return q
      const choices = [...q.choices]
      const prev = choices[ci]
      choices[ci] = val
      // keep correctAnswer pointing at the same option if it was this text
      const correctAnswer = q.correctAnswer === prev ? val : q.correctAnswer
      return { ...q, choices, correctAnswer }
    }))
  }
  function addChoice(key: string) {
    setQuestions(qs => qs.map(q => (q._key === key ? { ...q, choices: [...q.choices, ''] } : q)))
  }
  function removeChoice(key: string, ci: number) {
    setQuestions(qs => qs.map(q => {
      if (q._key !== key) return q
      const removed = q.choices[ci]
      const choices = q.choices.filter((_, i) => i !== ci)
      return { ...q, choices, correctAnswer: q.correctAnswer === removed ? '' : q.correctAnswer }
    }))
  }

  /* ── Client-side validation mirroring the backend ── */
  function validate(): string | null {
    if (!title.trim()) return 'Give the exam a title.'
    if (!questions.length) return 'Add at least one question.'
    for (const [i, q] of questions.entries()) {
      const where = `Question ${i + 1}`
      if (!q.text.trim()) return `${where}: write the question text.`
      if ((Number(q.maxMarks) || 0) < 0) return `${where}: marks cannot be negative.`
      if (q.type === 'mcq') {
        const choices = q.choices.map(c => c.trim()).filter(Boolean)
        if (choices.length < 2) return `${where}: add at least two choices.`
        if (!q.correctAnswer || !choices.includes(q.correctAnswer.trim())) return `${where}: mark which choice is correct.`
      }
      if (q.type === 'true_false' && q.correctAnswer !== 'True' && q.correctAnswer !== 'False') {
        return `${where}: choose True or False as the answer.`
      }
    }
    if (availableFrom && availableTo && new Date(datetimeLocalToISO(availableFrom)) >= new Date(datetimeLocalToISO(availableTo))) {
      return 'The exam must open before it closes.'
    }
    return null
  }

  async function onSave() {
    const err = validate()
    if (err) { toast.error('Check the exam', err); return }

    const payload: ExamUpsertPayload = {
      title: title.trim(),
      instructions: instructions.trim() || undefined,
      durationMinutes: Number(durationMinutes),
      passPercent: Number(passPercent),
      maxViolations: Number(maxViolations),
      availableFrom: availableFrom ? datetimeLocalToISO(availableFrom) : null,
      availableTo: availableTo ? datetimeLocalToISO(availableTo) : null,
      antiCheat,
      isPublished,
      questions: questions.map((q, i) => ({
        ...(q.id ? { id: q.id } : {}),
        text: q.text.trim(),
        type: q.type,
        choices: q.type === 'mcq' ? q.choices.map(c => c.trim()).filter(Boolean)
               : q.type === 'true_false' ? ['True', 'False'] : [],
        ...(q.type === 'mcq' || q.type === 'true_false' ? { correctAnswer: q.correctAnswer } : {}),
        order: i,
        maxMarks: Number(q.maxMarks) || 0,
        ...(q.explanation?.trim() ? { explanation: q.explanation.trim() } : {}),
      })),
    }

    try {
      await save.mutateAsync(payload)
      toast.success('Exam saved', isPublished ? 'It is published and visible to enrolled students.' : 'Saved as a draft (not yet published).')
    } catch (e: any) {
      toast.error('Could not save', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  async function onDelete() {
    if (!exam) return
    if (!await ask('Delete this exam? All student attempts and proctoring logs for it will also be removed. This cannot be undone.', 'Delete exam')) return
    try {
      await del.mutateAsync()
      toast.success('Exam deleted')
    } catch (e: any) {
      toast.error('Could not delete', e?.response?.data?.error?.message ?? 'Please try again.')
    }
  }

  const back = <Link href="/exams" className="inline-flex min-h-9 w-fit items-center gap-1.5 font-semibold text-k-link hover:underline max-md:min-h-11"><ArrowLeft size={16} aria-hidden />All exams</Link>
  if (isLoading) return <Loading />
  /* Never the empty form here: saving it would replace the exam that could not be read. */
  if (isError) return <div className="grid gap-5">{back}<KNotice tone="red" action={<KButton small onClick={() => void refetch()}>Try again</KButton>}>The exam could not be loaded.</KNotice></div>
  const add = <KButton icon={<Plus size={16} />} onClick={addQuestion}>Add question</KButton>

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {back}
      <KPageHeader title={course?.title ? `Exam for ${course.title}` : 'Exam'} note={exam ? `${exam.isPublished ? 'Published' : 'Draft'}. You are changing the exam this course already has.` : 'This course has no exam yet. Build one below.'}>
        {exam && <KButton tone="danger" icon={<Trash2 size={16} />} busy={del.isPending} onClick={() => void onDelete()}>Delete</KButton>}
        <KButton tone="main" icon={<Save size={16} />} busy={save.isPending} onClick={() => void onSave()}>{exam ? 'Save changes' : 'Create exam'}</KButton>
      </KPageHeader>

      <Panel title="Settings">
        <KField label="Title"><KInput value={title} onChange={e => setTitle(e.target.value)} placeholder="Final assessment" /></KField>
        <KField label="Instructions" hint="Shown before the exam starts"><textarea className={AREA} rows={3} value={instructions} onChange={e => setInstructions(e.target.value)} placeholder="Rules, what to expect" /></KField>
        <div className="grid gap-4 sm:grid-cols-2">
          <KField label="Duration in minutes"><KInput type="number" min={1} value={durationMinutes} onChange={e => setDuration(Number(e.target.value))} /></KField>
          <KField label="Pass mark in percent"><KInput type="number" min={0} max={100} value={passPercent} onChange={e => setPassPercent(Number(e.target.value))} /></KField>
          <KField label="Opens" hint="Optional"><KInput type="datetime-local" value={availableFrom} onChange={e => setFrom(e.target.value)} /></KField>
          <KField label="Closes" hint="Optional"><KInput type="datetime-local" value={availableTo} onChange={e => setTo(e.target.value)} /></KField>
        </div>
        <Check label="Published, so enrolled students can take it" checked={isPublished} onChange={setPublished} />
      </Panel>

      <Panel title="Proctoring">
        <div className="grid gap-x-6 sm:grid-cols-2">
          <Check label="Block copy and paste" checked={antiCheat.blockCopyPaste} onChange={v => setAntiCheat(a => ({ ...a, blockCopyPaste: v }))} />
          <Check label="Block right-click" checked={antiCheat.blockRightClick} onChange={v => setAntiCheat(a => ({ ...a, blockRightClick: v }))} />
          <Check label="Suspend on a screenshot attempt" checked={antiCheat.screenshotSuspend} onChange={v => setAntiCheat(a => ({ ...a, screenshotSuspend: v }))} />
          <Check label="Suspend after too many tab switches" checked={antiCheat.tabSwitchSuspend} onChange={v => setAntiCheat(a => ({ ...a, tabSwitchSuspend: v }))} />
        </div>
        {antiCheat.tabSwitchSuspend && <div className="max-w-xs"><KField label="Tab switches before it suspends"><KInput type="number" min={1} value={maxViolations} onChange={e => setMaxViolations(Number(e.target.value))} /></KField></div>}
      </Panel>

      <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex flex-wrap items-center gap-2.5"><h2 className="min-w-0 flex-1 text-lg font-bold">Questions <span className="text-sm font-normal text-k-mute">{questions.length} for {totalMarks} marks</span></h2>{add}</div>
        {questions.map((q, i) => (
          <div key={q._key} role="group" aria-label={`Question ${i + 1}`} className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-[14px] border border-k-line bg-k-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto font-bold">Question {i + 1}</span>
              <KSelect aria-label={`Type of question ${i + 1}`} value={q.type} onChange={e => changeType(q._key, e.target.value as ExamQuestionType)} className="w-auto">
                {(Object.keys(TYPE_LABEL) as ExamQuestionType[]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </KSelect>
              <label className="flex items-center gap-2 text-[13px] text-k-mute">Marks<KInput type="number" min={0} value={q.maxMarks} onChange={e => patchQ(q._key, { maxMarks: Number(e.target.value) })} className="w-[72px]" /></label>
              <span className="flex">
                <KIconButton label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => move(q._key, -1)} className="max-md:h-11 max-md:w-11"><ChevronUp size={17} /></KIconButton>
                <KIconButton label={`Move question ${i + 1} down`} disabled={i === questions.length - 1} onClick={() => move(q._key, 1)} className="max-md:h-11 max-md:w-11"><ChevronDown size={17} /></KIconButton>
                <KIconButton label={`Remove question ${i + 1}`} onClick={() => removeQuestion(q._key)} className="text-k-red max-md:h-11 max-md:w-11"><Trash2 size={16} /></KIconButton>
              </span>
            </div>

            <textarea aria-label={`Text of question ${i + 1}`} className={AREA} rows={2} value={q.text} onChange={e => patchQ(q._key, { text: e.target.value })} placeholder="Question text" />

            {q.type === 'mcq' && (
              <div className="grid gap-2">
                <p className="text-[13px] text-k-mute">Mark the correct choice with the button beside it.</p>
                {q.choices.map((choice, ci) => (
                  <div key={ci} className="flex items-center gap-1">
                    <label className="grid h-10 w-9 flex-none cursor-pointer place-items-center max-md:h-11 max-md:w-11"><input type="radio" name={`correct_${q._key}`} checked={!!choice && q.correctAnswer === choice} onChange={() => patchQ(q._key, { correctAnswer: choice })} className="h-4 w-4 accent-k-green" aria-label={`Choice ${ci + 1} is correct`} /></label>
                    <KInput aria-label={`Choice ${ci + 1}`} value={choice} onChange={e => setChoice(q._key, ci, e.target.value)} placeholder={`Choice ${ci + 1}`} />
                    <KIconButton label={`Remove choice ${ci + 1}`} disabled={q.choices.length <= 2} onClick={() => removeChoice(q._key, ci)} className="max-md:h-11 max-md:w-11"><Trash2 size={15} /></KIconButton>
                  </div>
                ))}
                <KButton small tone="quiet" icon={<Plus size={15} />} onClick={() => addChoice(q._key)} className="w-fit max-md:min-h-11">Add choice</KButton>
              </div>
            )}

            {q.type === 'true_false' && (
              <div className="flex gap-6">
                {(['True', 'False'] as const).map(v => <label key={v} className="flex min-h-10 cursor-pointer items-center gap-2 max-md:min-h-11"><input type="radio" name={`tf_${q._key}`} checked={q.correctAnswer === v} onChange={() => patchQ(q._key, { correctAnswer: v })} className="h-4 w-4 accent-k-green" />{v}</label>)}
              </div>
            )}

            {(q.type === 'short' || q.type === 'essay') && <p className="text-[13px] text-k-mute">A person grades this one after it is submitted.</p>}

            <KInput aria-label={`Explanation of question ${i + 1}`} value={q.explanation ?? ''} onChange={e => patchQ(q._key, { explanation: e.target.value })} placeholder="Explanation shown after grading (optional)" />
          </div>
        ))}
        {questions.length > 1 && <div>{add}</div>}
      </section>

      {exam && (
        <section className="min-w-0">
          <h2 className="text-lg font-bold">Attempts</h2>
          <DataGrid id="exam-attempts" label="Attempts" rows={attempts.data ?? NO_ATTEMPTS} columns={columns} rowId={a => a.attemptId}
            loading={attempts.isLoading} error={attempts.isError ? 'The attempts could not be loaded.' : undefined} onRetry={() => void attempts.refetch()}
            exportName="exam-attempts" empty={<KEmpty title="No attempts yet" body="No student has started this exam." />} />
        </section>
      )}
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex min-h-10 w-fit cursor-pointer items-center gap-2.5 max-md:min-h-11"><input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="h-4 w-4 flex-none" />{label}</label>
}

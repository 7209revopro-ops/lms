'use client'

/**
 * TranscriptEditor
 * ─────────────────
 * Shown inside the lesson edit form (ModulesSection).
 * Lets instructors manually write/paste a transcript OR click
 * "Generate with AI" to auto-produce one via Ollama.
 */

import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { AlignLeft, Sparkles, Check, ChevronDown } from 'lucide-react'
import { useSaveTranscript, useGenerateTranscript } from '@/lib/api/outline'
import Spinner from '@/components/ui/Spinner'

interface Props {
  lessonId:    string
  initialText: string | undefined
}

export function TranscriptEditor({ lessonId, initialText }: Props) {
  const [open,  setOpen]  = useState(false)
  const [text,  setText]  = useState(initialText ?? '')
  const [saved, setSaved] = useState(false)

  /* Sync if the parent lesson changes */
  useEffect(() => { setText(initialText ?? '') }, [initialText])

  const save     = useSaveTranscript(lessonId)
  const generate = useGenerateTranscript(lessonId)

  const handleSave = async () => {
    await save.mutateAsync(text)
    setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  const handleGenerate = async () => {
    const result = await generate.mutateAsync()
    setText(result)
  }

  const charCount = text.length
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0

  return (
    <div className="rounded-xl overflow-hidden"
      style={{ border: '1px solid var(--k-line)', background: 'var(--k-raise)' }}>

      {/* Accordion header */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        className="flex w-full items-center gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-k-raise">
        <AlignLeft size={13} style={{ color: 'var(--k-link)', flexShrink: 0 }} />
        <span className="flex-1 text-left text-xs font-semibold" style={{ color: 'var(--k-ink2)' }}>
          Transcript
        </span>
        {text && (
          <span className="text-xs" style={{ color: 'var(--k-mute)' }}>
            {wordCount.toLocaleString()} words
          </span>
        )}
        <ChevronDown size={13}
          style={{
            color: 'var(--k-mute)',
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.2s',
          }} />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="transcript-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            style={{ overflow: 'hidden' }}>
            <div className="space-y-2.5 px-3.5 pb-3.5 pt-1"
              style={{ borderTop: '1px solid var(--k-line)' }}>

              {/* Textarea */}
              <textarea
                value={text}
                onChange={e => { setText(e.target.value); setSaved(false) }}
                placeholder="Paste or type the lesson transcript here…&#10;&#10;Click 'Generate with AI' to auto-produce one from the lesson content."
                rows={8}
                className="w-full resize-y rounded-lg px-3 py-2 text-xs text-k-ink outline-none transition-all placeholder:opacity-25 leading-relaxed"
                style={{
                  background: 'var(--k-card)',
                  border: '1px solid var(--k-line)',
                  fontFamily: 'inherit',
                  minHeight: 120,
                }}
                onFocus={e  => { e.currentTarget.style.border = '1px solid var(--k-blue-line)' }}
                onBlur={e   => { e.currentTarget.style.border = '1px solid var(--k-line)' }}
              />

              {/* Stats + actions */}
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs" style={{ color: 'var(--k-mute)' }}>
                  {charCount.toLocaleString()} chars · {wordCount.toLocaleString()} words
                </p>

                <div className="flex items-center gap-1.5">
                  {/* AI generate */}
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={generate.isPending || save.isPending}
                    className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all disabled:opacity-50"
                    style={{
                      background: 'var(--k-tint)',
                      border: '1px solid var(--k-blue-line)',
                      color: 'var(--k-link)',
                    }}>
                    {generate.isPending
                      ? <><Spinner size={10} />Generating…</>
                      : <><Sparkles size={10} />Generate with AI</>}
                  </button>

                  {/* Save */}
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={save.isPending || generate.isPending || !text.trim()}
                    className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-k-ink transition-all disabled:opacity-40"
                    style={{
                      background: saved
                        ? 'var(--k-green-bg)'
                        : 'var(--k-blue)',
                      border: saved ? '1px solid var(--k-green-line)' : '1px solid transparent',
                      color: saved ? 'var(--k-green)' : '#fff',
                    }}>
                    {save.isPending
                      ? <><Spinner size={10} />Saving…</>
                      : saved
                        ? <><Check size={10} />Saved</>
                        : 'Save'}
                  </button>
                </div>
              </div>

              {/* AI generation error */}
              {generate.isError && (
                <p className="text-xs" style={{ color: 'var(--k-red)' }}>
                  {(generate.error as { response?: { data?: { error?: { message?: string } } } })
                    ?.response?.data?.error?.message ?? 'Generation failed. Is Ollama running?'}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

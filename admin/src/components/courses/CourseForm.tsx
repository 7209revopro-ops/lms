'use client'

import { useState, useEffect } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useRouter } from 'next/navigation'
import { Check } from 'lucide-react'
import dynamic from 'next/dynamic'
import { useCreateCourse, useUpdateCourse } from '@/lib/api/courses'
import { useCategories } from '@/lib/api/categories'
import { useOrganizations } from '@/lib/api/organizations'
import { useCurrentUser } from '@/lib/api/user'
import { useOrgStore } from '@/store/org.store'
import { useToast } from '@/store/ui.store'
import { MediaUploadField } from '@/components/ui/MediaUploadField'
import { courseLanguageOptions } from '@/lib/languages'
import type { Course, CourseFormValues } from '@/types/index'
import { cn } from '@/lib/utils'
import { KButton, KField, KInput, KNotice, KSelect, KSwitch, KTabs } from '@/components/kit'

/* Lazy-loaded so it gets its own webpack chunk and doesn't bloat the form chunk */
const ModulesSection = dynamic(
  () => import('@/components/courses/ModulesSection').then(m => ({ default: m.ModulesSection })),
  { ssr: false },
)

/* ── Zod schema ─────────────────────────────────────────────── */
const schema = z.object({
  title:        z.string().min(3, 'Title must be at least 3 characters'),
  slug:         z.string().min(2, 'Slug required').regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers and hyphens only'),
  description:  z.string().min(20, 'Description must be at least 20 characters'),
  thumbnailUrl: z.string().url('Enter a valid URL').or(z.literal('')),
  previewUrl:   z.string().url('Enter a valid URL').or(z.literal('')),
  price:        z.coerce.number().min(0, 'Price must be ≥ 0'),
  priceAED:     z.coerce.number().min(0).optional(),
  priceINR:     z.coerce.number().min(0).optional(),
  isFree:       z.boolean(),
  status:       z.enum(['draft', 'published', 'archived']),
  level:        z.enum(['beginner', 'intermediate', 'advanced', '']),
  language:     z.string().min(1, 'Language required'),
  tags:         z.string(),
  categoryId:   z.string(),
  program:      z.enum(['4x-trading', 'digital-marketing', 'ai', 'jura', 'cma', '']),
  organizationId: z.string().optional(),
  sharedAcademies: z.boolean().optional(),
  /* Level in its programme's journey (student Class Schedule). '' = none. */
  programOrder: z.union([z.coerce.number().int().min(1).max(999), z.literal('')]).optional(),
})

type Values = z.infer<typeof schema>

/* ── Tab config ─────────────────────────────────────────────── */
type TabId = 'basics' | 'media' | 'pricing' | 'meta' | 'publish' | 'modules'
const TABS: [TabId, string][] = [['basics', 'Basics'], ['media', 'Media'], ['pricing', 'Pricing'], ['meta', 'Details'], ['publish', 'Publish']]

/* ── Pieces ─────────────────────────────────────────────────── */
/** The error under a field, or, without one, its hint. */
function Field({ label, error, children, hint }: { label: string; error?: string; children: React.ComponentProps<typeof KField>['children']; hint?: string }) {
  return <KField label={label} hint={error ? undefined : hint} error={error}>{children}</KField>
}
function Choice({ value, onChange, options, placeholder, ...p }: { value: string; onChange: (v: string) => void; options: readonly { value: string; label: string }[]; placeholder?: string } & Omit<React.ComponentProps<typeof KSelect>, 'onChange' | 'value'>) {
  return (
    <KSelect {...p} value={value} onChange={e => onChange(e.target.value)}>
      {placeholder && <option value="">{placeholder}</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </KSelect>
  )
}
/** Usual prices, one click each. */
function Presets({ sign, amounts, onPick }: { sign: string; amounts: number[]; onPick: (n: number) => void }) {
  return <div className="flex flex-wrap gap-2">{amounts.map(n => <KButton key={n} small onClick={() => onPick(n)} className="max-md:min-h-11">{sign}{n}</KButton>)}</div>
}
const Row = ({ title, note, children }: { title: string; note: string; children: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-4 rounded-[14px] border border-k-line p-4"><div><p className="font-semibold">{title}</p><p className="text-[13px] text-k-mute">{note}</p></div>{children}</div>
)

/* ── Main component ──────────────────────────────────────────── */
interface CourseFormProps { course?: Course }

export function CourseForm({ course }: CourseFormProps) {
  const router = useRouter()
  const [activeTab, setActiveTab] = useState<TabId>('basics')
  const [savedSuccess, setSavedSuccess] = useState(false)

  const createMutation = useCreateCourse()
  const updateMutation = useUpdateCourse()
  const { data: categories } = useCategories()

  /* Academy - super admins only. Working from "All Orgs" they have no
     implicit academy, and a course belonging to none appears in no
     academy's catalogue. The switcher supplies the default when set. */
  const { data: me } = useCurrentUser()
  const isSuper = me?.role === 'super_admin'
  const activeOrgId = useOrgStore(st => st.activeOrgId)
  const { data: orgs } = useOrganizations(isSuper)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const toast = useToast()
  const isEditing = !!course

  const { register, handleSubmit, control, watch, setValue, formState: { errors, isSubmitting, submitCount } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      title:        course?.title        ?? '',
      slug:         course?.slug         ?? '',
      description:  course?.description  ?? '',
      thumbnailUrl: course?.thumbnailUrl ?? '',
      previewUrl:   course?.previewUrl   ?? '',
      price:        course?.price        ?? 0,
      priceAED:     course?.priceAED     ?? undefined,
      priceINR:     course?.priceINR     ?? undefined,
      isFree:       course?.isFree       ?? false,
      status:       course?.status       ?? 'draft',
      level:        course?.level        ?? '',
      language:     course?.language     ?? 'English',
      tags:         course?.tags?.join(', ') ?? '',
      categoryId:   course?.categoryId   ?? '',
      program:      course?.program       ?? '',
      organizationId: (course as { organizationId?: string } | undefined)?.organizationId ?? '',
      sharedAcademies: course?.sharedAcademies ?? false,
      programOrder: course?.programOrder ?? '',
    },
  })

  /* Follow the topbar switcher when it points at a single academy. */
  useEffect(() => {
    if (isSuper && activeOrgId && !watch('organizationId')) {
      setValue('organizationId', activeOrgId)
    }
  }, [isSuper, activeOrgId, watch, setValue])

  const isFree = watch('isFree')
  const titleVal = watch('title')

  // Auto-generate slug from title
  useEffect(() => {
    if (!isEditing) {
      const slug = titleVal.toLowerCase().trim().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-')
      setValue('slug', slug)
    }
  }, [titleVal, isEditing, setValue])

  const onSubmit = async (data: Values) => {
    setSubmitError(null)
    try {
      if (isEditing && course) {
        await updateMutation.mutateAsync({ id: course.id, data })
        toast.success('Course updated')
        setSavedSuccess(true)
        setTimeout(() => { router.push('/courses') }, 800)
      } else {
        const created = await createMutation.mutateAsync(data as CourseFormValues)
        toast.success('Course created', 'Now add its modules.')
        setSavedSuccess(true)
        setTimeout(() => {
          router.push(created?.id ? `/courses/${created.id}/edit` : '/courses')
        }, 800)
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message
        ?? err?.response?.data?.error?.details?.[0]?.message
      setSubmitError(msg ?? 'Unable to save course. Please try again.')
    }
  }

  const tabErrors: Partial<Record<TabId, boolean>> = {
    basics:  !!(errors.title || errors.slug || errors.description),
    media:   !!(errors.thumbnailUrl || errors.previewUrl),
    pricing: !!(errors.price || errors.priceAED || errors.priceINR),
    meta:    !!(errors.language || errors.programOrder),
    publish: !!(errors.status),
  }
  /* A refused save opens the first tab with something to fix: the field may not be on the one in front. */
  const firstError = TABS.find(([id]) => tabErrors[id])?.[0]
  useEffect(() => { if (submitCount && firstError) setActiveTab(firstError) }, [submitCount]) // eslint-disable-line react-hooks/exhaustive-deps

  const tabs = [...TABS, ...(isEditing ? [['modules', 'Modules'] as [TabId, string]] : [])]
  const tabNav = <KTabs label="Parts of the course" value={activeTab} onChange={setActiveTab} tabs={tabs.map(([id, l]) => [id, tabErrors[id] ? `${l} (to fix)` : l] as [TabId, string])} />

  /* ── Modules panel — completely outside any form ─ */
  if (activeTab === 'modules' && course) return <div className="grid grid-cols-[minmax(0,1fr)] gap-5">{tabNav}<ModulesSection courseId={course.id} /></div>

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {tabNav}
      <form onSubmit={handleSubmit(onSubmit)} className="grid gap-4">
        <div className="grid gap-5 rounded-[14px] border border-k-line bg-k-card p-5 sm:p-6">
          {activeTab === 'basics' && <>
            <Field label="Course title" error={errors.title?.message}><KInput {...register('title')} placeholder="Complete Web Development Bootcamp" /></Field>
            <Field label="Address" error={errors.slug?.message} hint="Made from the title. Lowercase letters, numbers and hyphens only. Shown after deltagroups.ae/"><KInput {...register('slug')} placeholder="course-address" /></Field>
            <Field label="Description" error={errors.description?.message} hint="At least 20 characters. Shown to students on the course page.">
              <textarea {...register('description')} rows={5} placeholder="Describe what students will learn" className="w-full rounded-[10px] border border-k-line bg-k-card px-3 py-2 placeholder:text-k-mute" />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller name="level" control={control} render={({ field }) => (
                <Field label="Level"><Choice value={field.value} onChange={field.onChange} placeholder="Select level" options={[{ value: 'beginner', label: 'Beginner' }, { value: 'intermediate', label: 'Intermediate' }, { value: 'advanced', label: 'Advanced' }]} /></Field>
)} />
              <Controller name="language" control={control} render={({ field }) => (
                <Field label="Language" error={errors.language?.message}><Choice value={field.value} onChange={field.onChange} options={courseLanguageOptions(field.value)} /></Field>
)} />
            </div>
          </>}

          {activeTab === 'media' && <>
            <Controller name="thumbnailUrl" control={control} render={({ field }) => (
              <MediaUploadField type="image" label="Course thumbnail" hint="Best at 1280×720 px (16:9). JPG, PNG or WebP, 5 MB at most." value={field.value ?? ''} onChange={field.onChange} error={errors.thumbnailUrl?.message} />
            )} />
            <Controller name="previewUrl" control={control} render={({ field }) => (
              <MediaUploadField type="video" label="Preview video" hint="Optional free clip shown to visitors who are not enrolled" value={field.value ?? ''} onChange={field.onChange} error={errors.previewUrl?.message} />
            )} />
          </>}

          {activeTab === 'pricing' && <>
            <Row title="Free course" note="Make this course available at no cost"><Controller name="isFree" control={control} render={({ field }) => <KSwitch label="Free course" checked={field.value} onChange={field.onChange} />} /></Row>
            {!isFree && <>
              <div className="grid gap-2.5">
                <Field label="Price (USD)" error={errors.price?.message}><KInput {...register('price')} type="number" step="0.01" min="0" placeholder="49.99" /></Field>
                <Presets sign="$" amounts={[9.99, 19.99, 29.99, 49.99, 79.99, 99.99]} onPick={n => setValue('price', n)} />
              </div>
              {/* AED price — Abzer, Tabby, Tamara.
                  Blank falls back to the configured conversion rate; it does
                  NOT turn a gateway off. The INR hint used to claim it did
                  (B-01), which was untrue in two ways: the value was never
                  stored at all, and the gateway is chosen by the academy's
                  currency rather than by this field. */}
              <div className="grid gap-2.5">
                <Field label="Price (AED), for Abzer, Tabby and Tamara" hint="Leave blank to convert from the USD price at the configured rate" error={errors.priceAED?.message}><KInput {...register('priceAED')} type="number" step="1" min="0" placeholder="367" /></Field>
                <Presets sign="AED " amounts={[199, 367, 499, 999, 1499, 1999]} onPick={n => setValue('priceAED', n)} />
              </div>
              {/* INR price for Razorpay */}
              <div className="grid gap-2.5">
                <Field label="Price (INR), for Razorpay" hint="Leave blank to convert from the USD price at the configured rate" error={errors.priceINR?.message}><KInput {...register('priceINR')} type="number" step="1" min="0" placeholder="999" /></Field>
                <Presets sign="₹" amounts={[499, 999, 1499, 1999, 2999, 4999]} onPick={n => setValue('priceINR', n)} />
              </div>
            </>}
          </>}

          {activeTab === 'meta' && <>
            <div className="grid gap-2">
              <Field label="Tags" hint="Separate them with commas"><KInput {...register('tags')} placeholder="react, hooks, typescript" /></Field>
              {watch('tags') && <div className="flex flex-wrap gap-1.5">{watch('tags').split(',').map(t => t.trim()).filter(Boolean).map((t, i) => <span key={`${t}-${i}`} className="rounded-[8px] bg-k-tint px-2.5 py-1 text-[13px] font-semibold text-k-link">{t}</span>)}</div>}
            </div>
            <Controller name="categoryId" control={control} render={({ field }) => (
              <Field label="Category"><Choice value={field.value} onChange={field.onChange} placeholder="Select category" options={(categories ?? []).map(c => ({ value: c.id, label: c.name }))} /></Field>
)} />
            {/* Academy - super admins only; everyone else inherits their own. */}
            {isSuper && <Controller name="organizationId" control={control} render={({ field }) => (
              <Field label="Academy"><Choice value={field.value ?? ''} onChange={field.onChange} placeholder="Select academy" options={(orgs ?? []).map(o => ({ value: o.id, label: o.name }))} /></Field>
)} />}
            {/* Both academies — one course instead of a copy per academy. The
                academy above stays its home: it edits the course; the other
                academy sees it in its catalogue and enrols its own students. */}
            {isSuper && <Row title="Both academies" note="Show this course to Dubai and Bangalore. The academy above edits it; the other academy can enrol its students.">
              <Controller name="sharedAcademies" control={control} render={({ field }) => <KSwitch label="Both academies" checked={!!field.value} onChange={field.onChange} />} />
            </Row>}
            <Field label="Level in programme" hint="Its place in the student's journey: 1, 2, 3 and so on" error={errors.programOrder?.message}><KInput type="number" min={1} max={999} {...register('programOrder')} /></Field>
            <Controller name="program" control={control} render={({ field }) => (
              <Field label="Programme"><Choice value={field.value} onChange={field.onChange} placeholder="Select programme" options={[
                { value: '4x-trading',        label: 'FOREX Trading' },
                { value: 'jura',              label: 'JURA' },
                { value: 'cma',               label: 'CMA' },
                { value: 'digital-marketing', label: 'Digital Marketing' },
                { value: 'ai',                label: 'AI' },
              ]} /></Field>
)} />
          </>}

          {activeTab === 'publish' && <Controller name="status" control={control} render={({ field }) => (
            <fieldset className="grid gap-3"><legend className="mb-3 font-semibold">Who can see it</legend>
              {([
                ['draft', 'Draft', 'Only visible to staff. Students cannot enrol.'],
                ['published', 'Published', 'Visible to all students. Enrolment is open.'],
                ['archived', 'Archived', 'Hidden from students. No new enrolments.'],
              ] as const).map(([v, l, note]) => (
                <label key={v} className={cn('flex cursor-pointer items-start gap-3 rounded-[14px] border p-4', field.value === v ? 'border-k-link bg-k-tint' : 'border-k-line hover:bg-k-raise')}>
                  <input type="radio" name="course-status" className="mt-1 h-4 w-4" checked={field.value === v} onChange={() => field.onChange(v)} />
                  <span><b className="block">{l}</b><span className="text-[13px] text-k-mute">{note}</span></span>
                </label>
              ))}
            </fieldset>
          )} />}
        </div>

        {submitError && <KNotice tone="red">{submitError}</KNotice>}

        <div className="flex items-center justify-between gap-3">
          <KButton onClick={() => router.push('/courses')}>Discard</KButton>
          <KButton tone="main" type="submit" busy={isSubmitting} disabled={savedSuccess} icon={savedSuccess ? <Check size={16} /> : undefined}>{savedSuccess ? 'Saved' : isEditing ? 'Save changes' : 'Create course'}</KButton>
        </div>
      </form>
    </div>
  )
}

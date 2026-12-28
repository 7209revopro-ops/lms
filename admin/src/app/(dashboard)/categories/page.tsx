'use client'

import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react'
import { categoryKeys, useCategories, useCreateCategory, useUpdateCategory, useDeleteCategory, type Category } from '@/lib/api/categories'
import { getActiveTimeZone, isoToDatetimeLocal } from '@/lib/timezone'
import { useToast } from '@/store/ui.store'
import { DataGrid, KButton, KDialog, KEmpty, KField, KIconButton, KInput, KPageHeader, ask, type GridColumn } from '@/components/kit'

const NONE: Category[] = []
const nameProblem = (v: string) => (v.length < 2 ? 'A name needs at least 2 letters.' : v.length > 100 ? 'A name can be 100 letters at most.' : null)
const descProblem = (v: string) => (v.length > 500 ? 'A description can be 500 letters at most.' : null)
const said = (err: any, otherwise: string): string => err?.response?.data?.error?.message ?? otherwise

export default function CategoriesPage() {
  const { data, isLoading, isError, refetch } = useCategories()
  const update = useUpdateCategory(), remove = useDeleteCategory(), qc = useQueryClient(), toast = useToast()
  const [form, setForm] = useState<Category | 'new' | null>(null)

  const columns = useMemo<GridColumn<Category>[]>(() => {
    const save = async (c: Category, change: { name?: string; description?: string }) => {
      try { await update.mutateAsync({ id: c.id, data: change }) } catch (e) { throw new Error(said(e, 'Unable to save.')) }
      await qc.invalidateQueries({ queryKey: categoryKeys.all })
    }
    const del = async (c: Category) => {
      if (!await ask(`Delete ${c.name}? This cannot be undone.`, 'Delete')) return
      try { await remove.mutateAsync(c.id); toast.success('Category deleted') } catch (e) { toast.error('Unable to delete', said(e, 'Try again.')) }
    }
    return [
      { id: 'name', header: 'Name', main: true, width: 240, value: c => c.name, edit: { kind: 'text', check: nameProblem, save: (c, name) => save(c, { name }) } },
      { id: 'description', header: 'Description', width: 420, value: c => c.description, edit: { kind: 'text', check: descProblem, save: (c, description) => save(c, { description }) } },
      { id: 'slug', header: 'Address', width: 200, value: c => c.slug },
      { id: 'created', header: 'Created', type: 'date', width: 135, value: c => isoToDatetimeLocal(c.createdAt, getActiveTimeZone()), text: c => (c.createdAt ? new Date(c.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '') },
      { id: 'actions', header: 'Actions', noFilter: true, width: 115, value: () => '', cell: c => (
        <span className="flex gap-1" onClick={e => e.stopPropagation()}>
          <KIconButton label={`Edit ${c.name}`} onClick={() => setForm(c)}><Pencil size={15} /></KIconButton>
          <KIconButton label={`Delete ${c.name}`} onClick={() => void del(c)} className="hover:text-k-red"><Trash2 size={15} /></KIconButton>
        </span>
      ) },
    ]
  }, [qc]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <KPageHeader title="Categories" note="Groups that help students find courses.">
        <KButton tone="main" icon={<Plus size={16} />} onClick={() => setForm('new')}>New category</KButton>
      </KPageHeader>
      <DataGrid id="categories" label="Categories" rows={data ?? NONE} columns={columns} rowId={c => c.id} onOpen={setForm} loading={isLoading}
        error={isError && !data ? 'The categories could not be loaded.' : undefined} onRetry={() => void refetch()} exportName="categories"
        empty={<KEmpty icon={<Tag size={26} />} title="No categories yet" body="Create your first one." />} />
      {form && <CategoryForm key={form === 'new' ? 'new' : form.id} category={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </div>
  )
}

function CategoryForm({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const create = useCreateCategory(), update = useUpdateCategory()
  const [name, setName] = useState(category?.name ?? ''), [desc, setDesc] = useState(category?.description ?? ''), [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const no = nameProblem(name.trim()) ?? descProblem(desc.trim())
    if (no) { setError(no); return }
    setError('')
    try {
      if (category) await update.mutateAsync({ id: category.id, data: { name: name.trim(), description: desc.trim() } })
      else await create.mutateAsync({ name: name.trim(), description: desc.trim() || undefined })
      onClose()
    } catch (err) { setError(said(err, 'Unable to save category.')) }
  }
  return (
    <KDialog open onClose={onClose} small title={category ? 'Edit category' : 'New category'}
      footer={<><KButton onClick={onClose}>Cancel</KButton><KButton tone="main" type="submit" form="category-form" busy={create.isPending || update.isPending}>{category ? 'Save' : 'Create'}</KButton></>}>
      <form id="category-form" onSubmit={submit} className="grid gap-4">
        <KField label="Name"><KInput data-first-focus value={name} onChange={e => setName(e.target.value)} placeholder="Marketing" maxLength={100} /></KField>
        <KField label="Short description" hint="Optional"><KInput value={desc} onChange={e => setDesc(e.target.value)} /></KField>
        {error && <p role="alert" className="text-k-red">{error}</p>}
      </form>
    </KDialog>
  )
}

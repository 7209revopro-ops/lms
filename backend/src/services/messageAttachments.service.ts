/* ─────────────────────────────────────────────────────────────
   Send message attachments (the user, 2026-12-07: "add option to send attachment with it also").

   A file is uploaded once (POST /admin/messages/attachments), stored privately under
   message-attachments/ — R2 when configured, else the local uploads folder, which app.ts keeps
   unserved — and every student's email then carries it as a real attachment: the outbox row holds
   only its key, the sender fetches the bytes once and reuses them (email.service.ts loadAttachment).

   Up to 10 files (2026-12-11, was 3), each up to 10 MB and 15 MB together — about 20 MB once encoded,
   under Gmail's 25 MB per email: PDF, Word, Excel, PowerPoint, HTML, JPG, PNG, WebP — the declared type
   checked against the file's real first bytes.
───────────────────────────────────────────────────────────── */
import { readFile } from 'fs/promises'
import path from 'path'
import crypto from 'crypto'

export const ATTACHMENT_PREFIX = 'message-attachments/'
export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024        // one file
export const MAX_ATTACHMENTS_TOTAL_BYTES = 15 * 1024 * 1024 // all of a message's files together

export interface MessageAttachment { key: string; filename: string; contentType: string; size: number }

const ZIP = (b: Buffer) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04
const OLE = (b: Buffer) => b.length >= 8 && b.readUInt32BE(0) === 0xd0cf11e0 && b.readUInt32BE(4) === 0xa1b11ae1
const HTML = (b: Buffer): boolean => {
  const head = b.subarray(0, 4096)
  if (!head.length || head.includes(0)) return false
  return /^\s*(<!--[\s\S]*?-->\s*)*(<!doctype\s+html|<html[\s>])/i.test(head.toString('utf8').replace(/^\uFEFF/, ''))
}
export const ATTACHMENT_TYPES: Record<string, { ext: string; check: (b: Buffer) => boolean }> = {
  'application/pdf': { ext: '.pdf', check: b => b.length >= 4 && b.toString('latin1', 0, 4) === '%PDF' },
  'image/jpeg': { ext: '.jpg', check: b => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: '.png', check: b => b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  'image/webp': { ext: '.webp', check: b => b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
  'application/msword': { ext: '.doc', check: OLE },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { ext: '.docx', check: ZIP },
  'application/vnd.ms-excel': { ext: '.xls', check: OLE },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { ext: '.xlsx', check: ZIP },
  'application/vnd.ms-powerpoint': { ext: '.ppt', check: OLE },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { ext: '.pptx', check: ZIP },
  /* HTML has no magic bytes: text (no NUL) that opens as an HTML page within its first 4 KB.
     Never served by the LMS (/uploads/message-attachments is blocked) — it only travels in the email. */
  'text/html': { ext: '.html', check: HTML },
}

export class AttachmentError extends Error {
  constructor(public readonly code: string, message: string, public readonly statusCode = 400) { super(message) }
}

/** The name a student sees: no path, no control characters, the type's own extension, at most 120 characters. */
export function safeFilename(original: string, contentType: string): string {
  const ext = ATTACHMENT_TYPES[contentType]?.ext ?? ''
  let base = path.basename(String(original || 'attachment')).replace(/[\u0000-\u001f\u007f"\\/<>:|?*]+/g, ' ').replace(/\s+/g, ' ').trim()
  base = base.replace(/\.[a-z0-9]{1,5}$/i, '').trim() || 'attachment'
  return `${base.slice(0, 110)}${ext}`
}

/** Store one uploaded file privately; what the page keeps and sends back with the message. */
export async function storeAttachment(buffer: Buffer, contentType: string, originalName: string): Promise<MessageAttachment> {
  const type = ATTACHMENT_TYPES[contentType]
  if (!type) throw new AttachmentError('UNSUPPORTED_TYPE', 'Attach a PDF, Word, Excel, PowerPoint, HTML, JPG, PNG or WebP file.')
  if (!type.check(buffer)) throw new AttachmentError('INVALID_FILE', 'That file is not what its name says — save it again and attach it.')
  if (buffer.length > MAX_ATTACHMENT_BYTES) throw new AttachmentError('TOO_LARGE', 'Attachments can be 10 MB at most.')
  const key = `${ATTACHMENT_PREFIX}${Date.now()}-${crypto.randomBytes(8).toString('hex')}${type.ext}`
  const { uploadFile } = await import('@/services/r2.service.ts')
  await uploadFile(buffer, key, contentType)
  return { key, filename: safeFilename(originalName, contentType), contentType, size: buffer.length }
}

/** A stored attachment's bytes, or null when it is not there. */
export async function readAttachment(key: string): Promise<Buffer | null> {
  if (!isAttachmentKey(key)) return null
  const { isR2Configured, getObjectBytes } = await import('@/services/r2.service.ts')
  if (isR2Configured()) {
    const got = await getObjectBytes(key)
    return got ? Buffer.from(got.body) : null
  }
  try { return await readFile(path.join(process.cwd(), 'uploads', key)) } catch { return null }
}

export const isAttachmentKey = (key: unknown): key is string =>
  typeof key === 'string' && /^message-attachments\/\d+-[a-f0-9]{16}\.[a-z]{3,4}$/.test(key)

/**
 * The attachments a message asks for, checked on the server: our own keys only, a known type, really stored,
 * and 15 MB together by their real sizes — never the sizes the page sent.
 */
export async function resolveAttachments(list: Array<{ key: string; filename: string; contentType: string }> | undefined): Promise<MessageAttachment[]> {
  if (!list?.length) return []
  if (list.length > MAX_ATTACHMENTS) throw new AttachmentError('TOO_MANY', `Attach ${MAX_ATTACHMENTS} files at most.`)
  const out: MessageAttachment[] = []
  for (const a of list) {
    if (!isAttachmentKey(a.key) || !ATTACHMENT_TYPES[a.contentType]) throw new AttachmentError('BAD_ATTACHMENT', 'An attachment is not one uploaded here — attach it again.')
    if (out.some(x => x.key === a.key)) continue
    const bytes = await readAttachment(a.key)
    if (!bytes) throw new AttachmentError('ATTACHMENT_GONE', `"${a.filename}" is no longer stored — attach it again.`)
    out.push({ key: a.key, filename: safeFilename(a.filename, a.contentType), contentType: a.contentType, size: bytes.length })
  }
  if (out.reduce((n, a) => n + a.size, 0) > MAX_ATTACHMENTS_TOTAL_BYTES) throw new AttachmentError('TOO_LARGE', 'The attachments come to more than 15 MB together.')
  return out
}

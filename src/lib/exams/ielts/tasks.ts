import { z } from 'zod'

/**
 * IELTS Reading, Listening and Speaking content as the practice engine sees it.
 *
 * One Question row holds one task: a group of numbered items under a single
 * set of instructions, the way an IELTS paper groups "Questions 1–6". The task
 * lives in `Question.options` and is safe to send to the browser — it carries
 * no answers. The answer key lives in `Question.correctAnswer.answers`, which
 * the browser only receives after the attempt has been submitted.
 *
 * Items are numbered from 1 within each task. A "Choose TWO letters" item
 * occupies two numbers and earns one mark per correct letter, as on the paper.
 */

export const ieltsChoiceSchema = z.object({
  id: z.string().trim().min(1).max(8),
  text: z.string().trim().min(1).max(400),
})
export type IeltsChoice = z.infer<typeof ieltsChoiceSchema>

export const ieltsItemSchema = z.object({
  number: z.number().int().positive(),
  /** Statement, question, sentence stem or paragraph name. Absent when a template carries the gap. */
  text: z.string().trim().max(600).optional(),
  /** Per-item options for multiple choice. */
  options: z.array(ieltsChoiceSchema).max(8).optional(),
  /** "Choose TWO letters": how many options the student picks. Occupies that many numbers. */
  choose: z.number().int().min(2).max(3).optional(),
})
export type IeltsItem = z.infer<typeof ieltsItemSchema>

/**
 * How every item in the task is answered.
 *  - tfng / ynng: three fixed verdicts
 *  - letter: one entry from the shared bank (headings, features, endings, map letters)
 *  - choice: one (or `choose`) of the item's own options
 *  - typed: words written by the student, held to the word limit
 */
export const IELTS_RESPONSE_KINDS = ['tfng', 'ynng', 'letter', 'choice', 'typed'] as const
export type IeltsResponseKind = (typeof IELTS_RESPONSE_KINDS)[number]

export const ieltsTaskSchema = z.object({
  kind: z.literal('task'),
  response: z.enum(IELTS_RESPONSE_KINDS),
  instructions: z.string().trim().min(1).max(1200),
  /** Typed answers only: the word limit stated in the rubric. */
  maxWords: z.number().int().min(1).max(3).optional(),
  /** Typed answers only: whether a number may be written in addition to the words. */
  allowNumber: z.boolean().optional(),
  bankTitle: z.string().trim().max(80).optional(),
  bank: z.array(ieltsChoiceSchema).max(16).optional(),
  /** Notes, table, summary or flow-chart text with `{{n}}` gaps. See `parseTemplate`. */
  templateTitle: z.string().trim().max(120).optional(),
  template: z.string().max(5000).optional(),
  items: z.array(ieltsItemSchema).min(1).max(20),
})
export type IeltsTask = z.infer<typeof ieltsTaskSchema>

export const ieltsCueCardSchema = z.object({
  topic: z.string().trim().min(1).max(200),
  bullets: z.array(z.string().trim().min(1).max(160)).min(2).max(5),
  /** The last line of the card, usually "and explain …". */
  closing: z.string().trim().max(200).optional(),
})
export type IeltsCueCard = z.infer<typeof ieltsCueCardSchema>

export const ieltsSpeakingSchema = z.object({
  kind: z.literal('speaking'),
  part: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  /** Part 1 and Part 3: the examiner's questions, in order. Part 2: the rounding-off questions. */
  questions: z.array(z.string().trim().min(1).max(300)).max(14).default([]),
  cueCard: ieltsCueCardSchema.optional(),
})
export type IeltsSpeaking = z.infer<typeof ieltsSpeakingSchema>

export const ieltsContentSchema = z.discriminatedUnion('kind', [ieltsTaskSchema, ieltsSpeakingSchema])
export type IeltsContent = z.infer<typeof ieltsContentSchema>

export function parseIeltsContent(raw: unknown): IeltsContent | null {
  const parsed = ieltsContentSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** The answer key: accepted answers per item number. For a "choose" item, the set of letters to pick. */
export const ieltsAnswerKeySchema = z.record(z.string(), z.array(z.string().min(1)).min(1))
export type IeltsAnswerKey = z.infer<typeof ieltsAnswerKeySchema>

export const TFNG_VERDICTS = ['TRUE', 'FALSE', 'NOT GIVEN'] as const
export const YNNG_VERDICTS = ['YES', 'NO', 'NOT GIVEN'] as const

// --- presentation helpers ----------------------------------------------------------

const PARAGRAPH_LABELS = 'ABCDEFGHIJKL'

/** Reading passages are stored with "[A] " in front of each labelled paragraph. */
export function passageText(paragraphs: string[], labelled: boolean): string {
  return paragraphs
    .map((paragraph, index) => (labelled ? `[${PARAGRAPH_LABELS[index]}] ${paragraph}` : paragraph))
    .join('\n\n')
}

/** Reads a stored passage back into paragraphs and their letters. */
export function passageParagraphs(passage: string): Array<{ label: string | null; text: string }> {
  return passage
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const match = block.match(/^\[([A-L])\]\s*/)
      return match ? { label: match[1]!, text: block.slice(match[0].length) } : { label: null, text: block }
    })
}

const NUMBER_WORDS = ['', 'ONE', 'TWO', 'THREE']

/** The rubric's word-limit line, e.g. "ONE WORD AND/OR A NUMBER". */
export function wordLimitRubric(maxWords: number | undefined, allowNumber: boolean | undefined): string | null {
  if (!maxWords) return null
  const words = maxWords === 1 ? 'ONE WORD' : `NO MORE THAN ${NUMBER_WORDS[maxWords]} WORDS`
  if (allowNumber) return `${words} AND/OR A NUMBER`
  return maxWords === 1 ? 'ONE WORD ONLY' : words
}

/** "5" for an ordinary item, "5–6" for a Choose TWO item. */
export function itemLabel(item: IeltsItem): string {
  return item.choose ? `${item.number}–${item.number + item.choose - 1}` : String(item.number)
}

/** Total marks available: a Choose TWO item is worth two. */
export function taskMarks(task: IeltsTask): number {
  return task.items.reduce((sum, item) => sum + (item.choose ?? 1), 0)
}

/** First and last question number, for "Questions 1–6". */
export function taskRange(task: IeltsTask): { first: number; last: number } {
  const first = task.items[0]?.number ?? 1
  const lastItem = task.items[task.items.length - 1]
  const last = lastItem ? lastItem.number + (lastItem.choose ?? 1) - 1 : first
  return { first, last }
}

/**
 * The template mini-format for notes, tables, summaries and flow-charts.
 *
 *   # Heading            a heading line
 *   - bullet text        a bullet
 *   | a | b | c |        a table row; the first row of a run is the header
 *   -> step              a flow-chart step, drawn with an arrow before it
 *   anything else        a paragraph line
 *
 * `{{n}}` anywhere in a line is the gap for item n.
 */
export type TemplateLine =
  | { kind: 'heading'; text: string }
  | { kind: 'bullet'; text: string }
  | { kind: 'step'; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }

export function parseTemplate(template: string): TemplateLine[] {
  const out: TemplateLine[] = []
  let table: { header: string[]; rows: string[][] } | null = null

  const flush = () => {
    if (table) out.push({ kind: 'table', ...table })
    table = null
  }

  for (const raw of template.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('|')) {
      const cells = line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim())
      if (!table) table = { header: cells, rows: [] }
      else table.rows.push(cells)
      continue
    }
    flush()
    if (line.length === 0) continue
    if (line.startsWith('# ')) out.push({ kind: 'heading', text: line.slice(2).trim() })
    else if (line.startsWith('- ')) out.push({ kind: 'bullet', text: line.slice(2).trim() })
    else if (line.startsWith('->')) out.push({ kind: 'step', text: line.slice(2).trim() })
    else out.push({ kind: 'text', text: line })
  }
  flush()
  return out
}

/** Splits text on `{{n}}` gaps and `___` (the gap for `fallbackNumber`). */
export type GapSegment = { kind: 'text'; value: string } | { kind: 'gap'; number: number }

export function splitGaps(text: string, fallbackNumber?: number): GapSegment[] {
  const segments: GapSegment[] = []
  const pattern = /\{\{(\d+)\}\}|_{3,}/g
  let cursor = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > cursor) segments.push({ kind: 'text', value: text.slice(cursor, match.index) })
    const number = match[1] ? Number.parseInt(match[1], 10) : fallbackNumber
    if (number !== undefined) segments.push({ kind: 'gap', number })
    else segments.push({ kind: 'text', value: match[0] })
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) segments.push({ kind: 'text', value: text.slice(cursor) })
  return segments
}

/** Every `{{n}}` gap number in a template, in order of appearance. */
export function templateGaps(template: string): number[] {
  return [...template.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number.parseInt(match[1]!, 10))
}

// --- marking -----------------------------------------------------------------------

/**
 * Normalises a written answer for comparison. IELTS marks spelling strictly
 * but not capitalisation, so case, surrounding punctuation, spacing and the
 * thousands separator are ignored; nothing else is.
 */
export function normalizeAnswer(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s.,;:!?"'()]+|[\s.,;:!?"'()]+$/g, '')
}

function equivalent(a: string, b: string): boolean {
  if (a.length === 0) return false
  if (a === b) return true
  // "well-known" and "well known" are the same answer.
  return a.replace(/-/g, ' ') === b.replace(/-/g, ' ')
}

const LEADING_ARTICLE = /^(the|a|an) /

/**
 * Whether a written answer matches an accepted one.
 *
 * Answer keys print an optional article as "(the) museum": the article may be
 * written or left out, provided the whole answer still fits the word limit.
 * That is applied here so every key does not have to list both forms; an
 * article that takes the answer over the limit still makes it wrong.
 */
function sameAnswer(given: string, accepted: string, limit?: { maxWords: number; allowNumber: boolean }): boolean {
  const a = normalizeAnswer(given)
  const b = normalizeAnswer(accepted)
  if (equivalent(a, b)) return true
  if (!limit || !LEADING_ARTICLE.test(a) || LEADING_ARTICLE.test(b)) return false
  return equivalent(a.replace(LEADING_ARTICLE, ''), b) && fitsWordLimit(given, limit.maxWords, limit.allowNumber)
}

/** Counts words the way the rubric does: a number is not a word when a number is allowed. */
export function countAnswerWords(value: string): { words: number; numbers: number } {
  const tokens = value.trim().split(/\s+/).filter(Boolean)
  const numbers = tokens.filter((token) => /\d/.test(token)).length
  return { words: tokens.length - numbers, numbers }
}

/** True when an answer fits the task's word limit. */
export function fitsWordLimit(value: string, maxWords: number, allowNumber: boolean): boolean {
  const { words, numbers } = countAnswerWords(value)
  if (allowNumber) return words <= maxWords && numbers <= 1
  return words + numbers <= maxWords
}

/** Parses a stored "B,D" selection for a Choose TWO item. */
export function splitLetters(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

export interface IeltsItemVerdict {
  number: number
  label: string
  /** Short reminder of the item, for the review list. */
  prompt: string
  expected: string
  given: string
  marks: number
  maxMarks: number
  correct: boolean
}

export interface IeltsTaskScore {
  raw: number
  max: number
  items: IeltsItemVerdict[]
}

function promptFor(task: IeltsTask, item: IeltsItem): string {
  const text = item.text?.replace(/\{\{\d+\}\}|_{3,}/g, '…').trim()
  if (text) return text.length > 90 ? `${text.slice(0, 87).trimEnd()}…` : text
  return task.templateTitle ? `${task.templateTitle} — gap ${item.number}` : `Gap ${item.number}`
}

/**
 * Marks a task item by item. Unanswered items score zero; there is no
 * negative marking in IELTS. Typed answers must match an accepted answer
 * exactly after normalisation, so an answer that adds a word beyond the limit
 * is wrong even if it contains the right word — which is how the test marks it.
 */
export function scoreIeltsTask(
  task: IeltsTask,
  key: IeltsAnswerKey,
  given: Record<string, string>,
): IeltsTaskScore {
  const items: IeltsItemVerdict[] = []

  for (const item of task.items) {
    const accepted = key[String(item.number)] ?? []
    const answer = (given[String(item.number)] ?? '').trim()
    const base = { number: item.number, label: itemLabel(item), prompt: promptFor(task, item), given: answer }

    if (item.choose) {
      const wanted = new Set(accepted.map((letter) => letter.toUpperCase()))
      const picked = [...new Set(splitLetters(answer).map((letter) => letter.toUpperCase()))].slice(0, item.choose)
      const marks = Math.min(
        item.choose,
        picked.filter((letter) => wanted.has(letter)).length,
      )
      items.push({
        ...base,
        given: picked.join(', '),
        expected: [...wanted].join(', '),
        marks,
        maxMarks: item.choose,
        correct: marks === item.choose,
      })
      continue
    }

    const limit = task.maxWords ? { maxWords: task.maxWords, allowNumber: task.allowNumber ?? false } : undefined
    const correct =
      task.response === 'typed'
        ? accepted.some((candidate) => sameAnswer(answer, candidate, limit))
        : accepted.some((candidate) => candidate.trim().toUpperCase() === answer.toUpperCase() && answer.length > 0)

    items.push({
      ...base,
      expected: accepted.join(' / '),
      marks: correct ? 1 : 0,
      maxMarks: 1,
      correct,
    })
  }

  return {
    raw: items.reduce((sum, item) => sum + item.marks, 0),
    max: items.reduce((sum, item) => sum + item.maxMarks, 0),
    items,
  }
}

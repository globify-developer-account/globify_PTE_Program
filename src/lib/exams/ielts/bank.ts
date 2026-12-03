import { z } from 'zod'
import { chartSchema, validateChart, type Chart } from '../../content/charts'
import { planGaps, planLetters, planSchema, validatePlan, type Plan } from '../../content/plans'
import { IELTS_QUESTION_TYPES, type IeltsQuestionTypeCode } from './question-types'
import {
  TFNG_VERDICTS,
  YNNG_VERDICTS,
  fitsWordLimit,
  ieltsChoiceSchema,
  ieltsCueCardSchema,
  normalizeAnswer,
  passageText,
  templateGaps,
  wordLimitRubric,
  type IeltsAnswerKey,
  type IeltsChoice,
  type IeltsContent,
  type IeltsItem,
  type IeltsResponseKind,
  type IeltsTask,
} from './tasks'

/**
 * The IELTS question bank, as it is authored.
 *
 * Content lives in content/ielts/*.json, one file per kind (reading,
 * listening, speaking, writing). Every item in it is original to Globify:
 * IELTS past papers, including the Cambridge practice books, are copyrighted
 * and are used only as a reference for format and difficulty — see
 * docs/IELTS.md.
 *
 * `buildIeltsBank` turns those files into question rows and is deliberately
 * strict. It is the gate every passage, recording and answer key passes before
 * the seed writes it, and its checks are the ones a human reviewer would
 * otherwise have to make by eye: answers that fit the word limit and actually
 * occur in the passage or script, letters that exist in the list, gaps that
 * match their items one for one.
 */

const slug = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case words joined by hyphens.')
  .max(40)
const difficulty = z.enum(['EASY', 'MEDIUM', 'HARD'])
const tags = z.array(z.string().trim().min(1).max(40)).max(8).default([])

const OBJECTIVE_CODES = [
  'IELTS_READING_TFNG',
  'IELTS_READING_YNNG',
  'IELTS_READING_MATCHING_HEADINGS',
  'IELTS_READING_MATCHING_INFORMATION',
  'IELTS_READING_MATCHING_FEATURES',
  'IELTS_READING_SENTENCE_ENDINGS',
  'IELTS_READING_COMPLETION',
  'IELTS_READING_DIAGRAM_LABEL',
  'IELTS_READING_MCQ',
  'IELTS_READING_SHORT_ANSWER',
  'IELTS_LISTENING_COMPLETION',
  'IELTS_LISTENING_MCQ',
  'IELTS_LISTENING_MATCHING',
  'IELTS_LISTENING_MAP_LABEL',
  'IELTS_LISTENING_SHORT_ANSWER',
] as const satisfies readonly IeltsQuestionTypeCode[]
type ObjectiveCode = (typeof OBJECTIVE_CODES)[number]

const authorItemSchema = z.object({
  text: z.string().trim().min(1).max(600).optional(),
  options: z.array(ieltsChoiceSchema).min(3).max(8).optional(),
  choose: z.number().int().min(2).max(3).optional(),
  /** One accepted answer, or every accepted alternative ("10" and "ten"). A Choose TWO item lists its letters. */
  answer: z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1)]),
  /** Why this is the answer, quoting or locating the evidence. Shown after submission. */
  explanation: z.string().trim().min(1).max(700),
})
type AuthorItem = z.infer<typeof authorItemSchema>

const authorTaskSchema = z.object({
  typeCode: z.enum(OBJECTIVE_CODES),
  /** Overrides the standard rubric, which is otherwise written from the type and word limit. */
  instructions: z.string().trim().min(1).max(1200).optional(),
  maxWords: z.number().int().min(1).max(3).optional(),
  allowNumber: z.boolean().optional(),
  bankTitle: z.string().trim().max(80).optional(),
  bank: z.array(ieltsChoiceSchema).min(2).max(16).optional(),
  /** Whether a bank entry may be the answer to more than one item. */
  allowReuse: z.boolean().optional(),
  templateTitle: z.string().trim().max(120).optional(),
  template: z.string().max(5000).optional(),
  /** Map, plan or diagram for labelling tasks. */
  figure: planSchema.optional(),
  items: z.array(authorItemSchema).min(2).max(14),
  difficulty: difficulty.optional(),
  isPremium: z.boolean().optional(),
})
type AuthorTask = z.infer<typeof authorTaskSchema>

const readingPassageSchema = z.object({
  id: slug,
  title: z.string().trim().min(3).max(120),
  variant: z.enum(['ACADEMIC', 'GENERAL_TRAINING']),
  difficulty,
  tags,
  /** One string per paragraph. */
  paragraphs: z.array(z.string().trim().min(20).max(2500)).min(2).max(12),
  /** Shows A, B, C … beside each paragraph, for matching tasks. */
  labelled: z.boolean().default(false),
  isPremium: z.boolean().default(false),
  tasks: z.array(authorTaskSchema).min(1).max(4),
})

const listeningRecordingSchema = z.object({
  id: slug,
  title: z.string().trim().min(3).max(120),
  /** Which part of the Listening test this recording models. */
  part: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  difficulty,
  tags,
  isPremium: z.boolean().default(false),
  /** The announcer's opening line, e.g. "You will hear a woman phoning a sports centre." */
  intro: z.string().trim().min(10).max(400),
  /** Voice 0 is a man, 1 a woman, 2 a second man. */
  speakers: z
    .array(z.object({ name: z.string().trim().min(1).max(40), voice: z.union([z.literal(0), z.literal(1), z.literal(2)]) }))
    .min(1)
    .max(3),
  turns: z
    .array(z.object({ speaker: z.string().trim().min(1).max(40), text: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(80),
  tasks: z.array(authorTaskSchema).min(1).max(3),
})

const SPEAKING_CODES = ['IELTS_SPEAKING_PART1', 'IELTS_SPEAKING_PART2', 'IELTS_SPEAKING_PART3'] as const
const WRITING_CODES = ['IELTS_WRITING_TASK1_ACADEMIC', 'IELTS_WRITING_TASK1_GENERAL', 'IELTS_WRITING_TASK2'] as const

const speakingItemSchema = z.object({
  id: slug,
  typeCode: z.enum(SPEAKING_CODES),
  title: z.string().trim().min(3).max(120),
  difficulty: difficulty.default('MEDIUM'),
  tags,
  isPremium: z.boolean().default(false),
  /** Part 1 and 3: the examiner's questions. Part 2: optional rounding-off questions. */
  questions: z.array(z.string().trim().min(5).max(300)).max(14).default([]),
  cueCard: ieltsCueCardSchema.optional(),
  /** Coaching notes shown after the attempt. */
  tips: z.string().trim().max(1500).optional(),
  sampleAnswer: z.string().trim().max(4000).optional(),
})

const writingItemSchema = z.object({
  id: slug,
  typeCode: z.enum(WRITING_CODES),
  title: z.string().trim().min(3).max(120),
  difficulty: difficulty.default('MEDIUM'),
  tags,
  isPremium: z.boolean().default(false),
  prompt: z.string().trim().min(30).max(2000),
  /** Academic Task 1: the figure, drawn by `npm run content:media`. */
  chart: chartSchema.optional(),
  /** What the figure shows, in words. Written from `chart` when omitted. */
  figureDescription: z.string().trim().max(2000).optional(),
  sampleAnswer: z.string().trim().max(4000).optional(),
})

export const ieltsContentFileSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reading'), passages: z.array(readingPassageSchema).min(1) }),
  z.object({ kind: z.literal('listening'), recordings: z.array(listeningRecordingSchema).min(1) }),
  z.object({ kind: z.literal('speaking'), items: z.array(speakingItemSchema).min(1) }),
  z.object({ kind: z.literal('writing'), items: z.array(writingItemSchema).min(1) }),
])
export type IeltsContentFile = z.infer<typeof ieltsContentFileSchema>

// --- built rows ----------------------------------------------------------------------

export interface IeltsSpeechTurn {
  /** 0 a man, 1 a woman, 2 a second man. */
  voice: number
  text: string
}

/** A question row ready to upsert, plus what the media builder needs to make its files. */
export interface IeltsQuestionDraft {
  code: string
  typeCode: IeltsQuestionTypeCode
  variant: 'ACADEMIC' | 'GENERAL_TRAINING' | null
  title: string
  prompt: string | null
  passage: string | null
  audioTranscript: string | null
  options: IeltsContent | []
  correctAnswer: { answers?: IeltsAnswerKey }
  explanation: string | null
  sampleAnswer: string | null
  difficulty: 'EASY' | 'MEDIUM' | 'HARD'
  tags: string[]
  isPremium: boolean
  timeLimitSeconds: number | null
  preparationSeconds: number | null
  wordLimitMin: number | null
  /** Public URL path of the recording, once built. */
  audioPath: string | null
  /** Public URL path of the figure, once built. */
  imagePath: string | null
  media: {
    speech?: { key: string; intro: string; turns: IeltsSpeechTurn[] }
    plan?: Plan
    chart?: Chart
  }
}

export class IeltsContentError extends Error {}

function fail(where: string, message: string): never {
  throw new IeltsContentError(`${where}: ${message}`)
}

const SHORT_NAMES = new Map(IELTS_QUESTION_TYPES.map((type) => [type.code, type.shortName]))
const TYPE_PATH = (code: string) => code.toLowerCase().replace(/_/g, '-')

export const IELTS_MEDIA_ROOT = '/media/questions'

export function ieltsRecordingPath(id: string): string {
  return `${IELTS_MEDIA_ROOT}/ielts-listening/${id}.mp3`
}

export function ieltsFigurePath(typeCode: string, id: string): string {
  return `${IELTS_MEDIA_ROOT}/${TYPE_PATH(typeCode)}/${id}.svg`
}

function responseFor(code: ObjectiveCode, task: AuthorTask): IeltsResponseKind {
  switch (code) {
    case 'IELTS_READING_TFNG':
      return 'tfng'
    case 'IELTS_READING_YNNG':
      return 'ynng'
    case 'IELTS_READING_MCQ':
    case 'IELTS_LISTENING_MCQ':
      return 'choice'
    case 'IELTS_READING_MATCHING_HEADINGS':
    case 'IELTS_READING_MATCHING_INFORMATION':
    case 'IELTS_READING_MATCHING_FEATURES':
    case 'IELTS_READING_SENTENCE_ENDINGS':
    case 'IELTS_LISTENING_MATCHING':
    case 'IELTS_LISTENING_MAP_LABEL':
      return 'letter'
    case 'IELTS_READING_DIAGRAM_LABEL':
      return task.bank ? 'letter' : 'typed'
    case 'IELTS_READING_COMPLETION':
    case 'IELTS_READING_SHORT_ANSWER':
    case 'IELTS_LISTENING_COMPLETION':
    case 'IELTS_LISTENING_SHORT_ANSWER':
      return 'typed'
  }
}

const PARAGRAPH_LETTERS = 'ABCDEFGHIJKL'

function letterList(ids: string[]): string {
  if (ids.length === 0) return ''
  if (ids.length === 1) return ids[0]!
  return `${ids[0]}–${ids[ids.length - 1]}`
}

/** The standard rubric for a task, worded the way the paper words it. */
function defaultInstructions(
  code: ObjectiveCode,
  task: AuthorTask,
  bank: IeltsChoice[] | undefined,
  source: 'passage' | 'recording',
): string {
  const limit = wordLimitRubric(task.maxWords, task.allowNumber)
  const fromPassage = source === 'passage' ? ' from the passage' : ''
  const write = limit ? `Write ${limit}${fromPassage} for each answer.` : ''
  const letters = letterList((bank ?? []).map((choice) => choice.id))
  const reuse = task.allowReuse ? ' You may use any letter more than once.' : ''

  switch (code) {
    case 'IELTS_READING_TFNG':
      return 'Do the following statements agree with the information given in the passage?\nChoose TRUE if the statement agrees with the information, FALSE if the statement contradicts the information, or NOT GIVEN if there is no information on this.'
    case 'IELTS_READING_YNNG':
      return 'Do the following statements agree with the views or claims of the writer?\nChoose YES if the statement agrees with the views of the writer, NO if the statement contradicts the views of the writer, or NOT GIVEN if it is impossible to say what the writer thinks about this.'
    case 'IELTS_READING_MATCHING_HEADINGS':
      return 'Choose the correct heading for each paragraph from the list of headings below. There are more headings than paragraphs, so you will not use them all.'
    case 'IELTS_READING_MATCHING_INFORMATION':
      return `Which paragraph contains the following information? Choose the correct letter, ${letters}.${reuse}`
    case 'IELTS_READING_MATCHING_FEATURES':
      return `Match each statement with the correct option, ${letters}.${reuse}`
    case 'IELTS_READING_SENTENCE_ENDINGS':
      return `Complete each sentence with the correct ending, ${letters}.`
    case 'IELTS_READING_COMPLETION':
    case 'IELTS_LISTENING_COMPLETION': {
      const what = task.template ? 'Complete the text below.' : 'Complete the sentences below.'
      return `${what}\n${write}`.trim()
    }
    case 'IELTS_READING_DIAGRAM_LABEL':
      return task.bank
        ? `Label the diagram below. Choose the correct letter, ${letters}.`
        : `Label the diagram below.\n${write}`.trim()
    case 'IELTS_READING_MCQ':
    case 'IELTS_LISTENING_MCQ':
      return task.items.some((item) => item.choose)
        ? 'Choose the correct letter for each question. Where a question asks for TWO letters, choose two.'
        : 'Choose the correct letter for each question.'
    case 'IELTS_READING_SHORT_ANSWER':
    case 'IELTS_LISTENING_SHORT_ANSWER':
      return `Answer the questions below.\n${write}`.trim()
    case 'IELTS_LISTENING_MATCHING':
      return `Choose the correct option, ${letters}, for each item.${reuse}`
    case 'IELTS_LISTENING_MAP_LABEL':
      return `Label the plan below. Choose the correct letter, ${letters}, for each place.`
  }
}

function answersOf(item: AuthorItem): string[] {
  return (Array.isArray(item.answer) ? item.answer : [item.answer]).map((value) => value.trim())
}

/** Collapses text so a phrase can be searched for regardless of line breaks and case. */
function searchable(text: string): string {
  return ` ${normalizeAnswer(text.replace(/[^\p{L}\p{N}\s'-]/gu, ' '))} `
}

function occursIn(haystack: string, phrase: string): boolean {
  return haystack.includes(` ${normalizeAnswer(phrase.replace(/[^\p{L}\p{N}\s'-]/gu, ' '))} `)
}

interface BuiltTask {
  task: IeltsTask
  key: IeltsAnswerKey
  explanation: string
  marks: number
}

/**
 * Builds and checks one task. `source` is the text the answers must come from:
 * the passage for Reading, the script for Listening.
 */
function buildTask(
  where: string,
  author: AuthorTask,
  context: { kind: 'passage' | 'recording'; sourceText: string; paragraphLetters: string[] },
): BuiltTask {
  const code = author.typeCode
  const response = responseFor(code, author)
  const section = code.startsWith('IELTS_READING') ? 'passage' : 'recording'
  if (section !== context.kind) fail(where, `${code} does not belong in a ${context.kind}.`)

  // The shared list. Paragraph matching and map labelling can derive theirs.
  let bank = author.bank
  if (!bank && code === 'IELTS_READING_MATCHING_INFORMATION') {
    if (context.paragraphLetters.length === 0) fail(where, 'Matching information needs a labelled passage or a bank.')
    bank = context.paragraphLetters.map((letter) => ({ id: letter, text: `Paragraph ${letter}` }))
  }
  if (!bank && code === 'IELTS_LISTENING_MAP_LABEL') {
    if (!author.figure) fail(where, 'Map labelling needs a figure.')
    bank = planLetters(author.figure).sort().map((letter) => ({ id: letter, text: letter }))
  }
  if (response === 'letter' && (!bank || bank.length < 2)) fail(where, 'This task needs a bank of at least two options.')
  if (bank && new Set(bank.map((choice) => choice.id)).size !== bank.length) fail(where, 'Bank ids repeat.')

  // Word limits.
  if (response === 'typed') {
    if (!author.maxWords) fail(where, 'Typed answers need maxWords.')
  } else if (author.maxWords) {
    fail(where, 'maxWords only applies to typed answers.')
  }

  // Figures.
  if (author.figure) {
    try {
      validatePlan(author.figure)
    } catch (error) {
      fail(where, `figure: ${(error as Error).message}`)
    }
  }
  if ((code === 'IELTS_READING_DIAGRAM_LABEL' || code === 'IELTS_LISTENING_MAP_LABEL') && !author.figure) {
    fail(where, `${code} needs a figure.`)
  }

  const sourceText = searchable(context.sourceText)
  const items: IeltsItem[] = []
  const key: IeltsAnswerKey = {}
  const notes: string[] = []
  let number = 1
  const usedLetters: string[] = []

  author.items.forEach((item, index) => {
    const at = `${where} item ${index + 1}`
    const answers = answersOf(item)
    const built: IeltsItem = { number }

    if (item.choose) {
      if (response !== 'choice') fail(at, '`choose` only applies to multiple choice.')
      if (answers.length !== item.choose) fail(at, `Choose ${item.choose} needs exactly ${item.choose} answer letters.`)
      if (new Set(answers).size !== answers.length) fail(at, 'Choose answers repeat a letter.')
      built.choose = item.choose
    } else if (answers.length > 1 && response !== 'typed') {
      fail(at, 'Only typed answers may list alternatives.')
    }

    switch (response) {
      case 'tfng':
      case 'ynng': {
        const verdicts: readonly string[] = response === 'tfng' ? TFNG_VERDICTS : YNNG_VERDICTS
        if (!item.text) fail(at, 'Each statement needs text.')
        if (!verdicts.includes(answers[0]!)) fail(at, `Answer must be one of ${verdicts.join(', ')}.`)
        built.text = item.text
        break
      }
      case 'letter': {
        if (!item.text) fail(at, 'Each item needs text.')
        const ids = bank!.map((choice) => choice.id)
        if (!ids.includes(answers[0]!)) fail(at, `Answer "${answers[0]}" is not in the bank (${ids.join(', ')}).`)
        usedLetters.push(answers[0]!)
        built.text = item.text
        break
      }
      case 'choice': {
        if (!item.text) fail(at, 'Each question needs text.')
        if (!item.options) fail(at, 'Each question needs options.')
        const ids = item.options.map((option) => option.id)
        if (ids.join('') !== 'ABCDEFGH'.slice(0, ids.length)) fail(at, 'Options must be lettered A, B, C … in order.')
        for (const answer of answers) if (!ids.includes(answer)) fail(at, `Answer "${answer}" is not an option.`)
        if (item.choose && ids.length < 5) fail(at, 'A Choose TWO question needs at least five options.')
        built.text = item.text
        built.options = item.options
        break
      }
      case 'typed': {
        for (const answer of answers) {
          if (!fitsWordLimit(answer, author.maxWords!, author.allowNumber ?? false)) {
            fail(at, `"${answer}" breaks the word limit (${wordLimitRubric(author.maxWords, author.allowNumber)}).`)
          }
        }
        // "From the passage" and "as you hear it" are the whole point of these
        // tasks: an answer that is not in the source text is a broken item.
        const heard = answers.some((answer) => occursIn(sourceText, answer))
        const numeric = answers.some((answer) => /\d/.test(answer))
        if (!heard && !numeric) {
          fail(at, `None of the answers (${answers.join(' / ')}) occurs in the ${context.kind === 'passage' ? 'passage' : 'script'}.`)
        }
        if (author.template || code === 'IELTS_READING_DIAGRAM_LABEL') {
          if (item.text) fail(at, 'Items in a template or diagram take their gap from it, so they have no text.')
        } else if (code.endsWith('COMPLETION')) {
          if (!item.text || (item.text.match(/_{3,}/g) ?? []).length !== 1) fail(at, 'A sentence needs exactly one ___ gap.')
          built.text = item.text
        } else {
          if (!item.text) fail(at, 'Each question needs text.')
          built.text = item.text
        }
        break
      }
    }

    key[String(number)] = answers
    const label = item.choose ? `${number}–${number + item.choose - 1}` : String(number)
    notes.push(`${label}. ${answers.join(' / ')} — ${item.explanation}`)
    items.push(built)
    number += item.choose ?? 1
  })

  // One-to-one lists: headings and sentence endings are each used once.
  const reuseAllowed = author.allowReuse ?? code === 'IELTS_READING_MATCHING_INFORMATION'
  if (response === 'letter' && !reuseAllowed && new Set(usedLetters).size !== usedLetters.length) {
    fail(where, 'Two items share an answer; set allowReuse if that is intended.')
  }
  if (code === 'IELTS_READING_MATCHING_HEADINGS' && bank!.length <= items.length) {
    fail(where, 'Matching headings needs more headings than paragraphs.')
  }

  // Templates and diagrams must hold exactly one gap per item, numbered in order.
  const expectedGaps = items.map((item) => item.number)
  if (author.template) {
    if (response !== 'typed') fail(where, 'A template only applies to typed answers.')
    const gaps = templateGaps(author.template)
    if (gaps.join(',') !== expectedGaps.join(',')) {
      fail(where, `Template gaps are {{${gaps.join('}}, {{')}}} but the items need ${expectedGaps.join(', ')}.`)
    }
  }
  if (code === 'IELTS_READING_DIAGRAM_LABEL' && response === 'typed') {
    const gaps = [...planGaps(author.figure!)].sort((a, b) => a - b)
    if (gaps.join(',') !== expectedGaps.join(',')) fail(where, 'Figure gaps do not match the items one for one.')
  }

  const task: IeltsTask = {
    kind: 'task',
    response,
    instructions: author.instructions ?? defaultInstructions(code, author, bank, context.kind),
    ...(response === 'typed' ? { maxWords: author.maxWords, allowNumber: author.allowNumber ?? false } : {}),
    ...(bank ? { bank, bankTitle: author.bankTitle ?? defaultBankTitle(code) } : {}),
    ...(author.template ? { template: author.template, templateTitle: author.templateTitle } : {}),
    items,
  }

  return { task, key, explanation: notes.join('\n'), marks: number - 1 }
}

function defaultBankTitle(code: ObjectiveCode): string {
  switch (code) {
    case 'IELTS_READING_MATCHING_HEADINGS':
      return 'List of headings'
    case 'IELTS_READING_SENTENCE_ENDINGS':
      return 'Endings'
    case 'IELTS_READING_MATCHING_INFORMATION':
      return 'Paragraphs'
    case 'IELTS_LISTENING_MAP_LABEL':
      return 'Letters on the plan'
    default:
      return 'Options'
  }
}

/** Reading pace on the paper: 60 minutes for 40 questions. */
const READING_SECONDS_PER_MARK = 90

/** What a chart shows, in words, so the assessor can judge a Task 1 answer against it. */
export function chartFacts(chart: Chart): string {
  const unit = 'unit' in chart && chart.unit ? ` (${chart.unit})` : ''
  switch (chart.type) {
    case 'bar':
    case 'line':
      return [
        `${chart.type === 'bar' ? 'Bar chart' : 'Line graph'}: ${chart.title}${unit}.`,
        ...chart.series.map(
          (series) =>
            `${series.name}: ${chart.categories.map((category, index) => `${category} ${series.values[index]}`).join(', ')}.`,
        ),
      ].join(' ')
    case 'pie':
      return `Pie chart: ${chart.title}${unit}. ${chart.slices.map((slice) => `${slice.label} ${slice.value}`).join(', ')}.`
    case 'table':
      return `Table: ${chart.title}. Columns: ${chart.columns.join(', ')}. ${chart.rows.map((row) => row.join(', ')).join('; ')}.`
    case 'process':
      return `Process diagram: ${chart.title}. ${chart.steps.map((step, index) => `(${index + 1}) ${step}`).join('; ')}${chart.cycle ? '; the last stage leads back to the first' : ''}.`
  }
}

function cueCardText(card: z.infer<typeof ieltsCueCardSchema>): string {
  return [card.topic, 'You should say:', ...card.bullets.map((bullet) => `• ${bullet}`), card.closing ?? '']
    .filter(Boolean)
    .join('\n')
}

/**
 * Builds every question in a set of content files. Throws IeltsContentError
 * naming the file and item on the first problem, so a broken item can never
 * be half-written to the database.
 */
export function buildIeltsBank(files: Array<{ name: string; data: unknown }>): IeltsQuestionDraft[] {
  const drafts: IeltsQuestionDraft[] = []

  for (const file of files) {
    const parsed = ieltsContentFileSchema.safeParse(file.data)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!
      fail(file.name, `${issue.path.join('.')}: ${issue.message}`)
    }
    const content = parsed.data

    if (content.kind === 'reading') {
      for (const passage of content.passages) {
        const where = `${file.name} › ${passage.id}`
        if (passage.labelled && passage.paragraphs.length > PARAGRAPH_LETTERS.length) {
          fail(where, 'Too many paragraphs to label.')
        }
        const letters = passage.labelled ? [...PARAGRAPH_LETTERS.slice(0, passage.paragraphs.length)] : []
        const text = passageText(passage.paragraphs, passage.labelled)

        for (const author of passage.tasks) {
          const at = `${where} › ${author.typeCode}`
          const built = buildTask(at, author, {
            kind: 'passage',
            sourceText: passage.paragraphs.join('\n'),
            paragraphLetters: letters,
          })
          drafts.push({
            code: `IELTS-R-${passage.id}-${SHORT_NAMES.get(author.typeCode)}`,
            typeCode: author.typeCode,
            variant: passage.variant,
            title: passage.title,
            prompt: built.task.instructions,
            passage: text,
            audioTranscript: null,
            options: built.task,
            correctAnswer: { answers: built.key },
            explanation: built.explanation,
            sampleAnswer: null,
            difficulty: author.difficulty ?? passage.difficulty,
            tags: ['ielts', passage.variant === 'ACADEMIC' ? 'academic' : 'general-training', ...passage.tags],
            isPremium: author.isPremium ?? passage.isPremium,
            timeLimitSeconds: built.marks * READING_SECONDS_PER_MARK,
            preparationSeconds: null,
            wordLimitMin: null,
            audioPath: null,
            imagePath: author.figure ? ieltsFigurePath(author.typeCode, passage.id) : null,
            media: author.figure ? { plan: author.figure } : {},
          })
        }
      }
    }

    if (content.kind === 'listening') {
      for (const recording of content.recordings) {
        const where = `${file.name} › ${recording.id}`
        const voices = new Map(recording.speakers.map((speaker) => [speaker.name, speaker.voice]))
        for (const turn of recording.turns) {
          if (!voices.has(turn.speaker)) fail(where, `"${turn.speaker}" speaks but is not in speakers.`)
        }
        const script = recording.turns.map((turn) => turn.text).join('\n')
        const transcript = recording.turns.map((turn) => `${turn.speaker}: ${turn.text}`).join('\n')

        for (const author of recording.tasks) {
          const at = `${where} › ${author.typeCode}`
          const built = buildTask(at, author, { kind: 'recording', sourceText: script, paragraphLetters: [] })
          drafts.push({
            code: `IELTS-L-${recording.id}-${SHORT_NAMES.get(author.typeCode)}`,
            typeCode: author.typeCode,
            variant: null,
            title: recording.title,
            prompt: built.task.instructions,
            passage: null,
            audioTranscript: transcript,
            options: built.task,
            correctAnswer: { answers: built.key },
            explanation: built.explanation,
            sampleAnswer: null,
            difficulty: author.difficulty ?? recording.difficulty,
            tags: ['ielts', 'listening', `part-${recording.part}`, ...recording.tags],
            isPremium: author.isPremium ?? recording.isPremium,
            timeLimitSeconds: null,
            preparationSeconds: null,
            wordLimitMin: null,
            audioPath: ieltsRecordingPath(recording.id),
            imagePath: author.figure ? ieltsFigurePath(author.typeCode, recording.id) : null,
            media: {
              speech: {
                key: recording.id,
                intro: recording.intro,
                turns: recording.turns.map((turn) => ({ voice: voices.get(turn.speaker)!, text: turn.text })),
              },
              ...(author.figure ? { plan: author.figure } : {}),
            },
          })
        }
      }
    }

    if (content.kind === 'speaking') {
      for (const item of content.items) {
        const where = `${file.name} › ${item.id}`
        const part = item.typeCode === 'IELTS_SPEAKING_PART1' ? 1 : item.typeCode === 'IELTS_SPEAKING_PART2' ? 2 : 3
        if (part === 2 && !item.cueCard) fail(where, 'Part 2 needs a cue card.')
        if (part !== 2 && item.cueCard) fail(where, 'Only Part 2 has a cue card.')
        if (part !== 2 && item.questions.length < 4) fail(where, `Part ${part} needs at least four questions.`)
        const definition = IELTS_QUESTION_TYPES.find((type) => type.code === item.typeCode)!

        drafts.push({
          code: `IELTS-S${part}-${item.id}`,
          typeCode: item.typeCode,
          variant: null,
          title: item.title,
          prompt: item.cueCard ? cueCardText(item.cueCard) : item.questions.join('\n'),
          passage: null,
          audioTranscript: null,
          options: { kind: 'speaking', part, questions: item.questions, ...(item.cueCard ? { cueCard: item.cueCard } : {}) },
          correctAnswer: {},
          explanation: item.tips ?? null,
          sampleAnswer: item.sampleAnswer ?? null,
          difficulty: item.difficulty,
          tags: ['ielts', 'speaking', ...item.tags],
          isPremium: item.isPremium,
          timeLimitSeconds: definition.defaultTimeLimitSeconds,
          preparationSeconds: definition.defaultPreparationSeconds,
          wordLimitMin: null,
          audioPath: null,
          imagePath: null,
          media: {},
        })
      }
    }

    if (content.kind === 'writing') {
      for (const item of content.items) {
        const where = `${file.name} › ${item.id}`
        const definition = IELTS_QUESTION_TYPES.find((type) => type.code === item.typeCode)!
        if (item.chart) {
          if (item.typeCode !== 'IELTS_WRITING_TASK1_ACADEMIC') fail(where, 'Only Academic Task 1 has a figure.')
          try {
            validateChart(item.chart)
          } catch (error) {
            fail(where, `chart: ${(error as Error).message}`)
          }
        }
        if (item.typeCode === 'IELTS_WRITING_TASK1_ACADEMIC' && !item.chart && !item.figureDescription) {
          fail(where, 'Academic Task 1 needs a chart or a figure description.')
        }

        drafts.push({
          code: `${definition.shortName === 'W2' ? 'IELTS-W2' : `IELTS-${definition.shortName}`}-${item.id}`,
          typeCode: item.typeCode,
          variant: definition.variant,
          title: item.title,
          prompt: item.prompt,
          passage: item.figureDescription ?? (item.chart ? chartFacts(item.chart) : null),
          audioTranscript: null,
          options: [],
          correctAnswer: {},
          explanation: null,
          sampleAnswer: item.sampleAnswer ?? null,
          difficulty: item.difficulty,
          tags: ['ielts', ...item.tags],
          isPremium: item.isPremium,
          timeLimitSeconds: definition.defaultTimeLimitSeconds,
          preparationSeconds: null,
          wordLimitMin: definition.wordLimitMin,
          audioPath: null,
          imagePath: item.chart ? ieltsFigurePath(item.typeCode, item.id) : null,
          media: item.chart ? { chart: item.chart } : {},
        })
      }
    }
  }

  // Codes are upsert keys, so a repeat would silently overwrite another item.
  const seen = new Set<string>()
  for (const draft of drafts) {
    if (seen.has(draft.code)) fail(draft.code, 'This code is used twice.')
    seen.add(draft.code)
  }
  return drafts
}

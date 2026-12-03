import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Prisma, PrismaClient, PteSection } from '@prisma/client'
import { buildIeltsBank, type IeltsQuestionDraft } from '../../src/lib/exams/ielts/bank'
import { IELTS_SEED_QUESTION_TYPES } from '../../prisma/seed-data/ielts'
import { publicFile } from './question-media'

/**
 * Filesystem and database side of the IELTS bank. The bank itself — schemas,
 * checks and the row builder — lives in src/lib/exams/ielts/bank.ts so the
 * tests can exercise it without touching the disk.
 */

export const IELTS_CONTENT_DIR = resolve(__dirname, '../../content/ielts')

export function readIeltsContentFiles(dir = IELTS_CONTENT_DIR): Array<{ name: string; data: unknown }> {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => ({ name, data: JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown }))
}

/** Every question in content/ielts, built and checked. Throws on the first broken item. */
export function loadIeltsBank(dir = IELTS_CONTENT_DIR): IeltsQuestionDraft[] {
  return buildIeltsBank(readIeltsContentFiles(dir))
}

/** Writes the IELTS task catalogue as QuestionType rows. Never touches `lastTypeNumber`. */
export async function syncIeltsQuestionTypes(prisma: PrismaClient): Promise<number> {
  for (const type of IELTS_SEED_QUESTION_TYPES) {
    const data = {
      name: type.name,
      shortName: type.shortName,
      exam: 'IELTS' as const,
      section: type.section as PteSection,
      renderer: type.renderer,
      description: type.description,
      skills: [...type.skills],
      defaultTimeLimitSeconds: type.time,
      defaultPreparationSeconds: type.prep,
      requiresAudioResponse: type.audio,
      requiresTextResponse: type.text,
      isActive: true,
      displayOrder: type.order,
    }
    await prisma.questionType.upsert({
      where: { code: type.code },
      create: { code: type.code, ...data },
      update: data,
    })
  }
  return IELTS_SEED_QUESTION_TYPES.length
}

/** A path under public/ that the media builder writes, as opposed to an uploaded file. */
function isBuiltMedia(url: string | null): boolean {
  return url === null || url.startsWith('/media/questions/')
}

export interface IeltsImportResult {
  created: number
  updated: number
  /** Questions whose recording or figure has not been built yet. */
  missingMedia: string[]
}

/**
 * Upserts the IELTS bank, keyed on question code.
 *
 * New questions are published. An existing question keeps its status, so a
 * question an administrator archived stays archived after a re-import. Built
 * recordings and figures are linked when the file exists, but a recording or
 * figure an administrator uploaded is never replaced.
 */
export async function upsertIeltsBank(
  prisma: PrismaClient,
  drafts: IeltsQuestionDraft[],
  options: { createdById?: string | null; categoryId?: string | null } = {},
): Promise<IeltsImportResult> {
  const types = await prisma.questionType.findMany({
    where: { exam: 'IELTS' },
    select: { id: true, code: true },
  })
  const typeIds = new Map(types.map((type) => [type.code, type.id]))

  let created = 0
  let updated = 0
  const missingMedia: string[] = []

  for (const draft of drafts) {
    const questionTypeId = typeIds.get(draft.typeCode)
    if (!questionTypeId) throw new Error(`Question type ${draft.typeCode} is not in the database. Sync the IELTS types first.`)

    const audioBuilt = draft.audioPath && existsSync(publicFile(draft.audioPath)) ? draft.audioPath : null
    const imageBuilt = draft.imagePath && existsSync(publicFile(draft.imagePath)) ? draft.imagePath : null
    if ((draft.audioPath && !audioBuilt) || (draft.imagePath && !imageBuilt)) missingMedia.push(draft.code)

    const content = {
      questionTypeId,
      title: draft.title,
      prompt: draft.prompt,
      passage: draft.passage,
      audioTranscript: draft.audioTranscript,
      variant: draft.variant,
      options: draft.options as Prisma.InputJsonValue,
      correctAnswer: draft.correctAnswer as Prisma.InputJsonValue,
      explanation: draft.explanation,
      sampleAnswer: draft.sampleAnswer,
      difficulty: draft.difficulty,
      tags: draft.tags,
      timeLimitSeconds: draft.timeLimitSeconds,
      preparationSeconds: draft.preparationSeconds,
      wordLimitMin: draft.wordLimitMin,
      // IELTS states a floor, never a ceiling.
      wordLimitMax: null,
      isPremium: draft.isPremium,
    }

    const existing = await prisma.question.findUnique({
      where: { code: draft.code },
      select: { id: true, audioUrl: true, imageUrl: true },
    })

    if (existing) {
      await prisma.question.update({
        where: { id: existing.id },
        data: {
          ...content,
          ...(isBuiltMedia(existing.audioUrl) && audioBuilt ? { audioUrl: audioBuilt } : {}),
          ...(isBuiltMedia(existing.imageUrl) && imageBuilt ? { imageUrl: imageBuilt } : {}),
        },
      })
      updated += 1
    } else {
      await prisma.question.create({
        data: {
          code: draft.code,
          ...content,
          status: 'PUBLISHED',
          audioUrl: audioBuilt,
          imageUrl: imageBuilt,
          categoryId: options.categoryId ?? null,
          createdById: options.createdById ?? null,
        },
      })
      created += 1
    }
  }

  return { created, updated, missingMedia }
}

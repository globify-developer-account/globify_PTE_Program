import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { IeltsContentError } from '../src/lib/exams/ielts/bank'
import { loadIeltsBank, syncIeltsQuestionTypes, upsertIeltsBank } from './lib/ielts-content'

/**
 * Imports the IELTS bank into an existing installation.
 *
 *   npm run content:ielts:import
 *
 * The full seed does this too, but it also writes demo students and practice
 * history, which is not what you want against a database with real users.
 * This touches only the IELTS question types and the questions in
 * content/ielts. It is idempotent: re-running it updates content in place,
 * keeps each question's status, and never replaces media an administrator
 * uploaded. Build recordings and figures first with `npm run content:media`.
 */

const prisma = new PrismaClient()

async function main() {
  const drafts = loadIeltsBank()
  const types = await syncIeltsQuestionTypes(prisma)
  const category = await prisma.questionCategory.findUnique({ where: { slug: 'academic' }, select: { id: true } })
  const result = await upsertIeltsBank(prisma, drafts, { categoryId: category?.id ?? null })

  console.log(`IELTS: ${types} question types synced; ${result.created} questions created, ${result.updated} updated.`)
  if (result.missingMedia.length > 0) {
    console.warn(
      `${result.missingMedia.length} question(s) have no recording or figure yet. Run npm run content:media, then import again:\n  ` +
        result.missingMedia.join('\n  '),
    )
  }
}

main()
  .catch((error) => {
    console.error(error instanceof IeltsContentError ? `Invalid IELTS content — ${error.message}` : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())

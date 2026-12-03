import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { buildIeltsBank, IeltsContentError } from '../src/lib/exams/ielts/bank'
import { taskMarks } from '../src/lib/exams/ielts/tasks'
import { readIeltsContentFiles } from './lib/ielts-content'

/**
 * Checks IELTS content files without a database.
 *
 *   npm run content:ielts:check                       every file in content/ielts
 *   npm run content:ielts:check -- content/ielts/listening-1.json
 *
 * Prints one line per question with its marks and word counts, then a total
 * per task type. Exits non-zero, naming the file and item, on the first
 * problem — the same checks the seed runs before it writes anything.
 */

const paths = process.argv.slice(2).filter((arg) => !arg.startsWith('-'))
const files =
  paths.length > 0
    ? paths.map((path) => ({ name: basename(path), data: JSON.parse(readFileSync(path, 'utf8')) as unknown }))
    : readIeltsContentFiles()

try {
  const drafts = buildIeltsBank(files)
  const perType = new Map<string, number>()

  for (const draft of drafts) {
    perType.set(draft.typeCode, (perType.get(draft.typeCode) ?? 0) + 1)
    const marks = Array.isArray(draft.options) || draft.options.kind !== 'task' ? '' : ` · ${taskMarks(draft.options)} marks`
    const source = draft.passage ?? draft.audioTranscript ?? ''
    const words = source ? ` · ${source.split(/\s+/).filter(Boolean).length} words` : ''
    console.log(`  ${draft.code}${marks}${words}`)
  }

  console.log(`\n${drafts.length} questions OK`)
  for (const [type, count] of [...perType].sort()) console.log(`  ${String(count).padStart(3)}  ${type}`)
} catch (error) {
  if (error instanceof IeltsContentError) {
    console.error(`\nInvalid IELTS content — ${error.message}`)
    process.exitCode = 1
  } else {
    throw error
  }
}

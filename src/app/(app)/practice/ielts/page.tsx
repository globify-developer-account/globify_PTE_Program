import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import type { PteSection } from '@prisma/client'
import { Card, CardBody } from '@/components/ui/card'
import { StartPracticeButton } from '@/components/practice/start-practice-button'
import { IeltsVariantSwitch } from '@/components/practice/ielts-variant-switch'
import { requireStudent } from '@/lib/auth/guards'
import { getTypeSummaries, studentIeltsVariant, type TypeSummary } from '@/lib/practice'
import {
  IELTS_SECTION_META,
  IELTS_VARIANT_META,
  ieltsTypesBySection,
  type IeltsQuestionTypeDefinition,
} from '@/lib/exams/ielts/question-types'
import { formatBand, normalizedToBand } from '@/lib/exams/ielts/bands'
import { pageMetadata } from '@/lib/metadata'

/**
 * IELTS practice.
 *
 * This is a static route segment, so it takes precedence over the sibling
 * `[section]` segment and never reaches `sectionFromSlug`.
 *
 * Sections appear in test order. The student's Academic / General Training
 * choice decides which Reading passages and which Writing Task 1 they see;
 * Listening, Speaking and Task 2 are shared by both.
 */

export const dynamic = 'force-dynamic'

export const metadata = pageMetadata({
  title: 'IELTS practice',
  description: 'Practise IELTS Listening, Reading, Writing and Speaking with band-scored feedback.',
  path: '/practice/ielts',
  noIndex: true,
})

const SECTION_ORDER: PteSection[] = ['LISTENING', 'READING', 'WRITING', 'SPEAKING']

export default async function IeltsPracticePage() {
  const user = await requireStudent('/practice/ielts')
  const variant = await studentIeltsVariant(user.id)
  const summaries = await getTypeSummaries(user.id, undefined, 'IELTS', variant)
  const byCode = new Map(summaries.map((summary) => [summary.code, summary]))

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/practice"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-500 hover:text-ink-700"
        >
          <ArrowLeft className="size-4" aria-hidden />
          All practice
        </Link>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-navy-900">IELTS practice</h2>
            <p className="mt-1.5 max-w-2xl text-sm text-ink-500">
              {variant
                ? `${IELTS_VARIANT_META[variant].label}: ${IELTS_VARIANT_META[variant].blurb}`
                : 'Choose the IELTS you are taking. Reading and Writing Task 1 differ between the two.'}
            </p>
          </div>
          <IeltsVariantSwitch current={variant} />
        </div>

        <nav aria-label="IELTS sections" className="mt-4 flex flex-wrap gap-2">
          {SECTION_ORDER.map((section) => (
            <a
              key={section}
              href={`#${IELTS_SECTION_META[section].slug}`}
              className="rounded-full border border-hairline bg-white px-3 py-1 text-xs font-medium text-ink-600 hover:border-brand-300 hover:text-brand-700"
            >
              {IELTS_SECTION_META[section].label}
            </a>
          ))}
        </nav>
      </div>

      <Card>
        <CardBody>
          <p className="text-sm text-ink-600">
            Listening and Reading are marked against the answer key and converted to a band with the published
            conversion tables. Writing and Speaking are assessed against the four public criteria. Every band here is
            a study estimate, not an official IELTS result.
          </p>
        </CardBody>
      </Card>

      {SECTION_ORDER.map((section) => {
        const meta = IELTS_SECTION_META[section]
        const types = ieltsTypesBySection(section, variant)
        return (
          <section key={section} id={meta.slug} className="scroll-mt-24 space-y-4">
            <div>
              <h3 className="text-lg font-semibold text-navy-900">{meta.label}</h3>
              <p className="mt-1 text-sm text-ink-500">{meta.blurb}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {types.map((definition) => (
                <TypeCard key={definition.code} definition={definition} summary={byCode.get(definition.code)} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function TypeCard({
  definition,
  summary,
}: {
  definition: IeltsQuestionTypeDefinition
  summary: TypeSummary | undefined
}) {
  const count = summary?.questionCount ?? 0
  const minutes = definition.defaultTimeLimitSeconds ? Math.round(definition.defaultTimeLimitSeconds / 60) : null

  return (
    <Card>
      <CardBody className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-[15px] font-semibold text-navy-900">{definition.name}</h4>
            <p className="mt-1.5 text-sm text-ink-500">{definition.description}</p>
          </div>
          <span className="shrink-0 rounded-md bg-ink-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-500">
            {definition.shortName}
          </span>
        </div>

        <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-500">
          {minutes ? (
            <div className="flex gap-1.5">
              <dt>Time</dt>
              <dd className="font-medium text-navy-900 tabular">{minutes} min</dd>
            </div>
          ) : null}
          {definition.wordLimitMin ? (
            <div className="flex gap-1.5">
              <dt>Minimum</dt>
              <dd className="font-medium text-navy-900 tabular">{definition.wordLimitMin} words</dd>
            </div>
          ) : null}
          {definition.taskWeight === 2 ? (
            <div className="flex gap-1.5">
              <dt>Weighting</dt>
              <dd className="font-medium text-navy-900">Counts double</dd>
            </div>
          ) : null}
          <div className="flex gap-1.5">
            <dt>Tasks</dt>
            <dd className="font-medium text-navy-900 tabular">{count}</dd>
          </div>
        </dl>

        {summary && summary.attemptedCount > 0 && summary.averageScore !== null ? (
          <p className="mt-3 text-xs text-ink-500">
            {summary.attemptedCount} attempt{summary.attemptedCount === 1 ? '' : 's'} · average band{' '}
            <span className="font-medium text-navy-900 tabular">{formatBand(normalizedToBand(summary.averageScore))}</span>
          </p>
        ) : null}

        <div className="mt-auto pt-4">
          {count > 0 ? (
            <StartPracticeButton typeCode={definition.code} count={1} label="Start task" block />
          ) : (
            <p className="rounded-lg bg-ink-50 px-3 py-2 text-center text-xs text-ink-500">No tasks published yet</p>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

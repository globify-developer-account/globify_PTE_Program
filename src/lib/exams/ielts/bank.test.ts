import { describe, expect, it } from 'vitest'
import { buildIeltsBank, IeltsContentError } from './bank'
import { IELTS_QUESTION_TYPES } from './question-types'
import { scoreIeltsTask } from './tasks'
import { loadIeltsBank } from '../../../../scripts/lib/ielts-content'

/**
 * The bank builder is the review gate for every passage and recording. These
 * tests prove it rejects the mistakes a content writer actually makes, and
 * that the shipped bank in content/ielts passes it.
 */

const paragraphs = [
  'Urban beekeeping has grown quickly, with rooftop hives now common in many European cities.',
  'City colonies often produce more honey than rural ones because parks offer a wider variety of flowers.',
  'Critics warn that too many hives may leave wild pollinators without enough food.',
]

function reading(task: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return [
    {
      name: 'test.json',
      data: {
        kind: 'reading',
        passages: [
          {
            id: 'city-bees',
            title: 'City bees',
            variant: 'ACADEMIC',
            difficulty: 'MEDIUM',
            labelled: true,
            paragraphs,
            tasks: [task],
            ...extra,
          },
        ],
      },
    },
  ]
}

const completion = (answer: unknown, maxWords = 1) => ({
  typeCode: 'IELTS_READING_COMPLETION',
  maxWords,
  template: '- City parks offer many {{1}}\n- Wild {{2}} may go hungry',
  items: [
    { answer, explanation: 'B' },
    { answer: 'pollinators', explanation: 'C' },
  ],
})

describe('buildIeltsBank', () => {
  it('builds a valid task with numbered items, a key and a rubric', () => {
    const [draft] = buildIeltsBank(reading(completion('flowers')))
    expect(draft!.code).toBe('IELTS-R-city-bees-RC')
    expect(draft!.variant).toBe('ACADEMIC')
    expect(draft!.correctAnswer.answers).toEqual({ '1': ['flowers'], '2': ['pollinators'] })
    const task = draft!.options as Extract<typeof draft.options, { kind: 'task' }>
    expect(task.instructions).toContain('ONE WORD ONLY from the passage')
    expect(task.items.map((item) => item.number)).toEqual([1, 2])
    // The browser copy of the task must never contain the answers.
    expect(JSON.stringify(draft!.options)).not.toContain('flowers')
  })

  it('rejects a typed answer that is not in the passage', () => {
    expect(() => buildIeltsBank(reading(completion('blossoms')))).toThrow(/does not occur|None of the answers/)
  })

  it('rejects an answer longer than the word limit', () => {
    expect(() => buildIeltsBank(reading(completion('wider variety')))).toThrow(IeltsContentError)
  })

  it('rejects a template whose gaps do not match its items', () => {
    const broken = { ...completion('flowers'), template: '- many {{1}}' }
    expect(() => buildIeltsBank(reading(broken))).toThrow(/Template gaps/)
  })

  it('rejects a letter answer that is not in the bank', () => {
    const task = {
      typeCode: 'IELTS_READING_MATCHING_INFORMATION',
      items: [
        { text: 'a worry about food for wild insects', answer: 'C', explanation: 'C' },
        { text: 'a comparison of honey yields', answer: 'F', explanation: 'B' },
      ],
    }
    expect(() => buildIeltsBank(reading(task))).toThrow(/not in the bank/)
  })

  it('rejects a TRUE/FALSE/NOT GIVEN task with any other answer', () => {
    const task = {
      typeCode: 'IELTS_READING_TFNG',
      items: [
        { text: 'Rooftop hives are common.', answer: 'YES', explanation: 'A' },
        { text: 'Honey tastes better.', answer: 'NOT GIVEN', explanation: '—' },
      ],
    }
    expect(() => buildIeltsBank(reading(task))).toThrow(/TRUE, FALSE, NOT GIVEN/)
  })

  it('rejects a heading used twice', () => {
    const task = {
      typeCode: 'IELTS_READING_MATCHING_HEADINGS',
      bank: [
        { id: 'i', text: 'Growth' },
        { id: 'ii', text: 'Yields' },
        { id: 'iii', text: 'Risks' },
      ],
      items: [
        { text: 'Paragraph A', answer: 'i', explanation: 'A' },
        { text: 'Paragraph B', answer: 'i', explanation: 'B' },
      ],
    }
    expect(() => buildIeltsBank(reading(task))).toThrow(/share an answer/)
  })

  it('rejects a Listening answer the speaker never says', () => {
    const files = [
      {
        name: 'listening.json',
        data: {
          kind: 'listening',
          recordings: [
            {
              id: 'library',
              title: 'Library',
              part: 2,
              difficulty: 'EASY',
              intro: 'You will hear a librarian.',
              speakers: [{ name: 'Librarian', voice: 1 }],
              turns: [{ speaker: 'Librarian', text: 'The study rooms are upstairs beside the lift.' }],
              tasks: [
                {
                  typeCode: 'IELTS_LISTENING_SHORT_ANSWER',
                  maxWords: 1,
                  items: [
                    { text: 'Where are the study rooms?', answer: 'upstairs', explanation: '—' },
                    { text: 'What are they next to?', answer: 'stairs', explanation: '—' },
                  ],
                },
              ],
            },
          ],
        },
      },
    ]
    expect(() => buildIeltsBank(files)).toThrow(/script/)
  })
})

describe('the shipped IELTS bank', () => {
  const bank = loadIeltsBank()

  it('builds without errors and uses unique codes', () => {
    expect(bank.length).toBeGreaterThan(0)
    expect(new Set(bank.map((draft) => draft.code)).size).toBe(bank.length)
  })

  it('has published content for every IELTS task type', () => {
    const covered = new Set(bank.map((draft) => draft.typeCode))
    const missing = IELTS_QUESTION_TYPES.filter((type) => !covered.has(type.code)).map((type) => type.code)
    expect(missing).toEqual([])
  })

  it('awards full marks to its own answer key', () => {
    for (const draft of bank) {
      if (Array.isArray(draft.options) || draft.options.kind !== 'task') continue
      const key = draft.correctAnswer.answers ?? {}
      const perfect = Object.fromEntries(
        draft.options.items.map((item) => [String(item.number), key[String(item.number)]!.join(',')]),
      )
      // Typed items take the first accepted answer; Choose TWO items the letters joined.
      for (const item of draft.options.items) {
        if (!item.choose) perfect[String(item.number)] = key[String(item.number)]![0]!
      }
      const result = scoreIeltsTask(draft.options, key, perfect)
      expect({ code: draft.code, raw: result.raw }).toEqual({ code: draft.code, raw: result.max })
    }
  })
})

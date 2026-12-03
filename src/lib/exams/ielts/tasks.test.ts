import { describe, expect, it } from 'vitest'
import {
  countAnswerWords,
  fitsWordLimit,
  normalizeAnswer,
  parseTemplate,
  passageParagraphs,
  passageText,
  scoreIeltsTask,
  splitGaps,
  taskMarks,
  taskRange,
  wordLimitRubric,
  type IeltsTask,
} from './tasks'
import { estimateTaskBand } from './bands'

/**
 * IELTS Reading and Listening are marked by rule, so these tests are the
 * marking scheme. A failure here means a student is told a right answer is
 * wrong, or the reverse.
 */

const typed = (overrides: Partial<IeltsTask> = {}): IeltsTask => ({
  kind: 'task',
  response: 'typed',
  instructions: 'Complete the notes.',
  maxWords: 2,
  allowNumber: true,
  items: [{ number: 1 }, { number: 2 }, { number: 3 }],
  ...overrides,
})

describe('normalizeAnswer', () => {
  it('ignores case, spacing, surrounding punctuation and a thousands separator', () => {
    expect(normalizeAnswer('  Car   Park. ')).toBe('car park')
    expect(normalizeAnswer('"Museum"')).toBe('museum')
    expect(normalizeAnswer('1,500')).toBe('1500')
  })

  it('does not forgive spelling', () => {
    expect(normalizeAnswer('accomodation')).not.toBe(normalizeAnswer('accommodation'))
  })
})

describe('word limits', () => {
  it('writes the rubric the way the paper does', () => {
    expect(wordLimitRubric(1, false)).toBe('ONE WORD ONLY')
    expect(wordLimitRubric(1, true)).toBe('ONE WORD AND/OR A NUMBER')
    expect(wordLimitRubric(2, false)).toBe('NO MORE THAN TWO WORDS')
    expect(wordLimitRubric(3, true)).toBe('NO MORE THAN THREE WORDS AND/OR A NUMBER')
    expect(wordLimitRubric(undefined, false)).toBeNull()
  })

  it('does not count a number as a word when a number is allowed', () => {
    expect(countAnswerWords('15 pounds')).toEqual({ words: 1, numbers: 1 })
    expect(fitsWordLimit('15 pounds', 1, true)).toBe(true)
    expect(fitsWordLimit('15 pounds', 1, false)).toBe(false)
    expect(fitsWordLimit('two large boxes', 2, true)).toBe(false)
  })
})

describe('scoreIeltsTask — typed answers', () => {
  const key = { '1': ['harbour'], '2': ['10.30', '10:30'], '3': ['Corn Exchange'] }

  it('accepts any listed alternative and ignores case', () => {
    const result = scoreIeltsTask(typed(), key, { '1': 'Harbour', '2': '10:30', '3': 'corn exchange' })
    expect(result.raw).toBe(3)
    expect(result.max).toBe(3)
  })

  it('marks a misspelling wrong', () => {
    const result = scoreIeltsTask(typed(), key, { '1': 'harbor' })
    expect(result.items[0]!.correct).toBe(false)
  })

  it('treats a leading article as optional when it still fits the limit', () => {
    const roomy = typed({ maxWords: 3 })
    expect(scoreIeltsTask(roomy, key, { '3': 'the Corn Exchange' }).items[2]!.correct).toBe(true)
    expect(scoreIeltsTask(roomy, key, { '1': 'the harbour' }).items[0]!.correct).toBe(true)
  })

  it('marks an answer wrong when an extra word takes it over the limit', () => {
    // "the Corn Exchange" is three words against a limit of two — wrong on the paper.
    expect(scoreIeltsTask(typed(), key, { '3': 'the Corn Exchange' }).items[2]!.correct).toBe(false)
    expect(scoreIeltsTask(typed(), key, { '1': 'old harbour' }).items[0]!.correct).toBe(false)
  })

  it('scores blank answers zero without negative marking', () => {
    const result = scoreIeltsTask(typed(), key, {})
    expect(result.raw).toBe(0)
    expect(result.items.every((item) => item.marks === 0)).toBe(true)
  })
})

describe('scoreIeltsTask — fixed responses', () => {
  const tfng: IeltsTask = {
    kind: 'task',
    response: 'tfng',
    instructions: '…',
    items: [
      { number: 1, text: 'One.' },
      { number: 2, text: 'Two.' },
    ],
  }

  it('marks verdicts exactly', () => {
    const result = scoreIeltsTask(tfng, { '1': ['TRUE'], '2': ['NOT GIVEN'] }, { '1': 'TRUE', '2': 'FALSE' })
    expect(result.items.map((item) => item.correct)).toEqual([true, false])
    expect(result.raw).toBe(1)
  })

  it('matches heading numerals regardless of case', () => {
    const headings: IeltsTask = { ...tfng, response: 'letter', bank: [{ id: 'iv', text: 'A heading' }, { id: 'v', text: 'B' }] }
    expect(scoreIeltsTask(headings, { '1': ['iv'] }, { '1': 'IV' }).items[0]!.correct).toBe(true)
  })
})

describe('scoreIeltsTask — Choose TWO', () => {
  const task: IeltsTask = {
    kind: 'task',
    response: 'choice',
    instructions: '…',
    items: [
      {
        number: 1,
        text: 'Which TWO…?',
        choose: 2,
        options: ['A', 'B', 'C', 'D', 'E'].map((id) => ({ id, text: `Option ${id}` })),
      },
      { number: 3, text: 'Single', options: ['A', 'B', 'C'].map((id) => ({ id, text: id })) },
    ],
  }
  const key = { '1': ['B', 'D'], '3': ['C'] }

  it('occupies two numbers and is worth two marks', () => {
    expect(taskMarks(task)).toBe(3)
    expect(taskRange(task)).toEqual({ first: 1, last: 3 })
  })

  it('awards one mark per correct letter, in any order', () => {
    expect(scoreIeltsTask(task, key, { '1': 'D,B' }).items[0]!.marks).toBe(2)
    expect(scoreIeltsTask(task, key, { '1': 'B,E' }).items[0]!.marks).toBe(1)
    expect(scoreIeltsTask(task, key, { '1': 'A,E' }).items[0]!.marks).toBe(0)
  })

  it('ignores letters beyond the number asked for', () => {
    expect(scoreIeltsTask(task, key, { '1': 'A,B,D' }).items[0]!.marks).toBe(1)
  })
})

describe('templates and passages', () => {
  it('parses headings, bullets, flow-chart steps and tables', () => {
    const lines = parseTemplate('# Bees\n- needs {{1}}\n-> collect {{2}}\n| Day | Time |\n| Monday | {{3}} |\nplain')
    expect(lines.map((line) => line.kind)).toEqual(['heading', 'bullet', 'step', 'table', 'text'])
    const table = lines[3] as Extract<(typeof lines)[number], { kind: 'table' }>
    expect(table.header).toEqual(['Day', 'Time'])
    expect(table.rows).toEqual([['Monday', '{{3}}']])
  })

  it('splits numbered gaps and sentence gaps', () => {
    expect(splitGaps('A {{4}} B')).toEqual([
      { kind: 'text', value: 'A ' },
      { kind: 'gap', number: 4 },
      { kind: 'text', value: ' B' },
    ])
    expect(splitGaps('Opens at ___ daily', 7)[1]).toEqual({ kind: 'gap', number: 7 })
  })

  it('round-trips labelled paragraphs', () => {
    const stored = passageText(['First paragraph.', 'Second paragraph.'], true)
    expect(passageParagraphs(stored)).toEqual([
      { label: 'A', text: 'First paragraph.' },
      { label: 'B', text: 'Second paragraph.' },
    ])
    expect(passageParagraphs(passageText(['Only.'], false))).toEqual([{ label: null, text: 'Only.' }])
  })
})

describe('estimateTaskBand', () => {
  it('reads a task score at the same rate on the 40-question table', () => {
    // 6/8 is 30/40: band 7 on Listening and Academic Reading, but 6 on General Training Reading.
    expect(estimateTaskBand('LISTENING', null, 6, 8)).toBe(7)
    expect(estimateTaskBand('READING', 'ACADEMIC', 6, 8)).toBe(7)
    expect(estimateTaskBand('READING', 'GENERAL_TRAINING', 6, 8)).toBe(6)
  })

  it('handles the ends of the scale', () => {
    expect(estimateTaskBand('LISTENING', null, 8, 8)).toBe(9)
    expect(estimateTaskBand('LISTENING', null, 0, 8)).toBe(0)
    expect(estimateTaskBand('LISTENING', null, 0, 0)).toBe(0)
  })
})

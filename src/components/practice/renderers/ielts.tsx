'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { ArrowDown, ChevronLeft, ChevronRight, Volume2 } from 'lucide-react'
import { AudioRecorder } from '../audio-recorder'
import { PromptAudio } from '../prompt-audio'
import type { RendererProps } from '../types'
import {
  TFNG_VERDICTS,
  YNNG_VERDICTS,
  itemLabel,
  parseTemplate,
  passageParagraphs,
  splitGaps,
  splitLetters,
  taskRange,
  type IeltsItem,
  type IeltsTask,
} from '@/lib/exams/ielts/tasks'
import { cn } from '@/lib/utils'

/**
 * IELTS Reading, Listening and Speaking.
 *
 * Every objective task — TRUE/FALSE/NOT GIVEN, matching, completion,
 * labelling, short answer and multiple choice — is drawn by one renderer,
 * because on the paper they share a shape: a numbered group of questions under
 * one instruction, beside a passage or under a recording. What differs is how
 * each item is answered, and the task says that in `response`.
 *
 * Answers are written into `selection.blanks`, keyed by question number, so
 * every IELTS task submits through the same path as the PTE blanks tasks.
 */

type Answers = Record<string, string>

function useAnswers({ value, onChange }: Pick<RendererProps, 'value' | 'onChange'>) {
  const answers: Answers = value.selection.blanks ?? {}
  const set = (number: number, text: string) =>
    onChange({ ...value, selection: { blanks: { ...answers, [String(number)]: text } } })
  return { answers, set }
}

function Unavailable({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{children}</p>
}

function NumberBadge({ label }: { label: string }) {
  return (
    <span className="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-navy-900 px-1.5 text-xs font-semibold text-white tabular">
      {label}
    </span>
  )
}

// --- reading and listening -----------------------------------------------------------

export function IeltsTaskRenderer({ question, value, onChange, disabled }: RendererProps) {
  const { answers, set } = useAnswers({ value, onChange })
  const task = question.ielts?.kind === 'task' ? question.ielts : null

  if (!task) return <Unavailable>This task could not be loaded. Please refresh the page.</Unavailable>

  const isListening = question.section === 'LISTENING'
  const { first, last } = taskRange(task)
  const lettersOnly = task.bank?.every((choice) => choice.id === choice.text) ?? false

  const questions = (
    <div className="space-y-5">
      {isListening ? (
        question.audioUrl ? (
          <PromptAudio src={question.audioUrl} leadInSeconds={10} label="Recording" />
        ) : (
          <Unavailable>The recording for this task has not been added yet.</Unavailable>
        )
      ) : null}

      <div className="rounded-xl border-l-2 border-brand-400 bg-brand-50/50 p-4">
        <p className="text-sm font-semibold text-navy-900">
          Questions {first === last ? first : `${first}–${last}`}
        </p>
        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink-700">{task.instructions}</p>
      </div>

      {question.imageUrl ? (
        // Figures are built SVGs or uploaded images on arbitrary hosts, so a
        // plain img avoids per-host next/image configuration.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={question.imageUrl}
          alt={`Figure for questions ${first}–${last}`}
          className="w-full rounded-xl border border-hairline bg-white object-contain p-2"
        />
      ) : null}

      {task.bank && !lettersOnly ? (
        <div className="rounded-xl border border-hairline bg-white p-4">
          {task.bankTitle ? (
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{task.bankTitle}</p>
          ) : null}
          <ul className="mt-2 space-y-1.5">
            {task.bank.map((choice) => (
              <li key={choice.id} className="flex gap-3 text-sm leading-relaxed text-ink-700">
                <span className="w-8 shrink-0 font-semibold text-navy-900">{choice.id}</span>
                <span>{choice.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <TaskItems task={task} answers={answers} set={set} disabled={disabled} />
    </div>
  )

  if (question.section === 'READING' && question.passage) {
    return (
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <PassagePanel title={question.title} passage={question.passage} />
        {questions}
      </div>
    )
  }
  return questions
}

function PassagePanel({ title, passage }: { title: string; passage: string }) {
  return (
    <article
      aria-label="Reading passage"
      className="rounded-xl border border-hairline bg-white p-6 lg:sticky lg:top-36 lg:max-h-[calc(100vh-11rem)] lg:overflow-y-auto"
    >
      <h3 className="text-lg font-semibold text-navy-900">{title}</h3>
      <div className="mt-4 space-y-4">
        {passageParagraphs(passage).map((paragraph, index) => (
          <p key={index} className="flex gap-3 text-[15px] leading-[1.8] text-ink-700">
            {paragraph.label ? (
              <span className="w-5 shrink-0 font-semibold text-navy-900">{paragraph.label}</span>
            ) : null}
            <span>{paragraph.text}</span>
          </p>
        ))}
      </div>
    </article>
  )
}

interface ItemsProps {
  task: IeltsTask
  answers: Answers
  set: (number: number, text: string) => void
  disabled: boolean
}

function TaskItems(props: ItemsProps) {
  switch (props.task.response) {
    case 'tfng':
    case 'ynng':
      return <VerdictItems {...props} />
    case 'letter':
      return <LetterItems {...props} />
    case 'choice':
      return <ChoiceItems {...props} />
    case 'typed':
      return <TypedItems {...props} />
  }
}

function VerdictItems({ task, answers, set, disabled }: ItemsProps) {
  const verdicts = task.response === 'tfng' ? TFNG_VERDICTS : YNNG_VERDICTS
  return (
    <ol className="space-y-3">
      {task.items.map((item) => {
        const current = answers[String(item.number)] ?? ''
        return (
          <li key={item.number} className="rounded-xl border border-hairline bg-white p-4">
            <div className="flex gap-3">
              <NumberBadge label={itemLabel(item)} />
              <p className="text-[15px] leading-relaxed text-navy-900">{item.text}</p>
            </div>
            <div role="radiogroup" aria-label={`Question ${item.number}`} className="mt-3 flex flex-wrap gap-2 pl-9">
              {verdicts.map((verdict) => {
                const active = current === verdict
                return (
                  <button
                    key={verdict}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() => set(item.number, active ? '' : verdict)}
                    className={cn(
                      'rounded-lg border px-3 py-1.5 text-xs font-semibold tracking-wide transition-colors disabled:opacity-60',
                      active
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-hairline bg-white text-ink-600 hover:border-brand-300',
                    )}
                  >
                    {verdict}
                  </button>
                )
              })}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function shorten(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1).trimEnd()}…` : text
}

function LetterItems({ task, answers, set, disabled }: ItemsProps) {
  const bank = task.bank ?? []
  return (
    <ol className="space-y-2.5">
      {task.items.map((item) => {
        const current = answers[String(item.number)] ?? ''
        return (
          <li
            key={item.number}
            className="flex flex-col gap-2 rounded-xl border border-hairline bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex gap-3">
              <NumberBadge label={itemLabel(item)} />
              <p className="text-[15px] leading-relaxed text-navy-900">{item.text}</p>
            </div>
            <label className="sr-only" htmlFor={`ielts-${item.number}`}>
              Answer for question {item.number}
            </label>
            <select
              id={`ielts-${item.number}`}
              value={current}
              disabled={disabled}
              onChange={(event) => set(item.number, event.target.value)}
              className={cn(
                'w-full shrink-0 rounded-lg border bg-white px-2.5 py-1.5 text-sm font-medium outline-none transition-colors focus:ring-4 focus:ring-brand-100 sm:w-56',
                current ? 'border-brand-400 text-navy-900' : 'border-dashed border-ink-300 text-ink-400',
              )}
            >
              <option value="">Choose…</option>
              {bank.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.id === choice.text ? choice.id : `${choice.id} — ${shorten(choice.text, 40)}`}
                </option>
              ))}
            </select>
          </li>
        )
      })}
    </ol>
  )
}

function ChoiceItems({ task, answers, set, disabled }: ItemsProps) {
  return (
    <ol className="space-y-4">
      {task.items.map((item) => (
        <li key={item.number} className="rounded-xl border border-hairline bg-white p-4">
          <div className="flex gap-3">
            <NumberBadge label={itemLabel(item)} />
            <div>
              <p className="text-[15px] leading-relaxed text-navy-900">{item.text}</p>
              {item.choose ? (
                <p className="mt-1 text-xs font-medium text-amber-700">Choose {item.choose === 2 ? 'TWO' : 'THREE'} letters.</p>
              ) : null}
            </div>
          </div>
          <ChoiceOptions item={item} value={answers[String(item.number)] ?? ''} set={set} disabled={disabled} />
        </li>
      ))}
    </ol>
  )
}

function ChoiceOptions({
  item,
  value,
  set,
  disabled,
}: {
  item: IeltsItem
  value: string
  set: ItemsProps['set']
  disabled: boolean
}) {
  const picked = splitLetters(value)
  const full = item.choose ? picked.length >= item.choose : false

  function pick(id: string) {
    if (!item.choose) {
      set(item.number, value === id ? '' : id)
      return
    }
    const next = picked.includes(id) ? picked.filter((letter) => letter !== id) : full ? picked : [...picked, id]
    set(item.number, [...next].sort().join(','))
  }

  return (
    <fieldset disabled={disabled} className="mt-3 space-y-2 pl-9">
      <legend className="sr-only">Options for question {itemLabel(item)}</legend>
      {(item.options ?? []).map((option) => {
        const active = picked.includes(option.id)
        const blocked = !active && full
        return (
          <label
            key={option.id}
            className={cn(
              'flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors',
              active ? 'border-brand-400 bg-brand-50/60' : 'border-hairline hover:border-brand-200',
              (disabled || blocked) && 'cursor-not-allowed opacity-60',
            )}
          >
            <input
              type={item.choose ? 'checkbox' : 'radio'}
              name={`ielts-choice-${item.number}`}
              className="sr-only"
              checked={active}
              disabled={blocked}
              onChange={() => pick(option.id)}
            />
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center border text-xs font-semibold',
                item.choose ? 'rounded-md' : 'rounded-full',
                active ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300 text-ink-500',
              )}
              aria-hidden
            >
              {option.id}
            </span>
            <span className="text-sm leading-relaxed text-navy-900">{option.text}</span>
          </label>
        )
      })}
    </fieldset>
  )
}

function GapInput({
  number,
  answers,
  set,
  disabled,
}: {
  number: number
  answers: Answers
  set: ItemsProps['set']
  disabled: boolean
}) {
  const value = answers[String(number)] ?? ''
  return (
    <span className="mx-1 inline-flex items-baseline gap-1 align-baseline">
      <span className="text-xs font-semibold text-ink-500 tabular" aria-hidden>
        {number}
      </span>
      <input
        type="text"
        aria-label={`Answer ${number}`}
        value={value}
        onChange={(event) => set(number, event.target.value)}
        disabled={disabled}
        maxLength={60}
        autoComplete="off"
        spellCheck={false}
        size={Math.max(10, value.length + 2)}
        className={cn(
          'rounded-lg border bg-white px-2 py-0.5 text-sm font-medium leading-6 text-navy-900 outline-none transition-colors focus:border-brand-400 focus:ring-4 focus:ring-brand-100',
          value ? 'border-brand-400' : 'border-dashed border-ink-300',
        )}
      />
    </span>
  )
}

function TypedItems({ task, answers, set, disabled }: ItemsProps) {
  const gap = (number: number) => <GapInput number={number} answers={answers} set={set} disabled={disabled} />
  const withGaps = (text: string, fallback?: number) =>
    splitGaps(text, fallback).map((segment, index) =>
      segment.kind === 'text' ? (
        <Fragment key={index}>{segment.value}</Fragment>
      ) : (
        <Fragment key={index}>{gap(segment.number)}</Fragment>
      ),
    )

  if (task.template) {
    return <TemplateView title={task.templateTitle} template={task.template} withGaps={withGaps} />
  }

  return (
    <ol className="space-y-3">
      {task.items.map((item) => (
        <li key={item.number} className="flex gap-3 rounded-xl border border-hairline bg-white p-4">
          <NumberBadge label={itemLabel(item)} />
          <div className="min-w-0 flex-1 text-[15px] leading-[2.2] text-ink-700">
            {item.text && /_{3,}/.test(item.text) ? (
              withGaps(item.text, item.number)
            ) : item.text ? (
              <>
                <p className="leading-relaxed text-navy-900">{item.text}</p>
                <div className="mt-2">{gap(item.number)}</div>
              </>
            ) : (
              gap(item.number)
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

function TemplateView({
  title,
  template,
  withGaps,
}: {
  title?: string
  template: string
  withGaps: (text: string) => ReactNode
}) {
  const lines = parseTemplate(template)

  return (
    <div className="rounded-xl border border-hairline bg-white p-5 text-[15px] leading-[2.3] text-ink-700 sm:p-6">
      {title ? <h3 className="mb-2 text-center text-base font-semibold text-navy-900">{title}</h3> : null}
      {lines.map((line, index) => {
        switch (line.kind) {
          case 'heading':
            return (
              <p key={index} className="mt-3 font-semibold text-navy-900 first:mt-0">
                {withGaps(line.text)}
              </p>
            )
          case 'bullet':
            return (
              <p key={index} className="flex gap-2 pl-2">
                <span aria-hidden className="text-ink-400">
                  •
                </span>
                <span>{withGaps(line.text)}</span>
              </p>
            )
          case 'step':
            return (
              <div key={index}>
                {lines[index - 1]?.kind === 'step' ? (
                  <ArrowDown className="mx-auto my-1 size-4 text-ink-400" aria-hidden />
                ) : null}
                <div className="rounded-lg border border-hairline bg-ink-50/60 px-3 py-1 text-center">
                  {withGaps(line.text)}
                </div>
              </div>
            )
          case 'table':
            return (
              <div key={index} className="my-3 overflow-x-auto">
                <table className="w-full border-collapse text-sm leading-[2.2]">
                  <thead>
                    <tr>
                      {line.header.map((cell, cellIndex) => (
                        <th
                          key={cellIndex}
                          className="border border-hairline bg-ink-50 px-3 py-1.5 text-left font-semibold text-navy-900"
                        >
                          {withGaps(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {line.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className="border border-hairline px-3 py-1 align-top">
                            {withGaps(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'text':
            return <p key={index}>{withGaps(line.text)}</p>
        }
      })}
    </div>
  )
}

// --- speaking ------------------------------------------------------------------------

/** Part 2: one minute to prepare, up to two minutes to speak. */
export function IeltsCueCardRenderer({ question, value, onChange, disabled }: RendererProps) {
  const speaking = question.ielts?.kind === 'speaking' ? question.ielts : null
  const card = speaking?.cueCard
  // Notes are for the student only, as in the test room; they are never submitted.
  const [notes, setNotes] = useState('')

  if (!card) return <Unavailable>This cue card could not be loaded. Please refresh the page.</Unavailable>

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-600">
        You have one minute to prepare and may make notes. Then talk about the topic for one to two minutes. Recording
        stops automatically at two minutes.
      </p>

      <div className="rounded-xl border-2 border-navy-900/70 bg-white p-6">
        <p className="text-[17px] font-semibold leading-relaxed text-navy-900">{card.topic}</p>
        <p className="mt-3 text-sm text-ink-600">You should say:</p>
        <ul className="mt-1.5 space-y-1 pl-5 text-[15px] leading-relaxed text-ink-700">
          {card.bullets.map((bullet) => (
            <li key={bullet} className="list-disc">
              {bullet}
            </li>
          ))}
        </ul>
        {card.closing ? <p className="mt-2 text-[15px] leading-relaxed text-ink-700">{card.closing}</p> : null}
      </div>

      <div>
        <label htmlFor="cue-card-notes" className="text-xs font-medium text-ink-500">
          Your notes (not submitted)
        </label>
        <textarea
          id="cue-card-notes"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          rows={3}
          placeholder="Key words for each point…"
          className="mt-1 w-full resize-y rounded-xl border border-hairline bg-white p-3 text-sm text-navy-900 outline-none placeholder:text-ink-400 focus:border-brand-400 focus:ring-4 focus:ring-brand-100"
        />
      </div>

      <AudioRecorder
        preparationSeconds={question.preparationSeconds ?? 60}
        timeLimitSeconds={question.timeLimitSeconds ?? 120}
        disabled={disabled}
        onRecorded={(audio) => onChange({ ...value, audio })}
      />

      {speaking.questions.length > 0 ? (
        <div className="rounded-xl bg-ink-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">
            The examiner may then ask
          </p>
          <ul className="mt-2 space-y-1 text-sm text-ink-700">
            {speaking.questions.map((followUp) => (
              <li key={followUp}>{followUp}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/**
 * Parts 1 and 3: the examiner asks a series of questions. The student keeps
 * one recording running and moves through the questions as they answer, so
 * the whole exchange is assessed together, as it is in the test.
 */
export function IeltsInterviewRenderer({ question, value, onChange, disabled }: RendererProps) {
  const speaking = question.ielts?.kind === 'speaking' ? question.ielts : null
  const questions = speaking?.questions ?? []
  const [current, setCurrent] = useState(0)

  if (!speaking || questions.length === 0) {
    return <Unavailable>These questions could not be loaded. Please refresh the page.</Unavailable>
  }

  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window
  function hear(text: string) {
    if (!canSpeak) return
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.lang = 'en-GB'
    utterance.rate = 0.95
    window.speechSynthesis.speak(utterance)
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-600">
        {speaking.part === 1
          ? 'Answer each question in two or three sentences, as you would to an examiner.'
          : 'Give extended answers: explain, compare, give examples and speculate.'}{' '}
        Start recording, answer the question on screen, then move to the next one. Keep one recording running for the
        whole set.
      </p>

      <div className="rounded-xl border border-hairline bg-white p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">
          Question {current + 1} of {questions.length}
        </p>
        <p className="mt-2 text-lg font-medium leading-relaxed text-navy-900">{questions[current]}</p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setCurrent((index) => Math.max(0, index - 1))}
            disabled={current === 0}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink-600 hover:bg-ink-100 disabled:opacity-40"
          >
            <ChevronLeft className="size-4" aria-hidden />
            Previous
          </button>
          {canSpeak ? (
            <button
              type="button"
              onClick={() => hear(questions[current]!)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50"
            >
              <Volume2 className="size-4" aria-hidden />
              Hear the question
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setCurrent((index) => Math.min(questions.length - 1, index + 1))}
            disabled={current >= questions.length - 1}
            className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-navy-800 disabled:opacity-40"
          >
            Next question
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <AudioRecorder
        preparationSeconds={null}
        timeLimitSeconds={question.timeLimitSeconds ?? 300}
        disabled={disabled}
        onRecorded={(audio) => onChange({ ...value, audio })}
      />

      <details className="rounded-xl border border-hairline p-4 text-sm">
        <summary className="cursor-pointer font-medium text-navy-900">All questions in this set</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-600">
          {questions.map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ol>
      </details>
    </div>
  )
}

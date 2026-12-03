import { z } from 'zod'

/**
 * Plans, maps and labelled diagrams, drawn from data.
 *
 * IELTS Listening asks students to label a map or floor plan with letters, and
 * IELTS Reading asks them to label a diagram with words from the passage. Both
 * need a figure, and a text model cannot draw one. So each item describes its
 * figure as rectangles on a coarse grid, and this module renders that to a
 * self-contained SVG, the same way src/lib/content/charts.ts draws Describe
 * Image figures. The script or passage is written against the same layout,
 * which keeps the two in step.
 *
 * An area's label decides how it is drawn:
 *  - a single capital letter ("C") is a lettered target for map labelling;
 *  - a numbered gap ("{{3}}") is a blank the student fills in;
 *  - anything else is an ordinary name printed inside the area.
 */

const areaLabel = z.string().trim().min(1).max(40)

export const planAreaSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().min(1),
  h: z.number().int().min(1),
  label: areaLabel,
  tone: z.enum(['building', 'room', 'green', 'water', 'path', 'plain']).default('building'),
})

export const planSchema = z.object({
  title: z.string().trim().min(1).max(80),
  /** Grid size, in cells. Areas are placed on whole cells. */
  columns: z.number().int().min(3).max(16),
  rows: z.number().int().min(3).max(12),
  areas: z.array(planAreaSchema).min(2).max(28),
  /** Free-standing text such as a road name or "Main entrance", positioned in cell units. */
  captions: z
    .array(
      z.object({
        x: z.number().min(0),
        y: z.number().min(0),
        text: z.string().trim().min(1).max(32),
      }),
    )
    .max(12)
    .default([]),
  /** Draws a north arrow in the top-right corner. */
  compass: z.boolean().default(false),
})

export type Plan = z.infer<typeof planSchema>
export type PlanArea = z.infer<typeof planAreaSchema>

const LETTER = /^[A-Z]$/
const GAP = /^\{\{(\d+)\}\}$/

export function planLetters(plan: Plan): string[] {
  return plan.areas.map((area) => area.label).filter((label) => LETTER.test(label))
}

export function planGaps(plan: Plan): number[] {
  return plan.areas.flatMap((area) => {
    const match = area.label.match(GAP)
    return match ? [Number.parseInt(match[1]!, 10)] : []
  })
}

/** Throws with a readable message when an area falls outside the grid or a label repeats. */
export function validatePlan(plan: Plan): void {
  plan.areas.forEach((area, index) => {
    if (area.x + area.w > plan.columns || area.y + area.h > plan.rows) {
      throw new Error(
        `Area ${index + 1} ("${area.label}") runs outside the ${plan.columns}×${plan.rows} grid.`,
      )
    }
  })
  const letters = planLetters(plan)
  if (new Set(letters).size !== letters.length) throw new Error('A map letter is used for more than one area.')
  const gaps = planGaps(plan)
  if (new Set(gaps).size !== gaps.length) throw new Error('A numbered gap appears more than once.')
}

// --- drawing ---------------------------------------------------------------------

const WIDTH = 800
const HEIGHT = 520
const TOP = 64
const MARGIN = 28
const INK = '#0f172a'
const MUTED = '#475569'
const FONT = "font-family=\"'Segoe UI', Arial, Helvetica, sans-serif\""

const TONES: Record<PlanArea['tone'], { fill: string; stroke: string }> = {
  building: { fill: '#e8eefc', stroke: '#5b7bd5' },
  room: { fill: '#f8fafc', stroke: '#64748b' },
  green: { fill: '#dcfce7', stroke: '#4ade80' },
  water: { fill: '#dbeafe', stroke: '#60a5fa' },
  path: { fill: '#f1f5f9', stroke: '#cbd5e1' },
  plain: { fill: '#ffffff', stroke: '#94a3b8' },
}

function escape(content: string): string {
  return content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function round(value: number): number {
  return Math.round(value * 10) / 10
}

function wrap(content: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of content.split(/\s+/)) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  if (line) lines.push(line)
  return lines
}

export function renderPlanSvg(plan: Plan): string {
  validatePlan(plan)

  const cell = Math.min((WIDTH - MARGIN * 2) / plan.columns, (HEIGHT - TOP - MARGIN) / plan.rows)
  const gridWidth = cell * plan.columns
  const gridHeight = cell * plan.rows
  const left = (WIDTH - gridWidth) / 2
  const top = TOP + (HEIGHT - TOP - MARGIN - gridHeight) / 2
  const px = (value: number) => round(left + value * cell)
  const py = (value: number) => round(top + value * cell)

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escape(plan.title)}">`,
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`,
    `<text x="${WIDTH / 2}" y="38" ${FONT} font-size="21" font-weight="600" fill="${INK}" text-anchor="middle">${escape(plan.title)}</text>`,
    `<rect x="${round(left)}" y="${round(top)}" width="${round(gridWidth)}" height="${round(gridHeight)}" fill="#fbfdff" stroke="#cbd5e1" stroke-width="1.5"/>`,
  ]

  for (const area of plan.areas) {
    const tone = TONES[area.tone]
    const x = px(area.x)
    const y = py(area.y)
    const w = round(area.w * cell)
    const h = round(area.h * cell)
    const cx = round(x + w / 2)
    const cy = round(y + h / 2)

    parts.push(
      `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="6" fill="${tone.fill}" stroke="${tone.stroke}" stroke-width="1.5"/>`,
    )

    const gap = area.label.match(GAP)
    if (LETTER.test(area.label)) {
      parts.push(
        `<circle cx="${cx}" cy="${cy}" r="15" fill="#ffffff" stroke="${INK}" stroke-width="2"/>`,
        `<text x="${cx}" y="${cy + 6}" ${FONT} font-size="17" font-weight="700" fill="${INK}" text-anchor="middle">${area.label}</text>`,
      )
    } else if (gap) {
      const lineWidth = Math.min(w - 20, 120)
      parts.push(
        `<circle cx="${round(cx - lineWidth / 2 - 4)}" cy="${cy}" r="12" fill="${INK}"/>`,
        `<text x="${round(cx - lineWidth / 2 - 4)}" y="${cy + 5}" ${FONT} font-size="13" font-weight="700" fill="#ffffff" text-anchor="middle">${gap[1]}</text>`,
        `<line x1="${round(cx - lineWidth / 2 + 12)}" y1="${cy + 7}" x2="${round(cx + lineWidth / 2)}" y2="${cy + 7}" stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
      )
    } else {
      const lines = wrap(area.label, Math.max(6, Math.floor(w / 8.5)))
      const lineHeight = 16
      const startY = cy - ((lines.length - 1) * lineHeight) / 2 + 5
      lines.forEach((line, index) => {
        parts.push(
          `<text x="${cx}" y="${round(startY + index * lineHeight)}" ${FONT} font-size="13.5" fill="${INK}" text-anchor="middle">${escape(line)}</text>`,
        )
      })
    }
  }

  for (const caption of plan.captions) {
    parts.push(
      `<text x="${px(caption.x)}" y="${py(caption.y)}" ${FONT} font-size="13" font-style="italic" fill="${MUTED}" text-anchor="middle">${escape(caption.text)}</text>`,
    )
  }

  if (plan.compass) {
    const cx = WIDTH - 44
    const cy = 40
    parts.push(
      `<polygon points="${cx},${cy - 18} ${cx - 8},${cy + 6} ${cx},${cy} ${cx + 8},${cy + 6}" fill="${INK}"/>`,
      `<text x="${cx}" y="${cy + 24}" ${FONT} font-size="13" font-weight="700" fill="${INK}" text-anchor="middle">N</text>`,
    )
  }

  parts.push('</svg>')
  return parts.join('\n')
}

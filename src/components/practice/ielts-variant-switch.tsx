'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import type { IeltsVariant } from '@prisma/client'
import { notify } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

const OPTIONS: Array<{ value: IeltsVariant; label: string }> = [
  { value: 'ACADEMIC', label: 'Academic' },
  { value: 'GENERAL_TRAINING', label: 'General Training' },
]

/** Academic or General Training — decides which Reading and Writing Task 1 content the student is given. */
export function IeltsVariantSwitch({ current }: { current: IeltsVariant | null }) {
  const router = useRouter()
  const [saving, setSaving] = useState<IeltsVariant | null>(null)

  async function choose(variant: IeltsVariant) {
    if (variant === current || saving) return
    setSaving(variant)
    try {
      const response = await fetch('/api/profile/ielts-variant', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variant }),
      })
      if (!response.ok) throw new Error()
      router.refresh()
    } catch {
      notify.error('Could not switch', 'Check your connection and try again.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <div role="radiogroup" aria-label="IELTS test" className="inline-flex rounded-xl border border-hairline bg-white p-1">
      {OPTIONS.map((option) => {
        const active = option.value === current
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => choose(option.value)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors',
              active ? 'bg-navy-900 text-white' : 'text-ink-600 hover:bg-ink-100',
            )}
          >
            {saving === option.value ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null}
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

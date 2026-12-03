import { z } from 'zod'
import { prisma } from '@/lib/db'
import { requireApiUser } from '@/lib/auth/guards'
import { ok, parseJson, route } from '@/lib/http'
import { LIMITS, clientKey, enforceRateLimit } from '@/lib/rate-limit'

export const runtime = 'nodejs'

const variantSchema = z.object({
  variant: z.enum(['ACADEMIC', 'GENERAL_TRAINING']),
})

/**
 * Switches which IELTS the learner is preparing for.
 *
 * Reading and Writing Task 1 differ between Academic and General Training, so
 * this decides which of those tasks practice sessions draw from, and which band
 * table a Reading task is marked against. Nothing already scored is rewritten.
 */
export const PATCH = route(async (request) => {
  const user = await requireApiUser()
  enforceRateLimit(clientKey(request, 'ielts-variant'), LIMITS.general.limit, LIMITS.general.windowMs)

  const { variant } = await parseJson(request, variantSchema)

  await prisma.profile.update({
    where: { userId: user.id },
    data: { ieltsVariant: variant },
  })

  return ok({ variant })
})

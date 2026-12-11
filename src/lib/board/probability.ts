import type { Stage } from '@/lib/stages'

/** Percents the pipeline filter can select. Lost has none. */
export const PROBABILITY_PERCENTS = [20, 40, 60, 80, 100] as const
export type ProbabilityPercent = (typeof PROBABILITY_PERCENTS)[number]
export type ProbabilityFilter = 'all' | ProbabilityPercent

export interface ProbabilityBand {
  percent: ProbabilityPercent
  stages: readonly Stage[]
  /** Short reason, without the percent. */
  reason: string
  /** Filter option: percent and the short reason. */
  label: string
}

export const PROBABILITY_BANDS: readonly ProbabilityBand[] = [
  {
    percent: 20,
    stages: ['Lead'],
    reason: 'Lead. First contact only. Nothing has been proposed yet.',
    label: '20% — Lead. First contact only. Nothing has been proposed yet.',
  },
  {
    percent: 40,
    stages: ['Proposal'],
    reason: 'Proposal. A proposal is with the client.',
    label: '40% — Proposal. A proposal is with the client.',
  },
  {
    percent: 60,
    stages: ['Quote sent'],
    reason: 'Quote sent. A formal quote is with the client.',
    label: '60% — Quote sent. A formal quote is with the client.',
  },
  {
    percent: 80,
    stages: ['Verbal yes'],
    reason: 'Verbal yes. They have said yes. The letter of award or purchase order is still to come.',
    label: '80% — Verbal yes. They have said yes. The letter of award or purchase order is still to come.',
  },
  {
    percent: 100,
    stages: ['LOA/PO', 'Invoiced', 'Paid'],
    reason: 'LOA/PO, Invoiced, or Paid. The work is committed or already billed.',
    label: '100% — LOA/PO, Invoiced, or Paid. The work is committed or already billed.',
  },
]

const bandByStage = new Map<Stage, ProbabilityBand>()
for (const band of PROBABILITY_BANDS) {
  for (const stage of band.stages) bandByStage.set(stage, band)
}

/** Stage-derived probability. Lost, and any unknown stage, has none. */
export function probabilityForStage(stage: Stage): ProbabilityPercent | null {
  return bandByStage.get(stage)?.percent ?? null
}

export function probabilityBand(percent: ProbabilityPercent): ProbabilityBand {
  const band = PROBABILITY_BANDS.find((b) => b.percent === percent)
  if (!band) throw new Error(`Unknown probability ${percent}`)
  return band
}

/**
 * Label for the invoices a pipeline row is already showing.
 * One shared percent shows as "40%". Mixed percents show a short count.
 * Invoices with no probability (Lost) are left out. If none remain, the cell stays blank.
 */
export function formatShownProbability(invoices: { stage: Stage }[]): { text: string; title: string } {
  const percents = invoices
    .map((inv) => probabilityForStage(inv.stage))
    .filter((p): p is ProbabilityPercent => p != null)
  if (!percents.length) return { text: '—', title: '' }

  const unique = new Set(percents)
  if (unique.size === 1) {
    const band = probabilityBand(percents[0])
    return { text: `${band.percent}%`, title: band.reason }
  }

  const parts: string[] = []
  const reasons: string[] = []
  for (const band of PROBABILITY_BANDS) {
    if (!unique.has(band.percent)) continue
    const n = percents.filter((p) => p === band.percent).length
    parts.push(`${n} at ${band.percent}%`)
    reasons.push(band.reason)
  }
  return { text: parts.join(', '), title: reasons.join(' ') }
}

/** True when All is selected, or at least one of these invoices is at that percent. */
export function invoicesMatchProbability(invoices: { stage: Stage }[], probability: ProbabilityFilter): boolean {
  if (probability === 'all') return true
  return invoices.some((inv) => probabilityForStage(inv.stage) === probability)
}

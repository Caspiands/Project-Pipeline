import { describe, expect, it } from 'vitest'
import { STAGES, type Stage } from '@/lib/stages'
import { mockBoardData } from '@/test/mockBoardData'
import { computeTargetBlock, computeTiles } from './calculations'
import { computeFinanceBooked } from './financeBooked'
import { effectiveBoardFilters, filterOpportunityViews } from './filters'
import { computeOpenPipelineViews, DEFAULT_OPEN_PIPELINE_FILTERS } from './openPipeline'
import { opportunitiesToCsv } from './pipelineCsv'
import {
  formatShownProbability,
  invoicesMatchProbability,
  probabilityForStage,
  type ProbabilityPercent,
} from './probability'
import { DEFAULT_FILTERS, type OpportunityInvoice } from './types'
import { computeYoyByAccount } from './yoyAccounts'

const baseInv = mockBoardData.opps[0].invoices[0]

function invoice(id: string, stage: Stage, amount: number): OpportunityInvoice {
  return { ...baseInv, id, stage, amount, revenueYear: 2026, invoiceMonth: null, sortOrder: 0 }
}

function boardWith(deals: { id: string; invoices: OpportunityInvoice[]; probability?: number | null }[]) {
  return {
    ...mockBoardData,
    opps: deals.map((d) => ({
      ...mockBoardData.opps[0],
      id: d.id,
      probability: d.probability ?? null,
      invoices: d.invoices,
    })),
  }
}

describe('probability from invoice stage', () => {
  it('maps each stage to the fixed percent and leaves Lost blank', () => {
    const expected: Record<Stage, ProbabilityPercent | null> = {
      Lead: 20,
      Proposal: 40,
      'Quote sent': 60,
      'Verbal yes': 80,
      'LOA/PO': 100,
      Invoiced: 100,
      Paid: 100,
      Lost: null,
    }
    for (const stage of STAGES) {
      expect(probabilityForStage(stage)).toBe(expected[stage])
    }
  })

  it('shows one percent when every shown invoice shares it, and a count when they differ', () => {
    expect(formatShownProbability([invoice('a', 'Quote sent', 10)])).toEqual({
      text: '60%',
      title: 'Quote sent. A formal quote is with the client.',
    })
    expect(formatShownProbability([invoice('a', 'Proposal', 10), invoice('b', 'Proposal', 20)]).text).toBe('40%')
    expect(
      formatShownProbability([
        invoice('a', 'Proposal', 10),
        invoice('b', 'Proposal', 10),
        invoice('c', 'Verbal yes', 10),
      ]).text,
    ).toBe('2 at 40%, 1 at 80%')
    expect(formatShownProbability([invoice('a', 'Lost', 10)]).text).toBe('—')
    expect(formatShownProbability([invoice('a', 'Lead', 10), invoice('b', 'Lost', 10)]).text).toBe('20%')
  })

  it('ignores a stored deal probability and does not weight the amount', () => {
    const data = boardWith([
      {
        id: 'mix',
        probability: 15,
        invoices: [invoice('a', 'Proposal', 400), invoice('b', 'Verbal yes', 500)],
      },
      { id: 'lead', invoices: [invoice('c', 'Lead', 1000)] },
      { id: 'lost', invoices: [invoice('d', 'Lost', 999)] },
    ])
    const views = filterOpportunityViews(data, { ...DEFAULT_FILTERS, probability: 40 })
    expect(views.map((v) => v.deal.id)).toEqual(['mix'])
    expect(views[0].invoices.map((i) => i.id)).toEqual(['a', 'b'])
    expect(views[0].total).toBe(900)
    expect(formatShownProbability(views[0].invoices).text).toBe('1 at 40%, 1 at 80%')
    expect(invoicesMatchProbability(views[0].invoices, 20)).toBe(false)

    const leadOnly = filterOpportunityViews(data, { ...DEFAULT_FILTERS, probability: 20 })
    expect(leadOnly.map((v) => v.deal.id)).toEqual(['lead'])
    expect(leadOnly[0].total).toBe(1000)
  })
})

describe('probability filter stays on the pipeline pages', () => {
  const stored = { ...DEFAULT_FILTERS, probability: 20 as const, stage: 'Lead' as const }

  it('drops a stored probability and stage off Overview, Review, and the target path', () => {
    for (const path of ['/overview', '/review', '/targets', '/open-pipeline', '/prospects']) {
      const effective = effectiveBoardFilters(stored, path)
      expect(effective.probability).toBe('all')
      expect(effective.stage).toBe('all')
    }
    expect(effectiveBoardFilters(stored, '/pipeline').probability).toBe(20)
    expect(effectiveBoardFilters(stored, '/pipeline').stage).toBe('Lead')
  })

  it('leaves tiles, year on year, finance booked, and the company target on the unweighted figures', () => {
    const data = boardWith([
      { id: 'lead', invoices: [invoice('a', 'Lead', 1_000_000)] },
      { id: 'won', invoices: [invoice('b', 'Invoiced', 250_000)] },
    ])
    const overview = effectiveBoardFilters(stored, '/overview')
    const review = effectiveBoardFilters(stored, '/review')
    expect(computeTiles(data, overview)).toEqual(computeTiles(data, DEFAULT_FILTERS))
    expect(computeTiles(data, review)).toEqual(computeTiles(data, DEFAULT_FILTERS))
    expect(computeYoyByAccount(data, overview)).toEqual(computeYoyByAccount(data, DEFAULT_FILTERS))
    expect(
      filterOpportunityViews(data, overview)
        .map((v) => v.deal.id)
        .sort(),
    ).toEqual(['lead', 'won'])
    expect(computeFinanceBooked(data, 2026).total).toBe(250_000)
    expect(computeTargetBlock(data).booked).toBe(250_000)
    expect(computeTargetBlock(data).target).toBe(7_000_000)
  })

  it('keeps CSV amounts as the invoice figure', () => {
    const data = boardWith([{ id: 'lead', probability: 20, invoices: [invoice('a', 'Lead', 1000)] }])
    const csv = opportunitiesToCsv(data.opps, data)
    const [header, row] = csv.split('\n')
    const cells = row.split(',')
    const valueAt = header.split(',').indexOf('Value (RM)')
    expect(cells[valueAt]).toBe('1000')
  })

  it('on Open pipeline counts only open invoices, so 100% is LOA/PO and the RM total is not scaled', () => {
    const data = boardWith([
      {
        id: 'open-mix',
        invoices: [invoice('p', 'Proposal', 1000), invoice('loa', 'LOA/PO', 2000), invoice('inv', 'Invoiced', 5000)],
      },
      { id: 'invoiced-only', invoices: [invoice('paid', 'Paid', 900)] },
    ])
    const allOpen = computeOpenPipelineViews(data, DEFAULT_OPEN_PIPELINE_FILTERS)
    expect(allOpen.map((v) => v.deal.id)).toEqual(['open-mix'])
    expect(allOpen[0].total).toBe(3000)

    const at100 = computeOpenPipelineViews(data, { ...DEFAULT_OPEN_PIPELINE_FILTERS, probability: 100 })
    expect(at100.map((v) => v.deal.id)).toEqual(['open-mix'])
    expect(at100[0].invoices.map((i) => i.stage)).toEqual(['Proposal', 'LOA/PO'])
    expect(at100[0].total).toBe(3000)

    const at40 = computeOpenPipelineViews(data, { ...DEFAULT_OPEN_PIPELINE_FILTERS, probability: 40 })
    expect(at40[0].total).toBe(3000)
    expect(computeOpenPipelineViews(data, { ...DEFAULT_OPEN_PIPELINE_FILTERS, probability: 20 })).toEqual([])
  })
})

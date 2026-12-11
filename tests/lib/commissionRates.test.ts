import { describe, expect, it } from 'vitest'
import {
  annualScheduleRate,
  annualStandardCommissionRates,
  calculateScheduledCommissions,
  convertCommissionCurrency,
  isCommissionSchedule,
  marginalPurchaseCommission,
} from '@/lib/commissionRates'

function purchase(id: string, acquisitionDate: string, purchaseUsd: number) {
  return { id, acquisitionDate, purchaseUsd, exceptionalRate: null as number | null, invoicedAt: null as string | null }
}

describe('annual commission rates after the threshold', () => {
  const earlier = purchase('earlier', '2026-09-29', 40_000)
  const threshold = purchase('threshold', '2026-10-14', 4_960_000)

  it('applies 7% retroactively to uninvoiced purchases at exactly USD 5,000,000', () => {
    const rates = annualStandardCommissionRates([threshold, earlier])
    expect(rates.get('earlier')).toBe(0.07)
    expect(rates.get('threshold')).toBe(0.07)
  })

  describe('configurable commission schedules', () => {
    const tiers = [
      { threshold: 0, rate: 0.1 },
      { threshold: 100_000, rate: 0.08 },
      { threshold: 500_000, rate: 0.05 },
    ]

    it('uses the rate of the annual total, including the exact threshold', () => {
      expect(annualScheduleRate(tiers, 99_999)).toBe(0.1)
      expect(annualScheduleRate(tiers, 100_000)).toBe(0.08)
      expect(annualScheduleRate(tiers, 500_000)).toBe(0.05)
    })

    it('applies purchase rates to successive portions, including threshold boundaries', () => {
      expect(marginalPurchaseCommission(tiers, 100_000)).toBe(10_000)
      expect(marginalPurchaseCommission(tiers, 600_000)).toBe(47_000)
      expect(marginalPurchaseCommission(tiers, 0)).toBe(0)
    })

    it('requires ascending thresholds from zero and non-increasing rates', () => {
      const effectiveFrom = '2026-01-01'
      expect(isCommissionSchedule({ basis: 'purchase', currency: 'EUR', effectiveFrom, tiers })).toBe(true)
      expect(isCommissionSchedule({ basis: 'annual', currency: 'CHF', effectiveFrom, tiers })).toBe(true)
      expect(isCommissionSchedule({ basis: 'purchase', currency: 'eur', effectiveFrom, tiers })).toBe(false)
      expect(isCommissionSchedule({ basis: 'purchase', currency: 'EUR', effectiveFrom, tiers: tiers.slice(1) })).toBe(false)
      expect(isCommissionSchedule({ basis: 'annual', currency: 'EUR', effectiveFrom: '2026-02-30', tiers })).toBe(false)
      expect(isCommissionSchedule({
        basis: 'purchase',
        currency: 'EUR',
        effectiveFrom,
        tiers: [tiers[0], { threshold: 0, rate: 0.05 }],
      })).toBe(false)
      expect(isCommissionSchedule({
        basis: 'annual',
        currency: 'EUR',
        effectiveFrom,
        tiers: [tiers[0], { threshold: 100_000, rate: 0.11 }],
      })).toBe(false)
    })

    it('uses the annual total retroactively and excludes overridden purchases', () => {
      const purchases = [
        { id: 'first', acquisitionDate: '2026-01-01', purchaseAmount: 50_000, purchaseCurrency: 'EUR',
          commissionBase: 50_000, commissionCurrency: 'EUR', overrideRate: null },
        { id: 'second', acquisitionDate: '2026-02-01', purchaseAmount: 50_000, purchaseCurrency: 'EUR',
          commissionBase: 30_000, commissionCurrency: 'EUR', overrideRate: null },
        { id: 'exception', acquisitionDate: '2026-03-01', purchaseAmount: 1_000_000, purchaseCurrency: 'EUR',
          commissionBase: 100_000, commissionCurrency: 'EUR', overrideRate: 0.02 },
      ]
      const results = calculateScheduledCommissions(
        { basis: 'annual', currency: 'EUR', effectiveFrom: '2026-01-01', tiers }, purchases, amount => amount
      )
      expect(results.get('first')).toMatchObject({ amount: 4000, rate: 0.08, annualQualifyingTotal: 100_000 })
      expect(results.get('second')).toMatchObject({ amount: 2400, rate: 0.08 })
      expect(results.get('exception')).toMatchObject({ amount: 2000, rate: 0.02 })
    })

    it('applies marginal tiers to the converted commission base and converts back', () => {
      const results = calculateScheduledCommissions(
        { basis: 'purchase', currency: 'USD', effectiveFrom: '2026-01-01', tiers },
        [{ id: 'auction', acquisitionDate: '2026-01-01', purchaseAmount: 999_999,
          purchaseCurrency: 'EUR', commissionBase: 300_000, commissionCurrency: 'EUR', overrideRate: null }],
        (amount, from, to) => from === to ? amount : from === 'EUR' ? amount * 2 : amount / 2
      )
      expect(results.get('auction')?.amount).toBe(23_500)
    })

    it('converts through dated USD rates, including reverse and same-currency conversions', () => {
      const rates = new Map([
        ['2026-01-01:EUR:USD', 2],
        ['2026-01-01:CHF:USD', 1.25],
        ['2026-01-02:EUR:USD', 3],
      ])
      expect(convertCommissionCurrency(100, 'EUR', 'CHF', '2026-01-01T10:00:00Z', rates)).toBe(160)
      expect(convertCommissionCurrency(160, 'CHF', 'EUR', '2026-01-01', rates)).toBe(100)
      expect(convertCommissionCurrency(100, 'USD', 'EUR', '2026-01-02', rates)).toBeCloseTo(100 / 3)
      expect(convertCommissionCurrency(100, 'EUR', 'EUR', '2026-01-03', rates)).toBe(100)
    })

    it('does not convert when a dated rate is missing or invalid', () => {
      const rates = new Map([
        ['2026-01-01:EUR:USD', 2],
        ['2026-01-01:CHF:USD', 0],
        ['2026-01-01:GBP:USD', NaN],
      ])
      expect(convertCommissionCurrency(100, 'EUR', 'CHF', '2026-01-01', rates)).toBeNull()
      expect(convertCommissionCurrency(100, 'GBP', 'EUR', '2026-01-01', rates)).toBeNull()
      expect(convertCommissionCurrency(100, 'EUR', 'USD', '2026-01-02', rates)).toBeNull()
    })

    it('does not silently calculate annual rates when a qualifying exchange rate is missing', () => {
      const results = calculateScheduledCommissions(
        { basis: 'annual', currency: 'USD', effectiveFrom: '2026-01-01', tiers },
        [
          { id: 'missing', acquisitionDate: '2026-01-01', purchaseAmount: 100, purchaseCurrency: 'EUR',
            commissionBase: 100, commissionCurrency: 'EUR', overrideRate: null },
          { id: 'override', acquisitionDate: '2026-01-01', purchaseAmount: 100, purchaseCurrency: 'EUR',
            commissionBase: 100, commissionCurrency: 'EUR', overrideRate: 0 },
        ],
        (_amount, from, to) => from === to ? _amount : null
      )
      expect(results.get('missing')).toMatchObject({ amount: null, rate: null, missingExchangeRate: true })
      expect(results.get('override')).toMatchObject({ amount: 0, rate: 0, missingExchangeRate: false })
    })

    it('calculates earlier uninvoiced purchases without including them in the annual total', () => {
      const results = calculateScheduledCommissions(
        { basis: 'annual', currency: 'EUR', effectiveFrom: '2026-06-01', tiers },
        [
          { id: 'earlier', acquisitionDate: '2026-01-01', purchaseAmount: 100_000, purchaseCurrency: 'EUR',
            commissionBase: 100_000, commissionCurrency: 'EUR', overrideRate: null },
          { id: 'later', acquisitionDate: '2026-06-01', purchaseAmount: 10_000, purchaseCurrency: 'EUR',
            commissionBase: 10_000, commissionCurrency: 'EUR', overrideRate: null },
        ],
        amount => amount
      )
      expect(results.get('earlier')).toMatchObject({ amount: 10_000, rate: 0.1, annualQualifyingTotal: 10_000 })
      expect(results.get('later')).toMatchObject({ amount: 1_000, rate: 0.1 })
    })
  })

  it('keeps 8% below the threshold', () => {
    const rates = annualStandardCommissionRates([earlier, { ...threshold, purchaseUsd: 4_959_999 }])
    expect([...rates.values()]).toEqual([0.08, 0.08])
  })

  it.each([
    ['2026-10-13', 0.08],
    ['2026-10-14', 0.07],
    ['2026-10-28', 0.07],
  ])('uses invoice date %s to preserve the correct rate %s', (invoicedAt, expected) => {
    expect(annualStandardCommissionRates([{ ...earlier, invoicedAt }, threshold]).get('earlier')).toBe(expected)
  })

  it('excludes all exceptional rates, including zero, from qualifying purchases', () => {
    const rates = annualStandardCommissionRates([
      earlier,
      { ...threshold, exceptionalRate: 0 },
      { ...purchase('exception', '2026-10-08', 6_400_000), exceptionalRate: 0.03 },
    ])
    expect(rates.get('earlier')).toBe(0.08)
  })

  it('does not count purchases lacking USD conversion toward the threshold', () => {
    expect(annualStandardCommissionRates([earlier, { ...threshold, purchaseUsd: null }]).get('earlier')).toBe(0.08)
  })
})

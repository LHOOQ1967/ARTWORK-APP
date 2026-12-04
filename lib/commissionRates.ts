export const THRESHOLD_USD = 5_000_000
export const STANDARD_RATE = 0.08
export const REDUCED_RATE = 0.07

export type CommissionTier = {
  threshold: number
  rate: number
}

export type CommissionSchedule = {
  basis: 'annual' | 'purchase'
  currency: string
  effectiveFrom: string
  tiers: CommissionTier[]
}

export function isCommissionSchedule(value: unknown): value is CommissionSchedule {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const schedule = value as Record<string, unknown>
  if (
    (schedule.basis !== 'annual' && schedule.basis !== 'purchase') ||
    typeof schedule.currency !== 'string' ||
    !/^[A-Z]{3}$/.test(schedule.currency) ||
    typeof schedule.effectiveFrom !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(schedule.effectiveFrom) ||
    Number.isNaN(Date.parse(`${schedule.effectiveFrom}T00:00:00Z`)) ||
    new Date(`${schedule.effectiveFrom}T00:00:00Z`).toISOString().slice(0, 10) !== schedule.effectiveFrom ||
    !Array.isArray(schedule.tiers) ||
    schedule.tiers.length === 0
  ) return false

  let previousThreshold = -1
  let previousRate = 1
  for (const tier of schedule.tiers) {
    if (typeof tier !== 'object' || tier === null || Array.isArray(tier)) return false
    const { threshold, rate } = tier as Record<string, unknown>
    if (
      typeof threshold !== 'number' ||
      !Number.isFinite(threshold) ||
      threshold <= previousThreshold ||
      typeof rate !== 'number' ||
      !Number.isFinite(rate) ||
      rate < 0 ||
      rate > previousRate
    ) return false
    previousThreshold = threshold
    previousRate = rate
  }
  return schedule.tiers[0].threshold === 0
}

export function annualScheduleRate(tiers: CommissionTier[], qualifyingTotal: number): number {
  let rate = tiers[0].rate
  for (const tier of tiers) {
    if (qualifyingTotal < tier.threshold) break
    rate = tier.rate
  }
  return rate
}

export function marginalPurchaseCommission(tiers: CommissionTier[], amount: number): number {
  return tiers.reduce((commission, tier, index) => {
    const upperBound = tiers[index + 1]?.threshold ?? Infinity
    const tranche = Math.max(0, Math.min(amount, upperBound) - tier.threshold)
    return commission + tranche * tier.rate
  }, 0)
}

export function convertCommissionCurrency(
  amount: number,
  from: string,
  to: string,
  date: string,
  ratesByKey: ReadonlyMap<string, number>
): number | null {
  if (from === to) return amount
  const rateDate = date.slice(0, 10)
  const rateToUsd = (currency: string) =>
    currency === 'USD' ? 1 : ratesByKey.get(`${rateDate}:${currency}:USD`)
  const fromRate = rateToUsd(from)
  const toRate = rateToUsd(to)
  if (
    fromRate === undefined || !Number.isFinite(fromRate) || fromRate <= 0 ||
    toRate === undefined || !Number.isFinite(toRate) || toRate <= 0
  ) return null
  return amount * fromRate / toRate
}

export type ScheduledCommissionPurchase = {
  id: string
  acquisitionDate: string
  purchaseAmount: number
  purchaseCurrency: string
  commissionBase: number | null
  commissionCurrency: string
  overrideRate: number | null
}

export type ScheduledCommissionResult = {
  amount: number | null
  rate: number | null
  annualQualifyingTotal: number | null
  missingExchangeRate: boolean
}

export function calculateScheduledCommissions(
  schedule: CommissionSchedule,
  purchases: ScheduledCommissionPurchase[],
  convert: (amount: number, from: string, to: string, date: string) => number | null
): Map<string, ScheduledCommissionResult> {
  let annualQualifyingTotal: number | null = 0
  if (schedule.basis === 'annual') {
    for (const purchase of purchases) {
      if (purchase.overrideRate !== null) continue
      if (purchase.acquisitionDate.slice(0, 10) < schedule.effectiveFrom) continue
      const converted = convert(
        purchase.purchaseAmount,
        purchase.purchaseCurrency,
        schedule.currency,
        purchase.acquisitionDate
      )
      if (converted === null) {
        annualQualifyingTotal = null
        break
      }
      annualQualifyingTotal += converted
    }
  }

  return new Map(purchases.map((purchase) => {
    const result: ScheduledCommissionResult = {
      amount: null,
      rate: null,
      annualQualifyingTotal: schedule.basis === 'annual' ? annualQualifyingTotal : null,
      missingExchangeRate: false,
    }
    if (purchase.commissionBase === null) return [purchase.id, result]
    if (purchase.overrideRate !== null) {
      result.rate = purchase.overrideRate
      result.amount = purchase.commissionBase * purchase.overrideRate
      return [purchase.id, result]
    }
    if (schedule.basis === 'annual') {
      if (annualQualifyingTotal === null) {
        result.missingExchangeRate = true
        return [purchase.id, result]
      }
      result.rate = annualScheduleRate(schedule.tiers, annualQualifyingTotal)
      result.amount = purchase.commissionBase * result.rate
      return [purchase.id, result]
    }

    const convertedBase = convert(
      purchase.commissionBase,
      purchase.commissionCurrency,
      schedule.currency,
      purchase.acquisitionDate
    )
    if (convertedBase === null) {
      result.missingExchangeRate = true
      return [purchase.id, result]
    }
    const amountInScheduleCurrency = marginalPurchaseCommission(schedule.tiers, convertedBase)
    const amount = convert(
      amountInScheduleCurrency,
      schedule.currency,
      purchase.commissionCurrency,
      purchase.acquisitionDate
    )
    if (amount === null) {
      result.missingExchangeRate = true
      return [purchase.id, result]
    }
    result.amount = amount
    result.rate = purchase.commissionBase === 0 ? schedule.tiers[0].rate : amount / purchase.commissionBase
    return [purchase.id, result]
  }))
}

type CommissionPurchase = {
  id: string
  acquisitionDate: string
  purchaseUsd: number | null
  exceptionalRate: number | null
  invoicedAt: string | null
}

export function annualStandardCommissionRates(purchases: CommissionPurchase[]) {
  const ordered = [...purchases].sort((a, b) => a.acquisitionDate.localeCompare(b.acquisitionDate))
  let qualifyingTotal = 0
  let thresholdDate: string | null = null
  const cumulativeRates = new Map<string, number>()

  for (const purchase of ordered) {
    if (purchase.exceptionalRate === null) qualifyingTotal += purchase.purchaseUsd ?? 0
    if (thresholdDate === null && qualifyingTotal >= THRESHOLD_USD) {
      thresholdDate = purchase.acquisitionDate.slice(0, 10)
    }
    cumulativeRates.set(purchase.id, qualifyingTotal >= THRESHOLD_USD ? REDUCED_RATE : STANDARD_RATE)
  }

  return new Map(ordered.map(purchase => [
    purchase.id,
    thresholdDate !== null &&
    (!purchase.invoicedAt || purchase.invoicedAt >= thresholdDate)
      ? REDUCED_RATE
      : cumulativeRates.get(purchase.id)!,
  ]))
}

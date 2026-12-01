import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'
import { logAuditEvent } from '@/lib/audit'

const EDITOR_ROLES = ['Editor', 'Administrator'] as const
const CURRENCIES = new Set(['CHF', 'EUR', 'USD', 'GBP', 'HKD'])

type InsuranceInput = {
  artworkId: unknown
  amount: unknown
  currency: unknown
}

type InsuranceRecord = {
  artwork_id: string
  insurance_date: string
  amount: number
  currency: string
  created_by: string
}

function isIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
  )
}

function normalizeInsuranceValue(
  value: InsuranceInput,
  insuranceDate: string,
  userId: string
): InsuranceRecord | null {
  const amount = typeof value.amount === 'number' ? value.amount : Number(value.amount)
  const currency = typeof value.currency === 'string' ? value.currency.toUpperCase() : ''

  if (
    typeof value.artworkId !== 'string' ||
    !Number.isFinite(amount) ||
    amount < 0 ||
    !CURRENCIES.has(currency)
  ) {
    return null
  }

  return {
    artwork_id: value.artworkId,
    insurance_date: insuranceDate,
    amount,
    currency,
    created_by: userId,
  }
}

export async function POST(req: NextRequest) {
  const authorization = await requireRole(EDITOR_ROLES)
  if (authorization.response) {
    return authorization.response
  }

  const body = await req.json()
  const insuranceDate = body?.insuranceDate
  const values = body?.values

  if (!isIsoDate(insuranceDate) || !Array.isArray(values) || values.length === 0) {
    return NextResponse.json(
      { error: 'A date and at least one valid insurance value are required.' },
      { status: 400 }
    )
  }

  const normalized = values.map((value) =>
    normalizeInsuranceValue(value, insuranceDate, authorization.userId)
  )

  if (normalized.some((value) => value === null)) {
    return NextResponse.json(
      { error: 'One or more insurance values are invalid.' },
      { status: 400 }
    )
  }

  const validValues = normalized.filter((value): value is InsuranceRecord => value !== null)

  const { supabase } = authorization
  const { data, error } = await supabase
    .from('artwork_insurance_values')
    .upsert(validValues, { onConflict: 'artwork_id,insurance_date' })
    .select('id, artwork_id, insurance_date, amount, currency')

  if (error) {
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'artwork_insurance_value_upsert',
      outcome: 'failure',
      subjectType: 'artwork_insurance_value',
      errorMessage: error.message,
    })
    return NextResponse.json({ error: error.message }, { status: 400 })
  }

  // Keep the artwork's current insurance value in sync with the latest entry.
  const artworkIds = [...new Set(validValues.map((value) => value.artwork_id))]
  for (const artworkId of artworkIds) {
    const { data: latest, error: latestError } = await supabase
      .from('artwork_insurance_values')
      .select('amount, currency')
      .eq('artwork_id', artworkId)
      .order('insurance_date', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (latestError) {
      console.error('LOAD LATEST INSURANCE VALUE ERROR:', latestError)
      return NextResponse.json({ error: latestError.message }, { status: 500 })
    }
    if (!latest) continue
    const { error: updateError } = await supabase
      .from('artworks')
      .update({ insurance_value: latest.amount, insurance_currency: latest.currency })
      .eq('id', artworkId)
    if (updateError) {
      console.error('SYNC ARTWORK INSURANCE VALUE ERROR:', updateError)
      return NextResponse.json({ error: updateError.message }, { status: 500 })
    }
  }

  await logAuditEvent({
    actorId: authorization.userId,
    action: 'artwork_insurance_value_upsert',
    outcome: 'success',
    subjectType: 'artwork_insurance_value',
  })

  return NextResponse.json({ insuranceValues: data ?? [] })
}

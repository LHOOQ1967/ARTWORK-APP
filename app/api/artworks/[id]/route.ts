export const runtime = 'nodejs'

import { NextRequest, NextResponse } from 'next/server'
import { requireRole, requireUser } from '@/lib/apiAuth'
import { logAuditEvent } from '@/lib/audit'
import { supabaseAdmin } from '@/lib/supabaseAdmin'
import { scheduleThumbnailCleanup } from '@/lib/scheduleThumbnailCleanup'

/* =========================================================
   GET /api/artworks/[id]
   ========================================================= */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  if (!id) {
    return NextResponse.json(
      { error: 'Missing artwork id' },
      { status: 400 }
    )
  }

  const authorization = await requireUser()
  if (authorization.response) {
    return authorization.response
  }

  const { supabase } = authorization

  const { data, error } = await supabase
    .from('artworks')
    .select(`
      *,
      artist:artists (
        id,
        first_name,
        last_name,
        year_of_birth,
        year_of_death
      ),
      proposed_by:contacts!artworks_proposed_by_id_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      auction_house:contacts!artworks_auction_contact_id_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      buyer:contacts!artworks_buyer_contact_id_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      destination:contacts!artworks_destination_contact_id_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      location_contact:contacts!artworks_location_contact_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      certificate_location_contact:contacts!artworks_certificate_location_contact_id_fkey (
        id,
        first_name,
        last_name,
        company_name
      ),
      artwork_proposals (
        id,
        proposed_at,
        contact:contacts (
          id,
          first_name,
          last_name,
          company_name
        )
      )
    `)
    .eq('id', id)
    .maybeSingle()

  if (error) {
    console.error('Supabase GET artwork error:', error)
    return NextResponse.json(
      { error: error.message },
      { status: 500 }
    )
  }

  if (!data) {
    return NextResponse.json(
      { error: 'Artwork not found' },
      { status: 404 }
    )
  }

  return NextResponse.json(data)
}

/* =========================================================
   PATCH /api/artworks/[id]
   ========================================================= */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  if (!id) {
    return NextResponse.json(
      { error: 'Missing artwork id' },
      { status: 400 }
    )
  }

  const authorization = await requireRole(['Editor', 'Administrator'])
  if (authorization.response) {
    return authorization.response
  }

  const { supabase } = authorization
  const body = await req.json()

  if (Object.prototype.hasOwnProperty.call(body, 'quality') &&
      body.quality !== null &&
      (typeof body.quality !== 'number' || !Number.isInteger(body.quality) || body.quality < 1 || body.quality > 10)) {
    return NextResponse.json(
      { error: 'Quality must be an integer from 1 to 10, or null' },
      { status: 400 }
    )
  }

  // Optional date for the insurance value history entry (not an artworks column).
  const insuranceDateInput = body.insurance_date
  if (
    insuranceDateInput !== undefined &&
    insuranceDateInput !== null &&
    (typeof insuranceDateInput !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(insuranceDateInput) ||
      Number.isNaN(new Date(`${insuranceDateInput}T00:00:00Z`).getTime()))
  ) {
    return NextResponse.json(
      { error: 'The insurance date must be an ISO date (YYYY-MM-DD)' },
      { status: 400 }
    )
  }

  const editableFields = [
    'title',
    'medium',
    'year_execution',
    'year_execution_start',
    'signature',
    'edition',
    'dimensions',
    'height_cm',
    'width_cm',
    'depth_cm',
    'location_contact_id',
    'location_address_id',
    'destination_address_id',
    'status',
    'quality',
    'priority',
    'asking_price',
    'currency',
    'auctions',
    'auction_contact_id',
    'sale_date',
    'sale_time',
    'auction_link',
    'estimate_low',
    'estimate_high',
    'auction_currency',
    'auction_max_hammer',
    'auction_max_premium',
    'sold_hammer',
    'sold_premium',
    'underbidder',
    'guarantee',
    'buyer_contact_id',
    'destination_contact_id',
    'acquired',
    'date_acquisition',
    'cost_amount',
    'cost_currency',
    'commission_blondeau',
    'purchase_cost',
    'date_proposition',
    'proposed_by_id',
    'view_date',
    'condition',
    'certificate',
    'certificate_location_contact_id',
    'certificate_location_address_id',
    'check_seller',
    'notes',
    'artist_id',
    'insurance_value',
    'insurance_currency',
    'rapport_heritier',
    'rapport_heritier_document_id',
  ] as const

  const updatePayload = Object.fromEntries(
    editableFields
      .filter((field) => Object.prototype.hasOwnProperty.call(body, field))
      .map((field) => [field, body[field]])
  )

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      { error: 'No editable artwork fields were provided' },
      { status: 400 }
    )
  }

  const touchesInsurance =
    Object.prototype.hasOwnProperty.call(body, 'insurance_value') ||
    Object.prototype.hasOwnProperty.call(body, 'insurance_currency')
  let previousInsurance: { insurance_value: number | null; insurance_currency: string | null } | null = null
  if (touchesInsurance) {
    const { data: current, error: currentError } = await supabase
      .from('artworks')
      .select('insurance_value, insurance_currency')
      .eq('id', id)
      .maybeSingle()
    if (currentError) {
      console.error('LOAD CURRENT INSURANCE VALUE ERROR:', currentError)
      return NextResponse.json({ error: currentError.message }, { status: 500 })
    }
    previousInsurance = current
  }

  const { data, error } = await supabase
    .from('artworks')
    .update({
      ...updatePayload,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select()
    .maybeSingle()

  if (error) {
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'artwork_update',
      outcome: 'failure',
      subjectType: 'artwork',
      subjectId: id,
      errorMessage: error.message,
    })
    return NextResponse.json(
      { error: error.message },
      { status: 400 }
    )
  }

  // Record the insurance value history when the value or currency changed.
  if (
    touchesInsurance &&
    data &&
    data.insurance_value != null &&
    (previousInsurance?.insurance_value !== data.insurance_value ||
      previousInsurance?.insurance_currency !== data.insurance_currency)
  ) {
    const currency = typeof data.insurance_currency === 'string' && /^[A-Za-z]{3}$/.test(data.insurance_currency)
      ? data.insurance_currency.toUpperCase()
      : 'EUR'
    const insuranceDate = typeof insuranceDateInput === 'string'
      ? insuranceDateInput
      : new Date().toISOString().slice(0, 10)
    const { error: historyError } = await supabase
      .from('artwork_insurance_values')
      .upsert(
        {
          artwork_id: id,
          insurance_date: insuranceDate,
          amount: data.insurance_value,
          currency,
          created_by: authorization.userId,
        },
        { onConflict: 'artwork_id,insurance_date' }
      )
    if (historyError) {
      console.error('RECORD INSURANCE HISTORY ERROR:', historyError)
      return NextResponse.json(
        { error: 'Artwork saved, but the insurance value history could not be recorded.' },
        { status: 500 }
      )
    }
  }

  await logAuditEvent({
    actorId: authorization.userId,
    action: 'artwork_update',
    outcome: 'success',
    subjectType: 'artwork',
    subjectId: id,
  })

  return NextResponse.json(data)
}

/* =========================================================
   DELETE /api/artworks/[id]
   ========================================================= */


export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params

  if (!id) {
    return NextResponse.json(
      { error: 'Missing artwork id' },
      { status: 400 }
    )
  }

  const authorization = await requireRole(['Editor', 'Administrator'])
  if (authorization.response) {
    return authorization.response
  }

  const { data, error } = await supabaseAdmin
    .from('artworks')
    .delete()
    .eq('id', id)
    .select()

  if (error) {
    console.error('DELETE ARTWORK FAILED', error)
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'artwork_delete',
      outcome: 'failure',
      subjectType: 'artwork',
      subjectId: id,
      errorMessage: error.message,
    })
    return NextResponse.json(
      { error: error.message },
      { status: 400 }
    )
  }

  if (!data || data.length === 0) {
    await logAuditEvent({
      actorId: authorization.userId,
      action: 'artwork_delete',
      outcome: 'failure',
      subjectType: 'artwork',
      subjectId: id,
      errorMessage: 'Artwork not deleted (blocked by constraints or not found)',
    })
    return NextResponse.json(
      { error: 'Artwork not deleted (blocked by constraints or not found)' },
      { status: 404 }
    )
  }

  await logAuditEvent({
    actorId: authorization.userId,
    action: 'artwork_delete',
    outcome: 'success',
    subjectType: 'artwork',
    subjectId: id,
  })

  scheduleThumbnailCleanup()
  return NextResponse.json({ success: true })
}

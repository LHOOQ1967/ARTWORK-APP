import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/apiAuth'

const EDITOR_ROLES = ['Editor', 'Administrator'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Params = { params: Promise<{ id: string }> }

async function changeGroup(request: NextRequest, { params }: Params, remove: boolean) {
  const authorization = await requireRole(EDITOR_ROLES, request)
  if (authorization.response) return authorization.response
  const { id } = await params
  const body: unknown = await request.json().catch(() => null)
  const memberId = body && typeof body === 'object' && 'member_id' in body ? body.member_id : null
  if (!UUID.test(id) || typeof memberId !== 'string' || !UUID.test(memberId) || id === memberId) {
    return NextResponse.json({ error: 'Select two different shipments.' }, { status: 400 })
  }
  const { error } = await authorization.supabase.rpc(
    remove ? 'ungroup_artwork_transport' : 'group_artwork_transports',
    { p_leader_id: id, p_member_id: memberId }
  )
  if (error) {
    if (error.code === '22023') {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    console.error('SHIPMENT GROUP UPDATE FAILED:', error)
    return NextResponse.json({ error: 'Unable to update the shipment group.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

export async function POST(request: NextRequest, params: Params) {
  return changeGroup(request, params, false)
}

export async function DELETE(request: NextRequest, params: Params) {
  return changeGroup(request, params, true)
}

import { NextRequest, NextResponse } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/apiAuth', () => ({ requireRole: mocks.requireRole }))
import { DELETE, POST } from '@/app/api/transports/[id]/group/route'

const leader = '00000000-0000-0000-0000-000000000001'
const member = '00000000-0000-0000-0000-000000000002'
const context = { params: Promise.resolve({ id: leader }) }
const request = (method: string, memberId: unknown) =>
  new NextRequest(`http://localhost/api/transports/${leader}/group`, {
    method, body: JSON.stringify({ member_id: memberId }),
  })

describe('shipment grouping API', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.requireRole.mockResolvedValue({ response: null, supabase: { rpc: mocks.rpc } })
    mocks.rpc.mockResolvedValue({ error: null })
  })

  it('groups and ungroups using atomic database operations', async () => {
    expect((await POST(request('POST', member), context)).status).toBe(200)
    expect(mocks.rpc).toHaveBeenLastCalledWith('group_artwork_transports', {
      p_leader_id: leader, p_member_id: member,
    })
    expect((await DELETE(request('DELETE', member), context)).status).toBe(200)
    expect(mocks.rpc).toHaveBeenLastCalledWith('ungroup_artwork_transport', {
      p_leader_id: leader, p_member_id: member,
    })
  })

  it('rejects unauthorized users and invalid or identical shipment IDs', async () => {
    mocks.requireRole.mockResolvedValueOnce({ response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) })
    expect((await POST(request('POST', member), context)).status).toBe(403)
    expect((await POST(request('POST', leader), context)).status).toBe(400)
    expect((await POST(request('POST', 'invalid'), context)).status).toBe(400)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('shows actionable validation errors without masking database failures', async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'Shipments must have the same known destination and address' } })
    const invalid = await POST(request('POST', member), context)
    expect(invalid.status).toBe(400)
    expect((await invalid.json()).error).toMatch(/same known destination/)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.rpc.mockResolvedValueOnce({ error: { code: 'XX000', message: 'database unavailable' } })
    expect((await POST(request('POST', member), context)).status).toBe(500)
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})

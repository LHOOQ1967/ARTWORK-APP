import { describe, expect, it } from 'vitest'
import { parseQuoteInput, parseTransportInput } from '@/lib/transports'

describe('transport input parsing', () => {
  it('requires an artwork when creating a transport', () => {
    expect(parseTransportInput({}, true)).toBeNull()
    expect(parseTransportInput({ artwork_id: 'a1' }, true)).toEqual({ artwork_id: 'a1' })
  })

  it('rejects invalid dates', () => {
    expect(parseTransportInput({ transport_date: '03/10/2026' }, false)).toBeNull()
    expect(parseTransportInput({ transport_date: '2026-10-03' }, false)).toEqual({
      transport_date: '2026-10-03',
    })
  })

  it('validates packing details without discarding unchecked dimensions', () => {
    expect(parseTransportInput({
      has_crate: false, crate_dimensions: ' 120 x 80 x 50 cm ',
      is_framed: true, framed_dimensions: '100 x 70 cm',
    }, false)).toEqual({
      has_crate: false, crate_dimensions: '120 x 80 x 50 cm',
      is_framed: true, framed_dimensions: '100 x 70 cm',
    })
    expect(parseTransportInput({ has_crate: 'true' }, false)).toBeNull()
    expect(parseTransportInput({ is_framed: 0 }, false)).toBeNull()
  })

  it('accepts and preserves unknown packing states when creating or updating', () => {
    expect(parseTransportInput({
      artwork_id: 'a1', has_crate: null, is_framed: null,
    }, true)).toEqual({ artwork_id: 'a1', has_crate: null, is_framed: null })
    expect(parseTransportInput({
      has_crate: null, is_framed: null, crate_dimensions: '120 x 80 cm',
    }, false)).toEqual({
      has_crate: null, is_framed: null, crate_dimensions: '120 x 80 cm',
    })
  })

  it('accepts a nullable heir condition report flag', () => {
    expect(parseTransportInput({ heir_condition_report: false }, false)).toEqual({ heir_condition_report: false })
    expect(parseTransportInput({ heir_condition_report: null }, false)).toEqual({ heir_condition_report: null })
    expect(parseTransportInput({ heir_condition_report: 'yes' }, false)).toBeNull()
  })

  it('validates quote amount and currency', () => {
    expect(parseQuoteInput({ amount: -1 }, false)).toBeNull()
    expect(parseQuoteInput({ currency: 'XXX' }, false)).toBeNull()
    expect(parseQuoteInput({ amount: '120.5', currency: 'chf' }, true)).toEqual({
      currency: 'CHF',
      amount: 120.5,
    })
  })

  it('accepts HTTP(S) document links and rejects other protocols', () => {
    expect(
      parseQuoteInput({ quote_pdf_url: 'https://onedrive.live.com/share/quote.pdf' }, false)
    ).toEqual({ quote_pdf_url: 'https://onedrive.live.com/share/quote.pdf' })
    expect(parseQuoteInput({ quote_pdf_url: 'javascript:alert(1)' }, false)).toBeNull()
    expect(
      parseTransportInput({ final_invoice_pdf_url: 'https://example.com/invoice.pdf' }, false)
    ).toEqual({ final_invoice_pdf_url: 'https://example.com/invoice.pdf' })
  })
})

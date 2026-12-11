'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase } from '@/lib/supabaseBrowser'
import { formatDisplayDate } from '@/lib/displayDate'

type Entry = {
  id: string
  date: string
  amount: number
  currency: string
  expert: string | null
}

type ExpertContact = {
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

function formatAmount(amount: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 2 }).format(amount)}`
}

function expertLabel(expert: ExpertContact | ExpertContact[] | null | undefined) {
  const contact = Array.isArray(expert) ? expert[0] : expert
  if (!contact) return null
  return contact.company_name || [contact.first_name, contact.last_name].filter(Boolean).join(' ') || null
}

export function ArtworkValueSummary({ artworkId, kind }: {
  artworkId: string
  kind: 'insurance' | 'valuation'
}) {
  const label = kind === 'insurance' ? 'Insurance' : 'Valuation'
  const title = kind === 'insurance' ? 'Insurance value history' : 'Valuation history'
  const key = `${kind}:${artworkId}`
  const [result, setResult] = useState<{ key: string; entries: Entry[]; error?: string } | null>(null)
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        if (kind === 'insurance') {
          const { data, error: queryError } = await supabase
            .from('artwork_insurance_values')
            .select('id, insurance_date, amount, currency')
            .eq('artwork_id', artworkId)
            .order('insurance_date', { ascending: false })
            .order('id')
          if (queryError) throw queryError
          if (active) {
            setResult({
              key,
              entries: (data ?? []).map(row => ({
                id: row.id, date: row.insurance_date, amount: row.amount, currency: row.currency, expert: null,
              })),
            })
          }
        } else {
          const { data, error: queryError } = await supabase
            .from('artwork_valuations')
            .select('id, valuation_date, amount, currency, expert:contacts!artwork_valuations_expert_contact_id_fkey(company_name, first_name, last_name)')
            .eq('artwork_id', artworkId)
            .order('valuation_date', { ascending: false })
            .order('id')
          if (queryError) throw queryError
          if (active) {
            setResult({
              key,
              entries: (data ?? []).map(row => ({
                id: row.id, date: row.valuation_date, amount: row.amount, currency: row.currency,
                expert: expertLabel(row.expert as ExpertContact | ExpertContact[] | null),
              })),
            })
          }
        }
      } catch (cause) {
        console.error(`LOAD ${kind.toUpperCase()} HISTORY FAILED:`, cause)
        if (active) {
          setResult({
            key,
            entries: [],
            error: `Unable to load the ${kind === 'insurance' ? 'insurance value' : 'valuation'} history.`,
          })
        }
      }
    })()
    return () => { active = false }
  }, [artworkId, kind, key])

  useEffect(() => {
    if (open) dialogRef.current?.showModal()
  }, [open])

  const current = result?.key === key ? result : null
  if (current?.error) return <div role="alert" className="no-print" style={{ fontSize: 12 }}>{current.error}</div>
  if (!current || current.entries.length === 0) return null
  const entries = current.entries
  const latest = entries[0]

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '100px 1fr',
        columnGap: 12,
        alignItems: 'baseline',
        marginTop: 2,
      }}
    >
      <div style={{ color: '#777', whiteSpace: 'nowrap' }}>{label}</div>
      <div style={{ minWidth: 0 }}>
        {formatAmount(latest.amount, latest.currency)}
        {' '}({formatDisplayDate(latest.date)}{latest.expert ? `, ${latest.expert}` : ''})
        <button
          type="button"
          className="no-print"
          aria-haspopup="dialog"
          aria-label={`View ${title.toLowerCase()}`}
          style={{
            marginLeft: 8, textDecoration: 'underline', fontSize: 12,
            minHeight: 0, padding: 0, border: 0, background: 'transparent', boxShadow: 'none', fontWeight: 400,
          }}
          onClick={() => setOpen(true)}
        >
          History
        </button>
        {open && createPortal(
          <dialog
            ref={dialogRef}
            aria-label={title}
            onClose={() => setOpen(false)}
            style={{ margin: 'auto', padding: 24, borderRadius: 8, maxWidth: '90vw', maxHeight: '80vh' }}
          >
            <h2 style={{ fontSize: 20 }}>{title}</h2>
            <table style={{ borderSpacing: 12 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Date</th>
                  {kind === 'valuation' && <th style={{ textAlign: 'left' }}>Expert</th>}
                  <th style={{ textAlign: 'right' }}>Value</th>
                </tr>
              </thead>
              <tbody>
                {entries.map(entry => (
                  <tr key={entry.id}>
                    <td>{formatDisplayDate(entry.date)}</td>
                    {kind === 'valuation' && <td>{entry.expert ?? '—'}</td>}
                    <td style={{ textAlign: 'right' }}>{formatAmount(entry.amount, entry.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" autoFocus onClick={() => dialogRef.current?.close()}>Close</button>
          </dialog>,
          document.body)}
      </div>
    </div>
  )
}

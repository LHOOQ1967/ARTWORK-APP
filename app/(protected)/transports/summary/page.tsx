'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useClientFilter } from '@/contexts/ClientFilterContext'
import { formatArtworkYears } from '@/lib/artworkYears'
import { addressLabel, type ContactAddress } from '@/lib/contactAddress'
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import {
  contactLabel, formatShipmentDate, groupShipments, shipmentGroupStatus, STATUSES,
  type ContactRef, type Transport,
} from '@/lib/shipmentPresentation'

function placeLabel(contact: ContactRef | null | undefined, address: Partial<ContactAddress> | null | undefined) {
  return [contactLabel(contact), address ? addressLabel(address) : ''].filter(Boolean).join(' — ')
}

export default function ShipmentSummaryPage() {
  const { matchesClient } = useClientFilter()
  const [transports, setTransports] = useState<Transport[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const response = await fetchWithAuth('/api/transports')
        const payload = await response.json() as { transports?: Transport[]; error?: string }
        if (!response.ok) throw new Error(payload.error ?? 'Unable to load shipments.')
        if (!Array.isArray(payload.transports)) throw new Error('Invalid shipment data received.')
        if (active) setTransports(payload.transports)
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load shipments.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [])

  const groups = useMemo(() => groupShipments(transports)
    .map((group) => {
      const members = group.members.filter((member) => matchesClient(member.artwork_id))
      if (!members.length) return null
      const shared = members.find((member) => member.id === group.id) ?? members[0]
      return {
        ...group,
        members,
        shared,
        status: shipmentGroupStatus(shared, group.members),
        consolidated: group.members.length > 1 || members.some((member) => !!member.group_leader_id),
      }
    })
    .filter((group): group is NonNullable<typeof group> => group !== null)
    .sort((a, b) => {
      const statusDiff = STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status)
      return statusDiff || (b.shared.artwork?.date_acquisition ?? '').localeCompare(a.shared.artwork?.date_acquisition ?? '')
    }), [transports, matchesClient])

  return (
    <div className="space-y-6 p-6 pt-20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Shipment summary</h1>
        <Link className="edit-button" href="/transports">Shipments</Link>
      </div>
      {error ? (
        <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-red-800">{error}</p>
      ) : loading ? (
        <p>Loading…</p>
      ) : groups.length === 0 ? (
        <p className="text-gray-600">No shipments.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b">
                {['Buyer', 'Artist', 'Title, year', 'Current location', 'Destination', 'Status', 'Shipment instructions', 'Shipment date', 'Arrival at destination'].map((heading) => (
                  <th key={heading} scope="col" className="p-3 align-top">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.flatMap((group) => group.members.map((transport) => {
                const artwork = transport.artwork
                const artist = artwork?.artist
                  ? [artwork.artist.first_name, artwork.artist.last_name].filter(Boolean).join(' ')
                  : ''
                const title = [artwork?.title, formatArtworkYears(artwork?.year_execution, artwork?.year_execution_start)].filter(Boolean).join(', ')
                return (
                  <tr key={transport.id} className="border-b">
                    <td className="p-3 align-top">{contactLabel(artwork?.buyer)}</td>
                    <td className="p-3 align-top">{artist || '—'}</td>
                    <td className="p-3 align-top">
                      <Link className="underline" href={`/artworks/print/${transport.artwork_id}`}>{title || 'Untitled artwork'}</Link>
                      {group.consolidated && <p className="text-gray-600">Consolidated shipment</p>}
                    </td>
                    <td className="p-3 align-top">{placeLabel(artwork?.location, artwork?.location_address)}</td>
                    <td className="p-3 align-top font-bold">{placeLabel(transport.destination ?? artwork?.artwork_destination, transport.destination_address ?? artwork?.artwork_destination_address)}</td>
                    <td className="p-3 align-top">{group.status}</td>
                    <td className="p-3 align-top">{formatShipmentDate(group.shared.instruction_date)}</td>
                    <td className="p-3 align-top">{formatShipmentDate(group.shared.transport_date)}</td>
                    <td className="p-3 align-top">{formatShipmentDate(group.shared.arrival_date)}</td>
                  </tr>
                )
              }))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

'use client'

import { useClientFilter } from '@/contexts/ClientFilterContext'
import { getInventoryBuyerOptions, type InventoryBuyer } from '@/lib/inventoryBuyers'
import { useMemo } from 'react'

type Props = {
  artworks: InventoryBuyer[]
  buyerId: string
  setBuyerId: (id: string) => void
}

export function useValuationArtworks<T extends InventoryBuyer & { id: string }>(artworks: T[], buyerId: string) {
  const { matchesClient } = useClientFilter()
  const clientArtworks = useMemo(() => artworks.filter(artwork => matchesClient(artwork.id)), [artworks, matchesClient])
  const effectiveBuyerId = buyerId && clientArtworks.some(artwork => artwork.buyer_contact_id === buyerId) ? buyerId : ''
  const filteredArtworks = useMemo(
    () => clientArtworks.filter(artwork => !effectiveBuyerId || artwork.buyer_contact_id === effectiveBuyerId),
    [clientArtworks, effectiveBuyerId]
  )
  return { clientArtworks, filteredArtworks, effectiveBuyerId }
}

export default function ValuationFilters({ artworks, buyerId, setBuyerId }: Props) {
  const { canSelectClient, clients, selectedClientId, setSelectedClientId } = useClientFilter()
  const buyers = useMemo(() => getInventoryBuyerOptions(artworks), [artworks])

  return (
    <div className="no-print flex flex-wrap gap-4 rounded border bg-gray-50 p-4">
      {canSelectClient && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Client
          <select
            className="rounded border bg-white px-3 py-2"
            value={selectedClientId ?? ''}
            onChange={(event) => {
              setBuyerId('')
              setSelectedClientId(event.target.value || null)
            }}
          >
            <option value="">All clients</option>
            {clients.map((client) => <option key={client.id} value={client.id}>{client.label}</option>)}
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        Buyer
        <select
          className="rounded border bg-white px-3 py-2"
          value={buyerId}
          onChange={(event) => setBuyerId(event.target.value)}
        >
          <option value="">All buyers</option>
          {buyers.map((buyer) => <option key={buyer.id} value={buyer.id}>{buyer.label}</option>)}
        </select>
      </label>
    </div>
  )
}

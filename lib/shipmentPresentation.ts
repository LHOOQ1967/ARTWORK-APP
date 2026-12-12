import { formatArtworkYears } from '@/lib/artworkYears'
import { formatDisplayDate } from '@/lib/displayDate'
import type { ContactAddress } from '@/lib/contactAddress'

export type ContactRef = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

export type Quote = {
  id: string
  transport_id: string
  carrier_contact_id: string | null
  requested_date: string | null
  quote_date: string | null
  amount: number | null
  currency: string
  submitted_to_buyer_date: string | null
  accepted_date: string | null
  quote_pdf_url: string | null
}

export type Transport = {
  id: string
  artwork_id: string
  group_leader_id: string | null
  origin_contact_id: string | null
  destination_contact_id: string | null
  destination_address_id: string | null
  instruction_contact_id: string | null
  instruction_date: string | null
  transport_date: string | null
  arrival_date: string | null
  notes: string | null
  final_invoice_pdf_url: string | null
  has_crate: boolean | null
  crate_dimensions: string | null
  is_framed: boolean | null
  framed_dimensions: string | null
  heir_condition_report?: boolean | null
  image_url: string | null
  heir_condition_report_url?: string | null
  artwork: {
    title: string | null
    year_execution: number | null
    year_execution_start?: number | null
    date_acquisition: string | null
    rapport_heritier?: boolean | null
    destination_contact_id?: string | null
    destination_address_id?: string | null
    artist: { first_name: string | null; last_name: string | null } | null
    buyer: ContactRef | null
    location: ContactRef | null
    location_address: Partial<ContactAddress> | null
    artwork_destination_address: Partial<ContactAddress> | null
    artwork_destination: ContactRef | null
  } | null
  origin: ContactRef | null
  origin_address: Partial<ContactAddress> | null
  destination_address: Partial<ContactAddress> | null
  destination: ContactRef | null
  quotes: Quote[]
}

export type ArtworkOption = {
  id: string
  title: string | null
  year_execution: number | null
  year_execution_start?: number | null
  status: string | null
  location_contact_id: string | null
  destination_contact_id: string | null
  location_address_id: string | null
  destination_address_id: string | null
  artist: { first_name: string | null; last_name: string | null } | null
}

export const STATUSES = [
  'Quote to request', 'Awaiting quote', 'Quote submitted',
  'Quote accepted', 'In transit', 'Delivered',
]

export function contactLabel(contact: ContactRef | null | undefined) {
  if (!contact) return '—'
  return contact.company_name ||
    [contact.first_name, contact.last_name].filter(Boolean).join(' ') ||
    'Unnamed contact'
}

export function artworkLabel(artwork: Transport['artwork'] | ArtworkOption | null) {
  if (!artwork) return 'Unknown artwork'
  const artist = artwork.artist
    ? [artwork.artist.first_name, artwork.artist.last_name].filter(Boolean).join(' ')
    : ''
  const title = [artwork.title, formatArtworkYears(artwork.year_execution, artwork.year_execution_start)].filter(Boolean).join(', ')
  return [artist, title].filter(Boolean).join(' — ') || 'Untitled artwork'
}

export function formatShipmentDate(value: string | null) {
  return value ? formatDisplayDate(value) : '—'
}

export function transportStatus(transport: Transport) {
  if (transport.arrival_date) return 'Delivered'
  if (transport.transport_date || transport.instruction_date) return 'In transit'
  if (transport.quotes.some((quote) => quote.accepted_date)) return 'Quote accepted'
  if (transport.quotes.some((quote) => quote.submitted_to_buyer_date)) return 'Quote submitted'
  if (transport.quotes.length > 0) return 'Awaiting quote'
  return 'Quote to request'
}

export function shipmentGroupStatus(main: Transport, members: Transport[]) {
  return transportStatus({ ...main, quotes: members.flatMap((member) => member.quotes) })
}

export function shipmentDestination(transport: Transport) {
  return transport.destination_contact_id
    ? { contact: transport.destination_contact_id, address: transport.destination_address_id ?? null }
    : {
        contact: transport.artwork?.destination_contact_id ?? null,
        address: transport.artwork?.destination_address_id ?? null,
      }
}

export function groupShipments(transports: Transport[]) {
  const groups = new Map<string, Transport[]>()
  for (const transport of transports) {
    const id = transport.group_leader_id ?? transport.id
    groups.set(id, [...(groups.get(id) ?? []), transport])
  }
  return [...groups.entries()].map(([id, members]) => {
    return { id, members }
  })
}

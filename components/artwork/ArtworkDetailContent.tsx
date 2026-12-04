
'use client'

import { artworkYearError, formatArtworkYears } from '@/lib/artworkYears'
import { artworkStatusChange } from '@/lib/artworkStatus'

import { useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { artworkNavigationUrl } from '@/lib/factsheetNavigation'
import { useEditMode } from '@/contexts/EditModeContext'
import { useClientFilter } from '@/contexts/ClientFilterContext'
import { supabase } from '@/lib/supabaseBrowser'
import { ArtworkSection } from './ArtworkSection'
import { QualityHistory, QualitySelect } from './ArtworkQuality'
import type { PremiumPair } from './AuctionPremiumFields'
import ImageUploader from '@/components/ImageUploader'
import ArtworkDocumentUploader from './ArtworkDocumentUploader'
import BlondeauSheetImporter from './BlondeauSheetImporter'
import DocumentVisibilityFields from './DocumentVisibilityFields'
import DocumentCategorySelect from './DocumentCategorySelect'
import { groupDocumentLinks, isDocumentCategory, saveDocumentLinkCategory, type DocumentCategory } from '@/lib/documentCategory'
import {
  DEFAULT_DOCUMENT_ACCESS,
  parseDocumentAccess,
  saveDocumentVisibility,
  type DocumentAccess,
  type DocumentClientOption,
} from '@/lib/documentVisibility'
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core'
import {
  SortableContext,
  verticalListSortingStrategy,
  rectSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable'
import { SortableImage } from '@/components/SortableImage'
import { SortableDocument } from '@/components/SortableDocument'
import { canReorderArtworkDocument, sortArtworkDocuments } from '@/lib/artworkDocumentOrder'
import { privateImageUrl } from '@/lib/privateImageUrl'
import type {
  ArtworkWithRelations,
  ArtworkProposal,
  ArtworkDocument,
} from '@/app/(protected)/types/artwork'

const DOCUMENT_LABEL_SUGGESTIONS = [
  'Fiche Blondeau',
  'Facture',
  'Facture Commission',
  'Certificat',
  'Condition Report Héritier',
  'Résultat ventes',
  'Dossier One Drive',
]

const NEW_DOCUMENT_LABEL_DATALIST_ID = 'new-document-label-suggestions'

function isUUID(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value
  )
}

function Spinner({
  size = 16,
  color = '#ffffff',
}: {
  size?: number
  color?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 50 50"
      aria-hidden="true"
      style={{ display: 'block' }}
    >
      <circle
        cx="25"
        cy="25"
        r="20"
        fill="none"
        stroke="rgba(255,255,255,0.25)"
        strokeWidth="5"
      />
      <path
        d="M25 5a20 20 0 0 1 20 20"
        fill="none"
        stroke={color}
        strokeWidth="5"
        strokeLinecap="round"
      >
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="0 25 25"
          to="360 25 25"
          dur="0.8s"
          repeatCount="indefinite"
        />
      </path>
    </svg>
  )
}

function normalizeArtwork(a: any) {
  if (!a) return a

  return {
    ...a,
    estimate_low:
      a.estimate_low !== null && a.estimate_low !== ''
        ? Number(a.estimate_low)
        : null,
    estimate_high:
      a.estimate_high !== null && a.estimate_high !== ''
        ? Number(a.estimate_high)
        : null,
    cost_amount:
      a.cost_amount !== null && a.cost_amount !== ''
        ? Number(a.cost_amount)
        : null,
    sold_hammer:
      a.sold_hammer !== null && a.sold_hammer !== ''
        ? Number(a.sold_hammer)
        : null,
    sold_premium:
      a.sold_premium !== null && a.sold_premium !== ''
        ? Number(a.sold_premium)
        : null,
    auction_max_hammer:
      a.auction_max_hammer !== null && a.auction_max_hammer !== ''
        ? Number(a.auction_max_hammer)
        : null,
    auction_max_premium:
      a.auction_max_premium !== null && a.auction_max_premium !== ''
        ? Number(a.auction_max_premium)
        : null,
    commission_blondeau:
      a.commission_blondeau !== null && a.commission_blondeau !== ''
        ? Number(a.commission_blondeau)
        : null,
    height_cm:
      a.height_cm !== null && a.height_cm !== '' ? Number(a.height_cm) : null,
    width_cm:
      a.width_cm !== null && a.width_cm !== '' ? Number(a.width_cm) : null,
    depth_cm:
      a.depth_cm !== null && a.depth_cm !== '' ? Number(a.depth_cm) : null,
  }
}


function logSupabaseError(context: string, error: any) {
  if (!error) return

  console.error(context, {
    raw: error,
    json:
      typeof error === 'object'
        ? JSON.parse(JSON.stringify(error))
        : error,
    message: error?.message ?? null,
    details: error?.details ?? null,
    hint: error?.hint ?? null,
    code: error?.code ?? null,
    status: error?.status ?? null,
    name: error?.name ?? null,
  })
}

function updateArtworkAfterBlondeauImport(
  fields: Partial<ArtworkWithRelations>,
  documents: ArtworkDocument[],
  setArtwork: Dispatch<SetStateAction<ArtworkWithRelations | null>>,
  originalArtworkRef: MutableRefObject<ArtworkWithRelations | null>
) {
  setArtwork(previous => previous
    ? normalizeArtwork({ ...previous, ...fields, documents: [...(previous.documents ?? []), ...documents] })
    : previous)
  const original = originalArtworkRef.current
  if (original) {
    originalArtworkRef.current = normalizeArtwork({
      ...original,
      ...fields,
      documents: [...(original.documents ?? []), ...documents],
    })
  }
}


const ARTWORK_EDIT_DRAFT_VERSION = 1

function getArtworkEditDraftKey(artworkId: string) {
  return `artmuse_artwork_edit_draft_${artworkId}`
}

function safeStringify(value: unknown) {
  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

function hasArtworkEditDraftChanged(
  current: ArtworkWithRelations | null,
  original: ArtworkWithRelations | null
) {
  if (!current || !original) return false

  return safeStringify(current) !== safeStringify(original)
}

export default function ArtworkDetailContent({
  artworkId,
  isEditMode,
}: {
  artworkId: string
  isEditMode: boolean
}) {
  const id = decodeURIComponent(artworkId || '')
  const router = useRouter()
  const returnTo = useSearchParams()?.get('returnTo')
  const { isEditing, setIsEditing } = useEditMode()
  const { selectedClient } = useClientFilter()

const originalArtworkRef = useRef<ArtworkWithRelations | null>(null)
const draftSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
const hasLoadedArtworkRef = useRef(false)


  const [artwork, setArtwork] = useState<ArtworkWithRelations | null>(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [premiumPending, setPremiumPending] = useState({ suggestion: false, result: false })
  const calculatingPremium = premiumPending.suggestion || premiumPending.result
  const handlePremiumPending = (pair: PremiumPair, pending: boolean) =>
    setPremiumPending(previous => previous[pair] === pending ? previous : { ...previous, [pair]: pending })
  const [deleting, setDeleting] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const [error, setError] = useState<string | null>(null)
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null)
  const [openImage, setOpenImage] = useState<string | null>(null)

  const [newDocLabel, setNewDocLabel] = useState('')
  const [newDocUrl, setNewDocUrl] = useState('')
  const [uploadingDoc, setUploadingDoc] = useState(false)
  const [pendingUploadCount, setPendingUploadCount] = useState(0)
  const [newDocAccess, setNewDocAccess] = useState<DocumentAccess>(DEFAULT_DOCUMENT_ACCESS)
  const [newDocCategory, setNewDocCategory] = useState<DocumentCategory>('general')
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([])
  const [bulkCategory, setBulkCategory] = useState<DocumentCategory>('general')
  const [bulkAccess, setBulkAccess] = useState<DocumentAccess>(DEFAULT_DOCUMENT_ACCESS)
  const [categorizing, setCategorizing] = useState(false)
  const [categoryError, setCategoryError] = useState('')
  const documentClients = useMemo(() => {
    const options = new Map<string, DocumentClientOption>()
    for (const proposal of artwork?.artwork_proposals ?? []) {
      const contact = proposal.contact ?? proposal.proposedTo
      const contactId = contact?.id ?? proposal.contact_id
      if (contactId) options.set(contactId, {
        id: contactId,
        label: contact?.company_name ||
          [contact?.first_name, contact?.last_name].filter(Boolean).join(' ') || proposal.contact_label || 'Client',
      })
    }
    if (artwork?.buyer_contact_id) {
      const buyer = artwork.buyer
      options.set(artwork.buyer_contact_id, {
        id: artwork.buyer_contact_id,
        label: buyer?.company_name ||
          [buyer?.first_name, buyer?.last_name].filter(Boolean).join(' ') || 'Artwork buyer',
      })
    }
    return [...options.values()].sort((a, b) => a.label.localeCompare(b.label))
  }, [artwork?.artwork_proposals, artwork?.buyer_contact_id, artwork?.buyer])
  
  const [isAddingProposal, setIsAddingProposal] = useState(false)

  
const draftKey = useMemo(() => {
  return id ? getArtworkEditDraftKey(id) : ''
}, [id])

  useEffect(() => {
    setIsEditing(isEditMode)
  }, [isEditMode, setIsEditing])

  const setArtworkNonNull = (
    updater: React.SetStateAction<ArtworkWithRelations>
  ) => {
    setArtwork((prev) => {
      if (!prev) return prev
      return typeof updater === 'function' ? updater(prev) : updater
    })
  }


useEffect(() => {
  if (!id) {
    setLoading(false)
    setArtwork(null)
    setError('Missing artwork id')
    return
  }

  if (!isUUID(id)) {
    setLoading(false)
    setArtwork(null)
    setError('Invalid artwork id')
    return
  }

  let isMounted = true

  const loadArtwork = async () => {
    try {
      setLoading(true)
      setError(null)

      // 1) artwork principal
      const { data: artworkRow, error: artworkError } = await supabase
        .from('artworks')
        .select('*')
        .eq('id', id)
        .single()

      if (!isMounted) return

      if (artworkError) {
        logSupabaseError('LOAD ARTWORK ROW FAILED', artworkError)
        setError('Failed to load artwork')
        setArtwork(null)
        return
      }

      if (!artworkRow) {
        setError('Artwork not found')
        setArtwork(null)
        return
      }

      // 2) relations par IDs
      const [
        artistRes,
        proposedByRes,
        locationRes,
        buyerRes,
        destinationRes,
        certificateLocationRes,
        auctionHouseRes,
        documentsRes,
        proposalsRes,
      ] = await Promise.all([
        artworkRow.artist_id
          ? supabase
              .from('artists')
              .select('id, first_name, last_name')
              .eq('id', artworkRow.artist_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.proposed_by_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.proposed_by_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.location_contact_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.location_contact_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.buyer_contact_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.buyer_contact_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.destination_contact_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.destination_contact_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.certificate_location_contact_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.certificate_location_contact_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        artworkRow.auction_contact_id
          ? supabase
              .from('contacts')
              .select('id, company_name, first_name, last_name')
              .eq('id', artworkRow.auction_contact_id)
              .single()
          : Promise.resolve({ data: null, error: null }),

        supabase
          .from('documents')
          .select('id, artwork_id, document_type, url, label, position, storage_provider, legacy_url, file_name, mime_type, size_bytes, visibility, recipient_contact_id, link_category')
          .eq('artwork_id', artworkRow.id)
          .order('position', { ascending: true }),

        supabase
          .from('artwork_proposals')
          .select(`
            id,
            proposed_at,
            contact:contacts (
              id,
              company_name,
              first_name,
              last_name
            )
          `)
          .eq('artwork_id', artworkRow.id),
      ])

      if (!isMounted) return

      // Logs utiles si une relation casse
      if (artistRes.error) logSupabaseError('LOAD ARTIST FAILED', artistRes.error)
      if (proposedByRes.error) logSupabaseError('LOAD PROPOSED BY FAILED', proposedByRes.error)
      if (locationRes.error) logSupabaseError('LOAD LOCATION FAILED', locationRes.error)
      if (buyerRes.error) logSupabaseError('LOAD BUYER FAILED', buyerRes.error)
      if (destinationRes.error) logSupabaseError('LOAD DESTINATION FAILED', destinationRes.error)
      if (certificateLocationRes.error) {
        logSupabaseError('LOAD CERTIFICATE LOCATION FAILED', certificateLocationRes.error)
      }
      if (auctionHouseRes.error) {
        logSupabaseError('LOAD AUCTION HOUSE FAILED', auctionHouseRes.error)
      }
      if (documentsRes.error) logSupabaseError('LOAD DOCUMENTS FAILED', documentsRes.error)
      if (proposalsRes.error) logSupabaseError('LOAD PROPOSALS FAILED', proposalsRes.error)

      const normalizedProposals =
        (proposalsRes.data ?? []).map((p: any) => ({
          id: p.id,
          proposed_at: p.proposed_at,
          contact: Array.isArray(p.contact) ? p.contact[0] : p.contact,
        })) ?? []



const documents = (documentsRes.data ?? []) as ArtworkDocument[]

      const commissionResponse = await fetch('/api/commissions')
      const commissionPayload = (await commissionResponse.json()) as {
        calculatedCommissions?: Record<string, number | null>
      }
      const hasCalculatedCommission = Object.hasOwn(
        commissionPayload.calculatedCommissions ?? {},
        artworkRow.id
      )

const rapportHeritierDocument =
  documents.find((d) => d.id === artworkRow.rapport_heritier_document_id) ?? null

const fullArtwork = normalizeArtwork({
  ...artworkRow,
  artist: artistRes.data ?? null,
  proposedBy: proposedByRes.data ?? null,
  location: locationRes.data ?? null,
  buyer: buyerRes.data ?? null,
  destination: destinationRes.data ?? null,
  certificateLocation: certificateLocationRes.data ?? null,
  auction_house: auctionHouseRes.data ?? null,
  documents,
  rapport_heritier: artworkRow.rapport_heritier ?? false,
  rapport_heritier_document_id: artworkRow.rapport_heritier_document_id ?? null,
  rapport_heritier_document: rapportHeritierDocument,
  artwork_proposals: normalizedProposals,
  ...(hasCalculatedCommission
    ? { calculated_commission: commissionPayload.calculatedCommissions![artworkRow.id] }
    : {}),
})




originalArtworkRef.current = fullArtwork
hasLoadedArtworkRef.current = true

// ✅ Si on est en mode édition, on restaure un brouillon éventuel
if (isEditMode && draftKey) {
  try {
    const rawDraft = sessionStorage.getItem(draftKey)

    if (rawDraft) {
      const parsed = JSON.parse(rawDraft)

      if (
        parsed &&
        parsed.version === ARTWORK_EDIT_DRAFT_VERSION &&
        parsed.artwork &&
        parsed.artwork.id === fullArtwork.id
      ) {
        console.log('[ARTWORK_DETAIL] draft restored =', parsed)

        setArtwork({
          ...fullArtwork,
          ...parsed.artwork,
          documents: fullArtwork.documents,
          rapport_heritier_document: fullArtwork.rapport_heritier_document,
        })

        setNewDocLabel(parsed.newDocLabel ?? '')
        setNewDocUrl(parsed.newDocUrl ?? '')
        if (isDocumentCategory(parsed.newDocCategory)) setNewDocCategory(parsed.newDocCategory)
        const accessResult = parseDocumentAccess(parsed.newDocAccess ?? {})
        if ('error' in accessResult) {
          setError('The saved document visibility is invalid. Select it again before adding the link.')
        } else {
          setNewDocAccess(accessResult.access)
        }

        return
      }
    }
  } catch (error) {
    console.error('[ARTWORK_DETAIL] impossible de restaurer le brouillon', error)
  }
}

setArtwork(fullArtwork)

    } catch (err) {
      if (!isMounted) return
      console.error('Unexpected error loading artwork:', err)
      setError('Unexpected error while loading artwork')
      setArtwork(null)
    } finally {
      if (isMounted) {
        setLoading(false)
      }
    }
  }

  loadArtwork()

  return () => {
    isMounted = false
  }
}, [id, isEditMode, draftKey, reloadKey])


// ✅ Autosave du brouillon pendant l'édition
useEffect(() => {
  if (!draftKey) return
  if (!isEditing) return
  if (!hasLoadedArtworkRef.current) return
  if (!artwork) return
  if (saving || deleting) return

  const hasChanged =
    hasArtworkEditDraftChanged(artwork, originalArtworkRef.current) ||
    newDocLabel.trim().length > 0 ||
    newDocUrl.trim().length > 0

  if (!hasChanged) {
    return
  }

  if (draftSaveTimeoutRef.current) {
    clearTimeout(draftSaveTimeoutRef.current)
  }

  draftSaveTimeoutRef.current = setTimeout(() => {
    try {
      const draft = {
        version: ARTWORK_EDIT_DRAFT_VERSION,
        savedAt: new Date().toISOString(),
        artworkId: artwork.id,
        artwork,
        newDocLabel,
        newDocUrl,
        newDocAccess,
        newDocCategory,
      }

      sessionStorage.setItem(draftKey, JSON.stringify(draft))
      console.log('[ARTWORK_DETAIL] draft saved')
    } catch (error) {
      console.error('[ARTWORK_DETAIL] impossible de sauvegarder le brouillon', error)
    }
  }, 500)

  return () => {
    if (draftSaveTimeoutRef.current) {
      clearTimeout(draftSaveTimeoutRef.current)
    }
  }
}, [
  artwork,
  newDocLabel,
  newDocUrl,
  newDocAccess,
  newDocCategory,
  draftKey,
  isEditing,
  saving,
  deleting,
])


// ✅ Avertissement si refresh / fermeture de l'onglet avec modifications non sauvegardées
useEffect(() => {
  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!isEditing) return
    if (!artwork) return
    if (saving || deleting) return

    const hasChanged =
      hasArtworkEditDraftChanged(artwork, originalArtworkRef.current) ||
      newDocLabel.trim().length > 0 ||
      newDocUrl.trim().length > 0

    if (!hasChanged) return

    event.preventDefault()
    event.returnValue = ''
  }

  window.addEventListener('beforeunload', handleBeforeUnload)

  return () => {
    window.removeEventListener('beforeunload', handleBeforeUnload)
  }
}, [
  artwork,
  newDocLabel,
  newDocUrl,
  isEditing,
  saving,
  deleting,
])


  async function saveArtwork() {
    if (!artwork?.id || saving || deleting || uploadingDoc || categorizing) return
    if (calculatingPremium) {
      setError('Complete the buyer premium calculation or switch off Auto to enter both amounts manually before saving.')
      return
    }
    const yearError = artworkYearError(artwork.year_execution_start, artwork.year_execution)
    if (yearError) {
      setError(yearError)
      return
    }
    if (pendingUploadCount > 0) {
      const proceed = window.confirm(
        pendingUploadCount === 1
          ? 'A file was added but has not been uploaded yet. It will not be attached to the artwork. Save anyway without it?'
          : `${pendingUploadCount} files were added but have not been uploaded yet. They will not be attached to the artwork. Save anyway without them?`
      )
      if (!proceed) return
    }

    try {
      setSaving(true)
      setError(null)
      setSaveSuccess(null)

      
const payload = {
  title: artwork.title,
  medium: artwork.medium,
  signature: artwork.signature,
  edition: artwork.edition,
  year_execution: artwork.year_execution,
  year_execution_start: artwork.year_execution_start ?? null,

  location_contact_id: artwork.location_contact_id,
  location_address_id: artwork.location_address_id ?? null,
  destination_address_id: artwork.destination_address_id ?? null,
  status: artwork.status,
  quality: artwork.quality ?? null,
  priority: artwork.priority,

  asking_price: artwork.asking_price,
  currency: artwork.currency,

  auctions: artwork.auctions,
  auction_contact_id: artwork.auction_contact_id,
  sale_date: artwork.sale_date,
  sale_time: artwork.sale_time,
  auction_link: artwork.auction_link,
  estimate_low: artwork.estimate_low,
  estimate_high: artwork.estimate_high,
  auction_max_hammer: artwork.auction_max_hammer,
  auction_max_premium: artwork.auction_max_premium,
  auction_currency: artwork.auction_currency,
  lot: artwork.lot,
  sold_hammer: artwork.sold_hammer,
  sold_premium: artwork.sold_premium,
  underbidder: artwork.underbidder,
  guarantee: artwork.guarantee,

  // ✅ ACQUISITION
  acquired: Boolean(artwork.acquired),
  buyer_contact_id: artwork.buyer_contact_id,
  date_acquisition: artwork.date_acquisition,
  cost_amount: artwork.cost_amount,
  cost_currency: artwork.cost_currency,
  ...(artwork.calculated_commission === undefined
    ? { commission_blondeau: artwork.commission_blondeau }
    : {}),
  purchase_cost: artwork.purchase_cost,
  destination_contact_id: artwork.destination_contact_id,
  
  rapport_heritier: artwork.rapport_heritier ?? false,
  rapport_heritier_document_id: artwork.rapport_heritier_document_id ?? null,


  date_proposition: artwork.date_proposition,
  proposed_by_id: artwork.proposed_by_id,

  view_date: artwork.view_date,
  condition: artwork.condition,
  certificate: artwork.certificate,
  certificate_location_contact_id: artwork.certificate_location_contact_id,
  certificate_location_address_id: artwork.certificate_location_address_id ?? null,
  check_seller: artwork.check_seller,
  notes: artwork.notes,

  artist_id: artwork.artist_id,

  insurance_value: artwork.insurance_value,
  insurance_currency: artwork.insurance_currency,

  height_cm: artwork.height_cm || null,
  width_cm: artwork.width_cm || null,
  depth_cm: artwork.depth_cm || null,
}

const proposalCount =
  artwork.artwork_proposals?.length ?? 0

if (proposalCount === 0) {
  const proceed = window.confirm(
    'This proposal does not have a "Proposed to". Are you sure you want to save it anyway?'
  )

  if (!proceed) {
    setSaving(false)
    return
  }
}
      const { error } = await supabase
        .from('artworks')
        .update(payload)
        .eq('id', artwork.id)

      if (error) {
        logSupabaseError('UPDATE ARTWORK FAILED', error)
        setError('Failed to update artwork')
        return
      }

      const previousInsurance = originalArtworkRef.current
      if (
        artwork.insurance_value != null &&
        (artwork.insurance_value !== previousInsurance?.insurance_value ||
          artwork.insurance_currency !== previousInsurance?.insurance_currency)
      ) {
        const currency = /^[A-Za-z]{3}$/.test(artwork.insurance_currency ?? '')
          ? (artwork.insurance_currency ?? '').toUpperCase()
          : 'EUR'
        const insuranceDate = artwork.insurance_date || new Date().toISOString().slice(0, 10)
        const { error: historyError } = await supabase
          .from('artwork_insurance_values')
          .upsert(
            { artwork_id: artwork.id, insurance_date: insuranceDate, amount: artwork.insurance_value, currency },
            { onConflict: 'artwork_id,insurance_date' }
          )
        if (historyError) {
          logSupabaseError('RECORD INSURANCE HISTORY FAILED', historyError)
          setError('Artwork saved, but the insurance value history could not be recorded.')
          return
        }
      }


try {
  if (draftKey) {
    sessionStorage.removeItem(draftKey)
  }
} catch (error) {
  console.error('[ARTWORK_DETAIL] impossible de supprimer le brouillon', error)
}

originalArtworkRef.current = artwork

setIsEditing(false)
setSaveSuccess('Modifications enregistrées. Ouverture de la fiche…')

try {
  if (draftKey) {
    sessionStorage.removeItem(draftKey)
  }
} catch (error) {
  console.error('[ARTWORK_DETAIL] impossible de supprimer le brouillon après delete', error)
}

await new Promise(resolve => setTimeout(resolve, 450))
router.push(artworkNavigationUrl(`/artworks/print/${artwork.id}`, returnTo))

    } catch (err) {
      console.error('Unexpected save error:', err)
      setError('Unexpected error while saving artwork')
    } finally {
      setSaving(false)
    }
  }

  async function addProposal(contactId: string, proposedAt?: string | null) {
    if (!artwork?.id) return
    if (!contactId || contactId.trim() === '') {
      alert('Please select a contact')
      return
    }
    if (isAddingProposal) return

    setIsAddingProposal(true)

    try {
      const payload: {
        artwork_id: string
        contact_id: string
        proposed_at?: string
      } = {
        artwork_id: artwork.id,
        contact_id: contactId,
      }

      if (proposedAt) {
        payload.proposed_at = proposedAt
      }

      const { error } = await supabase.from('artwork_proposals').insert(payload)

      if (error) {
        console.info('Proposal already exists or insert ignored')
      }

      const { data: proposals } = await supabase
        .from('artwork_proposals')
        .select(`
          id,
          proposed_at,
          contact:contacts (
            id,
            company_name,
            first_name,
            last_name
          )
        `)
        .eq('artwork_id', artwork.id)

      const normalizedProposals =
        (proposals ?? []).map((p: any) => ({
          id: p.id,
          proposed_at: p.proposed_at,
          contact: Array.isArray(p.contact) ? p.contact[0] : p.contact,
        })) ?? []

      setArtwork((prev) =>
        prev
          ? {
              ...prev,
              artwork_proposals: normalizedProposals,
            }
          : prev
      )
    } finally {
      setIsAddingProposal(false)
    }
  }

  async function removeProposal(proposalId: string) {
    const confirmed = confirm('Remove this proposal?')
    if (!confirmed) return

    const { data, error } = await supabase
      .from('artwork_proposals')
      .delete()
      .eq('id', proposalId)
      .select()

    if (error) {
      console.error('Remove proposal failed:', error)
      alert('Failed to remove proposal')
      return
    }

    if (!data || data.length === 0) {
      alert('Proposal could not be removed (permission denied)')
      return
    }

    setArtwork((prev) => {
      if (!prev) return prev

      const proposals = (prev.artwork_proposals ?? []) as ArtworkProposal[]

      return {
        ...prev,
        artwork_proposals: proposals.filter((p) => p.id !== proposalId),
      }
    })
  }




const addDocument = async (e?: React.MouseEvent<HTMLButtonElement>) => {
  e?.preventDefault?.()

  if (!artwork?.id) {
    console.error('ADD DOCUMENT ABORT: missing artwork.id')
    alert('Missing artwork id')
    return
  }

  const label = newDocLabel.trim()
  const url = newDocUrl.trim()
  const accessResult = parseDocumentAccess(newDocAccess)
  if ('error' in accessResult) {
    alert(accessResult.error)
    return
  }

  if (!label || !url) {
    alert('Please provide both label and URL')
    return
  }

  const nextPosition =
    (artworkDocuments?.reduce((max, doc) => {
      const p = typeof doc.position === 'number' ? doc.position : -1
      return Math.max(max, p)
    }, -1) ?? -1) + 1

  const payload = {
    artwork_id: artwork.id,
    ...accessResult.access,
    link_category: newDocCategory,
    document_type: 'link',
    label,
    url,
    position: nextPosition,
  }

  console.log('ADD DOCUMENT payload:', payload)

  const { data, error } = await supabase
    .from('documents')
    .insert([payload])
    .select()
    .single()

  if (error) {
    console.error('ADD DOCUMENT FAILED raw:', error)
    console.error('ADD DOCUMENT FAILED message:', error.message)
    console.error('ADD DOCUMENT FAILED details:', error.details)
    console.error('ADD DOCUMENT FAILED hint:', error.hint)
    console.error('ADD DOCUMENT FAILED code:', error.code)

    alert(
      `Failed to add document\n\n` +
        `message: ${error.message ?? 'n/a'}\n` +
        `details: ${error.details ?? 'n/a'}\n` +
        `hint: ${error.hint ?? 'n/a'}\n` +
        `code: ${error.code ?? 'n/a'}`
    )
    return
  }

  console.log('ADD DOCUMENT SUCCESS:', data)

  setArtwork((prev) => {
    if (!prev) return prev

    return {
      ...prev,
      documents: [...(prev.documents ?? []), data],
    }
  })

  setNewDocLabel('')
  setNewDocUrl('')
  setNewDocAccess(DEFAULT_DOCUMENT_ACCESS)
  setNewDocCategory('general')
}

function updateDocumentCategory(documentId: string, category: DocumentCategory) {
  setArtwork(previous => previous ? {
    ...previous,
    documents: (previous.documents ?? []).map(document =>
      document.id === documentId ? { ...document, link_category: category } : document
    ),
  } : previous)
}

async function categorizeSelectedDocuments() {
  if (!artwork || saving || deleting || uploadingDoc || categorizing || selectedDocumentIds.length === 0) return
  setCategorizing(true)
  setCategoryError('')
  const failures: string[] = []
  try {
    for (const documentId of selectedDocumentIds) {
      try {
        await saveDocumentLinkCategory(artwork.id, documentId, bulkCategory)
        updateDocumentCategory(documentId, bulkCategory)
      } catch (cause) {
        console.error('BULK DOCUMENT CATEGORY ERROR:', documentId, cause)
        failures.push(documentId)
      }
    }
    setSelectedDocumentIds(failures)
    if (failures.length > 0) setCategoryError(`${failures.length} link(s) could not be moved. They remain selected; retry to continue.`)
  } finally {
    setCategorizing(false)
  }
}

async function changeSelectedDocumentVisibility() {
  if (!artwork || saving || deleting || uploadingDoc || categorizing || selectedDocumentIds.length === 0) return
  const result = parseDocumentAccess(bulkAccess)
  if ('error' in result) {
    setCategoryError(result.error)
    return
  }
  setCategorizing(true)
  setCategoryError('')
  const failures: string[] = []
  try {
    for (const documentId of selectedDocumentIds) {
      try {
        await saveDocumentVisibility(artwork.id, documentId, result.access)
        setArtwork(previous => previous ? {
          ...previous,
          documents: (previous.documents ?? []).map(document =>
            document.id === documentId ? { ...document, ...result.access } : document
          ),
        } : previous)
      } catch (cause) {
        console.error('BULK DOCUMENT VISIBILITY ERROR:', documentId, cause)
        failures.push(documentId)
      }
    }
    setSelectedDocumentIds(failures)
    if (failures.length > 0) setCategoryError(`${failures.length} link(s) could not have their visibility updated. They remain selected; retry to continue.`)
  } finally {
    setCategorizing(false)
  }
}



  async function deleteArtwork() {
    if (!artwork?.id || deleting || saving || uploadingDoc || categorizing) return

    const confirmed = confirm(
      'Are you sure you want to delete this artwork?\nThis action is irreversible.'
    )
    if (!confirmed) return

    try {
      setDeleting(true)

      const res = await fetch(`/api/artworks/${artwork.id}`, {
        method: 'DELETE',
      })

      if (!res.ok) {
        const text = await res.text()
        console.error('DELETE ARTWORK FAILED:', text)
        alert(text || 'Failed to delete artwork')
        return
      }

      router.push('/artworks')
    } finally {
      setDeleting(false)
    }
  }

  async function deleteDocument(documentId: string) {
    if (!artwork?.id) {
      console.error('Artwork is missing, cannot delete document')
      return
    }

    const res = await fetch(
      `/api/artworks/${artwork.id}/documents/${documentId}`,
      {
        method: 'DELETE',
      }
    )

    if (!res.ok) {
      const error = await res.json()
      throw new Error(error.error ?? 'Failed to delete document')
    }

    setArtwork((prev) => {
      if (!prev) return prev

      const documents: ArtworkDocument[] = (prev.documents ?? [])
        .filter((d) => d.id !== documentId)
        .map((d, index) => ({
          ...d,
          artwork_id: prev.id,
          position: d.position ?? index + 1,
        }))

      return {
        ...prev,
        documents,
      }
    })
  }

  async function handleImagesDragEnd(event: DragEndEvent) {
    const activeId = String(event.active?.id ?? '')
    const overId = String(event.over?.id ?? '')

    if (!overId || activeId === overId || !artwork) return

    const currentImages =
      (artwork.documents ?? [])
        .filter((d) => d.document_type === 'image')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)) ?? []

    const oldIndex = currentImages.findIndex((img) => img.id === activeId)
    const newIndex = currentImages.findIndex((img) => img.id === overId)

    if (oldIndex === -1 || newIndex === -1) return

    const reordered = arrayMove(currentImages, oldIndex, newIndex)

    const updatedImages: ArtworkDocument[] = reordered.map((img, index) => ({
      ...img,
      artwork_id: artwork.id,
      position: index + 1,
    }))

    const otherDocs = (artwork.documents ?? []).filter(
      (d) => d.document_type !== 'image'
    )

    const updatedDocuments = [...otherDocs, ...updatedImages]

    setArtwork((prev) => {
      if (!prev) return prev

      return {
        ...prev,
        documents: updatedDocuments.map((d, index) => ({
          ...d,
          artwork_id: prev.id,
          position: d.position ?? index + 1,
        })),
      }
    })

    try {
      await Promise.all(
        updatedImages.map((img) =>
          supabase
            .from('documents')
            .update({ position: img.position })
            .eq('id', img.id)
        )
      )
    } catch (err) {
      console.error('REORDER IMAGES ERROR:', err)
    }
  }


async function handleDocumentsDragEnd(event: DragEndEvent) {
  const activeId = String(event.active?.id ?? '')
  const overId = String(event.over?.id ?? '')

  if (!overId || activeId === overId || !artwork) return

  const currentDocs =
    sortArtworkDocuments((artwork.documents ?? [])
      .filter(
        (d) => d.document_type === 'onedrive' || d.document_type === 'link'
      ))

  const oldIndex = currentDocs.findIndex((doc) => doc.id === activeId)
  const newIndex = currentDocs.findIndex((doc) => doc.id === overId)

  if (oldIndex === -1 || newIndex === -1) return
  const activeDocument = currentDocs[oldIndex]
  const targetDocument = currentDocs[newIndex]
  if ((activeDocument.link_category ?? 'general') !==
    (targetDocument.link_category ?? 'general')) return
  if ((activeDocument.link_category ?? 'general') === 'general' &&
    (!canReorderArtworkDocument(activeDocument) || !canReorderArtworkDocument(targetDocument))) return

  const categoryDocuments = currentDocs.filter(
    document => (document.link_category ?? 'general') === (activeDocument.link_category ?? 'general')
  )
  const reorderableDocuments = (activeDocument.link_category ?? 'general') === 'general'
    ? categoryDocuments.filter(canReorderArtworkDocument)
    : categoryDocuments
  const categoryOldIndex = reorderableDocuments.findIndex(document => document.id === activeId)
  const categoryNewIndex = reorderableDocuments.findIndex(document => document.id === overId)
  if (categoryOldIndex === -1 || categoryNewIndex === -1) return
  const reorderedCategoryDocuments = arrayMove(reorderableDocuments, categoryOldIndex, categoryNewIndex)

  const updatedDocs: ArtworkDocument[] = reorderedCategoryDocuments.map((doc, index) => ({
    ...doc,
    artwork_id: artwork.id,
    position: index + 1,
  }))
  const updatedDocumentById = new Map(updatedDocs.map(document => [document.id, document]))
  const allUpdatedDocuments = currentDocs.map(document =>
    updatedDocumentById.get(document.id) ?? document
  )

  const otherDocs = (artwork.documents ?? []).filter(
    (d) => d.document_type !== 'onedrive' && d.document_type !== 'link'
  )

  const updatedDocuments = [...otherDocs, ...allUpdatedDocuments]

  try {
    const results = await Promise.all(
      updatedDocs.map((doc) =>
        supabase
          .from('documents')
          .update({ position: doc.position })
          .eq('id', doc.id)
      )
    )
    const failedUpdate = results.find(result => result.error)
    if (failedUpdate?.error) {
      logSupabaseError('REORDER DOCUMENTS FAILED', failedUpdate.error)
      setError('Failed to reorder links')
      return
    }

    setArtwork((prev) => {
      if (!prev) return prev

      return {
        ...prev,
        documents: updatedDocuments,
      }
    })
  } catch (err) {
    logSupabaseError('REORDER DOCUMENTS ERROR', err)
    setError('Failed to reorder links')
  }
}


  const images = useMemo(
    () =>
      ((artwork?.documents ?? []) as ArtworkDocument[])
        .filter((d) => d.document_type === 'image')
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [artwork]
  )


const artworkDocuments = useMemo(
  () =>
    sortArtworkDocuments(
      ((artwork?.documents ?? []) as ArtworkDocument[]).filter(
        (d) => d.document_type === 'onedrive' || d.document_type === 'link'
      )
    ),
  [artwork]
)




  const editInputStyle: React.CSSProperties = {
    width: '100%',
    padding: '6px 8px',
    border: '1px solid #ccc',
    borderRadius: 4,
    fontSize: '0.95rem',
    backgroundColor: 'white',
    boxSizing: 'border-box',
  }

  const pageStyle: React.CSSProperties = {
    paddingTop: 92,
    paddingLeft: 20,
    paddingRight: 20,
    paddingBottom: 56,
    minHeight: '100vh',
    backgroundColor: '#f3f5f1',
    color: '#171717',
  }

  if (loading) {
    return (
      <main style={pageStyle}>
        <div className="ux-feedback-card" role="status" aria-live="polite">
          <span className="ux-spinner" aria-hidden="true" />
          Chargement de l’œuvre…
        </div>
      </main>
    )
  }

  if (error && !artwork) {
    return (
      <main style={pageStyle}>
        <div className="ux-feedback-card ux-feedback-card-error" role="alert">
          <strong>Impossible de charger l’œuvre.</strong>
          <span>{error}</span>
          <button
            type="button"
            className="edit-button"
            onClick={() => setReloadKey(key => key + 1)}
          >
            Réessayer
          </button>
        </div>
      </main>
    )
  }

  if (!artwork) return null

  const isOutsideSelectedClient =
    selectedClient !== null &&
    artwork.buyer_contact_id !== selectedClient.id &&
    !(artwork.artwork_proposals ?? []).some(
      (proposal) => (proposal.contact?.id ?? proposal.contact_id) === selectedClient.id
    )

  return (
    <main
      style={pageStyle}
    >
      <div className="artwork-edit-shell">
        {isOutsideSelectedClient && (
          <div
            role="status"
            style={{
              marginBottom: 16,
              backgroundColor: '#fff6d6',
              color: '#6b4e00',
              border: '1px solid #f2c94c',
              borderRadius: 8,
              padding: '10px 12px',
              fontSize: '0.95rem',
            }}
          >
            ⚠ Cette œuvre n&apos;a pas été proposée à <strong>{selectedClient.label}</strong> (client
            sélectionné dans l&apos;en-tête).
          </div>
        )}

        {error && (
          <div
            style={{
              marginBottom: 16,
              backgroundColor: '#ffe6e6',
              color: '#8b0000',
              border: '1px solid #e0a0a0',
              borderRadius: 8,
              padding: '10px 12px',
              fontSize: '0.95rem',
            }}
          >
            {error}
          </div>
        )}

        {saveSuccess && (
          <div className="ux-inline-success" role="status" aria-live="polite">
            {saveSuccess}
          </div>
        )}

        <header className="artwork-edit-header">
          <div>
            <div className="artwork-edit-eyebrow">{isEditing ? 'Editing artwork' : 'Artwork record'}</div>
            <h1>{[artwork.artist?.first_name, artwork.artist?.last_name].filter(Boolean).join(' ') || 'Artwork'}</h1>
            <p>{artwork.title || 'Untitled'}{formatArtworkYears(artwork.year_execution, artwork.year_execution_start) ? `, ${formatArtworkYears(artwork.year_execution, artwork.year_execution_start)}` : ''}</p>
          </div>

<div
  className="artwork-action-bar"
  style={{
    position: 'fixed',
    top: 68,
    right: 24,
    zIndex: 1100,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 18,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#f3f5f1',
    boxShadow: '0 8px 24px rgba(31,56,46,0.16)',
  }}
>
          {(saving || deleting) && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.95rem',
                color: '#eaf7ef',
                marginRight: 8,
              }}
            >
              <Spinner size={16} />
              <span>{saving ? 'Saving artwork…' : 'Deleting artwork…'}</span>
            </div>
          )}


<button
  className="edit-button"
  type="button"
  disabled={saving || deleting || uploadingDoc || categorizing}
  onClick={() => {
    if (!artwork?.id) return

    if (isEditing) {
      router.push(artworkNavigationUrl(`/artworks/print/${artwork.id}`, returnTo))
    } else {
      router.push(artworkNavigationUrl(`/artworks/${artwork.id}/edit`, returnTo))
    }
  }}
>
  {isEditing ? 'Cancel' : 'Edit'}
</button>


          {isEditing && (
            <button
              className="edit-button action-delete"
              type="button"
              disabled={saving || deleting || uploadingDoc || categorizing}
              onClick={deleteArtwork}
              style={{
                backgroundColor: '#cc0000',
                color: 'white',
                opacity: deleting ? 0.85 : 1,
                cursor: deleting ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {deleting ? (
                <>
                  <Spinner size={14} />
                  <span>Deleting…</span>
                </>
              ) : (
                'Delete'
              )}
            </button>
          )}

          {isEditing && (
            <button
              className="edit-button action-save"
              type="button"
              disabled={saving || deleting || uploadingDoc || categorizing || calculatingPremium}
              onClick={saveArtwork}
              style={{
                opacity: saving ? 0.85 : 1,
                cursor: saving ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {saving ? (
                <>
                  <Spinner size={14} />
                  <span>Saving…</span>
                </>
              ) : (
                'Save'
              )}
            </button>
          )}
        </div>
        </header>

        <div className="artwork-edit-status-fields" role="group" aria-label="Artwork status, quality and priority">
          <label>
            <span>Status</span>
            <select
              aria-label="Status"
              value={artwork.status ?? ''}
              disabled={!isEditing || saving || deleting}
              onChange={event => setArtwork({ ...artwork, ...artworkStatusChange(artwork, event.target.value || null) })}
            >
              <option value="">Not set</option>
              {Array.from(new Set(['Draft', 'Viewed', 'Negotiation', 'Bought', 'Archived', ...(artwork.status ? [artwork.status] : [])])).map(status => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Quality</span>
            <QualitySelect
              value={artwork.quality}
              onChange={quality => setArtwork({ ...artwork, quality })}
              disabled={!isEditing || saving || deleting}
            />
          </label>
          <label>
            <span>Priority</span>
            <select
              aria-label="Priority"
              value={artwork.priority ?? ''}
              disabled={!isEditing || saving || deleting}
              onChange={event => setArtwork({ ...artwork, priority: event.target.value || null })}
            >
              <option value="">Not set</option>
              {Array.from(new Set(['High', 'Medium', 'Low', 'Information', ...(artwork.priority ? [artwork.priority] : [])])).map(priority => (
                <option key={priority} value={priority}>{priority}</option>
              ))}
            </select>
          </label>
          <QualityHistory artworkId={artwork.id} />
        </div>

        {(images.length > 0 || isEditing) && (
          <section
            className="artwork-edit-card"
            style={{
              marginBottom: 40,
            }}
          >
            {isEditing && artwork.id && (
              <ImageUploader
                artworkId={artwork.id}
                onUploaded={(doc) =>
                  setArtwork((prev) =>
                    prev
                      ? { ...prev, documents: [...(prev.documents ?? []), doc] }
                      : prev
                  )
                }
              />
            )}

            {images.length > 0 && (
              <DndContext
                collisionDetection={closestCenter}
                onDragEnd={handleImagesDragEnd}
              >
                <SortableContext
                  items={images.map((img) => img.id)}
                  strategy={rectSortingStrategy}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'center',
                      backgroundColor: '#e6e5e5',
                      gap: 12,
                      flexWrap: 'wrap',
                      marginTop: 16,
                    }}
                  >
                    {images.map((img) => (
                      <SortableImage
                        key={img.id}
                        image={img}
                        isEditing={isEditing}
                        onOpen={(url) => setOpenImage(url)}
                        onDelete={deleteDocument}
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
            )}
          </section>
        )}

        <ArtworkSection
          artwork={artwork}
          isEditing={isEditing && !saving && !deleting}
          setArtwork={setArtworkNonNull}
          addProposal={addProposal}
          removeProposal={removeProposal}
          onPremiumPendingChange={handlePremiumPending}
        />

        {(artworkDocuments.length > 0 || isEditing) && (
          <section
            style={{
              marginTop: 40,
              backgroundColor: '#e6e5e5',
              color: '#000',
              borderRadius: 8,
              padding: 24,
              boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
            }}
          >
            <h3
              style={{
                textAlign: 'center',
                fontSize: '1.3rem',
                marginBottom: '10px',
              }}
            >
              Documents
            </h3>

            {isEditing && artwork.id && (
              <div style={{ marginBottom: 16 }}>
                <BlondeauSheetImporter
                  artwork={artwork}
                  disabled={saving || deleting || uploadingDoc || categorizing}
                  onBusyChange={setUploadingDoc}
                  onImported={(fields, documents) =>
                    updateArtworkAfterBlondeauImport(fields, documents, setArtwork, originalArtworkRef)
                  }
                />
                <datalist id={NEW_DOCUMENT_LABEL_DATALIST_ID}>
                  {DOCUMENT_LABEL_SUGGESTIONS.map((suggestion) => (
                    <option key={suggestion} value={suggestion} />
                  ))}
                </datalist>
                <hr style={{ border: 0, borderTop: '3px solid #999', margin: '24px 0' }} />
                <h4 style={{ fontSize: '1.2rem', fontWeight: 600, marginBottom: 12, textAlign: 'center' }}>Upload files</h4>
                <ArtworkDocumentUploader
                  key={artwork.id}
                  artworkId={artwork.id}
                  labelSuggestions={DOCUMENT_LABEL_SUGGESTIONS}
                  clients={documentClients}
                  disabled={saving || deleting || categorizing}
                  onBusyChange={setUploadingDoc}
                  onPendingUploadsChange={setPendingUploadCount}
                  onUploaded={document => setArtwork(previous =>
                    previous ? { ...previous, documents: [...(previous.documents ?? []), document] } : previous
                  )}
                />
                <hr style={{ border: 0, borderTop: '3px solid #999', margin: '24px 0' }} />
                <h4 style={{ fontSize: '1.2rem', fontWeight: 600, marginBottom: 12, textAlign: 'center' }}>Add URL link</h4>
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    width: '100%',
                  }}
                >
                  <input
                    type="text"
                    placeholder="Label"
                    value={newDocLabel}
                    disabled={saving || deleting || uploadingDoc}
                    onChange={(e) => setNewDocLabel(e.target.value)}
                    list={NEW_DOCUMENT_LABEL_DATALIST_ID}
                    style={{ ...editInputStyle, flex: 1 }}
                  />

                  <input
                    type="url"
                    placeholder="URL"
                    value={newDocUrl}
                    disabled={saving || deleting || uploadingDoc}
                    onChange={(e) => setNewDocUrl(e.target.value)}
                    style={{ ...editInputStyle, flex: 2 }}
                  />
                  <button type="button" className="edit-button" onClick={addDocument} disabled={saving || deleting || uploadingDoc}>
                    Add link
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 8 }}>
                  <DocumentCategorySelect label="New link category" value={newDocCategory}
                    disabled={saving || deleting || uploadingDoc} onChange={setNewDocCategory} />
                  <DocumentVisibilityFields
                    label="New link"
                    value={newDocAccess}
                    clients={documentClients}
                    disabled={saving || deleting || uploadingDoc}
                    onChange={setNewDocAccess}
                  />
                </div>
              </div>
            )}

            {artworkDocuments.length > 0 && (
              <>
              {isEditing && (
                <>
                <hr style={{ border: 0, borderTop: '3px solid #999', margin: '24px 0' }} />
                <fieldset disabled={categorizing || saving || deleting || uploadingDoc}
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
                  <legend style={{ fontSize: '1rem', fontWeight: 600, marginBottom: 12 }}>Organize links</legend>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, width: '100%' }}>
                  <button type="button" className="edit-button"
                    onClick={() => setSelectedDocumentIds(artworkDocuments.map(document => document.id))}>Select all</button>
                  <button type="button" className="edit-button" onClick={() => setSelectedDocumentIds([])}>Clear selection</button>
                  <span>{selectedDocumentIds.length} selected</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, width: '100%' }}>
                  <DocumentCategorySelect label="Move selected links to" value={bulkCategory} onChange={setBulkCategory} />
                  <button type="button" className="edit-button"
                    disabled={selectedDocumentIds.length === 0}
                    onClick={categorizeSelectedDocuments}>Move selected links</button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, width: '100%' }}>
                    <DocumentVisibilityFields label="Selected links" value={bulkAccess} clients={documentClients}
                      onChange={setBulkAccess} />
                    <button type="button" className="edit-button"
                      disabled={selectedDocumentIds.length === 0}
                      onClick={changeSelectedDocumentVisibility}>Apply visibility to selected links</button>
                  </div>
                </fieldset>
                </>
              )}
              {categorizing && <p role="status">Updating selected links...</p>}
              {categoryError && <p role="alert">{categoryError}</p>}
              <DndContext
                collisionDetection={closestCenter}
                onDragEnd={handleDocumentsDragEnd}
              >
                <SortableContext
                  items={artworkDocuments.map((d) => d.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    {groupDocumentLinks(artworkDocuments).filter(group => group.documents.length > 0).map(group => (
                      <details key={group.category} open style={{ padding: 8, border: '1px solid #ccc', borderRadius: 6 }}>
                        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                          {group.label} ({group.documents.length})
                        </summary>
                        {group.documents.map(doc => (
                      <div key={doc.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 8 }}>
                        {isEditing && <input type="checkbox" aria-label={`Select ${doc.label || 'document'}`}
                          disabled={categorizing || saving || deleting || uploadingDoc}
                          checked={selectedDocumentIds.includes(doc.id)}
                          onChange={event => setSelectedDocumentIds(previous => event.target.checked
                            ? [...previous, doc.id] : previous.filter(id => id !== doc.id))} />}
                        <div style={{ flex: 1, minWidth: 0 }}>
                      <SortableDocument
                        key={doc.id}
                        artworkId={artwork.id}
                        document={doc}
                        canReorder={canReorderArtworkDocument(doc)}
                        isEditing={isEditing && !categorizing && !saving && !deleting && !uploadingDoc}
                        onCategorySaved={updateDocumentCategory}
                        clients={documentClients}
                        onAccessSaved={(documentId, access) => setArtwork(previous => previous ? {
                          ...previous,
                          documents: (previous.documents ?? []).map(document =>
                            document.id === documentId ? { ...document, ...access } : document
                          ),
                        } : previous)}
                        onDelete={deleteDocument}
                        labelSuggestions={DOCUMENT_LABEL_SUGGESTIONS}
                        onLabelSaved={(documentId, label) =>
                          setArtwork((previous) => {
                            if (!previous) return previous
                            return {
                              ...previous,
                              documents: (previous.documents ?? []).map((existingDocument) =>
                                existingDocument.id === documentId
                                  ? { ...existingDocument, label }
                                  : existingDocument
                              ),
                            }
                          })
                        }
                      />
                        </div>
                      </div>
                        ))}
                      </details>
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
              </>
            )}
          </section>
        )}

        {openImage && (
          <div
            onClick={() => setOpenImage(null)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.85)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 9999,
              cursor: 'zoom-out',
            }}
          >
            <img
              src={privateImageUrl(openImage)}
              alt=""
              style={{
                maxWidth: '90vw',
                maxHeight: '90vh',
                objectFit: 'contain',
                boxShadow: '0 10px 40px rgba(0,0,0,0.5)',
              }}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </div>
    </main>
  )
}

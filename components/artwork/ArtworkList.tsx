
'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { ArtworkListItem } from '@/app/(protected)/types/artwork'
import { useRouter } from 'next/navigation'
import { useSessionProfile } from '@/contexts/SessionContext'
import { canViewClientNames } from '@/lib/permissions'
import { formatDisplayDate } from '@/lib/displayDate'
import ArtworkThumbnail from './ArtworkThumbnail'
import { QualitySelect } from './ArtworkQuality'
import type { ArtworkTableState } from './useArtworkListNavigation'
import {
  formatAsking,
  formatCost,
  formatEstimate,
  formatSoldPremium,
  getArtistName,
  getBuyerText,
  getDefaultSort,
  getDisplayDateValue,
  getMainImage,
  getLocationText,
  getPriorityStatusText,
  getProposedByText,
  getProposedToText,
  getTitleWithYear,
  sortArtworkItems,
  truncateText,
  type ArtworkListMode,
  type ArtworkListSection,
  type ArtworkSortKey,
} from './artworkListHelpers'

type ArtworkListProps = {
  pagination?: { total: number; loading: boolean; onLoadMore: () => void }
  tableState?: ArtworkTableState
  onTableStateChange?: (state: ArtworkTableState) => void
  onOpenArtwork?: () => void
  artworks: ArtworkListItem[]
  mode?: ArtworkListMode
  /** active vs archived (utile surtout pour auctions: sold_premium + tri par défaut) */
  section?: ArtworkListSection
 
canEditStatusPriority?: boolean
  statusOptions?: string[]
  savingInlineKey?: string | null
  onUpdateArtworkField?: (
    artworkId: string,
    field: 'status' | 'quality' | 'priority',
    value: string | number | null
  ) => void

}

const th: React.CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  backgroundColor: '#f5f5f5',
  fontWeight: 600,
  fontSize: '1.05rem',
  borderBottom: '1px solid #ddd',
  verticalAlign: 'bottom',
}

const td: React.CSSProperties = {
  padding: '10px 12px',
  borderBottom: '1px solid #eee',
  fontSize: '0.9rem',
  verticalAlign: 'top',
  overflow: 'hidden',
}

const cell2Lines: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  lineHeight: 1.2,
  minWidth: 0,
}


const mainLine: React.CSSProperties = {
  color: '#111',
  fontSize: '1.1rem',
  fontWeight: 400,
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const showMoreButtonStyle: React.CSSProperties = {
  marginTop: 12,
  border: '1px solid #aeb4b1',
  borderRadius: 8,
  background: '#e5e7e6',
  color: '#111111',
  fontSize: '0.85rem',
  fontWeight: 700,
  cursor: 'pointer',
}

const secondLine: React.CSSProperties = {
  color: '#111',
  fontSize: '1.05rem',     // ✅ AJOUT ICI
  lineHeight: 1.2,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
}

const detailLine: React.CSSProperties = {
  ...secondLine,
  fontSize: '0.95rem',
  color: '#666',
}

function ArtistName({ fullName, lastName }: { fullName: string; lastName?: string | null }) {
  const container = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLSpanElement>(null)
  const [useLastName, setUseLastName] = useState(false)

  useEffect(() => {
    const element = container.current
    const text = measure.current
    if (!element || !text) return
    const update = () => setUseLastName(text.scrollWidth > element.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(element)
    document.fonts?.ready.then(update)
    return () => observer.disconnect()
  }, [fullName])

  return <div ref={container} style={{ ...mainLine, position: 'relative' }} title={fullName}>
    <span ref={measure} aria-hidden="true"
      style={{ position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap' }}>{fullName}</span>
    {useLastName && lastName?.trim() ? lastName.trim() : fullName}
  </div>
}


export default function ArtworkList({
  artworks,
  mode = 'market',
  section = 'active',
  canEditStatusPriority = false,
  statusOptions = [],
  savingInlineKey = null,
  onUpdateArtworkField,
  tableState,
  onTableStateChange,
  onOpenArtwork,
  pagination,
  
}: ArtworkListProps) {
  const router = useRouter()
  
const { role, hasAllClientsAccess } = useSessionProfile()

const isProposalList = mode !== 'bought'
const canSeeProposedTo = canViewClientNames(role, hasAllClientsAccess)

const [localTableState, setLocalTableState] = useState<ArtworkTableState>({
  sortKey: null, sortDirection: 'asc', showAll: false,
})
const { sortKey, sortDirection, showAll } = tableState ?? localTableState
function updateTableState(change: Partial<ArtworkTableState>) {
  const next = { ...(tableState ?? localTableState), ...change }
  setLocalTableState(next)
  onTableStateChange?.(next)
}

const proposedToHeader = canSeeProposedTo ? (
  <div
    style={{
      ...headerClickableLineStyle,
      fontWeight: 500,
      color: '#111',
      backgroundColor: sortKey === 'proposed_to' ? '#eee' : 'transparent',
    }}
    onClick={() => handleSort('proposed_to')}
    title="Sort by proposed to"
  >
    Proposed to
    {sortKey === 'proposed_to' && (sortDirection === 'asc' ? ' ▲' : ' ▼')}
  </div>
) : null


  const PREVIEW_COUNT = 5

  const defaultSort = useMemo(() => getDefaultSort(mode, section), [mode, section])

function handleSort(columnKey: ArtworkSortKey) {
  updateTableState({
    sortKey: columnKey,
    sortDirection: sortKey === columnKey
      ? sortDirection === 'asc' ? 'desc' : 'asc'
      : columnKey === 'priority' ? 'desc' : 'asc',
  })
}


  const sortedArtworks = pagination ? artworks : sortArtworkItems(artworks, mode, defaultSort, sortKey, sortDirection)
  const displayedArtworks = pagination || showAll ? sortedArtworks : sortedArtworks.slice(0, PREVIEW_COUNT)

  const dateHeaderLabel =
    mode === 'bought' ? 'Acquisition date' : mode === 'auction' ? 'Sale date' : 'Date proposed'

  const priceHeaderLabel =
    mode === 'market'
      ? 'Asking'
      : mode === 'auction'
      ? section === 'archived'
        ? 'Sold premium'
        : 'Estimate'
      : 'Cost price'


const priceSortKey: 'asking' | 'estimate' | 'sold_premium' | 'cost' =
  mode === 'market'
    ? 'asking'
    : mode === 'auction'
    ? section === 'archived'
      ? 'sold_premium'
      : 'estimate'
    : 'cost'


  // ✅ Afficher l'indicateur ▲▼ même quand on est sur le tri par défaut (sortKey=null)
  function getHeaderArrow(key: ArtworkSortKey) {
    const hasUserSort = !!sortKey
    const effectiveKey = sortKey ?? defaultSort.key
    const effectiveDir = hasUserSort ? sortDirection : defaultSort.dir
    if (effectiveKey !== key) return ''
    return effectiveDir === 'asc' ? ' ▲' : ' ▼'
  }

  const qualityHeader = (
    <span
      style={{ cursor: 'pointer', padding: '2px 6px', borderRadius: 4, backgroundColor: sortKey === 'quality' ? '#eee' : 'transparent' }}
      onClick={event => { event.stopPropagation(); handleSort('quality') }}
      title="Sort by quality"
    >
      Quality{getHeaderArrow('quality')}
    </span>
  )

return (
  <div
    style={{
      backgroundColor: 'white',
      borderRadius: 6,
      overflowX: 'auto',
      overflowY: 'hidden',
      width: '100%',
    }}
  >
      <table
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          backgroundColor: 'white',
          tableLayout: 'fixed',
          minWidth: 680,
        }}
      >
        <colgroup>
          <col style={{ width: 104 }} />
          <col style={{ width: 134 }} />
          <col />
          <col style={{ width: 316 }} />
        </colgroup>
        <thead>
          <tr>
            {/* 1) Image */}
            <th style={{ ...th, width: 80 }}>Image</th>

            {/* 2) Date / Proposed by */}




{/* 2) Date / Proposed by / Proposed to */}
<th
  style={{
    ...th,
    width: dateColumnWidth,
    minWidth: dateColumnWidth,
  }}
>
  <div style={headerStackStyle}>
    {/* ✅ DATE = tri actif */}
    <div
      style={{
        ...headerClickableLineStyle,
        backgroundColor: (sortKey ?? defaultSort.key) === 'date' ? '#eee' : 'transparent',
      }}
      onClick={() => handleSort('date')}
      title="Sort by date"
    >
      {dateHeaderLabel}
      {getHeaderArrow('date')}
    </div>

    {/* ✅ PROPOSED BY = affichage seulement */}
    <div style={headerStaticLineStyle}>
      Proposed by
    </div>

    {isProposalList ? (
      <div style={headerStaticLineStyle}>Location</div>
    ) : proposedToHeader}
    {!isProposalList && canSeeProposedTo && <div style={headerStaticLineStyle}>Buyer</div>}
  </div>
</th>





            {/* 3) Artist / Title */}


<th style={th}>

  <div style={{ display: 'flex', flexDirection: 'column' }}>

    {/* ✅ ARTIST */}
    <div
      style={{
        cursor: 'pointer',
        userSelect: 'none',
        backgroundColor: sortKey === 'artist' ? '#eee' : '#f5f5f5',
        padding: '2px 6px',
        borderRadius: 4,
        display: 'inline-block',
        alignSelf: 'flex-start', // ✅ garde la largeur du texte
      }}
      onClick={() => handleSort('artist')}
      title="Sort by artist"
    >
      Artist{sortKey === 'artist' ? (sortDirection === 'asc' ? ' ▲' : ' ▼') : ''}
    </div>

    {/* ✅ TITLE */}
    <div
      style={{
        marginTop: 4,
        padding: '2px 6px',   // ✅ même padding !
        cursor: 'pointer',
      }}
      onClick={() => handleSort('title')}
      title="Sort by title"
    >
      Title{sortKey === 'title' ? (sortDirection === 'asc' ? ' ▲' : ' ▼') : ''}
    </div>

    <div style={headerStaticLineStyle}>Medium</div>

  </div>

</th>



            {/* 4) Price / Priority+Status */}

<th
  style={{
    ...th,
    userSelect: 'none',
    width: 316,
    textAlign: 'right',
  }}
>
  {/* ✅ 1) Ligne du haut : tri PRIX */}
  <div
    style={{
      cursor: 'pointer',
      backgroundColor: sortKey === priceSortKey ? '#eee' : 'transparent',
      padding: '2px 6px',
      borderRadius: 4,
      display: 'inline-block',
    }}
    onClick={() => handleSort(priceSortKey)}
    title={`Sort by ${priceHeaderLabel.toLowerCase()}`}
  >
    {priceHeaderLabel}
    {sortKey === priceSortKey && (sortDirection === 'asc' ? ' ▲' : ' ▼')}
  </div>

{/* ✅ 2) Lignes du bas : STATUS puis PRIORITY */}
<div
  style={{
    fontSize: '0.95rem',
    fontWeight: 500,
    color: '#111',
    marginTop: 4,
    textAlign: 'right',
    display: 'flex',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: 2,
  }}
>
  {mode !== 'bought' && <span
    style={{
      cursor: 'pointer',
      backgroundColor: sortKey === 'status' ? '#eee' : 'transparent',
      padding: '2px 6px',
      borderRadius: 4,
    }}
    onClick={(e) => {
      e.stopPropagation()
      handleSort('status')
    }}
    title="Sort by status"
  >
    Status
    {sortKey === 'status' &&
      (sortDirection === 'asc' ? ' ▲' : ' ▼')}
  </span>}

  {mode === 'bought' && qualityHeader}

  <span
    style={{
      cursor: 'pointer',
      backgroundColor: sortKey === 'priority' ? '#eee' : 'transparent',
      padding: '2px 6px',
      borderRadius: 4,
    }}
    onClick={(e) => {
      e.stopPropagation()
      handleSort('priority')
    }}
    title="Sort by priority"
  >
    Priority
    {sortKey === 'priority' &&
      (sortDirection === 'asc' ? ' ▲' : ' ▼')}
  </span>
  {mode !== 'bought' && qualityHeader}
</div>
{isProposalList && proposedToHeader}
</th>

          </tr>
        </thead>

        <tbody>
          {displayedArtworks.map(a => {
            const dateValue = getDisplayDateValue(a, mode)
            const dateText = formatDisplayDate(dateValue)

            const proposedByText = getProposedByText(a)
const proposedToText = getProposedToText(a)
            const locationText = getLocationText(a)
            const buyerText = getBuyerText(a)
            const proposedToLine = canSeeProposedTo ? (
              <div
                style={{
                  ...secondLine,
                  color: '#006039',
                  fontStyle: 'italic',
                  fontSize: '0.98rem',
                  opacity: 0.9,
                }}
                title={proposedToText}
              >
                {proposedToText ? truncateText(proposedToText, 26) : ''}
              </div>
            ) : null
            const artistText = getArtistName(a)

            const titleWithYear = getTitleWithYear(a)

            const showSoldPremium = mode === 'auction' && section === 'archived'

            const priceMain =
              mode === 'market'
                ? formatAsking(a)
                : mode === 'auction'
                ? showSoldPremium
                  ? formatSoldPremium(a)
                  : formatEstimate(a)
                : formatCost(a)

            const prStatus = getPriorityStatusText(a)
            const mainImage = getMainImage(a)
            const qualityField = canEditStatusPriority && onUpdateArtworkField ? (
              <QualitySelect
                value={a.quality}
                disabled={savingInlineKey === `${a.id}:quality`}
                onChange={value => onUpdateArtworkField(a.id, 'quality', value)}
                style={{ ...inlineMiniSelect, width: 64 }}
                unratedLabel="—"
              />
            ) : <span>{a.quality == null ? 'Not rated' : `${a.quality}/10`}</span>

            return (
              <tr
                key={a.id}
                onClick={() => {
                  onOpenArtwork?.()
                  const params = new URLSearchParams({
                    returnTo: window.location.pathname + window.location.search,
                  })
                  router.push(`/artworks/print/${a.id}?${params}`)
                }}
                style={{ cursor: 'pointer', transition: 'background-color 0.15s' }}
                onMouseEnter={e => (e.currentTarget.style.backgroundColor = '#f5f5f5')}
                onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'white')}
              >
                {/* 1) Image */}

<td style={{ ...td, width: 80 }}>
  {mainImage?.url ? (
      <ArtworkThumbnail key={mainImage.url} url={mainImage.url} />
    ) : (
      <div
        style={{
          width: 60,
          height: 60,
          backgroundColor: '#eee',
          borderRadius: 4,
        }}
      />
    )}
</td>





<td
  style={{
    ...td,
    width: 134,
  }}
>
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 3,            // ✅ respiration propre
      lineHeight: 1.2,
    }}
  >

    {/* ✅ DATE */}
    <div style={mainLine} title={dateText}>
      {dateText}
    </div>

    {/* ✅ PROPOSED BY */}
    <div style={secondLine} title={proposedByText}>
      {truncateText(proposedByText, 26)}
    </div>

    {isProposalList ? (
      <div style={detailLine} title={locationText}>
        {truncateText(locationText, 26)}
      </div>
    ) : proposedToLine}
    {!isProposalList && canSeeProposedTo && (
      <div style={detailLine} title={buyerText}>
        {truncateText(buyerText, 26)}
      </div>
    )}

  </div>
</td>


                {/* 3) Artist / Title */}
<td style={td}>
  <div
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: 3,
      lineHeight: 1.2,
      minWidth: 0,
    }}
  >
    {/* Artiste */}
    <ArtistName fullName={artistText} lastName={a.artist?.last_name} />

    {/* Titre + année */}
    <div
      style={secondLine}
      title={titleWithYear}
    >
      {truncateText(titleWithYear, 40)}
    </div>

    {/* Medium */}
    <div
      style={detailLine}
      title={a.medium ?? ''}
    >
      {truncateText(a.medium ?? '', 40)}
    </div>
  </div>
</td>



{/* 4) Price / Priority+Status */}
<td style={{ ...td, width: 316, textAlign: 'right' }}>
  <div style={{ ...cell2Lines, alignItems: 'flex-end' }}>

    {/* ✅ PRICE */}
    <div style={mainLine} title={priceMain}>
      {priceMain}
    </div>

    {/* ✅ PRIORITY + STATUS */}
<div style={secondLine} title={prStatus}>
  {canEditStatusPriority && onUpdateArtworkField ? (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        gap: 4,
        alignItems: 'center',
      }}
      onClick={(e) => {
        e.stopPropagation()
      }}
    >
      {/* ✅ STATUS */}
      {mode !== 'bought' && <select
        aria-label="Status"
        value={(a.status ?? '').toString()}
        disabled={savingInlineKey === `${a.id}:status`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          e.stopPropagation()

          onUpdateArtworkField(
            a.id,
            'status',
            e.target.value || null
          )
        }}
        style={{ ...inlineMiniSelect, width: 88 }}
      >
        <option value="">—</option>

        {statusOptions.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>}

      {mode === 'bought' && qualityField}

      {/* ✅ PRIORITY */}
      <select
        aria-label="Priority"
        value={(a.priority ?? '').toString()}
        disabled={savingInlineKey === `${a.id}:priority`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          e.stopPropagation()

          onUpdateArtworkField(
            a.id,
            'priority',
            e.target.value || null
          )
        }}
        style={{ ...inlineMiniSelect, width: 77 }}
      >
        <option value="">—</option>

        <option value="High">High</option>
        <option value="Medium">Medium</option>
        <option value="Low">Low</option>
        <option value="Information">Info</option>
      </select>
      {mode !== 'bought' && qualityField}
    </div>
  ) : (
    <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      {mode !== 'bought' && <span>{a.status ?? '—'}</span>}
      {mode === 'bought' && qualityField}
      <span>{a.priority === 'Information' ? 'Info' : a.priority ?? '—'}</span>
      {mode !== 'bought' && qualityField}
    </div>
  )}
</div>
    {isProposalList && proposedToLine}
  </div>
</td>


              </tr>
            )
          })}
        </tbody>
      </table>

      {pagination && (
        <div style={{ padding: '10px 12px', borderTop: '1px solid #eee' }}>
          <span>{artworks.length} of {pagination.total} artworks</span>
          {artworks.length < pagination.total && (
            <button type="button" style={{ ...showMoreButtonStyle, marginLeft: 12 }}
              disabled={pagination.loading} onClick={pagination.onLoadMore}>
              {pagination.loading ? 'Loading...' : 'Load more'}
            </button>
          )}
        </div>
      )}
      {!pagination && artworks.length > PREVIEW_COUNT && (
        <div
          style={{
            padding: '10px 12px',
            borderTop: '1px solid #eee',
          }}
        >
          <button
            type="button"
            onClick={() => updateTableState({ showAll: !showAll })}
            style={showMoreButtonStyle}
          >
            {showAll ? 'Show less' : `Show ${artworks.length - PREVIEW_COUNT} more`}
          </button>
        </div>
      )}
    </div>
  )
}



const inlineMiniSelect: React.CSSProperties = {
  fontSize: '1rem',
  padding: '2px',
  minWidth: 0,
  flexShrink: 0,
  borderRadius: 4,
  border: '1px solid rgba(0,0,0,0.25)',
  backgroundColor: '#fff',
  height: 22,

  textAlign: 'right',
  textAlignLast: 'right',
}


const dateColumnWidth = 100

const headerStackStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 4,
  minWidth: 0,
}

const headerClickableLineStyle: React.CSSProperties = {
  cursor: 'pointer',
  userSelect: 'none',
  padding: '2px 6px',
  borderRadius: 4,
  display: 'inline-block',
  whiteSpace: 'nowrap',
}

const headerStaticLineStyle: React.CSSProperties = {
  fontWeight: 500,
  color: '#111',
  padding: '2px 6px',
  display: 'inline-block',
  whiteSpace: 'nowrap',
  cursor: 'default',
}

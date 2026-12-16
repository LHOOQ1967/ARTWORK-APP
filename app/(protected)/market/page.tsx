
'use client';

import { formatDisplayDate } from '@/lib/displayDate';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LinkedText } from '@/components/ui/LinkedText';
import { loadMarketDraft, saveMarketDraft } from '@/lib/marketDraft';
import { AUCTION_CITY_OPTIONS, buildOutlookEventUrl } from '@/lib/outlookEvent';
import { supabase } from '@/lib/supabaseBrowser';

type ProfileRole = 'Administrator' | 'Editor' | 'Viewer' | null;

type MarketCategory = 'Foire' | 'Ventes aux enchères' | 'Autre' | 'Galerie';

const CATEGORY_COLORS: Record<MarketCategory, string> = {
  Foire: '#1d4ed8',
  'Ventes aux enchères': '#b91c1c',
  Autre: '#15803d',
  Galerie: '#0f172a',
};

type MarketItemType = 'web_link' | 'document';
type CatalogueStatus = 'Yes' | 'No' | 'Received' | 'Printed';
type PaddlePlacesStatus = 'No' | 'Yes 1' | 'Yes 2';
type AuctionType = 'Live' | 'Online';
type ItemSortMode = 'label_asc' | 'created_desc' | 'auction_datetime_asc';
type MarketViewMode = 'sections' | 'calendar' | 'fairs';

type AuctionFile = {
  id: string;
  section_id: string;
  kind: 'catalogue' | 'result';
  file_name: string;
};

type AuctionFileLink = {
  item_id: string;
  section_id: string;
  kind: 'catalogue' | 'result';
  file_id: string;
};

type AuctionSession = {
  id: string;
  item_id: string;
  session_datetime: string;
  lot_info: string | null;
};

type MarketSection = {
  id: string;
  title: string;
  category: MarketCategory;
  start_date: string | null;
  end_date: string | null;
  importance: number;
  viewed_by_blondeau: boolean;
  website_url: string | null;
  notes: string | null;
  position: number;
  created_at: string;
  updated_at: string;
};

type MarketSectionItemView = {
  id: string;
  section_id: string;
  item_type: MarketItemType;
  label: string;
  web_url: string | null;
  added_at: string;
  notes: string | null;
  position: number;
  created_at: string;
  updated_at: string;
  auction_house: string | null;
  auction_datetime: string | null;
  auction_city: string | null;
  auction_type: AuctionType | null;
  online_start_date: string | null;
  online_end_date: string | null;
  online_start_time: string | null;
  online_end_time: string | null;
  catalogue_status: CatalogueStatus | null;
  paddle_places: PaddlePlacesStatus | null;
  document_id: string | null;
  document_url: string | null;
  document_type: string | null;
  lot_info: string | null;
  sessions: AuctionSession[];
};

type SectionWithItems = MarketSection & {
  items: MarketSectionItemView[];
  auctionFiles: AuctionFile[];
  auctionFileLinks: AuctionFileLink[];
};

type CalendarEntry = {
  key: string;
  item: MarketSectionItemView;
  datetime: string;
  lotInfo: string | null;
  /** True on the first row of each sale, which carries notes and statuses. */
  showDetails: boolean;
};

type MarketDataResult = {
  role: ProfileRole;
  sections: SectionWithItems[] | null;
  errorMessage: string | null;
};

type SessionEditState = {
  id: string | null;
  date: string;
  time: string;
  lotInfo: string;
};

type EditState = {
  id: string;
  itemType: MarketItemType;
  label: string;
  url: string;
  addedAt: string;
  notes: string;
  documentType: string;
  auctionHouse: string;
  auctionCity: string;
  auctionType: AuctionType;
  onlineStartDate: string;
  onlineEndDate: string;
  onlineStartTime: string;
  onlineEndTime: string;
  auctionDate: string;
  auctionTime: string;
  lotInfo: string;
  sessions: SessionEditState[];
  catalogueStatus: CatalogueStatus | '';
};

type SectionEditState = {
  id: string;
  title: string;
  category: MarketCategory;
  startDate: string;
  endDate: string;
  importance: number;
  website: string;
  notes: string;
};

type SectionForm = Omit<SectionEditState, 'id'>;

type ItemForm = Omit<EditState, 'id'> & { sectionId: string };

// Unsaved entries kept for the browser tab; a missing key means that form is untouched.
type MarketDraft = {
  sectionForm?: SectionForm;
  itemForm?: ItemForm;
  sectionEditState?: SectionEditState;
  editState?: EditState;
};

// Drafts saved before the auction type existed lack these fields.
const EMPTY_AUCTION_TYPE_FIELDS = {
  auctionType: 'Live' as AuctionType,
  onlineStartDate: '',
  onlineEndDate: '',
  onlineStartTime: '',
  onlineEndTime: '',
};

// Online sales run between two local date-times; live sales keep the date and time fields.
type OnlineWindow = Pick<EditState, 'onlineStartDate' | 'onlineEndDate' | 'onlineStartTime' | 'onlineEndTime'>;

function validateOnlineDates(form: OnlineWindow) {
  if (!form.onlineStartDate || !form.onlineEndDate) return 'Enter the start and end dates of the online auction.';
  if (!form.onlineStartTime || !form.onlineEndTime) return 'Enter the start and end times of the online auction.';
  if (`${form.onlineEndDate}T${form.onlineEndTime}` < `${form.onlineStartDate}T${form.onlineStartTime}`) {
    return 'The online auction end must not be before its start.';
  }
  return null;
}

function auctionTypeColumns(form: Pick<EditState, 'auctionType'> & OnlineWindow) {
  const online = form.auctionType === 'Online';
  return {
    auction_type: form.auctionType,
    online_start_date: online ? form.onlineStartDate || null : null,
    online_end_date: online ? form.onlineEndDate || null : null,
    online_start_time: online ? form.onlineStartTime || null : null,
    online_end_time: online ? form.onlineEndTime || null : null,
  };
}

function hasText(...values: Array<string | undefined>) {
  return values.some((value) => Boolean(value?.trim()));
}

function websiteHref(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

function formatDate(date?: string | null) {
  return formatDisplayDate(date);
}

function formatDateRange(start?: string | null, end?: string | null) {
  if (!start && !end) return 'Dates not specified';
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return `From ${formatDate(start)}`;
  return `Until ${formatDate(end)}`;
}

function ImportanceStars({
  value,
  onChange,
  disabled = false,
}: {
  value: number;
  onChange?: (value: number) => void;
  disabled?: boolean;
}) {
  const stars = Array.from({ length: 5 }, (_, index) => index + 1);
  const label = `Importance: ${value} out of 5 stars`;

  if (!onChange) {
    return (
      <span aria-label={label} title={label} style={{ color: '#d97706', whiteSpace: 'nowrap', fontSize: '70%' }}>
        {stars.map((star) => (
          <span key={star} aria-hidden="true">{star <= value ? '✦' : '✧'}</span>
        ))}
      </span>
    );
  }

  return (
    <span role="group" aria-label="Importance" style={{ display: 'inline-flex', alignItems: 'center', gap: 0 }}>
      {stars.map((star) => (
        <button
          key={star}
          type="button"
          aria-label={`Set importance to ${star} ${star === 1 ? 'star' : 'stars'}`}
          aria-pressed={star === value}
          disabled={disabled}
          onClick={() => onChange(star)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 0,
            minHeight: 0,
            height: 'auto',
            border: 0,
            borderRadius: 0,
            background: 'transparent',
            boxShadow: 'none',
            color: '#d97706',
            fontFamily: 'inherit',
            fontSize: '15.4px',
            fontWeight: 400,
            lineHeight: 1,
            verticalAlign: 'middle',
            cursor: disabled ? 'default' : 'pointer',
            transition: 'none',
          }}
        >
          {star <= value ? '✦' : '✧'}
        </button>
      ))}
    </span>
  );
}

function formatStartMonth(date: string | null) {
  if (!date) return 'Start date not specified';
  return new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
}

function getLocalDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isPastSection(section: MarketSection, today: string) {
  return Boolean(section.end_date && section.end_date < today);
}

// Upcoming sections, the nearest sale or fair first; undated sections last.
function getUpcomingSections<T extends MarketSection>(sections: T[], today: string) {
  return sections
    .filter((section) => !isPastSection(section, today))
    .sort((a, b) => {
      if (a.start_date !== b.start_date) {
        if (!a.start_date) return 1;
        if (!b.start_date) return -1;
        return a.start_date.localeCompare(b.start_date);
      }
      if (a.position !== b.position) return a.position - b.position;
      return a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
    });
}

function parseAuctionDateTimeRaw(dateTime?: string | null) {
  if (!dateTime) {
    return { auctionDate: '', auctionTime: '' };
  }

  const match = String(dateTime).match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})/);
  if (!match) {
    return { auctionDate: '', auctionTime: '' };
  }

  return {
    auctionDate: match[1],
    auctionTime: match[2],
  };
}

function formatAuctionDateTimeLocal(dateTime?: string | null) {
  const { auctionDate, auctionTime } = parseAuctionDateTimeRaw(dateTime);
  if (!auctionDate) return null;

  const dateLabel = formatDisplayDate(auctionDate);
  if (!auctionTime) return `${dateLabel} (heure locale)`;

  return `${dateLabel}, ${auctionTime} (heure locale)`;
}

function formatOnlinePoint(date?: string | null, time?: string | null) {
  if (!date) return '';
  const label = formatDisplayDate(date);
  return time ? `${label}, ${time.slice(0, 5)}` : label;
}

function formatOnlineRange(item: MarketSectionItemView) {
  const start = formatOnlinePoint(item.online_start_date, item.online_start_time);
  const end = formatOnlinePoint(item.online_end_date, item.online_end_time);
  const range = start && end ? `${start} – ${end}` : start || end;
  return range && (item.online_start_time || item.online_end_time) ? `${range} (heure locale)` : range;
}

function buildAuctionDateTime(date?: string, time?: string) {
  if (!date) return null;
  if (!time) return `${date}T00:00:00`;
  return `${date}T${time}:00`;
}

function getItemHref(item: MarketSectionItemView) {
  return item.item_type === 'document' ? item.document_url ?? '#' : item.web_url ?? '#';
}

// SharePoint documents are served through an internal route and must keep that url.
function isSharePointDocument(item: MarketSectionItemView) {
  return item.item_type === 'document' && Boolean(item.document_url?.startsWith('/api/documents/'));
}

function getAuctionHouseColor(auctionHouse?: string | null) {
  const normalized = auctionHouse?.toLowerCase().replace(/[^a-z]/g, '');
  if (normalized === 'christies' || normalized === 'cs') return '#b4232d';
  if (normalized === 'sothebys' || normalized === 'ss') return '#1d4ed8';
  if (normalized === 'phillips' || normalized === 'phs') return '#16803c';
  return '#334155';
}

function formatCalendarDate(date: string) {
  const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00Z`));
  return `${weekday} ${formatDisplayDate(date)}`;
}

function formatFairDateRange(start?: string | null, end?: string | null) {
  if (start && end && start !== end) {
    return `${formatCalendarDate(start)} – ${formatCalendarDate(end)}`;
  }
  if (start) return formatCalendarDate(start);
  if (end) return `Until ${formatCalendarDate(end)}`;
  return '—';
}


function sortSections(a: SectionWithItems, b: SectionWithItems) {
  const aDate = a.start_date ?? '0000-01-01';
  const bDate = b.start_date ?? '0000-01-01';

  if (aDate > bDate) return -1;
  if (aDate < bDate) return 1;

  if (a.position !== b.position) return a.position - b.position;

  return a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
}

async function fetchMarketData(): Promise<MarketDataResult> {
  const { data: authData, error: authError } = await supabase.auth.getUser();
  let role: ProfileRole = null;

  if (authError) {
    console.error('LOAD AUTH USER ERROR', authError);
  } else if (authData.user?.id) {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (profileError) {
      console.error('LOAD PROFILE ROLE ERROR', profileError);
    } else {
      role = (profile?.role as ProfileRole) ?? null;
    }
  }

  const [
    { data: sectionsData, error: sectionsError },
    { data: itemsData, error: itemsError },
    { data: filesData, error: filesError },
    { data: linksData, error: linksError },
    { data: sessionsData, error: sessionsError },
  ] =
    await Promise.all([
      supabase
        .from('market_sections')
        .select('*')
        .order('start_date', { ascending: false, nullsFirst: false })
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('v_market_section_items').select('*'),
      supabase.from('market_auction_files').select('id, section_id, kind, file_name'),
      supabase.from('market_auction_file_links').select('item_id, section_id, kind, file_id'),
      supabase
        .from('market_auction_sessions')
        .select('id, item_id, session_datetime, lot_info')
        .order('session_datetime', { ascending: true }),
    ]);

  if (sectionsError) {
    console.error('LOAD MARKET SECTIONS ERROR', sectionsError);
    return {
      role,
      sections: null,
      errorMessage: `Erreur de chargement des sections : ${sectionsError.message}`,
    };
  }

  if (itemsError) {
    console.error('LOAD MARKET ITEMS ERROR', itemsError);
    return {
      role,
      sections: null,
      errorMessage: `Erreur de chargement des ressources : ${itemsError.message}`,
    };
  }

  if (filesError || linksError || sessionsError) {
    console.error('LOAD AUCTION DOCUMENTS ERROR', filesError || linksError || sessionsError);
    return { role, sections: null, errorMessage: 'Unable to load auction documents.' };
  }

  const sectionMap = new Map<string, SectionWithItems>();
  const itemMap = new Map<string, MarketSectionItemView>();

  (sectionsData ?? []).forEach((section) => {
    sectionMap.set(section.id, {
      ...(section as MarketSection),
      items: [],
      auctionFiles: [],
      auctionFileLinks: [],
    });
  });

  (itemsData ?? []).forEach((item) => {
    const section = sectionMap.get(item.section_id);
    if (section) {
      const itemView = { ...(item as MarketSectionItemView), sessions: [] };
      section.items.push(itemView);
      itemMap.set(itemView.id, itemView);
    }
  });

  (sessionsData ?? []).forEach((session) => {
    itemMap.get(session.item_id)?.sessions.push(session as AuctionSession);
  });

  (filesData ?? []).forEach((file) => {
    sectionMap.get(file.section_id)?.auctionFiles.push(file as AuctionFile);
  });
  (linksData ?? []).forEach((link) => {
    sectionMap.get(link.section_id)?.auctionFileLinks.push(link as AuctionFileLink);
  });

  return {
    role,
    sections: Array.from(sectionMap.values()).sort(sortSections),
    errorMessage: null,
  };
}




function getAuctionSortValue(item: MarketSectionItemView) {
  if (item.auction_type === 'Online' && item.online_end_date) {
    return `${item.online_end_date}T${item.online_end_time?.slice(0, 5) ?? '23:59'}:59`;
  }
  return item.auction_datetime ?? null;
}

function sortItems(
  items: MarketSectionItemView[],
  mode: ItemSortMode,
  sectionCategory: MarketCategory
) {
  const copy = [...items];

  copy.sort((a, b) => {
    if (mode === 'label_asc') {
      return a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' });
    }

    if (mode === 'auction_datetime_asc' && sectionCategory === 'Ventes aux enchères') {
      // Chronological: finished sales first, then upcoming ones, soonest first; undated last.
      // Online sales are ranked by their end date.
      const aValue = getAuctionSortValue(a);
      const bValue = getAuctionSortValue(b);

      if (aValue === null && bValue !== null) return 1;
      if (aValue !== null && bValue === null) return -1;
      if (aValue !== null && bValue !== null && aValue !== bValue) {
        return aValue < bValue ? -1 : 1;
      }
      // en cas d'égalité sur la date de vente, on met les plus récents d'abord
      if (a.created_at > b.created_at) return -1;
      if (a.created_at < b.created_at) return 1;

      return a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' });
    }

    // mode = created_desc => plus récent au plus ancien
    if (a.created_at > b.created_at) return -1;
    if (a.created_at < b.created_at) return 1;

    return a.label.localeCompare(b.label, 'fr', { sensitivity: 'base' });
  });

  return copy;
}



function makeEditState(item: MarketSectionItemView): EditState {
  const { auctionDate, auctionTime } = parseAuctionDateTimeRaw(item.auction_datetime);

  return {
    id: item.id,
    itemType: item.item_type,
    label: item.label ?? '',
    url: item.item_type === 'document' ? item.document_url ?? '' : item.web_url ?? '',
    addedAt: item.added_at ?? '',
    notes: item.notes ?? '',
    documentType: item.document_type ?? 'market_pdf',
    auctionHouse: item.auction_house ?? '',
    auctionCity: item.auction_city ?? '',
    auctionType: item.auction_type ?? 'Live',
    onlineStartDate: item.online_start_date ?? '',
    onlineEndDate: item.online_end_date ?? '',
    onlineStartTime: item.online_start_time?.slice(0, 5) ?? '',
    onlineEndTime: item.online_end_time?.slice(0, 5) ?? '',
    auctionDate,
    auctionTime,
    lotInfo: item.lot_info ?? '',
    sessions: item.sessions.map((session) => {
      const parsed = parseAuctionDateTimeRaw(session.session_datetime);
      return {
        id: session.id,
        date: parsed.auctionDate,
        time: parsed.auctionTime,
        lotInfo: session.lot_info ?? '',
      };
    }),
    catalogueStatus: item.catalogue_status ?? '',
  };
}

const styles: Record<string, CSSProperties> = {
  page: {
    width: 'min(1380px, 100%)',
    margin: '0 auto',
    padding: '0 20px 56px',
    fontFamily: 'inherit',
    color: '#17231e',
  },
  pageInner: {
    display: 'flex',
    flexDirection: 'column',
    gap: '24px',
  },
  topBar: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: '16px',
    flexWrap: 'wrap',
  },
  title: {
    margin: 0,
    color: '#143b2d',
    fontSize: 'clamp(2rem, 4vw, 3.25rem)',
    fontWeight: 400,
    lineHeight: 1,
    letterSpacing: '-0.035em',
  },

  pillRow: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
  },
  alertSuccess: {
    border: '1px solid #a7f3d0',
    background: '#ecfdf5',
    color: '#047857',
    borderRadius: '6px',
    padding: '10px 12px',
    fontSize: '14px',
  },
  alertError: {
    border: '1px solid #fecaca',
    background: '#fef2f2',
    color: '#b91c1c',
    borderRadius: '6px',
    padding: '10px 12px',
    fontSize: '14px',
  },
  card: {
    border: '1px solid #d7dfda',
    borderRadius: '12px',
    background: '#ffffff',
    boxShadow: '0 10px 28px rgba(31,56,46,0.06)',
    overflow: 'hidden',
  },

  cardHeader: {
    borderBottom: '1px solid #e2e8f0',
    padding: '12px 18px 10px',
    background: '#fbfcfb',
  },
  cardTitle: {
    margin: 0,
    color: 'black',
    fontSize: '16px',
    fontWeight: 600,
  },
  cardSubtitle: {
    margin: '5px 0 0 0',
    fontSize: '14px',
    color: '#475569',
  },
  cardBody: {
    padding: '16px 20px',
  },

  formGridTwo: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '16px',
  },
  doubleColumn: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '24px',
  },
  label: {
    display: 'block',
    marginBottom: '8px',
    fontSize: '14px',
    fontWeight: 600,
    color: '#334155',
  },
  input: {
    width: '100%',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    borderRadius: '8px',
    padding: '10px 12px',
    fontSize: '14px',
    color: '#0f172a',
    boxSizing: 'border-box',
  },
  textarea: {
    width: '100%',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    borderRadius: '8px',
    padding: '10px 12px',
    fontSize: '14px',
    color: '#0f172a',
    boxSizing: 'border-box',
    minHeight: '110px',
    resize: 'vertical',
  },
  buttonPrimary: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '10px 14px',
    background: '#006039',
    color: '#ffffff',
    border: '1px solid #006039',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
  },
  buttonSecondary: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '4px 8px',
    background: '#ffffff',
    color: '#334155',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
  },
  compactButton: {
    boxSizing: 'border-box',
    width: '24px',
    height: '24px',
    minWidth: 0,
    minHeight: 0,
    padding: 0,
    fontSize: '14px',
    lineHeight: 1,
    borderRadius: '5px',
  },
  sectionSortButton: {
    boxSizing: 'border-box',
    display: 'inline-flex',
    alignItems: 'center',
    height: '24px',
    minHeight: 0,
    padding: '0 8px',
    lineHeight: 1,
  },
  compactSelect: {
    width: '46px',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    borderRadius: '6px',
    padding: '2px 0 2px 2px',
    fontSize: '12px',
    color: '#0f172a',
    boxSizing: 'border-box',
  },
  buttonDanger: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    padding: '4px 8px',
    background: '#fef2f2',
    color: '#b91c1c',
    border: '1px solid #fecaca',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '14px',
    fontWeight: 600,
  },
  disabledButton: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  sectionList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    color: 'black'
  },
  sectionHeaderRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '16px',
    flexWrap: 'wrap',
  },
  sectionTitleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  toggleButton: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box',
    flex: '0 0 auto',
    width: '20px',
    minWidth: '20px',
    height: '20px',
    minHeight: '20px',
    padding: 0,
    borderRadius: '4px',
    border: '1px solid #94a3b8',
    background: '#f1f5f9',
    boxShadow: 'none',
    cursor: 'pointer',
    color: '#0f172a',
    fontFamily: 'inherit',
    fontSize: '14px',
    fontWeight: 700,
    lineHeight: 1,
  },
  sectionTitleText: {
    margin: 0,
    fontSize: '16px',
    // 700 maps to the real Akzidenz-Grotesk BQ Bold face (no synthetic bold).
    fontWeight: 700,
  },
  metaRow: {
    display: 'inline-flex',
    flexWrap: 'wrap',
    gap: '12px',
    color: '#334155',
    fontSize: '16px',
    fontWeight: 400,
  },
  noteText: {
    margin: 0,
    maxWidth: '850px',
    color: '#475569',
    fontSize: '14px',
    lineHeight: 1.6,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  emptyBox: {
    border: '1px dashed #cbd5e1',
    borderRadius: '8px',
    padding: '16px',
    color: '#64748b',
    fontSize: '14px',
  },
  itemList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
  },
  itemCard: {
    border: '1px solid #9db5a7',
    borderRadius: '8px',
    padding: '4px 8px',
    background: '#e9f3ec',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '4px',
    flexWrap: 'wrap',
  },
  itemContent: {
    flex: '1 1 0%',
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 0,
  },
  itemHeaderRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    flexWrap: 'wrap',
  },
  itemLinkActive: {
    color: '#0f172a',
    textDecoration: 'underline',
    textDecorationColor: '#0f172a',
    textDecorationThickness: '1px',
    textUnderlineOffset: '3px',
    fontFamily: 'inherit',
    fontSize: '15px',
    fontWeight: 400,
    lineHeight: 1.4,
  },
  itemLinkInactive: {
    color: '#0f172a',
    fontFamily: 'inherit',
    fontSize: '15px',
    fontWeight: 400,
    lineHeight: 1.4,
  },
  itemMetaText: {
    color: '#000000',
    fontFamily: 'inherit',
    fontSize: '14px',
    fontWeight: 400,
    lineHeight: 1.4,
  },
  outlookButton: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '2px 10px',
    borderRadius: '999px',
    border: '1px solid #b9d6c6',
    background: '#e5f0ea',
    color: '#006039',
    fontSize: '13px',
    fontWeight: 600,
    textDecoration: 'none',
    whiteSpace: 'nowrap',
  },
  itemSecondaryText: {
    margin: 0,
    color: '#334155',
    fontFamily: 'inherit',
    fontSize: '13px',
    fontWeight: 400,
    lineHeight: 1.4,
  },
  rightActions: {
    display: 'flex',
    gap: '8px',
    flexWrap: 'wrap',
    alignItems: 'center',
  },

  formStack: {
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
  },
  formActionsRight: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: '8px',
    flexWrap: 'wrap',
  },
  helperText: {
    margin: 0,
    color: '#64748b',
    fontSize: '13px',
  },
sectionActions: {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '8px',
  flexWrap: 'wrap',
  marginLeft: 'auto',
},
sortButtonsContainer: {
  display: 'flex',
  gap: '6px',
},

sortButton: {
  padding: '4px 10px',
  fontSize: '12px',
  border: '1px solid #ccc',
  borderRadius: '4px',
  background: '#f7f7f7',
  cursor: 'pointer',
},

sortButtonActive: {
  background: '#006039',
  color: '#fff',
  border: '1px solid #006039',
},


};

function getButtonStyle(kind: 'primary' | 'secondary' | 'danger', disabled = false): CSSProperties {
  const base = kind === 'primary'
    ? styles.buttonPrimary
    : kind === 'danger'
      ? styles.buttonDanger
      : styles.buttonSecondary;

  return disabled ? { ...base, ...styles.disabledButton } : base;
}

// Editor for the additional sale times of an auction resource. Each time
// carries its own free-text lot/page note.
function AuctionSessionsEditor({
  sessions,
  onChange,
  disabled,
  idPrefix,
  originalSaleDate,
}: {
  sessions: SessionEditState[];
  onChange: (sessions: SessionEditState[]) => void;
  disabled?: boolean;
  idPrefix: string;
  originalSaleDate?: string;
}) {
  const update = (index: number, patch: Partial<SessionEditState>) => {
    onChange(sessions.map((session, i) => (i === index ? { ...session, ...patch } : session)));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <span style={styles.label}>Additional sale times</span>
      {sessions.map((session, index) => (
        <div
          key={`${idPrefix}-session-${index}`}
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(90px, 0.7fr) minmax(150px, 1.5fr) auto',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <input
            type="time"
            aria-label={`Additional sale time ${index + 1}`}
            value={session.time}
            onChange={(e) => update(index, { time: e.target.value })}
            disabled={disabled}
            style={styles.input}
          />
          <input
            type="text"
            aria-label={`Lot / page for additional sale time ${index + 1}`}
            placeholder="Enter the first and last lot numbers and the total number of lots"
            value={session.lotInfo}
            onChange={(e) => update(index, { lotInfo: e.target.value })}
            disabled={disabled}
            style={styles.input}
          />
          <button className="action-delete action-icon-only"
            type="button"
            onClick={() => onChange(sessions.filter((_, i) => i !== index))}
            disabled={disabled}
            style={getButtonStyle('secondary', Boolean(disabled))}
            aria-label={`Remove additional sale time ${index + 1}`}
          ></button>
        </div>
      ))}
      {sessions.some((session) => session.id && session.date && session.date !== originalSaleDate) ? (
        <p style={styles.helperText}>Previously saved sale times on a different date keep their original date.</p>
      ) : null}
      <div>
        <button
          type="button"
          onClick={() => onChange([...sessions, { id: null, date: '', time: '', lotInfo: '' }])}
          disabled={disabled}
          style={getButtonStyle('secondary', Boolean(disabled))}
        >
          + Add sale time
        </button>
      </div>
    </div>
  );
}

export default function MarketPage() {
    console.log('✅ MarketPage rendered');
  const [role, setRole] = useState<ProfileRole>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [viewMode, setViewMode] = useState<MarketViewMode>('sections');
  const [showPastSections, setShowPastSections] = useState(false);


const [sections, setSections] = useState<SectionWithItems[]>([]);
const [sectionSortModes, setSectionSortModes] = useState<Record<string, ItemSortMode>>({});

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [sectionEditState, setSectionEditState] = useState<SectionEditState | null>(null);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editState, setEditState] = useState<EditState | null>(null);

  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [sectionForm, setSectionForm] = useState<SectionForm>({
    title: '',
    category: 'Foire' as MarketCategory,
    startDate: '',
    endDate: '',
    importance: 1,
    website: '',
    notes: '',
  });

  const [itemForm, setItemForm] = useState<ItemForm>({
    sectionId: '',
    itemType: 'web_link' as MarketItemType,
    label: '',
    url: '',
    addedAt: new Date().toISOString().slice(0, 10),
    notes: '',
    documentType: 'market_pdf',
    auctionHouse: '',
    auctionCity: '',
    auctionType: 'Live',
    onlineStartDate: '',
    onlineEndDate: '',
    onlineStartTime: '',
    onlineEndTime: '',
    auctionDate: '',
    auctionTime: '',
    lotInfo: '',
    sessions: [] as SessionEditState[],
    catalogueStatus: '',
  });
  const [itemFile, setItemFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const canEdit = role === 'Administrator' || role === 'Editor';
  const selectedItemSection = sections.find((section) => section.id === itemForm.sectionId);
  const isAuctionItemSection = selectedItemSection?.category === 'Ventes aux enchères';

  


function getDefaultSortMode(section: MarketSection): ItemSortMode {
  return section.category === 'Ventes aux enchères'
    ? 'auction_datetime_asc'
    : 'created_desc';
}



function getSectionSortMode(section: MarketSection): ItemSortMode {
  return sectionSortModes[section.id] ?? getDefaultSortMode(section);
}


  const applyMarketData = useCallback((result: MarketDataResult) => {
    setRole(result.role);
    setLoading(false);

    if (result.errorMessage) {
      setErrorMessage(result.errorMessage);
      return;
    }

    const merged = result.sections ?? [];
    setSections(merged);

    setSectionSortModes((prev) => {
      const next = { ...prev };

      merged.forEach((section) => {
        if (!next[section.id]) {
          next[section.id] = getDefaultSortMode(section);
        }
      });

      return next;
    });

    setExpandedSections((prev) => {
      const next: Record<string, boolean> = { ...prev };

      merged.forEach((section) => {
        if (typeof next[section.id] === 'undefined') {
          next[section.id] = false;
        }
      });

      return next;
    });

    if (merged.length > 0) {
      const today = getLocalDateKey(new Date());
      const firstFutureId = getUpcomingSections(merged, today)[0]?.id ?? '';
      setItemForm((prev) => (
        prev.sectionId ? prev : { ...prev, sectionId: firstFutureId }
      ));
    }

    setErrorMessage(null);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    applyMarketData(await fetchMarketData());
  }, [applyMarketData]);

  useEffect(() => {
    let active = true;

    async function loadInitialData() {
      const result = await fetchMarketData();
      if (active) applyMarketData(result);
    }

    void loadInitialData();
    return () => {
      active = false;
    };
  }, [applyMarketData]);

  const draftRestoredRef = useRef(false);
  const [draftReady, setDraftReady] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- one-time restore of the saved draft after the data loads */
  useEffect(() => {
    // Wait for a known role: a failed load must not overwrite the saved entries.
    if (loading || !role || draftRestoredRef.current) return;
    draftRestoredRef.current = true;

    const draft = role === 'Viewer' ? null : loadMarketDraft<MarketDraft>(window.sessionStorage);
    let restored = false;
    if (draft?.sectionForm) {
      setSectionForm({ ...draft.sectionForm, importance: draft.sectionForm.importance ?? 1 });
      restored = true;
    }
    if (draft?.itemForm) {
      const today = getLocalDateKey(new Date());
      const futureSections = getUpcomingSections(sections, today);
      const sectionId = futureSections.some((section) => section.id === draft.itemForm?.sectionId)
        ? draft.itemForm.sectionId
        : futureSections[0]?.id ?? '';
      setItemForm({ ...EMPTY_AUCTION_TYPE_FIELDS, ...draft.itemForm, sectionId });
      restored = true;
    }
    const sectionToEdit = draft?.sectionEditState;
    if (sectionToEdit && sections.some((section) => section.id === sectionToEdit.id)) {
      setSectionEditState({ ...sectionToEdit, importance: sectionToEdit.importance ?? 1 });
      restored = true;
    }
    const itemToEdit = draft?.editState;
    if (itemToEdit && sections.some((section) => section.items.some((item) => item.id === itemToEdit.id))) {
      setEditingItemId(itemToEdit.id);
      setEditState({ ...EMPTY_AUCTION_TYPE_FIELDS, ...itemToEdit });
      restored = true;
    }
    if (restored) setMessage('Unsaved entries were restored. Select any attached file again.');
    setDraftReady(true);
  }, [loading, role, sections]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!draftReady) return;
    const draft: MarketDraft = {};
    if (
      sectionForm.importance !== 1 ||
      hasText(sectionForm.title, sectionForm.startDate, sectionForm.endDate, sectionForm.website, sectionForm.notes)
    ) {
      draft.sectionForm = sectionForm;
    }
    if (
      itemForm.sessions.length > 0 ||
      hasText(
        itemForm.label, itemForm.url, itemForm.notes, itemForm.auctionHouse, itemForm.auctionCity,
        itemForm.auctionDate, itemForm.auctionTime, itemForm.lotInfo, itemForm.catalogueStatus,
        itemForm.onlineStartDate, itemForm.onlineEndDate, itemForm.onlineStartTime, itemForm.onlineEndTime
      )
    ) {
      draft.itemForm = itemForm;
    }
    if (sectionEditState) draft.sectionEditState = sectionEditState;
    if (editState) draft.editState = editState;
    saveMarketDraft(window.sessionStorage, draft);
  }, [draftReady, sectionForm, itemForm, sectionEditState, editState]);


const todayDate = getLocalDateKey(new Date());
  const futureSections = useMemo(
    () => getUpcomingSections(sections, todayDate),
    [sections, todayDate]
  );
const displaySections = useMemo(() => {
  const sortedSections = sections.map((section) => ({
    ...section,
    items: sortItems(
      section.items,
      sectionSortModes[section.id] ?? getDefaultSortMode(section),
      section.category
    ),
  }));

  const compareByStartDate = (a: SectionWithItems, b: SectionWithItems, descending: boolean) => {
    if (a.start_date !== b.start_date) {
      if (!a.start_date) return 1;
      if (!b.start_date) return -1;
      return descending
        ? b.start_date.localeCompare(a.start_date)
        : a.start_date.localeCompare(b.start_date);
    }

    if (a.position !== b.position) return a.position - b.position;
    return a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' });
  };

  const futureSections = sortedSections
    .filter((section) => !isPastSection(section, todayDate))
    .sort((a, b) => compareByStartDate(a, b, false));
  const pastSections = sortedSections
    .filter((section) => isPastSection(section, todayDate))
    .sort((a, b) => compareByStartDate(a, b, true));

  return [...futureSections, ...pastSections];
}, [sections, sectionSortModes, todayDate]);

const calendarSections = useMemo(() => displaySections
  .map((section) => {
    const entries: CalendarEntry[] = section.items
      .flatMap((item) => {
        const times = [
          { key: item.id, datetime: item.auction_datetime, lotInfo: item.lot_info },
          ...item.sessions.map((session) => ({
            key: session.id,
            datetime: session.session_datetime as string | null,
            lotInfo: session.lot_info,
          })),
        ];
        return times
          .filter((time) => {
            const { auctionDate } = parseAuctionDateTimeRaw(time.datetime);
            return Boolean(auctionDate) && auctionDate > todayDate;
          })
          .map((time) => ({
            key: time.key,
            item,
            datetime: time.datetime as string,
            lotInfo: time.lotInfo,
            showDetails: false,
          }));
      })
      .sort((a, b) =>
        a.datetime.localeCompare(b.datetime) ||
        a.item.label.localeCompare(b.item.label, 'en', { sensitivity: 'base' })
      );

    const seenItems = new Set<string>();
    entries.forEach((entry) => {
      if (!seenItems.has(entry.item.id)) {
        seenItems.add(entry.item.id);
        entry.showDetails = true;
      }
    });

    return { ...section, entries };
  })
  .filter((section) => section.entries.length > 0)
  // Sections are listed by their nearest upcoming sale, not by the section date.
  .sort((a, b) =>
    a.entries[0].datetime.localeCompare(b.entries[0].datetime) ||
    a.title.localeCompare(b.title, 'en', { sensitivity: 'base' })
  ), [displaySections, todayDate]);

const calendarEntryCount = calendarSections.reduce(
  (count, section) => count + section.entries.length,
  0
);
const calendarSaleCount = calendarSections.reduce(
  (count, section) =>
    count + section.entries.filter((entry) => entry.showDetails).length,
  0
);
const showCalendarStatusColumn = canEdit &&
  calendarSections.some((section) => section.category === 'Ventes aux enchères');

const fairCalendarSections = useMemo(() => displaySections
  .filter((section) => {
    if (section.category !== 'Foire') return false;
    const lastDay = section.end_date ?? section.start_date;
    return Boolean(lastDay && lastDay >= todayDate);
  })
  .sort((a, b) =>
    (a.start_date ?? a.end_date ?? '').localeCompare(b.start_date ?? b.end_date ?? '') ||
    a.title.localeCompare(b.title, 'en', { sensitivity: 'base' })
  ), [displaySections, todayDate]);


  function toggleSection(sectionId: string) {
    setExpandedSections((prev) => ({
      ...prev,
      [sectionId]: !prev[sectionId],
    }));
  }


  function startInlineEdit(item: MarketSectionItemView) {
    setEditingItemId(item.id);
    setEditState(makeEditState(item));
    setMessage(null);
    setErrorMessage(null);
  }

  function cancelInlineEdit() {
    setEditingItemId(null);
    setEditState(null);
  }

  async function handleSaveInlineEdit(item: MarketSectionItemView) {
    if (!canEdit || !editState || editingItemId !== item.id) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const label = editState.label.trim();
    const url = editState.url.trim();

    if (!label) {
      setErrorMessage('Le label est obligatoire.');
      setSaving(false);
      return;
    }

    if (!url && !isSharePointDocument(item)) {
      setErrorMessage('Le lien est obligatoire.');
      setSaving(false);
      return;
    }

    const isAuctionItem = sections.find((section) => section.id === item.section_id)?.category === 'Ventes aux enchères';
    const isOnline = isAuctionItem && editState.auctionType === 'Online';
    const onlineError = isOnline ? validateOnlineDates(editState) : null;
    if (onlineError) {
      setErrorMessage(onlineError);
      setSaving(false);
      return;
    }
    const editedSessions = isOnline ? [] : editState.sessions;

    if (editedSessions.length > 0 && !editState.auctionDate) {
      setErrorMessage('Enter the sale date before adding sale times.');
      setSaving(false);
      return;
    }
    if (editedSessions.some((session) => !session.time)) {
      setErrorMessage('Enter a time for each additional sale time.');
      setSaving(false);
      return;
    }

    const sessionsWithIds = editedSessions.map((session) => ({
      ...session,
      id: session.id ?? crypto.randomUUID(),
    }));
    setEditState((prev) => prev ? { ...prev, sessions: sessionsWithIds } : prev);

    const auctionHouse = editState.auctionHouse.trim() || null;
    const auctionCity = editState.auctionCity.trim() || null;
    const auctionDateTime = isOnline ? null : buildAuctionDateTime(editState.auctionDate, editState.auctionTime);
    const notes = editState.notes.trim() || null;
    const addedAt = editState.addedAt || item.added_at;

    const { error: itemUpdateError } = await supabase
      .from('market_section_items')
      .update({
        label,
        added_at: addedAt,
        notes,
        auction_house: auctionHouse,
        auction_city: auctionCity,
        auction_datetime: auctionDateTime,
        lot_info: editState.lotInfo.trim() || null,
        catalogue_status: editState.catalogueStatus || null,
        ...(isAuctionItem ? auctionTypeColumns(editState) : {}),
        ...(item.item_type === 'web_link' ? { url } : {}),
      })
      .eq('id', item.id);

    if (itemUpdateError) {
      console.error('UPDATE MARKET ITEM ERROR', itemUpdateError);
      setErrorMessage(`Impossible d’enregistrer la ressource : ${itemUpdateError.message}`);
      setSaving(false);
      return;
    }

    const originalDate = parseAuctionDateTimeRaw(item.auction_datetime).auctionDate;
    const sessionRows = sessionsWithIds
      .map((session) => ({
        id: session.id,
        item_id: item.id,
        session_datetime: buildAuctionDateTime(
          item.sessions.some((existing) => existing.id === session.id) && session.date !== originalDate
            ? session.date
            : editState.auctionDate,
          session.time
        ),
        lot_info: session.lotInfo.trim() || null,
      }));

    const { error: sessionsError } = sessionRows.length === 0
      ? { error: null }
      : await supabase.from('market_auction_sessions').upsert(sessionRows);
    if (sessionsError) {
      console.error('UPDATE MARKET AUCTION SESSIONS ERROR', sessionsError);
      setErrorMessage(`The resource was updated, but its additional sale times could not be saved: ${sessionsError.message}`);
      setSaving(false);
      return;
    }

    const removedSessionIds = item.sessions
      .filter((session) => !editedSessions.some((edited) => edited.id === session.id))
      .map((session) => session.id);
    if (removedSessionIds.length > 0) {
      const { error } = await supabase
        .from('market_auction_sessions')
        .delete()
        .eq('item_id', item.id)
        .in('id', removedSessionIds);
      if (error) {
        console.error('DELETE MARKET AUCTION SESSIONS ERROR', error);
        setErrorMessage(`The resource was updated, but removed sale times could not be deleted: ${error.message}`);
        setSaving(false);
        return;
      }
    }
    if (item.item_type === 'document' && item.document_id) {
      const { error: documentUpdateError } = await supabase
        .from('documents')
        .update({
          ...(isSharePointDocument(item) ? {} : { url }),
          document_type: editState.documentType || item.document_type || 'market_pdf',
        })
        .eq('id', item.document_id);

      if (documentUpdateError) {
        console.error('UPDATE MARKET DOCUMENT ERROR', documentUpdateError);
        setErrorMessage(`Impossible de mettre à jour le document : ${documentUpdateError.message}`);
        setSaving(false);
        return;
      }
    }

    setMessage('Ressource mise à jour.');
    setSaving(false);
    setEditingItemId(null);
    setEditState(null);
    await loadData();
  }

  async function handleCatalogueStatusChange(itemId: string, value: string) {
    if (!canEdit) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const { error } = await supabase
      .from('market_section_items')
      .update({ catalogue_status: value || null })
      .eq('id', itemId);

    if (error) {
      console.error('UPDATE MARKET CATALOGUE STATUS ERROR', error);
      setErrorMessage(`Unable to update catalogue status: ${error.message}`);
      setSaving(false);
      return;
    }

    setMessage('Catalogue status updated.');
    setSaving(false);
    await loadData();
  }

  async function handlePaddlePlacesChange(itemId: string, value: string) {
    if (!canEdit) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const { error } = await supabase
      .from('market_section_items')
      .update({ paddle_places: value || null })
      .eq('id', itemId);

    if (error) {
      console.error('UPDATE MARKET PADDLE/PLACES ERROR', error);
      setErrorMessage(`Unable to update Paddle/Places: ${error.message}`);
      setSaving(false);
      return;
    }

    setMessage('Paddle/Places updated.');
    setSaving(false);
    await loadData();
  }

  async function changeAuctionFile(itemId: string, init: RequestInit) {
    if (!canEdit || saving) return;
    setSaving(true);
    setMessage(null);
    setErrorMessage(null);
    let failure: string | null = null;
    try {
      const response = await fetch(`/api/market/items/${itemId}/auction-files`, { ...init, credentials: 'include' });
      if (!response.ok) {
        const body: unknown = await response.json();
        failure = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
          ? body.error : 'Unable to save the auction document.';
      }
    } catch (error) {
      console.error('SAVE AUCTION DOCUMENT ERROR', error);
      failure = 'Unable to save the auction document.';
    }
    await loadData();
    if (failure) setErrorMessage(failure);
    else setMessage('Auction document saved.');
    setSaving(false);
  }

  function uploadAuctionFile(section: SectionWithItems, item: MarketSectionItemView, kind: AuctionFile['kind'], file: File) {
    const link = section.auctionFileLinks.find(entry => entry.item_id === item.id && entry.kind === kind);
    const shared = link && section.auctionFileLinks.filter(entry => entry.file_id === link.file_id).length > 1;
    if (shared && !window.confirm('Replace this shared catalogue for all linked sales?')) return;
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file);
    void changeAuctionFile(item.id, { method: 'POST', body: form });
  }

  async function removeAuctionFiles(files: AuctionFile[]) {
    for (const file of files) {
      try {
        const response = await fetch(`/api/market/auction-files/${file.id}`, {
          method: 'DELETE', credentials: 'include',
        });
        if (!response.ok) {
          const body: unknown = await response.json();
          return body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
            ? body.error : 'Unable to delete the auction document.';
        }
      } catch (error) {
        console.error('DELETE AUCTION DOCUMENT ERROR', error);
        return 'Unable to delete the auction document.';
      }
    }
    return null;
  }

  async function deleteAuctionFile(file: AuctionFile) {
    if (!canEdit || saving || !window.confirm(
      file.kind === 'catalogue'
        ? 'Delete this catalogue for all linked sales?'
        : 'Delete this result PDF?'
    )) return;
    setSaving(true);
    setErrorMessage(null);
    const failure = await removeAuctionFiles([file]);
    await loadData();
    if (failure) setErrorMessage(failure);
    else setMessage('Auction document deleted.');
    setSaving(false);
  }

  async function handleCreateSection(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const title = sectionForm.title.trim();

    if (!title) {
      setErrorMessage('Le titre de la section est obligatoire.');
      setSaving(false);
      return;
    }

    const { error } = await supabase.from('market_sections').insert({
      title,
      category: sectionForm.category,
      start_date: sectionForm.startDate || null,
      end_date: sectionForm.endDate || null,
      importance: sectionForm.importance,
      website_url: sectionForm.website.trim() || null,
      notes: sectionForm.notes.trim() || null,
      position: sections.length,
    });

    if (error) {
      console.error('CREATE MARKET SECTION ERROR', error);
      setErrorMessage(`Impossible de créer la section : ${error.message}`);
      setSaving(false);
      return;
    }

    setSectionForm({
      title: '',
      category: 'Foire',
      startDate: '',
      endDate: '',
      importance: 1,
      website: '',
      notes: '',
    });

    setMessage('Section créée.');
    setSaving(false);
    await loadData();
  }

  async function handleSectionImportanceChange(sectionId: string, importance: number) {
    if (!canEdit || saving) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const { error } = await supabase
      .from('market_sections')
      .update({ importance })
      .eq('id', sectionId);

    if (error) {
      console.error('UPDATE MARKET SECTION IMPORTANCE ERROR', error);
      setErrorMessage(`Unable to update section importance: ${error.message}`);
      setSaving(false);
      return;
    }

    setSections((current) =>
      current.map((section) => section.id === sectionId ? { ...section, importance } : section)
    );
    setMessage('Section importance updated.');
    setSaving(false);
  }

  async function handleSectionViewedChange(sectionId: string, viewed: boolean) {
    if (!canEdit || saving) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const { error } = await supabase
      .from('market_sections')
      .update({ viewed_by_blondeau: viewed })
      .eq('id', sectionId);

    if (error) {
      console.error('UPDATE MARKET SECTION VIEWED ERROR', error);
      setErrorMessage(`Unable to update viewed status: ${error.message}`);
      setSaving(false);
      return;
    }

    setSections((current) =>
      current.map((section) => section.id === sectionId ? { ...section, viewed_by_blondeau: viewed } : section)
    );
    setMessage('Viewed status updated.');
    setSaving(false);
  }

  function renderViewedCheckbox(section: MarketSection) {
    if (!canEdit && !section.viewed_by_blondeau) return null;

    return (
      <input
        type="checkbox"
        aria-label={`Viewed by Blondeau & Cie: ${section.title}`}
        title="View by Blondeau & Cie."
        checked={section.viewed_by_blondeau === true}
        disabled={!canEdit || saving}
        onChange={(event) => void handleSectionViewedChange(section.id, event.target.checked)}
        className="m-0 h-[16.8px] w-[16.8px] shrink-0 rounded-sm border accent-[#006b42]"
        style={{ marginLeft: '8px', verticalAlign: 'middle' }}
      />
    );
  }

  function startSectionEdit(section: MarketSection) {
    setSectionEditState({
      id: section.id,
      title: section.title,
      category: section.category,
      startDate: section.start_date ?? '',
      endDate: section.end_date ?? '',
      importance: section.importance ?? 1,
      website: section.website_url ?? '',
      notes: section.notes ?? '',
    });
    setEditingItemId(null);
    setEditState(null);
    setMessage(null);
    setErrorMessage(null);
  }

  function cancelSectionEdit() {
    setSectionEditState(null);
  }

  async function handleSaveSectionEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit || !sectionEditState) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const title = sectionEditState.title.trim();
    if (!title) {
      setErrorMessage('Section title is required.');
      setSaving(false);
      return;
    }

    const { error } = await supabase
      .from('market_sections')
      .update({
        title,
        category: sectionEditState.category,
        start_date: sectionEditState.startDate || null,
        end_date: sectionEditState.endDate || null,
        importance: sectionEditState.importance,
        website_url: sectionEditState.website.trim() || null,
        notes: sectionEditState.notes.trim() || null,
      })
      .eq('id', sectionEditState.id);

    if (error) {
      console.error('UPDATE MARKET SECTION ERROR', error);
      setErrorMessage(`Unable to update section: ${error.message}`);
      setSaving(false);
      return;
    }

    setSectionEditState(null);
    setMessage('Section updated.');
    setSaving(false);
    await loadData();
  }

    async function handleCreateItem(e: React.FormEvent<HTMLFormElement>) {

    e.preventDefault();
    if (!canEdit) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const label = itemForm.label.trim();
    const sectionId = itemForm.sectionId;
    const notes = itemForm.notes.trim() || null;
    const addedAt = itemForm.addedAt || new Date().toISOString().slice(0, 10);
    const auctionHouse = itemForm.auctionHouse.trim() || null;
    const auctionCity = itemForm.auctionCity.trim() || null;
    const isOnlineItem = isAuctionItemSection && itemForm.auctionType === 'Online';
    const auctionDateTime = isOnlineItem ? null : buildAuctionDateTime(itemForm.auctionDate, itemForm.auctionTime);
    const auctionTypeFields = isAuctionItemSection ? auctionTypeColumns(itemForm) : {};
    const lotInfo = isAuctionItemSection ? itemForm.lotInfo.trim() || null : null;
    const sessionRowsFor = (itemId: string) =>
      (isAuctionItemSection && !isOnlineItem ? itemForm.sessions : [])
        .map((session) => ({
          item_id: itemId,
          session_datetime: buildAuctionDateTime(itemForm.auctionDate, session.time),
          lot_info: session.lotInfo.trim() || null,
        }))
        .filter((row) => row.session_datetime);

    if (!sectionId || !futureSections.some((section) => section.id === sectionId)) {
      setErrorMessage('Please select an upcoming section.');
      setSaving(false);
      return;
    }

    if (!label) {
      setErrorMessage('Le label est obligatoire.');
      setSaving(false);
      return;
    }

    if (isOnlineItem) {
      const onlineError = validateOnlineDates(itemForm);
      if (onlineError) {
        setErrorMessage(onlineError);
        setSaving(false);
        return;
      }
    }

    if (isAuctionItemSection && !isOnlineItem && itemForm.sessions.length > 0 && !itemForm.auctionDate) {
      setErrorMessage('Enter the sale date before adding sale times.');
      setSaving(false);
      return;
    }
    if (isAuctionItemSection && !isOnlineItem && itemForm.sessions.some((session) => !session.time)) {
      setErrorMessage('Enter a time for each additional sale time.');
      setSaving(false);
      return;
    }

    if (itemForm.itemType === 'web_link') {
      const url = itemForm.url.trim();

      if (!url) {
        setErrorMessage('L’URL est obligatoire pour un lien web.');
        setSaving(false);
        return;
      }

      const { data: linkData, error } = await supabase.from('market_section_items').insert({
        section_id: sectionId,
        item_type: 'web_link',
        label,
        url,
        added_at: addedAt,
        notes,
        position: 0,
        auction_house: auctionHouse,
        auction_city: auctionCity,
        auction_datetime: auctionDateTime,
        lot_info: lotInfo,
        catalogue_status: isAuctionItemSection ? itemForm.catalogueStatus || null : null,
        ...auctionTypeFields,
      }).select('id').single();

      if (error) {
        console.error('CREATE MARKET WEB LINK ERROR', error);
        setErrorMessage(`Impossible d’ajouter le lien : ${error.message}`);
        setSaving(false);
        return;
      }

      const linkSessionRows = linkData?.id ? sessionRowsFor(linkData.id) : [];
      if (linkSessionRows.length > 0) {
        const { error: sessionsError } = await supabase
          .from('market_auction_sessions')
          .insert(linkSessionRows);
        if (sessionsError) {
          console.error('CREATE MARKET AUCTION SESSIONS ERROR', sessionsError);
          setErrorMessage(`Unable to save the additional sale times: ${sessionsError.message}`);
          setSaving(false);
          await loadData();
          return;
        }
      }

      setItemForm((prev) => ({
        ...prev,
        label: '',
        url: '',
        notes: '',
        addedAt: new Date().toISOString().slice(0, 10),
        documentType: 'market_pdf',
        auctionHouse: '',
        auctionCity: '',
        auctionType: 'Live',
        onlineStartDate: '',
        onlineEndDate: '',
        onlineStartTime: '',
        onlineEndTime: '',
        auctionDate: '',
        auctionTime: '',
        lotInfo: '',
        sessions: [],
        catalogueStatus: '',
      }));

      setMessage('Lien ajouté.');
      setSaving(false);
      await loadData();
      return;
    }

    const documentUrl = itemForm.url.trim();

    if (!documentUrl && !itemFile) {
      setErrorMessage('Choisissez un fichier ou saisissez une URL pour un document.');
      setSaving(false);
      return;
    }

    const { data: itemData, error: itemError } = await supabase
      .from('market_section_items')
      .insert({
        section_id: sectionId,
        item_type: 'document',
        label,
        added_at: addedAt,
        notes,
        position: 0,
        auction_house: auctionHouse,
        auction_city: auctionCity,
        auction_datetime: auctionDateTime,
        lot_info: lotInfo,
        catalogue_status: isAuctionItemSection ? itemForm.catalogueStatus || null : null,
        ...auctionTypeFields,
      })
      .select('id')
      .single();

    if (itemError || !itemData?.id) {
      console.error('CREATE MARKET DOCUMENT ITEM ERROR', itemError);
      setErrorMessage(
        `Impossible de créer la ressource document : ${itemError?.message ?? 'Erreur inconnue'}`
      );
      setSaving(false);
      return;
    }

    const documentSessionRows = sessionRowsFor(itemData.id);
    if (documentSessionRows.length > 0) {
      const { error: sessionsError } = await supabase
        .from('market_auction_sessions')
        .insert(documentSessionRows);
      if (sessionsError) {
        console.error('CREATE MARKET AUCTION SESSIONS ERROR', sessionsError);
        // Sessions are removed with the item thanks to the cascade delete.
        await supabase.from('market_section_items').delete().eq('id', itemData.id);
        setErrorMessage(`Unable to save the additional sale times: ${sessionsError.message}`);
        setSaving(false);
        return;
      }
    }

    if (itemFile) {
      const body = new FormData();
      body.append('file', itemFile);
      body.append('document_type', itemForm.documentType || 'market_pdf');

      const uploadRes = await fetch(`/api/market/items/${itemData.id}/sharepoint-document`, {
        method: 'POST',
        credentials: 'include',
        body,
      });

      if (!uploadRes.ok) {
        const uploadError = await uploadRes.json().catch(() => null);
        await supabase.from('market_section_items').delete().eq('id', itemData.id);
        setErrorMessage(`Impossible d’uploader le fichier : ${uploadError?.error ?? 'erreur inconnue'}`);
        setSaving(false);
        return;
      }
    } else {
      const { error: documentError } = await supabase.from('documents').insert({
        url: documentUrl,
        document_type: itemForm.documentType || 'market_pdf',
        market_section_item_id: itemData.id,
        position: 0,
        artwork_id: null,
      });

      if (documentError) {
        console.error('CREATE MARKET DOCUMENT ERROR raw:', documentError);

        await supabase.from('market_section_items').delete().eq('id', itemData.id);

        setErrorMessage(
          `Impossible d’ajouter le document : ${
            documentError?.message ||
            documentError?.details ||
            documentError?.hint ||
            'erreur inconnue'
          }`
        );
        setSaving(false);
        return;
      }
    }

    setItemFile(null);
    setItemForm((prev) => ({
      ...prev,
      label: '',
      url: '',
      notes: '',
      addedAt: new Date().toISOString().slice(0, 10),
      documentType: 'market_pdf',
      auctionHouse: '',
      auctionCity: '',
      auctionType: 'Live',
      onlineStartDate: '',
      onlineEndDate: '',
      onlineStartTime: '',
      onlineEndTime: '',
      auctionDate: '',
      auctionTime: '',
      lotInfo: '',
      sessions: [],
      catalogueStatus: '',
    }));

    setMessage('Document ajouté.');
    setSaving(false);
    await loadData();
  }

  async function removeSharePointFiles(items: MarketSectionItemView[]) {
    for (const item of items) {
      if (!item.document_id || !isSharePointDocument(item)) continue;
      const res = await fetch(`/api/documents/${item.document_id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) return false;
    }
    return true;
  }

  async function handleDeleteItem(itemId: string) {
    if (!canEdit) return;

    const section = sections.find(s => s.items.some(item => item.id === itemId));
    const fileIds = new Set(section?.auctionFileLinks.filter(link => link.item_id === itemId).map(link => link.file_id) ?? []);
    const auctionFiles = section?.auctionFiles.filter(file => fileIds.has(file.id)) ?? [];
    const hasSharedCatalogue = section?.auctionFileLinks.some(link =>
      fileIds.has(link.file_id) && link.kind === 'catalogue' && link.item_id !== itemId
    );
    const ok = window.confirm(hasSharedCatalogue
      ? 'Delete this sale and its documents? Its shared catalogue will also be deleted for all linked sales.'
      : 'Delete this resource and its auction documents?');
    if (!ok) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const auctionFileError = await removeAuctionFiles(auctionFiles);
    if (auctionFileError) {
      setSaving(false);
      await loadData();
      setErrorMessage(`${auctionFileError} Some documents may already have been deleted.`);
      return;
    }

    const target = sections.flatMap((s) => s.items).filter((i) => i.id === itemId);
    if (!(await removeSharePointFiles(target))) {
      setSaving(false);
      await loadData();
      setErrorMessage('Unable to delete the SharePoint file. Some auction documents may already have been deleted.');
      return;
    }

    const { error } = await supabase.from('market_section_items').delete().eq('id', itemId);

    if (error) {
      console.error('DELETE MARKET ITEM ERROR', error);
      setSaving(false);
      await loadData();
      setErrorMessage(`Unable to delete the resource: ${error.message}. Its documents may already have been deleted.`);
      return;
    }

    setMessage('Ressource supprimée.');
    setSaving(false);
    await loadData();
  }

  async function handleDeleteSection(sectionId: string) {
    if (!canEdit) return;

    const ok = window.confirm(
      'Delete this section? All linked resources and auction documents will also be deleted.'
    );
    if (!ok) return;

    setSaving(true);
    setMessage(null);
    setErrorMessage(null);

    const sectionItems = sections.find((s) => s.id === sectionId)?.items ?? [];
    const auctionFiles = sections.find((s) => s.id === sectionId)?.auctionFiles ?? [];
    const auctionFileError = await removeAuctionFiles(auctionFiles);
    if (auctionFileError) {
      setSaving(false);
      await loadData();
      setErrorMessage(`${auctionFileError} Some documents may already have been deleted.`);
      return;
    }
    if (!(await removeSharePointFiles(sectionItems))) {
      setSaving(false);
      await loadData();
      setErrorMessage('Unable to delete the SharePoint files. Some auction documents may already have been deleted.');
      return;
    }

    const { error } = await supabase.from('market_sections').delete().eq('id', sectionId);

    if (error) {
      console.error('DELETE MARKET SECTION ERROR', error);
      setSaving(false);
      await loadData();
      setErrorMessage(`Unable to delete the section: ${error.message}. Its documents may already have been deleted.`);
      return;
    }

    setMessage('Section supprimée.');
    setSaving(false);
    await loadData();
  }

  const twoColumnsResponsiveStyle: CSSProperties = {
    ...styles.doubleColumn,
    gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
  };


  return (
        <main
      style={{
        paddingTop: 96,
        paddingLeft: 10,
        paddingRight: 10,
        paddingBottom: 56,
        minHeight: "100vh",
        background: "#f4f5f4",
      }}
    >
    <div style={styles.page}>
      <div style={styles.pageInner}>
        <div style={styles.topBar}>
          <div>
            <h1 style={styles.title}>Exhibitions and Art Market events</h1>
            <p style={{ display: 'flex', alignItems: 'center', gap: '6px', margin: '8px 0 0', fontSize: '13px', color: '#334155' }}>
              <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '13px', height: '13px', borderRadius: '2px', background: '#006b42', color: '#fff', fontSize: '12px', lineHeight: 1 }}>✓</span>
              : View by Blondeau &amp; Cie.
            </p>
          </div>

          <div style={styles.pillRow}>
            {viewMode === 'sections' ? null : (
              <span className="market-page-count">
                {viewMode === 'calendar'
                  ? `${calendarSaleCount} sales`
                  : `${fairCalendarSections.length} fairs`}
              </span>
            )}
            <button
              type="button"
              onClick={() => setViewMode('sections')}
              aria-pressed={viewMode === 'sections'}
              style={{
                ...styles.sortButton,
                ...(viewMode === 'sections' ? styles.sortButtonActive : {}),
              }}
            >
              Sections
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              aria-pressed={viewMode === 'calendar'}
              style={{
                ...styles.sortButton,
                ...(viewMode === 'calendar' ? styles.sortButtonActive : {}),
              }}
            >
              Auction calendar
            </button>
            <button
              type="button"
              onClick={() => setViewMode('fairs')}
              aria-pressed={viewMode === 'fairs'}
              style={{
                ...styles.sortButton,
                ...(viewMode === 'fairs' ? styles.sortButtonActive : {}),
              }}
            >
              Fairs calendar
            </button>
          </div>
        </div>

        {message ? <div style={styles.alertSuccess}>{message}</div> : null}
        {errorMessage ? <div style={styles.alertError}>{errorMessage}</div> : null}




{viewMode === 'fairs' ? (
  <div style={styles.card}>
    <div style={styles.cardHeader}>
      <h2 style={styles.cardTitle}>Fairs calendar</h2>
      <p style={styles.cardSubtitle}>Upcoming and ongoing art fairs sorted by start date.</p>
    </div>
    <div style={styles.cardBody}>
      {loading ? (
        <div style={styles.emptyBox}>Loading…</div>
      ) : fairCalendarSections.length === 0 ? (
        <div style={styles.emptyBox}>No upcoming fairs found. Add dates to a fair section to show it here.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table
            className="market-calendar-table"
            aria-label="Fairs calendar"
            style={{ width: '100%', minWidth: '480px', borderCollapse: 'collapse', textAlign: 'left' }}
          >
            <thead>
              <tr style={{ borderBottom: '2px solid #cbd5e1', color: '#334155' }}>
                <th scope="col" style={{ padding: '12px 10px' }}>Dates</th>
                <th scope="col" style={{ padding: '12px 10px' }}>Fair</th>
              </tr>
            </thead>
            <tbody>
              {fairCalendarSections.map((section) => (
                <tr key={section.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                  <td style={{ padding: '12px 10px', whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                    {formatFairDateRange(section.start_date, section.end_date)}
                    {' '}
                    <ImportanceStars
                      value={section.importance}
                      onChange={canEdit ? (importance) => void handleSectionImportanceChange(section.id, importance) : undefined}
                      disabled={saving}
                    />
                    {renderViewedCheckbox(section)}
                  </td>
                  <td style={{ padding: '12px 10px', minWidth: '220px', verticalAlign: 'top' }}>
                    {section.website_url ? (
                      <a
                        href={websiteHref(section.website_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ fontWeight: 700, color: '#143b2d', textDecoration: 'underline' }}
                      >
                        {section.title}
                      </a>
                    ) : (
                      <span style={{ fontWeight: 700, color: '#143b2d' }}>{section.title}</span>
                    )}
                    {section.notes ? (
                      <p
                        style={{
                          margin: '4px 0 0',
                          color: '#475569',
                          fontSize: '12px',
                          lineHeight: 1.4,
                          whiteSpace: 'pre-wrap',
                        }}
                      >
                        <LinkedText text={section.notes} />
                      </p>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  </div>
) : viewMode === 'calendar' ? (
  <div style={styles.card}>
    <div style={styles.cardHeader}>
      <h2 style={styles.cardTitle}>Auction calendar — local time</h2>
      <p style={styles.cardSubtitle}>Future sales grouped by Art Market section. Select a sale title to open its link.</p>
    </div>
    <div style={styles.cardBody}>
      {loading ? (
        <div style={styles.emptyBox}>Loading…</div>
      ) : calendarEntryCount === 0 ? (
        <div style={styles.emptyBox}>No future sales found. Add an auction date to a market resource to show it here.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table
            className={`market-calendar-table${canEdit ? ' market-calendar-table-editable' : ''}`}
            aria-label="Auction calendar"
            style={{ width: '100%', minWidth: canEdit ? '940px' : '760px', borderCollapse: 'collapse', textAlign: 'left' }}
          >
            <colgroup>
              <col className="market-calendar-date-column" />
              <col className="market-calendar-time-column" />
              <col className="market-calendar-house-column" />
              <col className="market-calendar-sale-column" />
              {showCalendarStatusColumn ? <col className="market-calendar-status-column" /> : null}
            </colgroup>
            <thead>
              <tr style={{ borderBottom: '2px solid #cbd5e1', color: '#334155' }}>
                <th className="market-calendar-date-cell" scope="col" style={{ padding: '12px 10px' }}>Date</th>
                <th className="market-calendar-time-cell" scope="col" style={{ padding: '12px 10px' }}>Time<br />(local time)</th>
                <th className="market-calendar-house-cell" scope="col" style={{ padding: '12px 10px' }}>Auction house</th>
                <th className="market-calendar-sale-cell" scope="col" style={{ padding: '12px 10px' }}>Sale</th>
                {showCalendarStatusColumn ? (
                  <th className="market-calendar-status-cell" scope="col" style={{ padding: '12px 10px' }}>
                    Catalogue<br />Paddle/Places
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {calendarSections.map((section) => (
                <Fragment key={section.id}>
                  <tr>
                    <th
                      colSpan={showCalendarStatusColumn ? 5 : 4}
                      scope="colgroup"
                      style={{
                        padding: '12px 10px',
                        background: '#e8eee9',
                        color: '#143b2d',
                        fontSize: '16px',
                        textTransform: 'capitalize',
                      }}
                    >
                      {section.title}
                    </th>
                  </tr>
                  {section.entries.map((entry) => {
                    const item = entry.item;
                    const href = getItemHref(item);
                    const { auctionDate, auctionTime } = parseAuctionDateTimeRaw(entry.datetime);
                    const outlookUrl =
                      section.category === 'Ventes aux enchères'
                        ? buildOutlookEventUrl({
                            title: item.label,
                            auctionHouse: item.auction_house,
                            city: item.auction_city,
                            auctionDateTime: entry.datetime,
                            url: href !== '#' ? href : null,
                            notes: item.notes,
                          })
                        : null;
                    return (
                      <tr key={entry.key} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td className="market-calendar-date-cell" style={{ padding: '12px 10px', whiteSpace: 'nowrap' }}>
                          {formatCalendarDate(auctionDate)}
                        </td>
                        <td className="market-calendar-time-cell" style={{ padding: '12px 10px', whiteSpace: 'nowrap' }}>
                          {auctionTime || '—'}
                        </td>
                        <td
                          className="market-calendar-house-cell"
                          style={{
                            padding: '12px 10px',
                            whiteSpace: 'nowrap',
                            color: getAuctionHouseColor(item.auction_house),
                            fontWeight: 700,
                          }}
                        >
                          {item.auction_house || '—'}
                          {item.auction_city ? (
                            <div style={{ fontSize: '12px', fontWeight: 500, color: '#475569' }}>
                              {item.auction_city}
                            </div>
                          ) : null}
                        </td>
                        <td className="market-calendar-sale-cell" style={{ padding: '12px 10px', minWidth: '280px' }}>
                          {href !== '#' ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#0f172a', textDecoration: 'underline', textUnderlineOffset: '3px' }}
                            >
                              {item.label}
                            </a>
                          ) : (
                            item.label
                          )}
                          {outlookUrl ? (
                            <a
                              className="no-print"
                              href={outlookUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ ...styles.outlookButton, marginLeft: '10px' }}
                              title="Create an Outlook meeting for this auction"
                              aria-label={`Create an Outlook meeting for ${item.label}`}
                            >
                              📅
                            </a>
                          ) : null}
                          {entry.lotInfo ? (
                            <p
                              style={{
                                margin: '4px 0 0',
                                color: '#334155',
                                fontSize: '12px',
                                lineHeight: 1.4,
                                fontWeight: 600,
                              }}
                            >
                              {entry.lotInfo}
                            </p>
                          ) : null}
                          {entry.showDetails && item.notes ? (
                            <p
                              style={{
                                margin: '4px 0 0',
                                color: '#475569',
                                fontSize: '12px',
                                lineHeight: 1.4,
                                whiteSpace: 'pre-wrap',
                              }}
                            >
                              <LinkedText text={item.notes} />
                            </p>
                          ) : null}
                        </td>
                        {section.category === 'Ventes aux enchères' && showCalendarStatusColumn && entry.showDetails ? (
                          <td className="market-calendar-status-cell" style={{ padding: '8px 10px', minWidth: '160px' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <select
                                className="market-calendar-control"
                                aria-label={`Catalogue status for ${item.label}`}
                                value={item.catalogue_status ?? ''}
                                onChange={(e) =>
                                  void handleCatalogueStatusChange(item.id, e.target.value)
                                }
                                disabled={saving}
                                style={styles.input}
                              >
                                <option value="">Catalogue: Not specified</option>
                                <option value="Yes">Catalogue: Yes</option>
                                <option value="No">Catalogue: No</option>
                                <option value="Received">Catalogue: Received</option>
                                <option value="Printed">Catalogue: Printed</option>
                              </select>
                              <span className="market-calendar-print-value">
                                Catalogue: {item.catalogue_status || '—'}
                              </span>
                              <select
                                className="market-calendar-control"
                                aria-label={`Paddle/Places for ${item.label}`}
                                value={item.paddle_places ?? ''}
                                onChange={(e) =>
                                  void handlePaddlePlacesChange(item.id, e.target.value)
                                }
                                disabled={saving}
                                style={styles.input}
                              >
                                <option value="">Paddle/Places: Not specified</option>
                                <option value="No">Paddle/Places: No</option>
                                <option value="Yes 1">Paddle/Places: Yes 1</option>
                                <option value="Yes 2">Paddle/Places: Yes 2</option>
                              </select>
                              <span className="market-calendar-print-value">
                                Paddle/Places: {item.paddle_places || '—'}
                              </span>
                            </div>
                          </td>
                        ) : showCalendarStatusColumn ? (
                          <td className="market-calendar-status-cell" />
                        ) : null}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  </div>
) : (
<div style={styles.sectionList}>
  {loading ? (
    <div style={styles.card}>
      <div style={styles.cardBody}>Loading…</div>
    </div>
  ) : displaySections.length === 0 ? (
    <div style={styles.card}>
      <div style={styles.cardBody}>No sections found for this filter.</div>
    </div>
  ) : (
    displaySections.map((section, index) => {
      const sectionIsPast = isPastSection(section, todayDate);
      const startsPeriod =
        index === 0 ||
        isPastSection(displaySections[index - 1], todayDate) !== sectionIsPast;
      const isExpanded = section.items.length > 0 && (expandedSections[section.id] ?? false);
      const startMonth = section.start_date?.slice(0, 7) ?? null;
      const previousStartMonth = displaySections[index - 1]?.start_date?.slice(0, 7) ?? null;
      const startsMonth = !sectionIsPast && (startsPeriod || startMonth !== previousStartMonth);

      const periodSeparator = startsPeriod && sectionIsPast ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          style={{
            width: '100%',
            height: '2px',
            flexShrink: 0,
            backgroundColor: '#a3b0aa',
            margin: '8px 0 0',
          }}
        />
      ) : null;

      const periodHeading = startsPeriod ? (
        <h2
          style={{
            margin: sectionIsPast ? 0 : '8px 0 0',
            fontSize: '1.92rem',
            fontWeight: 500,
            paddingBottom: '12px',
            borderBottom: '1px solid rgba(0,96,57,0.18)',
            textAlign: 'center',
          }}
        >
          {sectionIsPast ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '12px' }}>
              <button
                type="button"
                onClick={() => setShowPastSections((prev) => !prev)}
                style={styles.toggleButton}
                aria-expanded={showPastSections}
                aria-label={showPastSections ? 'Hide past sections' : 'Show past sections'}
              >
                {showPastSections ? '−' : '+'}
              </button>
              Past
            </span>
          ) : (
            'Future'
          )}
        </h2>
      ) : null;

      // Past sections stay hidden until the Past heading is expanded.
      if (sectionIsPast && !showPastSections) {
        if (!startsPeriod) return null;
        return (
          <Fragment key={section.id}>
            {periodSeparator}
            {periodHeading}
          </Fragment>
        );
      }

      return (
        <Fragment key={section.id}>
        {periodSeparator}
        {periodHeading}
        {startsMonth ? (
          <h3 style={{ margin: '12px 0 2px', fontSize: '18px', fontWeight: 700 }}>
            {formatStartMonth(section.start_date)}
          </h3>
        ) : null}
        <div style={{ ...styles.card, background: '#f5f6f5' }}>
          <div style={{ ...styles.cardHeader, background: '#f5f6f5' }}>
            <div style={styles.sectionHeaderRow}>
              <div style={{ minWidth: 0 }}>
                <div style={styles.sectionTitleRow}>
                  <h2 style={{ ...styles.sectionTitleText, color: CATEGORY_COLORS[section.category] }}>
                    {section.website_url ? (
                      <a
                        href={websiteHref(section.website_url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: 'inherit', textDecoration: 'underline' }}
                      >
                        {section.title}
                      </a>
                    ) : (
                      section.title
                    )}
                  </h2>
                  <span style={styles.metaRow}>
                    <span>{formatDateRange(section.start_date, section.end_date)}</span>
                    <ImportanceStars
                      value={section.importance}
                      onChange={canEdit ? (importance) => void handleSectionImportanceChange(section.id, importance) : undefined}
                      disabled={saving}
                    />
                    {renderViewedCheckbox(section)}
                  </span>
                  {section.items.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.id)}
                      style={styles.toggleButton}
                      aria-expanded={isExpanded}
                      aria-label={isExpanded ? 'Collapse section' : 'Expand section'}
                    >
                      {isExpanded ? '−' : '+'}
                    </button>
                  ) : null}
                </div>

                {section.notes ? (
                  <p style={{ ...styles.noteText, marginTop: '5px' }}>
                    <LinkedText text={section.notes} />
                  </p>
                ) : null}
              </div>

              <div style={styles.sectionActions}>




  {isExpanded ? <div style={styles.sortButtonsContainer}>
    {section.category === 'Ventes aux enchères' && (
      <button
        type="button"
        onClick={() =>
          setSectionSortModes((prev) => ({
            ...prev,
            [section.id]: 'auction_datetime_asc',
          }))
        }
        style={{
          ...styles.sortButton,
          ...styles.sectionSortButton,
          ...(getSectionSortMode(section) === 'auction_datetime_asc'
            ? styles.sortButtonActive
            : {}),
        }}
      >
        Sale Date
      </button>
    )}

    <button
      type="button"
      onClick={() =>
        setSectionSortModes((prev) => ({
          ...prev,
          [section.id]: 'label_asc',
        }))
      }
      style={{
        ...styles.sortButton,
        ...styles.sectionSortButton,
        ...(getSectionSortMode(section) === 'label_asc'
          ? styles.sortButtonActive
          : {}),
      }}
    >
      Alpha
    </button>

    <button
      type="button"
      onClick={() =>
        setSectionSortModes((prev) => ({
          ...prev,
          [section.id]: 'created_desc',
        }))
      }
      style={{
        ...styles.sortButton,
        ...styles.sectionSortButton,
        ...(getSectionSortMode(section) === 'created_desc'
          ? styles.sortButtonActive
          : {}),
      }}
    >
      Creation
    </button>
  </div> : null}

  {canEdit ? (
    <>
      <button
        type="button"
        onClick={() => startSectionEdit(section)}
        disabled={saving}
        style={{ ...getButtonStyle('secondary', saving), ...styles.compactButton }}
        aria-label={`Edit ${section.title}`}
      >
        ✏️
      </button>
      <button className="action-delete action-icon-small" aria-label="Delete section"
        title="Delete section"
        type="button"
        onClick={() => handleDeleteSection(section.id)}
        disabled={saving}
        style={getButtonStyle('danger', saving)}
      />
    </>
  ) : null}
</div>


              </div>
            </div>

          {sectionEditState?.id === section.id ? (
            <div style={styles.cardBody}>
              <form onSubmit={handleSaveSectionEdit} style={styles.formStack}>
                <div>
                  <label htmlFor={`section-title-${section.id}`} style={styles.label}>Title</label>
                  <input
                    id={`section-title-${section.id}`}
                    value={sectionEditState.title}
                    onChange={(e) =>
                      setSectionEditState((prev) =>
                        prev ? { ...prev, title: e.target.value } : prev
                      )
                    }
                    style={styles.input}
                    required
                  />
                </div>

                <div style={twoColumnsResponsiveStyle}>
                  <div>
                    <label htmlFor={`section-category-${section.id}`} style={styles.label}>Category</label>
                    <select
                      id={`section-category-${section.id}`}
                      value={sectionEditState.category}
                      onChange={(e) =>
                        setSectionEditState((prev) =>
                          prev
                            ? { ...prev, category: e.target.value as MarketCategory }
                            : prev
                        )
                      }
                      style={styles.input}
                    >
                      <option value="Foire">Fair</option>
                      <option value="Ventes aux enchères">Auction</option>
                      <option value="Autre">Museums / Foundations</option>
                      <option value="Galerie">Gallery</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor={`section-start-date-${section.id}`} style={styles.label}>Start date</label>
                    <input
                      id={`section-start-date-${section.id}`}
                      type="date"
                      value={sectionEditState.startDate}
                      onChange={(e) =>
                        setSectionEditState((prev) =>
                          prev ? { ...prev, startDate: e.target.value } : prev
                        )
                      }
                      style={styles.input}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor={`section-end-date-${section.id}`} style={styles.label}>End date</label>
                  <input
                    id={`section-end-date-${section.id}`}
                    type="date"
                    value={sectionEditState.endDate}
                    onChange={(e) =>
                      setSectionEditState((prev) =>
                        prev ? { ...prev, endDate: e.target.value } : prev
                      )
                    }
                    style={styles.input}
                  />
                </div>

                <div>
                  <span style={styles.label}>Importance</span>
                  <ImportanceStars
                    value={sectionEditState.importance}
                    onChange={(importance) =>
                      setSectionEditState((prev) => prev ? { ...prev, importance } : prev)
                    }
                    disabled={saving}
                  />
                </div>

                <div>
                  <label htmlFor={`section-website-${section.id}`} style={styles.label}>Website</label>
                  <input
                    id={`section-website-${section.id}`}
                    type="url"
                    value={sectionEditState.website}
                    onChange={(e) =>
                      setSectionEditState((prev) =>
                        prev ? { ...prev, website: e.target.value } : prev
                      )
                    }
                    placeholder="https://www.artbasel.com"
                    style={styles.input}
                  />
                </div>

                <div>
                  <label htmlFor={`section-notes-${section.id}`} style={styles.label}>Notes</label>
                  <textarea
                    id={`section-notes-${section.id}`}
                    value={sectionEditState.notes}
                    onChange={(e) =>
                      setSectionEditState((prev) =>
                        prev ? { ...prev, notes: e.target.value } : prev
                      )
                    }
                    rows={4}
                    style={styles.textarea}
                  />
                </div>

                <div style={styles.formActionsRight}>
                  <button
                    type="button"
                    onClick={cancelSectionEdit}
                    disabled={saving}
                    style={getButtonStyle('secondary', saving)}
                  >
                    Cancel
                  </button>
                  <button className="action-save"
                    type="submit"
                    disabled={saving}
                    style={getButtonStyle('primary', saving)}
                  >
                    Save changes
                  </button>
                </div>
              </form>
            </div>
          ) : null}

          {isExpanded ? (
            <div style={{ ...styles.cardBody, padding: '8px 14px 10px' }}>
              {section.items.length === 0 ? (
                <div style={styles.emptyBox}>No resources in this section.</div>
              ) : (
                <div
                  style={
                    section.category === 'Foire'
                      ? { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '6px' }
                      : styles.itemList
                  }
                >
                  {section.items.map((item) => {
                    const href = getItemHref(item);
                    const canOpen = href !== '#';
                    const saleTimes = [
                      ...(item.auction_datetime
                        ? [{ id: item.id, dateTime: item.auction_datetime, lotInfo: item.lot_info }]
                        : []),
                      ...item.sessions.map((session) => ({
                        id: session.id,
                        dateTime: session.session_datetime,
                        lotInfo: session.lot_info,
                      })),
                    ];
                    const itemLinks = section.auctionFileLinks.filter(link => link.item_id === item.id);
                    const isEditing =
                      editingItemId === item.id && editState?.id === item.id;
                    const itemActions = (
                      <>
                        <button
                          type="button"
                          onClick={() => startInlineEdit(item)}
                          disabled={saving}
                          style={{ ...getButtonStyle('secondary', saving), ...styles.compactButton }}
                          aria-label={`Edit ${item.label}`}
                        >
                          ✏️
                        </button>

                        <button className="action-delete action-icon-small" aria-label="Delete item"
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          disabled={saving}
                          style={getButtonStyle('danger', saving)}
                        ></button>
                      </>
                    );

                    return (
                      <div key={item.id} style={styles.itemCard}>
                        {!isEditing ? (
                          <>
                            <div style={styles.itemContent}>
                              <div style={styles.itemHeaderRow}>
                                {section.category === 'Ventes aux enchères' && item.auction_house ? (
                                  <span style={{ ...styles.itemMetaText, color: getAuctionHouseColor(item.auction_house), fontWeight: 700 }}>
                                    {item.auction_house}
                                  </span>
                                ) : null}
                                {section.category === 'Ventes aux enchères' && item.auction_city ? (
                                  <span style={styles.itemMetaText}>{item.auction_city}:</span>
                                ) : null}
                                {canOpen ? (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={
                                      section.category === 'Foire'
                                        ? { ...styles.itemLinkActive, fontWeight: 400 }
                                        : styles.itemLinkActive
                                    }
                                  >
                                    {item.label}
                                  </a>
                                ) : (
                                  <div
                                    style={
                                      section.category === 'Foire'
                                        ? { ...styles.itemLinkInactive, fontWeight: 400 }
                                        : styles.itemLinkInactive
                                    }
                                  >
                                    {item.label}
                                  </div>
                                )}
                                {saleTimes.length === 0 && section.category === 'Ventes aux enchères' && item.auction_type === 'Online' ? (
                                  <span style={styles.itemMetaText}>
                                    Online · {formatOnlineRange(item)}
                                  </span>
                                ) : null}
                                {saleTimes.map((saleTime) => {
                                    const outlookUrl = section.category === 'Ventes aux enchères'
                                      ? buildOutlookEventUrl({
                                          title: item.label,
                                          auctionHouse: item.auction_house,
                                          city: item.auction_city,
                                          auctionDateTime: saleTime.dateTime,
                                          url: canOpen ? href : null,
                                          notes: item.notes,
                                        })
                                      : null;
                                    return (
                                      <span key={saleTime.id} style={{ ...styles.itemMetaText, display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                                        {formatAuctionDateTimeLocal(saleTime.dateTime)}
                                        {saleTime.lotInfo ? ` — ${saleTime.lotInfo}` : ''}
                                        {outlookUrl ? (
                                          <a
                                            className="no-print"
                                            href={outlookUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            style={styles.outlookButton}
                                            title="Create an Outlook meeting for this auction"
                                            aria-label={`Create an Outlook meeting for ${item.label} at ${formatAuctionDateTimeLocal(saleTime.dateTime)}`}
                                          >
                                            📅
                                          </a>
                                        ) : null}
                                      </span>
                                    );
                                  })}
                              </div>

                              {(section.category !== 'Ventes aux enchères' && (item.auction_house || item.auction_city)) || item.notes ? (
                                <div style={styles.itemHeaderRow}>
                                  {section.category !== 'Ventes aux enchères' && item.auction_house ? (
                                    <span style={{ ...styles.itemMetaText, color: getAuctionHouseColor(item.auction_house), fontWeight: 700 }}>
                                      {item.auction_house}
                                    </span>
                                  ) : null}
                                  {section.category !== 'Ventes aux enchères' && item.auction_city ? (
                                    <span style={styles.itemMetaText}>{item.auction_city}</span>
                                  ) : null}
                                  {item.notes ? (
                                    <span style={styles.itemSecondaryText}><LinkedText text={item.notes} /></span>
                                  ) : null}
                                </div>
                              ) : null}

                            </div>

                            {section.category !== 'Ventes aux enchères' ? (
                              <div style={{ ...styles.rightActions, alignSelf: 'flex-end' }}>
                                {canEdit ? itemActions : null}
                              </div>
                            ) : null}
                            {section.category === 'Ventes aux enchères' ? (
                              <div style={{ flex: '1 1 100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 24px', fontSize: '14px' }}>
                                {(['catalogue', 'result'] as const).map(kind => {
                                  const link = itemLinks.find(entry => entry.kind === kind);
                                  const file = section.auctionFiles.find(entry => entry.id === link?.file_id);
                                  const label = kind === 'catalogue' ? 'Catalogue PDF' : 'Result PDF';
                                  return (
                                    <div key={kind} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                                      {file ? (
                                        <>
                                          <a
                                            href={`/api/market/auction-files/${file.id}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            style={{ ...styles.itemLinkActive, fontSize: '14px', fontWeight: 400 }}
                                          >
                                            {label}
                                          </a>
                                          {canEdit ? (
                                            <button className="action-delete action-icon-small"
                                              type="button"
                                              disabled={saving}
                                              onClick={() => void deleteAuctionFile(file)}
                                              style={getButtonStyle('danger', saving)}
                                              title={`Delete ${label}`}
                                              aria-label={`Delete ${label} for ${item.label}`}
                                            ></button>
                                          ) : null}
                                        </>
                                      ) : (
                                        <>
                                          <span>{label}:</span>
                                          <span>None</span>
                                          {canEdit ? (
                                            <>
                                              <label
                                                style={{
                                                  ...getButtonStyle('secondary', saving),
                                                  ...styles.compactButton,
                                                  cursor: saving ? 'not-allowed' : 'pointer',
                                                }}
                                                title={`Upload ${label}`}
                                              >
                                                ⬆️
                                                <input
                                                  type="file"
                                                  hidden
                                                  accept=".pdf,application/pdf"
                                                  aria-label={`Upload ${label} for ${item.label}`}
                                                  disabled={saving}
                                                  onChange={event => {
                                                    const selected = event.target.files?.[0];
                                                    event.target.value = '';
                                                    if (selected) uploadAuctionFile(section, item, kind, selected);
                                                  }}
                                                />
                                              </label>
                                              {kind === 'catalogue' && section.auctionFiles.some(entry => entry.kind === 'catalogue') ? (
                                                <select
                                                  aria-label={`Choose existing catalogue for ${item.label}`}
                                                  value=""
                                                  disabled={saving}
                                                  onChange={event => {
                                                    if (event.target.value) void changeAuctionFile(item.id, {
                                                      method: 'PUT',
                                                      headers: { 'Content-Type': 'application/json' },
                                                      body: JSON.stringify({ fileId: event.target.value }),
                                                    });
                                                  }}
                                                >
                                                  <option value="">Select an existing catalogue</option>
                                                  {section.auctionFiles.filter(entry => entry.kind === 'catalogue').map(entry => (
                                                    <option key={entry.id} value={entry.id}>{entry.file_name}</option>
                                                  ))}
                                                </select>
                                              ) : null}
                                            </>
                                          ) : null}
                                        </>
                                      )}
                                    </div>
                                  );
                                })}
                                {canEdit ? (
                                  <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 12px', fontSize: '14px' }}>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                      <label
                                        htmlFor={`catalogue-status-${item.id}`}
                                        style={{ ...styles.label, marginBottom: 0, fontSize: '14px', fontWeight: 400 }}
                                      >
                                        Catalogue
                                      </label>
                                      <select
                                        id={`catalogue-status-${item.id}`}
                                        aria-label={`Catalogue status for ${item.label}`}
                                        value={item.catalogue_status ?? ''}
                                        onChange={(e) =>
                                          void handleCatalogueStatusChange(item.id, e.target.value)
                                        }
                                        disabled={saving}
                                        style={styles.compactSelect}
                                      >
                                        <option value="">?</option>
                                        <option value="Yes">Yes</option>
                                        <option value="No">No</option>
                                        <option value="Received">Received</option>
                                        <option value="Printed">Printed</option>
                                      </select>
                                    </div>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                      <label
                                        htmlFor={`paddle-places-${item.id}`}
                                        style={{ ...styles.label, marginBottom: 0, fontSize: '14px', fontWeight: 400 }}
                                      >
                                        Paddle/Places
                                      </label>
                                      <select
                                        id={`paddle-places-${item.id}`}
                                        aria-label={`Paddle/Places for ${item.label}`}
                                        value={item.paddle_places ?? ''}
                                        onChange={(e) =>
                                          void handlePaddlePlacesChange(item.id, e.target.value)
                                        }
                                        disabled={saving}
                                        style={styles.compactSelect}
                                      >
                                        <option value="">?</option>
                                        <option value="No">No</option>
                                        <option value="Yes 1">Yes 1</option>
                                        <option value="Yes 2">Yes 2</option>
                                      </select>
                                    </div>
                                    <div style={styles.rightActions}>{itemActions}</div>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </>
                        ) : editState ? (
                          <div style={{ width: '100%' }}>
                            <div style={styles.formStack}>
                              <div style={twoColumnsResponsiveStyle}>
                                <div>
                                  <label style={styles.label}>Label</label>
                                  <input
                                    value={editState.label}
                                    onChange={(e) =>
                                      setEditState((prev) =>
                                        prev ? { ...prev, label: e.target.value } : prev
                                      )
                                    }
                                    style={styles.input}
                                  />
                                </div>

                                <div>
                                  <label style={styles.label}>
                                    {item.item_type === 'document'
                                      ? 'Lien OneDrive / PDF'
                                      : 'Lien internet'}
                                  </label>
                                  {isSharePointDocument(item) ? (
                                    <div style={{ ...styles.input, color: '#666' }}>
                                      Fichier stocké dans SharePoint
                                    </div>
                                  ) : (
                                    <input
                                      value={editState.url}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, url: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  )}
                                </div>
                              </div>

                              <div style={twoColumnsResponsiveStyle}>
                                <div>
                                  <label style={styles.label}>Date d’ajout</label>
                                  <input
                                    type="date"
                                    value={editState.addedAt}
                                    onChange={(e) =>
                                      setEditState((prev) =>
                                        prev ? { ...prev, addedAt: e.target.value } : prev
                                      )
                                    }
                                    style={styles.input}
                                  />
                                </div>

                                {item.item_type === 'document' ? (
                                  <div>
                                    <label style={styles.label}>Type de document</label>
                                    <select
                                      value={editState.documentType}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev
                                            ? { ...prev, documentType: e.target.value }
                                            : prev
                                        )
                                      }
                                      style={styles.input}
                                    >
                                      <option value="market_pdf">Preview / PDF marché</option>
                                      <option value="auction_catalogue">
                                        Catalogue de vente
                                      </option>
                                      <option value="fair_preview">Preview de foire</option>
                                    </select>
                                  </div>
                                ) : (
                                  <div>
                                    <label style={styles.label}>Type</label>
                                    <input
                                      value="Lien web"
                                      disabled
                                      style={{ ...styles.input, background: '#f8fafc' }}
                                    />
                                  </div>
                                )}
                              </div>

                              <div>
                                <label style={styles.label}>Maison de ventes</label>
                                <input
                                  value={editState.auctionHouse}
                                  onChange={(e) =>
                                    setEditState((prev) =>
                                      prev ? { ...prev, auctionHouse: e.target.value } : prev
                                    )
                                  }
                                  style={styles.input}
                                />
                              </div>

                              {section.category === 'Ventes aux enchères' ? (
                              <div>
                                <label htmlFor={`item-city-${item.id}`} style={styles.label}>Sale city (timezone)</label>
                                <select
                                  id={`item-city-${item.id}`}
                                  value={editState.auctionCity}
                                  onChange={(e) =>
                                    setEditState((prev) =>
                                      prev ? { ...prev, auctionCity: e.target.value } : prev
                                    )
                                  }
                                  style={styles.input}
                                >
                                  <option value="">Not specified</option>
                                  {editState.auctionCity &&
                                  !AUCTION_CITY_OPTIONS.includes(editState.auctionCity) ? (
                                    <option value={editState.auctionCity}>{editState.auctionCity}</option>
                                  ) : null}
                                  {AUCTION_CITY_OPTIONS.map((city) => (
                                    <option key={city} value={city}>{city}</option>
                                  ))}
                                </select>
                              </div>
                              ) : null}

                              {section.category === 'Ventes aux enchères' ? (
                              <div>
                                <label htmlFor={`item-catalogue-${item.id}`} style={styles.label}>Catalogue</label>
                                <select
                                  id={`item-catalogue-${item.id}`}
                                  value={editState.catalogueStatus}
                                  onChange={(e) =>
                                    setEditState((prev) =>
                                      prev
                                        ? { ...prev, catalogueStatus: e.target.value as CatalogueStatus | '' }
                                        : prev
                                    )
                                  }
                                  style={styles.input}
                                >
                                  <option value="">Not specified</option>
                                  <option value="Yes">Yes</option>
                                  <option value="No">No</option>
                                  <option value="Received">Received</option>
                                  <option value="Printed">Printed</option>
                                </select>
                              </div>
                              ) : null}

                              {section.category === 'Ventes aux enchères' ? (
                                <div>
                                  <label htmlFor={`item-type-${item.id}`} style={styles.label}>Auction type</label>
                                  <select
                                    id={`item-type-${item.id}`}
                                    value={editState.auctionType}
                                    onChange={(e) =>
                                      setEditState((prev) =>
                                        prev ? { ...prev, auctionType: e.target.value as AuctionType } : prev
                                      )
                                    }
                                    style={styles.input}
                                  >
                                    <option value="Live">Live</option>
                                    <option value="Online">Online</option>
                                  </select>
                                </div>
                              ) : null}

                              {section.category === 'Ventes aux enchères' && editState.auctionType === 'Online' ? (
                                <div style={twoColumnsResponsiveStyle}>
                                  <div>
                                    <label htmlFor={`item-online-start-${item.id}`} style={styles.label}>Start date</label>
                                    <input
                                      id={`item-online-start-${item.id}`}
                                      type="date"
                                      value={editState.onlineStartDate}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, onlineStartDate: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  </div>
                                  <div>
                                    <label htmlFor={`item-online-start-time-${item.id}`} style={styles.label}>Start time (local)</label>
                                    <input
                                      id={`item-online-start-time-${item.id}`}
                                      type="time"
                                      value={editState.onlineStartTime}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, onlineStartTime: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  </div>
                                  <div>
                                    <label htmlFor={`item-online-end-${item.id}`} style={styles.label}>End date</label>
                                    <input
                                      id={`item-online-end-${item.id}`}
                                      type="date"
                                      value={editState.onlineEndDate}
                                      min={editState.onlineStartDate || undefined}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, onlineEndDate: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  </div>
                                  <div>
                                    <label htmlFor={`item-online-end-time-${item.id}`} style={styles.label}>End time (local)</label>
                                    <input
                                      id={`item-online-end-time-${item.id}`}
                                      type="time"
                                      value={editState.onlineEndTime}
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, onlineEndTime: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  </div>
                                </div>
                              ) : (
                              <div style={twoColumnsResponsiveStyle}>
                                <div>
                                  <label style={styles.label}>Date de vente</label>
                                  <input
                                    type="date"
                                    value={editState.auctionDate}
                                    onChange={(e) =>
                                      setEditState((prev) =>
                                        prev ? { ...prev, auctionDate: e.target.value } : prev
                                      )
                                    }
                                    style={styles.input}
                                  />
                                </div>

                                <div>
                                  <label style={styles.label}>Heure de vente locale</label>
                                  <input
                                    type="time"
                                    value={editState.auctionTime}
                                    onChange={(e) =>
                                      setEditState((prev) =>
                                        prev ? { ...prev, auctionTime: e.target.value } : prev
                                      )
                                    }
                                    style={styles.input}
                                  />
                                </div>
                              </div>
                              )}

                              {section.category === 'Ventes aux enchères' ? (
                                <>
                                  <div>
                                    <label htmlFor={`item-lot-${item.id}`} style={styles.label}>
                                      Lot / page (main sale time)
                                    </label>
                                    <input
                                      id={`item-lot-${item.id}`}
                                      type="text"
                                      value={editState.lotInfo}
                                      placeholder="Enter the first and last lot numbers and the total number of lots"
                                      onChange={(e) =>
                                        setEditState((prev) =>
                                          prev ? { ...prev, lotInfo: e.target.value } : prev
                                        )
                                      }
                                      style={styles.input}
                                    />
                                  </div>

                                  {editState.auctionType === 'Live' ? (
                                  <AuctionSessionsEditor
                                    sessions={editState.sessions}
                                    onChange={(sessions) =>
                                      setEditState((prev) => (prev ? { ...prev, sessions } : prev))
                                    }
                                    disabled={saving}
                                    idPrefix={`edit-${item.id}`}
                                    originalSaleDate={parseAuctionDateTimeRaw(item.auction_datetime).auctionDate}
                                  />
                                  ) : null}
                                </>
                              ) : null}

                              <div>
                                <label style={styles.label}>Notes</label>
                                <textarea
                                  value={editState.notes}
                                  onChange={(e) =>
                                    setEditState((prev) =>
                                      prev ? { ...prev, notes: e.target.value } : prev
                                    )
                                  }
                                  rows={4}
                                  style={styles.textarea}
                                />
                              </div>

                              <div style={styles.formActionsRight}>
                                <button
                                  type="button"
                                  onClick={cancelInlineEdit}
                                  disabled={saving}
                                  style={getButtonStyle('secondary', saving)}
                                >
                                  Annuler
                                </button>
                                <button className="action-save"
                                  type="button"
                                  onClick={() => handleSaveInlineEdit(item)}
                                  disabled={saving}
                                  style={getButtonStyle('primary', saving)}
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>
        </Fragment>
      );
    })
  )}
</div>
)}


        {canEdit && viewMode === 'sections' ? (
          <>
          <div
            className="no-print"
            role="separator"
            aria-orientation="horizontal"
            style={{
              width: '100%',
              height: '2px',
              flexShrink: 0,
              backgroundColor: '#a3b0aa',
              marginTop: '8px',
            }}
          />
          <h2
            className="no-print"
            style={{
              margin: 0,
              color: '#143b2d',
              fontSize: '28px',
              fontWeight: 700,
              textAlign: 'center',
            }}
          >
            New
          </h2>
          <div className="no-print" style={twoColumnsResponsiveStyle}>
            <div style={{ ...styles.card, background: '#f5f6f5' }}>
              <div style={styles.cardHeader}>
                <h2 style={styles.cardTitle}>Nouvelle section</h2>
                <p style={styles.cardSubtitle}>
                  Ex. Art Basel 2026, Auctions May NY, Frieze London 2026.
                </p>
              </div>

              <div style={styles.cardBody}>
                <form onSubmit={handleCreateSection} style={styles.formStack}>
                  <div>
                    <label htmlFor="section-title" style={styles.label}>Titre</label>
                    <input
                      id="section-title"
                      value={sectionForm.title}
                      onChange={(e) =>
                        setSectionForm((prev) => ({ ...prev, title: e.target.value }))
                      }
                      placeholder="Art Basel 2026"
                      style={styles.input}
                    />
                  </div>

                  <div>
                    <label htmlFor="section-category" style={styles.label}>Category</label>
                    <select
                      id="section-category"
                      value={sectionForm.category}
                      onChange={(e) =>
                        setSectionForm((prev) => ({ ...prev, category: e.target.value as MarketCategory }))
                      }
                      style={styles.input}
                    >
                      <option value="Foire">Fair</option>
                      <option value="Ventes aux enchères">Auction</option>
                      <option value="Autre">Museums / Foundations</option>
                      <option value="Galerie">Gallery</option>
                    </select>
                  </div>

                  <div style={twoColumnsResponsiveStyle}>
                    <div>
                      <label htmlFor="section-start-date" style={styles.label}>Date de début</label>
                      <input
                        id="section-start-date"
                        type="date"
                        value={sectionForm.startDate}
                        onChange={(e) =>
                          setSectionForm((prev) => ({ ...prev, startDate: e.target.value }))
                        }
                        style={styles.input}
                      />
                    </div>

                    <div>
                      <label htmlFor="section-end-date" style={styles.label}>Date de fin</label>
                      <input
                        id="section-end-date"
                        type="date"
                        value={sectionForm.endDate}
                        onChange={(e) =>
                          setSectionForm((prev) => ({ ...prev, endDate: e.target.value }))
                        }
                        style={styles.input}
                      />
                    </div>
                  </div>

                  <div>
                    <span style={styles.label}>Importance</span>
                    <ImportanceStars
                      value={sectionForm.importance}
                      onChange={(importance) => setSectionForm((prev) => ({ ...prev, importance }))}
                      disabled={saving}
                    />
                  </div>

                  <div>
                    <label htmlFor="section-website" style={styles.label}>Website</label>
                    <input
                      id="section-website"
                      type="url"
                      value={sectionForm.website}
                      onChange={(e) =>
                        setSectionForm((prev) => ({ ...prev, website: e.target.value }))
                      }
                      placeholder="https://www.artbasel.com"
                      style={styles.input}
                    />
                  </div>

                  <div>
                    <label htmlFor="section-notes" style={styles.label}>Notes</label>
                    <textarea
                      id="section-notes"
                      value={sectionForm.notes}
                      onChange={(e) =>
                        setSectionForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                      placeholder="Notes internes — URL ou [libellé](https://...)"
                      rows={4}
                      style={styles.textarea}
                    />
                  </div>

                  <div style={styles.formActionsRight}>
                    <button type="submit" disabled={saving} style={getButtonStyle('primary', saving)}>
                      <span>+</span>
                      <span>Créer la section</span>
                    </button>
                  </div>
                </form>
              </div>
            </div>

            <div style={{ ...styles.card, background: '#f5f6f5' }}>
              <div style={styles.cardHeader}>
                <h2 style={styles.cardTitle}>Ajouter une ressource</h2>
                <p style={styles.cardSubtitle}>
                  Lien internet ou PDF / OneDrive. Pour les ventes, tu peux aussi renseigner la maison de ventes et l’heure locale de la vacation.
                </p>
              </div>

              <div style={styles.cardBody}>
                <form onSubmit={handleCreateItem} style={styles.formStack}>
                  <div>
                    <label style={styles.label}>Section</label>
                    <select
                      value={itemForm.sectionId}
                      onChange={(e) => {
                        const sectionId = e.target.value;
                        const selectedSection = sections.find((section) => section.id === sectionId);
                        setItemForm((prev) => ({
                          ...prev,
                          sectionId,
                          ...(selectedSection?.category === 'Ventes aux enchères'
                            ? {}
                            : { catalogueStatus: '' }),
                        }));
                      }}
                      style={styles.input}
                    >
                      <option value="">Choisir une section</option>
                      {futureSections.map((section) => (
                        <option key={section.id} value={section.id}>
                          {section.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={styles.label}>Type</label>
                    <select
                      value={itemForm.itemType}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, itemType: e.target.value as MarketItemType }))
                      }
                      style={styles.input}
                    >
                      <option value="web_link">Lien web</option>
                      <option value="document">PDF / OneDrive</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="item-label" style={styles.label}>Label</label>
                    <input
                      id="item-label"
                      value={itemForm.label}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, label: e.target.value }))
                      }
                      placeholder="Preview Galerie X / Evening Sale Catalogue"
                      style={styles.input}
                    />
                  </div>

                  {itemForm.itemType === 'document' ? (
                    <div>
                      <label style={styles.label}>Fichier (upload SharePoint)</label>
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(true);
                        }}
                        onDragLeave={() => setIsDraggingFile(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingFile(false);
                          const dropped = e.dataTransfer.files?.[0];
                          if (dropped) setItemFile(dropped);
                        }}
                        style={{
                          border: `2px dashed ${isDraggingFile ? '#0b5d2a' : '#999'}`,
                          backgroundColor: isDraggingFile ? '#eaf6ee' : '#fff',
                          borderRadius: 6,
                          padding: 16,
                          textAlign: 'center',
                        }}
                      >
                        {itemFile ? (
                          <div>
                            <strong>{itemFile.name}</strong>{' '}
                            <button type="button" onClick={() => setItemFile(null)}>
                              Retirer
                            </button>
                          </div>
                        ) : (
                          <div>
                            <div>Glissez un fichier ici</div>
                            <label style={{ cursor: 'pointer', textDecoration: 'underline' }}>
                              ou choisir un fichier
                              <input
                                type="file"
                                hidden
                                onChange={(e) => {
                                  const picked = e.target.files?.[0];
                                  e.target.value = '';
                                  if (picked) setItemFile(picked);
                                }}
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="item-url" style={styles.label}>
                      {itemForm.itemType === 'document' ? 'Ou lien OneDrive / PDF' : 'Lien internet'}
                    </label>
                    <input
                      id="item-url"
                      value={itemForm.url}
                      disabled={itemForm.itemType === 'document' && Boolean(itemFile)}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, url: e.target.value }))
                      }
                      placeholder={itemForm.itemType === 'document' ? 'https://... vers le PDF OneDrive' : 'https://...'}
                      style={styles.input}
                    />
                  </div>

                  {itemForm.itemType === 'document' ? (
                    <div>
                      <label style={styles.label}>Type de document</label>
                      <select
                        value={itemForm.documentType}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, documentType: e.target.value }))
                        }
                        style={styles.input}
                      >
                        <option value="market_pdf">Preview / PDF marché</option>
                        <option value="auction_catalogue">Catalogue de vente</option>
                        <option value="fair_preview">Preview de foire</option>
                      </select>
                    </div>
                  ) : null}

                  <div>
                    <label htmlFor="item-added-at" style={styles.label}>Date d’ajout</label>
                    <input
                      id="item-added-at"
                      type="date"
                      value={itemForm.addedAt}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, addedAt: e.target.value }))
                      }
                      style={styles.input}
                    />
                  </div>

                  <div>
                    <label htmlFor="item-auction-house" style={styles.label}>Maison de ventes</label>
                    <input
                      id="item-auction-house"
                      value={itemForm.auctionHouse}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, auctionHouse: e.target.value }))
                      }
                      placeholder="Auction House"
                      style={styles.input}
                    />
                  </div>

                  {isAuctionItemSection ? (
                  <div>
                    <label htmlFor="item-auction-city" style={styles.label}>Sale city (timezone)</label>
                    <select
                      id="item-auction-city"
                      value={itemForm.auctionCity}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, auctionCity: e.target.value }))
                      }
                      style={styles.input}
                    >
                      <option value="">Not specified</option>
                      {AUCTION_CITY_OPTIONS.map((city) => (
                        <option key={city} value={city}>{city}</option>
                      ))}
                    </select>
                    <p style={styles.helperText}>Used by the Outlook button to convert the sale time to each attendee&apos;s timezone.</p>
                  </div>
                  ) : null}

                  {isAuctionItemSection ? (
                  <div>
                    <label htmlFor="item-catalogue" style={styles.label}>Catalogue</label>
                    <select
                      id="item-catalogue"
                      value={itemForm.catalogueStatus}
                      onChange={(e) =>
                        setItemForm((prev) => ({
                          ...prev,
                          catalogueStatus: e.target.value as CatalogueStatus | '',
                        }))
                      }
                      style={styles.input}
                    >
                      <option value="">Not specified</option>
                      <option value="Yes">Yes</option>
                      <option value="No">No</option>
                      <option value="Received">Received</option>
                      <option value="Printed">Printed</option>
                    </select>
                  </div>
                  ) : null}

                  {isAuctionItemSection ? (
                    <div>
                      <label htmlFor="item-auction-type" style={styles.label}>Auction type</label>
                      <select
                        id="item-auction-type"
                        value={itemForm.auctionType}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, auctionType: e.target.value as AuctionType }))
                        }
                        style={styles.input}
                      >
                        <option value="Live">Live</option>
                        <option value="Online">Online</option>
                      </select>
                    </div>
                  ) : null}

                  {isAuctionItemSection && itemForm.auctionType === 'Online' ? (
                    <div style={twoColumnsResponsiveStyle}>
                      <div>
                        <label htmlFor="item-online-start" style={styles.label}>Start date</label>
                        <input
                          id="item-online-start"
                          type="date"
                          value={itemForm.onlineStartDate}
                          onChange={(e) =>
                            setItemForm((prev) => ({ ...prev, onlineStartDate: e.target.value }))
                          }
                          style={styles.input}
                        />
                      </div>
                      <div>
                        <label htmlFor="item-online-start-time" style={styles.label}>Start time (local)</label>
                        <input
                          id="item-online-start-time"
                          type="time"
                          value={itemForm.onlineStartTime}
                          onChange={(e) =>
                            setItemForm((prev) => ({ ...prev, onlineStartTime: e.target.value }))
                          }
                          style={styles.input}
                        />
                      </div>
                      <div>
                        <label htmlFor="item-online-end" style={styles.label}>End date</label>
                        <input
                          id="item-online-end"
                          type="date"
                          value={itemForm.onlineEndDate}
                          min={itemForm.onlineStartDate || undefined}
                          onChange={(e) =>
                            setItemForm((prev) => ({ ...prev, onlineEndDate: e.target.value }))
                          }
                          style={styles.input}
                        />
                      </div>
                      <div>
                        <label htmlFor="item-online-end-time" style={styles.label}>End time (local)</label>
                        <input
                          id="item-online-end-time"
                          type="time"
                          value={itemForm.onlineEndTime}
                          onChange={(e) =>
                            setItemForm((prev) => ({ ...prev, onlineEndTime: e.target.value }))
                          }
                          style={styles.input}
                        />
                      </div>
                    </div>
                  ) : (
                  <div style={twoColumnsResponsiveStyle}>
                    <div>
                      <label htmlFor="item-auction-date" style={styles.label}>Date de vente</label>
                      <input
                        id="item-auction-date"
                        type="date"
                        value={itemForm.auctionDate}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, auctionDate: e.target.value }))
                        }
                        style={styles.input}
                      />
                      <p style={styles.helperText}>Past dates can still be entered; the calendar only shows future sales.</p>
                    </div>

                    <div>
                      <label htmlFor="item-auction-time" style={styles.label}>Heure de vente locale</label>
                      <input
                        id="item-auction-time"
                        type="time"
                        value={itemForm.auctionTime}
                        onChange={(e) =>
                          setItemForm((prev) => ({ ...prev, auctionTime: e.target.value }))
                        }
                        style={styles.input}
                      />
                    </div>
                  </div>
                  )}

                  {isAuctionItemSection ? (
                    <>
                      <div>
                        <label htmlFor="item-lot-info" style={styles.label}>
                          Lot / page (main sale time)
                        </label>
                        <input
                          id="item-lot-info"
                          type="text"
                          value={itemForm.lotInfo}
                          placeholder="Enter the first and last lot numbers and the total number of lots"
                          onChange={(e) =>
                            setItemForm((prev) => ({ ...prev, lotInfo: e.target.value }))
                          }
                          style={styles.input}
                        />
                      </div>

                      {itemForm.auctionType === 'Live' ? (
                      <AuctionSessionsEditor
                        sessions={itemForm.sessions}
                        onChange={(sessions) => setItemForm((prev) => ({ ...prev, sessions }))}
                        disabled={saving}
                        idPrefix="new-item"
                      />
                      ) : null}
                    </>
                  ) : null}

                  <div>
                    <label htmlFor="item-notes" style={styles.label}>Notes</label>
                    <textarea
                      id="item-notes"
                      value={itemForm.notes}
                      onChange={(e) =>
                        setItemForm((prev) => ({ ...prev, notes: e.target.value }))
                      }
                      placeholder="Commentaire interne"
                      rows={4}
                      style={styles.textarea}
                    />
                  </div>

                  <div style={styles.formActionsRight}>
                    <button
                      type="submit"
                      disabled={saving || futureSections.length === 0}
                      style={getButtonStyle('primary', saving || futureSections.length === 0)}
                    >
                      <span>+</span>
                      <span>Ajouter la ressource</span>
                    </button>
                  </div>

                  {futureSections.length === 0 ? <p style={styles.helperText}>No upcoming section is available. Create a section with a future date before adding a resource.</p> : null}
                </form>
              </div>
            </div>
          </div>
          </>
        ) : null}
      </div>
    </div>
    </main>
  );
}

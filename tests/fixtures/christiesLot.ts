import type { AuctionLot } from '@/lib/imports/auction'

export const sourceUrl = 'https://www.christies.com/en/lot/lot-6614727'
export const imageUrl = (index: number) => `https://www.christies.com/img/LotImages/2026/NYR/calder_${index}.jpg`
export const details = `ALEXANDER CALDER (1898-1976)<br><i>Untitled</i><br>
signed with the artist's monogram 'CA' (on the black element)<br>
standing mobile—sheet metal, wire, string and paint<br>
54 ½ x 52 x 28 ½ in. (138.4 x 132.1 x 72.4 cm.)<br>Executed <i>circa</i> 1940`

export function lotHtml(lotOverrides: Record<string, unknown> = {}, description = details, saleOverrides: Record<string, unknown> = {}) {
  const data = {
    lots: [{
      object_id: '6614727', lot_id_txt: '6 A',
      title_primary_txt: 'ALEXANDER CALDER (1898-1976)', title_secondary_txt: 'Untitled',
      estimate_visible: true, estimate_on_request: false,
      estimate_low: 4000000, estimate_high: 6000000, estimate_txt: 'USD 4,000,000 – USD 6,000,000',
      lot_assets: [
        ...Array.from({ length: 6 }, (_, index) => ({
          asset_type: 'basic', image_url: `${imageUrl(index)}?mode=max`, height_cm: '138.4', width_cm: '132.1',
        })),
        { asset_type: 'szi', image_url: '', url: 'https://www.christies-media.com/iframe' },
        { asset_type: 'video', image_url: imageUrl(0) },
      ],
      ...lotOverrides,
    }],
    sale: {
      title_txt: '20th Century Evening Sale ', location_txt: 'New York',
      start_date: '2026-11-17T23:30Z', ...saleOverrides,
    },
  }
  return `<html><script>window.chrComponents.lotHeader_123 = ${JSON.stringify({ data })};</script>
    <script>window.chrComponents.moreFrom = ${JSON.stringify({ data: {
      lots: [{ object_id: 'different-lot', title_secondary_txt: 'Wrong lot', lot_assets: [{ asset_type: 'basic', image_url: imageUrl(99) }] }],
    } })};</script>
    <chr-accordion-item><div slot="header">Details</div><div slot="content">
      <span class="chr-lot-section__accordion--text">${description}</span>
    </div></chr-accordion-item>
    <chr-accordion-item><div slot="header">Provenance</div>
      <span class="chr-lot-section__accordion--text">A different owner since 1984.</span>
    </chr-accordion-item></html>`
}

export const parsedLot: AuctionLot = {
  source_url: sourceUrl, artist_name: 'ALEXANDER CALDER', title: 'Untitled',
  medium: 'standing mobile—sheet metal, wire, string and paint',
  signature: "signed with the artist's monogram 'CA' (on the black element)",
  edition: null, year: 1940, year_start: null,
  height_cm: 138.4, width_cm: 132.1, depth_cm: 72.4,
  lot: '6 A', estimate_low: 4000000, estimate_high: 6000000, auction_currency: 'USD',
  sale_date: '2026-11-17', sale_time: '18:30',
  auction_title: '20th Century Evening Sale', location: 'New York',
  notes: 'Execution date: Executed circa 1940',
  images: Array.from({ length: 6 }, (_, index) => ({
    url: `${imageUrl(index)}?mode=max&width=2048&height=2048`, label: `Christie's image ${index + 1}`,
  })),
}

export const onlineOnlySourceUrl =
  'https://onlineonly.christies.com/s/first-open-post-war-contemporary-art/peter-fischli-b-1952-david-weiss-1946-2012-116/333264'

export function onlineOnlyLotHtml(lotOverrides: Record<string, unknown> = {}) {
  const components = {
    header: { data: {} },
    lots: {
      data: {
        lots: [{
          object_id: '333264', lot_id_txt: '116',
          title_primary_txt: 'PETER FISCHLI (B. 1952) AND DAVID WEISS (1946-2012)',
          title_secondary_txt: 'Krähe (Crow)',
          estimate_visible: true, estimate_on_request: false,
          estimate_low: '', estimate_high: '', estimate_txt: 'USD 25,000 - USD 35,000',
          start_date: '2026-12-01T15:00:00.000Z', end_date: '2026-12-15T16:55:00.000Z',
          lot_assets: [{ asset_type: 'basic', image_url: `${imageUrl(7)}?mode=max` }],
          ...lotOverrides,
        }],
        sale: null,
      },
    },
  }
  return `<html><script>window.chrComponents = ${JSON.stringify(components)};</script>
    <chr-lot-header lot_id="333264" sale_event_type="Online Auction" sale_title="First Open | Post-War &amp; Contemporary Art"></chr-lot-header>
    <chr-accordion-item><div class="chr-accordion-item"><div slot="header" c-id="3.4.4.0"><!--t.3.5.5.0-->Details</div>
      <div class="content-zone chr-lot-section__accordion--content" slot="content" c-id="3.6.4.1">PETER FISCHLI (B. 1952) AND DAVID WEISS (1946-2012)<br><i>Krähe (Crow)</i><br>cast rubber<br>9 x 15<sup>3</sup>&frasl;<sub>4</sub> x 7 in. (22.9 x 40 x 17.8 cm.)<br>Executed in 1986. This work is from an edition of six.</div>
    </div></chr-accordion-item></html>`
}

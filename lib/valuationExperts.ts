type Contact = {
  id: string
  company_name: string | null
  first_name: string | null
  last_name: string | null
}

export function defaultValuationExpertId(contacts: Contact[]) {
  return contacts.find((contact) => {
    const label = contact.company_name || [contact.first_name, contact.last_name].filter(Boolean).join(' ')
    return label.normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase() === 'blondeaucie'
  })?.id ?? ''
}

export function suggestedSecondValuationExpertId(
  contacts: Contact[],
  artworks: { id: string }[],
  valuations: {
    id: string
    artwork_id: string
    expert_contact_id: string
    valuation_date: string
    created_at?: string | null
  }[],
  firstExpertId: string
) {
  const artworkIds = new Set(artworks.map(artwork => artwork.id))
  const contactIds = new Set(contacts.map(contact => contact.id))
  let latest: typeof valuations[number] | undefined
  for (const valuation of valuations) {
    if (!artworkIds.has(valuation.artwork_id) ||
      !contactIds.has(valuation.expert_contact_id) ||
      valuation.expert_contact_id === firstExpertId) continue
    if (!latest ||
      valuation.valuation_date > latest.valuation_date ||
      (valuation.valuation_date === latest.valuation_date && (
        (valuation.created_at ?? '') > (latest.created_at ?? '') ||
        ((valuation.created_at ?? '') === (latest.created_at ?? '') && valuation.id > latest.id)
      ))) {
      latest = valuation
    }
  }
  return latest?.expert_contact_id ?? ''
}

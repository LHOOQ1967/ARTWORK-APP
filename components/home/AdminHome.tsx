'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { fetchPendingInvoiceDestinationCount } from '@/lib/pendingInvoiceDestination'
import styles from './HomeDashboard.module.css'

type DashboardLink = {
  href: string
  title: string
  subtitle: string
  external?: boolean
}

const proposals: DashboardLink[] = [
  { href: '/artworks/active', title: 'Active proposals', subtitle: 'Grouped by market type' },
  { href: '/artworks', title: 'All proposals', subtitle: 'Browse every proposal' },
  { href: '/artworks/updated', title: 'Recently updated', subtitle: 'Latest changes first' },
  { href: '/artworks/archived', title: 'Archives', subtitle: 'Past and declined proposals' },
  { href: '/artworks/print', title: 'Factsheet', subtitle: 'Prepare and print records' },
]

const collection: DashboardLink[] = [
  { href: '/artworks/bought', title: 'Collection', subtitle: 'Sorted by acquisition date' },
  { href: '/inventory', title: 'Inventory', subtitle: 'Collection and costs' },
  { href: '/inventory/geneva-freeport', title: 'Inventory Geneva Freeport', subtitle: 'Customs and storage' },
  { href: '/inventory/certificates', title: 'Certificate locations', subtitle: 'Contacts, addresses and history' },
  { href: '/valuations', title: 'Valuations', subtitle: 'Values and history' },
  { href: '/commissions', title: 'Commissions', subtitle: 'Fees and invoices' },
  { href: '/transports', title: 'Shipments', subtitle: 'Quotes and deliveries' },
  { href: '/insurance', title: 'Insurance', subtitle: 'Declaration and premium' },
]

const management: DashboardLink[] = [
  { href: '/updates', title: 'Updates', subtitle: 'Latest application improvements' },
  { href: '/artworks/import-label', title: 'Import', subtitle: 'Import artwork labels' },
  { href: '/artworks/new', title: 'Add proposal', subtitle: 'Create a new artwork' },
  { href: '/buyer-searches', title: 'Buyer searches', subtitle: 'Track collector requests' },
  { href: '/referentials', title: 'Referentials', subtitle: 'Artists and contacts' },
  { href: '/admin/users', title: 'Users', subtitle: 'Manage access and roles' },
]

const tools: DashboardLink[] = [
  { href: '/market', title: 'Market', subtitle: 'Fairs and auctions' },
  { href: '/library', title: 'Library', subtitle: 'Blondeau & Cie' },
  {
    href: 'https://buyerspremium.blondeau.ch/auction_time.php',
    title: 'Auction time',
    subtitle: 'Open calculator',
    external: true,
  },
  {
    href: 'https://buyerspremium.blondeau.ch/blondeau.php',
    title: 'Buyers premium and commission Blondeau Calculator',
    subtitle: 'Open calculator',
    external: true,
  },
  {
    href: 'https://buyerspremium.blondeau.ch/admin.php',
    title: "Admin – Buyer's Premium",
    subtitle: 'Manage premium calculator',
    external: true,
  },
  {
    href: 'https://buyerspremium.blondeau.ch/clients.php',
    title: 'Admin – Blondeau commissions',
    subtitle: 'Manage commissions',
    external: true,
  },
]

export default function AdminHome() {
  const [pendingInvoiceCount, setPendingInvoiceCount] = useState(0)

  useEffect(() => {
    let disposed = false

    const load = async () => {
      const count = await fetchPendingInvoiceDestinationCount()
      if (!disposed) setPendingInvoiceCount(count)
    }

    void load()

    return () => {
      disposed = true
    }
  }, [])

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        {pendingInvoiceCount > 0 && (
          <Link href="/artworks/updated" className={styles.pendingInvoiceBanner}>
            <span>
              ⚠️ {pendingInvoiceCount} artwork{pendingInvoiceCount > 1 ? 's' : ''} awaiting
              invoice destination
            </span>
            <span className={styles.arrow}>→</span>
          </Link>
        )}

        <section className={`${styles.section} ${styles.proposalsSection}`}>
          <SectionHeading title="Proposals" description="Review and follow every proposal" />
          <div className={styles.primaryGrid}>
            {proposals.map((item) => <DashboardCard key={item.href} item={item} />)}
          </div>
        </section>

        <section className={`${styles.section} ${styles.collectionSection}`}>
          <SectionHeading title="Collection" description="Track and value the collection" />
          <div className={styles.collectionGrid}>
            {collection.map((item) => <DashboardCard key={item.href} item={item} compact />)}
          </div>
        </section>

        <div className={styles.sectionGrid}>
          <section className={`${styles.section} ${styles.managementSection}`}>
            <SectionHeading title="Management" description="Create, organize and administer" />
            <div className={styles.linkList}>
              {management.map((item) => <DashboardCard key={item.href} item={item} compact />)}
            </div>
          </section>

          <section className={`${styles.section} ${styles.toolsSection}`}>
            <SectionHeading title="Tools" description="Market and auction utilities" />
            <div className={styles.linkList}>
              {tools.map((item) => <DashboardCard key={item.href} item={item} compact />)}
            </div>
          </section>

        </div>

        <footer className={styles.footer}>
          <span>ArtMuse</span>
          <a href="https://www.blondeau.ch" target="_blank" rel="noopener noreferrer">
            blondeau.ch ↗
          </a>
        </footer>
      </div>
    </main>
  )
}

function SectionHeading({
  title,
  description,
}: Readonly<{
  title: string
  description: string
}>) {
  return (
    <div className={styles.sectionHeading}>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  )
}

function DashboardCard({
  item,
  compact = false,
}: Readonly<{
  item: DashboardLink
  compact?: boolean
}>) {
  return (
    <Link
      href={item.href}
      target={item.external ? '_blank' : undefined}
      rel={item.external ? 'noopener noreferrer' : undefined}
      className={`${styles.card} ${compact ? styles.compactCard : ''}`}
    >
      <div className={styles.cardCopy}>
        <h3>{item.title}</h3>
        {item.subtitle && <p>{item.subtitle}</p>}
      </div>
      <span className={styles.arrow}>{item.external ? '↗' : '→'}</span>
    </Link>
  )
}

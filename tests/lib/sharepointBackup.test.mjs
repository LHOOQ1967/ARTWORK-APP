import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { backupSharePointDocuments } from '../../scripts/backup-sharepoint-documents.mjs'
import { verifyStorageBackup } from '../../scripts/backup-supabase-storage.mjs'

const directories = []
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

async function fixture() {
  const parent = await mkdtemp(join(tmpdir(), 'artmuse-sharepoint-test-'))
  directories.push(parent)
  const state = {
    items: [{
      id: 'item-1', name: 'facture.pdf', size: 5, cTag: 'ctag-1', eTag: 'etag-1',
      lastModifiedDateTime: '2026-11-01T08:00:00Z',
      parentReference: { path: '/drives/drive-1/root:/Artistes/Mir%C3%B3' },
      file: { mimeType: 'application/pdf' },
    }],
  }
  const fetchImpl = vi.fn(async url => {
    const address = String(url)
    if (address.includes('login.microsoftonline.com')) {
      return Response.json({ access_token: 'secret-token', expires_in: 3600 })
    }
    if (address.includes('/sites/')) return Response.json({ id: 'drive-1' })
    if (address.includes('/root/delta')) {
      return Response.json({
        value: [{ id: 'folder-1', name: 'Artistes', folder: {} }, ...state.items],
        '@odata.deltaLink': 'https://graph.microsoft.com/delta-token',
      })
    }
    if (address.includes('/content')) return new Response('hello')
    return new Response('', { status: 404 })
  })
  return {
    state, fetchImpl,
    options: {
      directory: join(parent, 'store'), fetchImpl,
      tenantId: 'tenant-1', clientId: 'client-1', clientSecret: 'secret-client-value', siteId: 'host,11111111-1111-1111-1111-111111111111,22222222-2222-2222-2222-222222222222',
      log: vi.fn(), wait: vi.fn().mockResolvedValue(undefined),
    },
  }
}

describe('sharepoint documents backup', () => {
  it('mirrors drive files with decoded paths and never records credentials', async () => {
    const { options } = await fixture()
    const result = await backupSharePointDocuments(options)
    expect(result.files).toBe(1)
    const text = await readFile(join(result.directory, 'manifest.json'), 'utf8')
    expect(text).not.toContain('secret-client-value')
    expect(text).not.toContain('secret-token')
    const manifest = JSON.parse(text)
    expect(manifest.complete).toBe(true)
    expect(manifest.files[0]).toMatchObject({
      itemId: 'item-1', path: '/Artistes/Miró/facture.pdf', bytes: 5, mimeType: 'application/pdf',
    })
    await expect(verifyStorageBackup(result.directory)).resolves.toEqual({ files: 1, bytes: 5 })
  })

  it('archives modified and deleted document versions in history on later runs', async () => {
    const { state, options } = await fixture()
    const first = await backupSharePointDocuments(options)
    state.items[0] = { ...state.items[0], cTag: 'ctag-2', eTag: 'etag-2' }
    options.fetchImpl.mockClear()
    const second = await backupSharePointDocuments(options)
    expect(second.files).toBe(1)
    expect(options.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/content'))).toHaveLength(1)
    let manifest = JSON.parse(await readFile(join(first.directory, 'manifest.json'), 'utf8'))
    expect(manifest.history).toHaveLength(1)
    expect(manifest.history[0]).toMatchObject({ archiveReason: 'modified', cTag: 'ctag-1' })
    expect(manifest.files[0].cTag).toBe('ctag-2')
    state.items.length = 0
    const third = await backupSharePointDocuments(options)
    expect(third.files).toBe(0)
    manifest = JSON.parse(await readFile(join(first.directory, 'manifest.json'), 'utf8'))
    expect(manifest.complete).toBe(true)
    expect(manifest.history.map(entry => entry.archiveReason).sort()).toEqual(['deleted', 'modified'])
    await expect(verifyStorageBackup(first.directory)).resolves.toEqual({ files: 0, bytes: 0 })
    await writeFile(join(first.directory, 'objects', manifest.history[0].localFile), 'wrong')
    await expect(verifyStorageBackup(first.directory)).rejects.toThrow('verification failed')
  })

  it('skips unchanged documents, updates renamed paths and leaves the backup complete', async () => {
    const { state, options } = await fixture()
    const first = await backupSharePointDocuments(options)
    state.items[0] = { ...state.items[0], name: 'facture-2026.pdf', eTag: 'etag-2' }
    options.fetchImpl.mockClear()
    const second = await backupSharePointDocuments(options)
    expect(second.files).toBe(1)
    expect(options.fetchImpl.mock.calls.filter(([url]) => String(url).includes('/content'))).toHaveLength(0)
    const manifest = JSON.parse(await readFile(join(first.directory, 'manifest.json'), 'utf8'))
    expect(manifest.files[0].path).toBe('/Artistes/Miró/facture-2026.pdf')
    expect(manifest.history ?? []).toHaveLength(0)
  })

  it('retries throttled Graph requests and fails explicitly without marking completion', async () => {
    const { options } = await fixture()
    const normalFetch = options.fetchImpl
    options.fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '1' } }))
      .mockImplementation(normalFetch)
    expect((await backupSharePointDocuments(options)).files).toBe(1)
    expect(options.wait).toHaveBeenCalledWith(1000)
    const failing = vi.fn(async url => String(url).includes('login.microsoftonline.com')
      ? Response.json({ access_token: 'secret-token' })
      : new Response('', { status: 503 }))
    await expect(backupSharePointDocuments({ ...options, fetchImpl: failing })).rejects.toThrow('HTTP 503')
    const manifest = JSON.parse(await readFile(join(options.directory, 'manifest.json'), 'utf8'))
    expect(manifest.complete).toBe(false)
    await expect(verifyStorageBackup(options.directory)).rejects.toThrow('incomplete')
  })
})

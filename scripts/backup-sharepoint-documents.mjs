import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { fileDigest, replaceBackupFile, verifyStorageBackup } from './backup-supabase-storage.mjs'

const digest = value => createHash('sha256').update(value).digest('hex')

async function pacedFetch(...args) {
  await delay(250)
  return fetch(...args)
}

// Mirrors every file of the ArtMuse SharePoint site's default drive into a
// local manifest-backed store, preserving superseded and deleted versions in
// manifest.history. The manifest layout matches the Supabase Storage backup,
// so verification is shared.
export async function backupSharePointDocuments({
  directory, tenantId, clientId, clientSecret, siteId,
  fetchImpl = pacedFetch, log = console.log, wait = delay,
}) {
  if (!directory || !isAbsolute(directory)) throw new Error('An absolute backup directory is required')
  if (!tenantId || !clientId || !clientSecret || !siteId) {
    throw new Error('SharePoint tenant, client, secret and site identifiers are required')
  }
  await mkdir(join(directory, 'objects'), { recursive: true })
  async function report(message) {
    await appendFile(join(directory, 'backup.log'), `${new Date().toISOString()} ${message}\n`)
    log(message)
  }
  async function saveJson(name, value) {
    const path = join(directory, name)
    await writeFile(`${path}.tmp`, JSON.stringify(value, null, 2))
    await replaceBackupFile(`${path}.tmp`, path, { report })
  }
  const manifest = await readFile(join(directory, 'manifest.json'), 'utf8').then(JSON.parse).catch(error => {
    if (error.code !== 'ENOENT') throw error
    return { version: 1, complete: false, startedAt: new Date().toISOString(), source: `sharepoint:${siteId}`, files: [] }
  })
  if (manifest.version !== 1 || manifest.source !== `sharepoint:${siteId}` || !Array.isArray(manifest.files)) {
    throw new Error('Backup manifest is invalid or belongs to a different SharePoint site')
  }
  async function saveManifest() {
    manifest.updatedAt = new Date().toISOString()
    await saveJson('manifest.json', manifest)
  }
  async function archiveVersion(saved, reason) {
    const archivedFile = `${digest(JSON.stringify(['sharepoint', saved.itemId, saved.cTag, saved.sha256]))}.bin`
    const archived = join(directory, 'objects', archivedFile)
    await rm(`${archived}.partial`, { force: true })
    await pipeline(
      createReadStream(join(directory, 'objects', saved.localFile)),
      createWriteStream(`${archived}.partial`, { flags: 'wx' })
    )
    const copy = await fileDigest(`${archived}.partial`)
    if (copy.bytes !== saved.bytes || copy.sha256 !== saved.sha256) {
      throw new Error(`Version archiving failed verification for ${saved.localFile}`)
    }
    await replaceBackupFile(`${archived}.partial`, archived, { report })
    manifest.history ??= []
    if (!manifest.history.some(entry => entry.localFile === archivedFile)) {
      manifest.history.push({ ...saved, localFile: archivedFile, archivedAt: new Date().toISOString(), archiveReason: reason })
    }
    manifest.files = manifest.files.filter(entry => entry.localFile !== saved.localFile)
    await saveManifest()
    await report(`Preserved ${reason} version of ${saved.path} as ${archivedFile}`)
  }
  let token
  async function request(url, options = {}, attempt = 0) {
    manifest.complete = false
    async function retryOrFail(response, label) {
      const retryable = response.status === 429 || response.status === 401 ||
        [500, 502, 503, 504].includes(response.status)
      if (retryable && attempt < 4) {
        if (response.status === 401) token = undefined
        const retryAfter = Number(response.headers.get('retry-after'))
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(60_000, retryAfter * 1000)
          : Math.min(60_000, 2000 * 2 ** attempt)
        await report(`${label} returned HTTP ${response.status}; retry ${attempt + 1}/4 in ${Math.ceil(waitMs / 1000)} seconds`)
        await wait(waitMs)
        return request(url, options, attempt + 1)
      }
      if (!response.ok) throw new Error(`${label} failed (HTTP ${response.status})`)
      return undefined
    }
    if (!token) {
      const response = await fetchImpl(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId, client_secret: clientSecret,
          scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
        }),
        signal: AbortSignal.timeout(60_000),
      })
      if (!response.ok) return retryOrFail(response, 'SharePoint authentication')
      token = (await response.json()).access_token
      if (!token) throw new Error('SharePoint authentication returned no token')
    }
    const response = await fetchImpl(url, {
      ...options,
      headers: { Authorization: `Bearer ${token}`, ...options.headers },
      signal: AbortSignal.timeout(300_000),
    })
    const retried = await retryOrFail(response, 'Graph request')
    return retried ?? response
  }

  try {
    await saveManifest()
    await report(`Starting SharePoint mirror: ${directory}`)
    const drive = await (await request(`https://graph.microsoft.com/v1.0/sites/${siteId}/drive?$select=id`)).json()
    if (!drive.id) throw new Error('SharePoint default drive was not resolved')
    // A fresh full delta enumeration lists every current item in a few pages.
    const inventory = new Map()
    let url = `https://graph.microsoft.com/v1.0/drives/${drive.id}/root/delta?$select=id,name,size,file,folder,deleted,parentReference,cTag,eTag,lastModifiedDateTime&$top=200`
    while (url) {
      const page = await (await request(url)).json()
      if (!Array.isArray(page.value)) throw new Error('Invalid drive listing')
      for (const item of page.value) {
        if (!item.file || item.deleted) continue
        if (typeof item.id !== 'string' || !item.id || typeof item.cTag !== 'string' ||
          !Number.isSafeInteger(item.size) || item.size < 0) {
          throw new Error('Missing item identity, content tag or size in drive listing')
        }
        if (inventory.has(item.id)) throw new Error('Duplicate item in drive listing')
        const parent = typeof item.parentReference?.path === 'string'
          ? decodeURIComponent(item.parentReference.path.split('root:')[1] ?? '')
          : ''
        inventory.set(item.id, {
          itemId: item.id, name: item.name, path: `${parent}/${item.name}`,
          size: item.size, cTag: item.cTag, eTag: item.eTag,
          lastModified: item.lastModifiedDateTime, mimeType: item.file.mimeType ?? null,
        })
      }
      url = page['@odata.nextLink']
      if (!url && !page['@odata.deltaLink']) throw new Error('Drive listing ended without a delta link')
    }
    await report(`${inventory.size} documents to download or verify`)
    for (const item of inventory.values()) {
      const localFile = `${digest(JSON.stringify(['sharepoint', item.itemId]))}.bin`
      const target = join(directory, 'objects', localFile)
      const saved = manifest.files.find(entry => entry.localFile === localFile)
      if (saved) {
        let actual
        try {
          actual = await fileDigest(target)
        } catch (error) {
          if (error.code !== 'ENOENT') throw error
        }
        const localValid = actual && actual.bytes === saved.bytes && actual.sha256 === saved.sha256
        if (localValid && saved.cTag === item.cTag && saved.size === item.size) {
          if (saved.path !== item.path || saved.name !== item.name || saved.eTag !== item.eTag) {
            Object.assign(saved, { name: item.name, path: item.path, eTag: item.eTag, lastModified: item.lastModified })
            await saveManifest()
          }
          continue
        }
        if (localValid) {
          await archiveVersion(saved, 'modified')
        } else {
          await report(`Local object missing or corrupt; downloading again: ${localFile}`)
          manifest.files = manifest.files.filter(entry => entry.localFile !== localFile)
        }
      }
      await rm(`${target}.partial`, { force: true })
      const response = await request(`https://graph.microsoft.com/v1.0/drives/${drive.id}/items/${item.itemId}/content`)
      if (!response.body) throw new Error('SharePoint returned an empty response body')
      const hash = createHash('sha256')
      let bytes = 0
      const meter = new Transform({
        transform(chunk, encoding, callback) {
          bytes += chunk.length
          hash.update(chunk)
          callback(null, chunk)
        },
      })
      await pipeline(Readable.fromWeb(response.body), meter, createWriteStream(`${target}.partial`, { flags: 'wx' }))
      if (bytes !== item.size) throw new Error('Downloaded size differs from drive listing')
      const sha256 = hash.digest('hex')
      const actual = await fileDigest(`${target}.partial`)
      if (actual.bytes !== bytes || actual.sha256 !== sha256) throw new Error('Local file verification failed')
      await replaceBackupFile(`${target}.partial`, target, { report })
      manifest.files.push({ ...item, localFile, bytes, sha256 })
      await saveManifest()
      if (manifest.files.length % 25 === 0) await report(`${manifest.files.length} documents downloaded and verified`)
    }
    const removedEntries = manifest.files.filter(entry => !inventory.has(entry.itemId))
    for (const saved of removedEntries) {
      await archiveVersion(saved, 'deleted')
      await rm(join(directory, 'objects', saved.localFile), { force: true })
    }
    if (manifest.files.length !== inventory.size) throw new Error('Backup document count does not match the drive listing')
    manifest.complete = true
    manifest.finishedAt = new Date().toISOString()
    await saveManifest()
    const stats = await verifyStorageBackup(directory)
    await report(`COMPLETE: ${stats.files} documents, ${stats.bytes} bytes. SharePoint documents only; Supabase and Infomaniak are not included.`)
    return { directory, ...stats }
  } catch (error) {
    manifest.complete = false
    manifest.failedAt = new Date().toISOString()
    manifest.failure = String(error.message).replaceAll(clientSecret, '[REDACTED]')
    await saveManifest()
    await report(`FAILED: ${manifest.failure}`)
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [option, value, ...extra] = process.argv.slice(2)
    if (!value || extra.length !== 0 || !['--increment', '--verify'].includes(option)) {
      throw new Error('Usage: node scripts/backup-sharepoint-documents.mjs --increment <absolute-directory> OR --verify <backup-directory>')
    }
    if (option === '--verify') {
      const stats = await verifyStorageBackup(resolve(value))
      console.log(`VERIFIED: ${stats.files} documents, ${stats.bytes} bytes`)
    } else {
      await backupSharePointDocuments({
        directory: value,
        tenantId: process.env.SHAREPOINT_TENANT_ID,
        clientId: process.env.SHAREPOINT_CLIENT_ID,
        clientSecret: process.env.SHAREPOINT_CLIENT_SECRET,
        siteId: process.env.SHAREPOINT_SITE_ID,
      })
    }
  } catch (error) {
    console.error(`BACKUP FAILED: ${error.message}`)
    process.exitCode = 1
  }
}

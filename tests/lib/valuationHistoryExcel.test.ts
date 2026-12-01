import ExcelJS from 'exceljs'
import * as XLSX from 'xlsx-js-style'
import { describe, expect, it, vi } from 'vitest'
import { buildValuationHistoryWorkbook, type ValuationHistoryExport } from '@/lib/valuationHistoryExcel'

const image = {
  base64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lAAAAABJRU5ErkJggg==',
  width: 200,
  height: 100,
}

const data: ValuationHistoryExport = {
  columns: [
    { date: '2026-10-16', expert: 'Blondeau & Cie' },
    { date: '2026-10-16', expert: 'Other expert' },
    { date: '2025-01-01', expert: 'Blondeau & Cie' },
    { date: '2025-01-01', expert: 'Other expert' },
  ],
  showAcquisitionDate: true,
  showAcquisitionCost: true,
  showLocation: false,
  showInsurance: false,
  acquisitionTotal: 123,
  rows: [{
    imageUrl: 'https://example.test/work.png',
    artist: 'Artist Name',
    description: 'Title, 1957\nBronze\nSigned\n96 x 45 cm',
    location: '',
    acquisitionDate: '2026-10-16',
    acquisitionCost: 123,
    insuranceValue: null,
    insuranceCurrency: null,
    valuations: [
      { valuation_date: '2026-10-16', amount: 1200, currency: 'EUR' },
      null,
      null,
      { valuation_date: '2025-01-01', amount: 42, currency: 'CHF' },
    ],
  }],
  totals: [[['EUR', 1200]], [], [], [['CHF', 42]]],
}

describe('valuation history Excel export', () => {
  it('creates a workbook with embedded images, displayed totals and numeric valuation records', async () => {
    const loadImage = vi.fn().mockResolvedValue(image)
    const workbook = await buildValuationHistoryWorkbook(data, loadImage)
    const bytes = await workbook.xlsx.writeBuffer()
    const spreadsheet = XLSX.read(bytes, { type: 'buffer' })
    const exportedHistory = spreadsheet.Sheets['Valuation history']
    expect(exportedHistory.F3.t).toBe('n')
    expect(exportedHistory.F3.w).toBe('EUR 1,200.00')
    expect(exportedHistory.I5.t).toBe('n')
    expect(exportedHistory.I5.w).toBe('CHF 42.00')
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(bytes)
    const history = restored.getWorksheet('Valuation history')!
    const records = restored.getWorksheet('Valuation records')!
    expect(loadImage).toHaveBeenCalledWith(data.rows[0].imageUrl)
    expect(history.getRow(1).values).toContain('Acquisition cost (EUR)')
    expect(history.getCell('B3').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(history.getCell('C3').value).toBe('Artist Name')
    expect(history.getCell('C3').font?.underline).toBeFalsy()
    const description = history.getCell('D3').value as ExcelJS.CellRichTextValue
    expect(description.richText[0].text).toBe('Title, 1957')
    expect(description.richText[0].font?.underline).toBeTruthy()
    expect(description.richText.map(part => part.text).join('')).toBe(data.rows[0].description)
    expect(history.getCell('E3').value).toBe(123)
    expect(history.getCell('F1').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(history.getCell('F1').isMerged).toBe(true)
    expect(history.getCell('H1').value).toEqual(new Date('2025-01-01T00:00:00Z'))
    expect(history.getCell('F1').numFmt).toBe('mm-dd-yy')
    expect(history.getCell('B3').numFmt).toBe('mm-dd-yy')
    expect(history.getColumn(2).width).toBe(14)
    expect(history.getColumn(5).width).toBe(18)
    expect(history.getColumn(6).width).toBe(18)
    expect(history.getCell('F2').value).toBe('Blondeau & Cie')
    expect(history.getCell('I2').value).toBe('Other expert')
    expect(history.getCell('F3').value).toBe(1200)
    expect(history.getCell('G3').value).toBe('')
    expect(history.getCell('I3').value).toBe(42)
    expect(history.getCell('D4').value).toBe('Total (EUR)')
    expect(history.getCell('E4').value).toBe(123)
    expect(history.getCell('F4').value).toBe(1200)
    expect(history.getCell('D5').value).toBe('Total (CHF)')
    expect(history.getCell('I5').value).toBe(42)
    for (const address of ['B3', 'E3', 'F3', 'I3', 'E4', 'F4', 'I5']) {
      expect(history.getCell(address).alignment?.horizontal).toBe('right')
    }
    for (const address of ['E3', 'F3', 'E4', 'F4']) expect(history.getCell(address).numFmt).toBe('"EUR" #,##0.00')
    for (const address of ['I3', 'I5']) expect(history.getCell(address).numFmt).toBe('"CHF" #,##0.00')
    expect(history.getCell('F1').alignment.horizontal).toBe('center')
    expect(history.getCell('H1').alignment.horizontal).toBe('center')
    expect(history.getCell('A1').border.top?.style).toBe('medium')
    expect(history.getCell('A3').border.left?.style).toBe('medium')
    expect(history.getCell('I3').border.right?.style).toBe('medium')
    expect(history.getCell('I5').border.bottom?.style).toBe('medium')
    for (const address of ['F1', 'F2', 'F3', 'F4', 'F5', 'H1', 'H2', 'H3', 'H4', 'H5']) {
      expect(history.getCell(address).border.left?.style).toBe('medium')
    }
    expect(history.getCell('G3').border.left?.style).toBeUndefined()
    expect(history.getImages()).toHaveLength(1)
    expect(restored.model.media).toHaveLength(1)
    expect(records.getCell('E2').value).toBe(1200)
    expect(records.getCell('E2').numFmt).toBe('"EUR" #,##0.00')
    expect(records.getCell('A2').value).toBe('Artist Name')
    expect(records.getCell('A2').font?.underline).toBeFalsy()
    const recordDescription = records.getCell('B2').value as ExcelJS.CellRichTextValue
    expect(recordDescription.richText[0].text).toBe('Title, 1957')
    expect(recordDescription.richText[0].font?.underline).toBeTruthy()
    expect(records.getCell('D2').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(records.getCell('D2').numFmt).toBe('mm-dd-yy')
    expect(records.getCell('F2').value).toBe('EUR')
    expect(records.getCell('E3').value).toBe(42)
    expect(records.getCell('E3').numFmt).toBe('"CHF" #,##0.00')
    expect(history.pageSetup.orientation).toBe('landscape')
  })

  it('omits acquisition costs when hidden and reports image failures', async () => {
    const noCosts = { ...data, showAcquisitionCost: false, rows: [{ ...data.rows[0], imageUrl: null }] }
    const workbook = await buildValuationHistoryWorkbook(noCosts)
    expect(workbook.getWorksheet('Valuation history')!.getRow(1).values).not.toContain('Acquisition cost (EUR)')
    expect(workbook.getWorksheet('Valuation history')!.getCell('E3').border.left?.style).toBe('medium')
    await expect(buildValuationHistoryWorkbook(data, vi.fn().mockRejectedValue(new Error('Network failed'))))
      .rejects.toThrow('Unable to export the image for Title, 1957')
  })

  it('omits the acquisition date column when hidden', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showAcquisitionDate: false,
      rows: [{ ...data.rows[0], imageUrl: null }],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.getRow(1).values).not.toContain('Acquisition date')
    expect(sheet.getCell('B3').value).toBe('Artist Name')
    const description = sheet.getCell('C3').value as ExcelJS.CellRichTextValue
    expect(description.richText[0].text).toBe('Title, 1957')
    expect(sheet.getCell('C4').value).toBe('Total (EUR)')
    expect(sheet.getCell('D4').value).toBe(123)
    expect(sheet.getCell('E3').value).toBe(1200)
  })

  it('inserts a location column between description and cost when enabled', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showLocation: true,
      rows: [{ ...data.rows[0], imageUrl: null, location: 'Geneva Freeport — Route du Grand-Lancy' }],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.getCell('E1').value).toBe('Location')
    expect(sheet.getCell('E3').value).toBe('Geneva Freeport — Route du Grand-Lancy')
    expect(sheet.getCell('F3').value).toBe(123)
    expect(sheet.getCell('G3').value).toBe(1200)
    expect(sheet.getCell('D4').value).toBe('Total (EUR)')
    expect(sheet.getCell('E4').value).toBe('')
    expect(sheet.getCell('F4').value).toBe(123)
    expect(sheet.getCell('G4').value).toBe(1200)
  })

  it('appends an insurance value column with per-currency totals when enabled', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showInsurance: true,
      rows: [{ ...data.rows[0], imageUrl: null, insuranceValue: 500, insuranceCurrency: 'CHF' }],
    })
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(await workbook.xlsx.writeBuffer())
    const sheet = restored.getWorksheet('Valuation history')!
    expect(sheet.getCell('J1').value).toBe('Insurance value')
    expect(sheet.getCell('J1').isMerged).toBe(true)
    expect(sheet.getCell('J3').value).toBe(500)
    expect(sheet.getCell('J3').numFmt).toBe('"CHF" #,##0.00')
    expect(sheet.getCell('D4').value).toBe('Total (EUR)')
    expect(sheet.getCell('J4').value).toBe('')
    expect(sheet.getCell('D5').value).toBe('Total (CHF)')
    expect(sheet.getCell('J5').value).toBe(500)
    expect(sheet.getCell('J3').border.left?.style).toBe('medium')
    expect(sheet.getCell('J3').border.right?.style).toBe('medium')
  })

  it('exports the complete original image instead of the cropped list thumbnail', async () => {
    const url = 'https://db.test/storage/v1/object/public/artwork-images/work/photo.jpg'
    const bitmap = { width: 400, height: 1000, close: vi.fn() }
    const drawImage = vi.fn()
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue({ drawImage }),
      toDataURL: vi.fn().mockReturnValue(image.base64),
    }
    const fetchImage = vi.fn().mockResolvedValue(new Response(new Blob(['image'])))
    vi.stubGlobal('fetch', fetchImage)
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
    vi.stubGlobal('document', { createElement: vi.fn().mockReturnValue(canvas) })
    try {
      const workbook = await buildValuationHistoryWorkbook({
        ...data,
        rows: [{ ...data.rows[0], imageUrl: url }],
      })
      expect(fetchImage).toHaveBeenCalledWith(`/api/artwork-images?url=${encodeURIComponent(url)}`)
      expect(canvas.width).toBe(80)
      expect(canvas.height).toBe(200)
      expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 80, 200)
      expect(bitmap.close).toHaveBeenCalled()
      const restored = new ExcelJS.Workbook()
      await restored.xlsx.load(await workbook.xlsx.writeBuffer())
      expect(restored.getWorksheet('Valuation history')!.getImages()[0].range).toMatchObject({
        ext: { width: 28.8, height: 72 },
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('centers anchored images of different proportions in each row after serialization', async () => {
    const sizes = [
      { width: 200, height: 100, description: 'Landscape' },
      { width: 100, height: 200, description: Array(6).fill('Portrait').join('\n') },
      { width: 100, height: 100, description: Array(30).fill('Square').join('\n') },
    ]
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      rows: sizes.map((size, index) => ({
        ...data.rows[0],
        imageUrl: `https://example.test/${index}.png`,
        description: size.description,
      })),
    }, async url => ({ ...image, ...sizes[Number(url.match(/(\d+)\.png$/)![1])] }))
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(await workbook.xlsx.writeBuffer())
    const sheet = restored.getWorksheet('Valuation history')!
    const images = sheet.getImages()
    expect(images).toHaveLength(3)

    sizes.forEach((size, index) => {
      const row = sheet.getRow(index + 3)
      const rowPixels = row.height! * 96 / 72
      const scale = Math.min(72 / size.width, 72 / size.height)
      const width = size.width * scale
      const height = size.height * scale
      expect(images[index].range).toMatchObject({
        editAs: 'oneCell',
        tl: {
          nativeCol: 0,
          nativeRow: index + 2,
          nativeColOff: Math.round((98 - width) / 2 * 9525),
          nativeRowOff: Math.round((rowPixels - height) / 2 * 9525),
        },
        ext: { width, height },
      })
      expect((98 - width) / 2).toBeGreaterThanOrEqual(4)
      expect((rowPixels - height) / 2).toBeGreaterThanOrEqual(4)
    })
    expect(sheet.getRow(3).height).toBe(60)
    expect(sheet.getRow(4).height).toBe(98)
    expect(sheet.getRow(5).height).toBe(409)
  })

  it('exports the acquisition total without valuation columns and marks incomplete data', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      columns: [],
      totals: [],
      acquisitionTotal: null,
      rows: [{ ...data.rows[0], imageUrl: null, acquisitionCost: null, valuations: [] }],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.getCell('D4').value).toBe('Total (EUR)')
    expect(sheet.getCell('E4').value).toBe('Incomplete (missing cost or rate)')
  })

  it('exports mixed currencies as separate numeric totals for each date and expert', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showAcquisitionCost: false,
      totals: [[['EUR', 12.5], ['eur', 2], ['CHF', 0]], [['CHF', 42]], [], []],
      rows: [{ ...data.rows[0], imageUrl: null }],
    })
    const buffer = await workbook.xlsx.writeBuffer()
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(buffer)
    const sheet = restored.getWorksheet('Valuation history')!
    expect(sheet.getCell('D4').value).toBe('Total (EUR)')
    expect(sheet.getCell('E4').value).toBe(14.5)
    expect(sheet.getCell('E4').numFmt).toBe('"EUR" #,##0.00')
    expect(sheet.getCell('D5').value).toBe('Total (CHF)')
    expect(sheet.getCell('E5').value).toBe(0)
    expect(sheet.getCell('F5').value).toBe(42)
    expect(sheet.getCell('E5').numFmt).toBe('"CHF" #,##0.00')
    expect(sheet.getCell('F5').numFmt).toBe('"CHF" #,##0.00')
    expect(sheet.getCell('F4').value).toBe('')
  })

  it('rejects invalid currency codes instead of producing an invalid Excel format', async () => {
    await expect(buildValuationHistoryWorkbook({
      ...data,
      rows: [{ ...data.rows[0], imageUrl: null, valuations: [{ ...data.rows[0].valuations[0]!, currency: 'bad"format' }] }],
    })).rejects.toThrow('Invalid currency in valuation export')
  })
})

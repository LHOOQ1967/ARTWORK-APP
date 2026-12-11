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
  title: 'Buyer Name',
  subtitle: 'Fair market value on 16 October 2026',
  reportText: 'Report disclaimer',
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
  it('marks dates before acquisition without exporting a valuation record', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      rows: [{ ...data.rows[0], imageUrl: null, valuations: [data.rows[0].valuations[0], null, null, null],
        notAcquired: [false, false, true, true] }],
    })
    const history = workbook.getWorksheet('Valuation history')!
    expect(history.getCell('G5').value).toBe('For reference')
    expect(history.getCell('H5').value).toBe('Not acquired')
    expect(history.getCell('I5').value).toBe('Not acquired')
    expect(workbook.getWorksheet('Valuation records')!.rowCount).toBe(2)
  })

  it('uses comparison dates for headers while preserving actual and undated source dates in valuation records', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      columns: [
        { date: '2026-12-31', expert: 'Blondeau & Cie' },
        { date: '2026-12-31', expert: 'Insurance value', kind: 'insurance' },
        { date: '', expert: 'Insurance value', kind: 'insurance' },
      ],
      showInsurance: true,
      rows: [{
        ...data.rows[0], imageUrl: null,
        valuations: [
          { valuation_date: '2026-10-16', amount: 1200, currency: 'EUR' },
          { valuation_date: '2026-09-01', amount: 200, currency: 'CHF' },
          { valuation_date: '', amount: 300, currency: 'CHF' },
        ],
      }],
      totals: [[['EUR', 1200]], [['CHF', 200]], [['CHF', 300]]],
    })
    const history = workbook.getWorksheet('Valuation history')!
    const records = workbook.getWorksheet('Valuation records')!
    expect(history.getCell('F3').value).toEqual(new Date('2026-12-31T00:00:00Z'))
    expect(history.getCell('G3').value).toEqual(new Date('2026-12-31T00:00:00Z'))
    expect(history.getCell('H3').value).toBe('Undated')
    expect(records.getCell('D2').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(records.getCell('D3').value).toEqual(new Date('2026-09-01T00:00:00Z'))
    expect(records.getCell('D4').value).toBe('')
    expect(history.getCell('F5').value).toBe(1200)
    expect(history.getCell('G5').value).toBe(200)
    expect(history.getCell('H5').value).toBe(300)
  })

  it('creates a workbook with embedded images, displayed totals and numeric valuation records', async () => {
    const loadImage = vi.fn().mockResolvedValue(image)
    const workbook = await buildValuationHistoryWorkbook(data, loadImage)
    const bytes = await workbook.xlsx.writeBuffer()
    const spreadsheet = XLSX.read(bytes, { type: 'buffer', cellStyles: true })
    const exportedHistory = spreadsheet.Sheets['Valuation history']
    expect(exportedHistory.F5.t).toBe('n')
    expect(exportedHistory.F5.w).toBe('EUR 1,200')
    expect(exportedHistory.I7.t).toBe('n')
    expect(exportedHistory.I7.w).toBe('CHF 42')
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(bytes)
    const history = restored.getWorksheet('Valuation history')!
    const records = restored.getWorksheet('Valuation records')!
    expect(history.pageSetup.printTitlesRow).toBe('3:4')
    expect(records.pageSetup.printTitlesRow).toBeUndefined()
    for (const sheet of [history, records]) {
      expect(sheet.pageSetup.margins).toEqual({
        top: 2 / 2.54, bottom: 1 / 2.54, left: 1.5 / 2.54, right: 1 / 2.54,
        header: 0.5 / 2.54, footer: 0.5 / 2.54,
      })
    }
    expect(loadImage).toHaveBeenCalledWith(data.rows[0].imageUrl)
    expect(history.getCell('A1').value).toBe('Buyer Name')
    expect(history.getCell('A1').font).toMatchObject({ bold: true, underline: true })
    expect(workbook.getWorksheet('Valuation history')!.getCell('A1').font.size).toBe(14.3)
    const styles = spreadsheet as XLSX.WorkBook & { Styles: { Fonts: { sz?: number }[] } }
    expect(styles.Styles.Fonts.some(font => font.sz === 14.3)).toBe(true)
    expect(history.getCell('A2').value).toBe('Fair market value on 16 October 2026')
    expect(workbook.getWorksheet('Valuation history')!.getCell('A2').font.size).toBe(14.3)
    expect(history.getRow(1).height).toBe(40)
    expect(history.getRow(2).height).toBe(40)
    for (const index of [6, 7]) {
      expect(history.getRow(index).height).toBe(history.properties.defaultRowHeight * 2)
      for (let column = 1; column <= 9; column++) {
        expect(history.getRow(index).getCell(column).alignment.vertical).toBe('middle')
      }
    }
    expect(history.getRow(8).height).toBe(history.properties.defaultRowHeight * 2)
    expect(history.getCell('A9').value).toBe('Report disclaimer')
    expect(history.headerFooter.oddFooter).toBe('&R&9&P/&N')
    expect(records.headerFooter.oddFooter).toBe('&R&9&P/&N')
    expect(history.getRow(3).values).toContain('Acquisition cost (EUR)')
    expect(history.getCell('B5').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(history.getCell('C5').value).toBe('Artist Name')
    expect(history.getCell('C5').font?.underline).toBeFalsy()
    const description = history.getCell('D5').value as ExcelJS.CellRichTextValue
    expect(description.richText[0].text).toBe('Title, 1957')
    expect(description.richText[0].font?.underline).toBeTruthy()
    expect(description.richText.map(part => part.text).join('')).toBe(data.rows[0].description)
    expect(history.getCell('E5').value).toBe(123)
    expect(history.getCell('F3').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(history.getCell('F3').isMerged).toBe(true)
    expect(history.getCell('H3').value).toEqual(new Date('2025-01-01T00:00:00Z'))
    expect(history.getCell('F3').numFmt).toBe('mm-dd-yy')
    expect(history.getCell('B5').numFmt).toBe('mm-dd-yy')
    expect(history.getColumn(2).width).toBe(14)
    expect(history.getColumn(5).width).toBe(18)
    expect(history.getColumn(6).width).toBe(18)
    expect(history.getCell('F4').value).toBe('Fair market value - Blondeau & Cie')
    expect(history.getCell('I4').value).toBe('Fair market value - Other expert')
    expect(history.getCell('F5').value).toBe(1200)
    expect(history.getCell('G5').value).toBe('For reference')
    expect(history.getCell('I5').value).toBe(42)
    expect(history.getCell('D6').value).toBe('Total (EUR)')
    expect(history.getCell('E6').value).toBe(123)
    expect(history.getCell('F6').value).toBe(1200)
    expect(history.getCell('D7').value).toBe('Total (CHF)')
    expect(history.getCell('I7').value).toBe(42)
    for (const address of ['B5', 'E5', 'F5', 'I5', 'E6', 'F6', 'I7']) {
      expect(history.getCell(address).alignment?.horizontal).toBe('right')
    }
    for (const address of ['E5', 'E6']) expect(history.getCell(address).numFmt).toBe('"EUR" #,##0.00')
    for (const address of ['F5', 'F6']) expect(history.getCell(address).numFmt).toBe('"EUR" #,##0')
    for (const address of ['I5', 'I7']) expect(history.getCell(address).numFmt).toBe('"CHF" #,##0')
    expect(history.getCell('F3').alignment.horizontal).toBe('center')
    expect(history.getCell('H3').alignment.horizontal).toBe('center')
    expect(history.getCell('A3').border.top?.style).toBe('medium')
    expect(history.getCell('A5').border.left?.style).toBe('medium')
    expect(history.getCell('I5').border.right?.style).toBe('medium')
    expect(history.getCell('I7').border.bottom?.style).toBe('medium')
    for (const address of ['F3', 'F4', 'F5', 'F6', 'F7', 'H3', 'H4', 'H5', 'H6', 'H7']) {
      expect(history.getCell(address).border.left?.style).toBe('medium')
    }
    expect(history.getCell('G5').border.left?.style).toBe('thin')
    expect(history.getCell('G5').border.top?.style).toBe('thin')
    expect(history.getCell('G5').border.bottom?.style).toBe('thin')
    expect(history.getCell('G5').border.right?.style).toBe('thin')
    expect(history.getImages()).toHaveLength(1)
    expect(restored.model.media).toHaveLength(1)
    expect(records.getCell('E2').value).toBe(1200)
    expect(records.getCell('E2').numFmt).toBe('"EUR" #,##0')
    expect(records.getCell('A2').value).toBe('Artist Name')
    expect(records.getCell('A2').font?.underline).toBeFalsy()
    const recordDescription = records.getCell('B2').value as ExcelJS.CellRichTextValue
    expect(recordDescription.richText[0].text).toBe('Title, 1957')
    expect(recordDescription.richText[0].font?.underline).toBeTruthy()
    expect(records.getCell('D2').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(records.getCell('D2').numFmt).toBe('mm-dd-yy')
    expect(records.getCell('F2').value).toBe('EUR')
    expect(records.getCell('E3').value).toBe(42)
    expect(records.getCell('E3').numFmt).toBe('"CHF" #,##0')
    expect(history.pageSetup.orientation).toBe('landscape')
  })

  it.each(['CHF', null])('displays zero valuations as reference while retaining numeric values with insurance currency %s', async insuranceCurrency => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showInsurance: true,
      rows: [{
        ...data.rows[0], imageUrl: null, insuranceValue: 0, insuranceCurrency,
        valuations: [{ valuation_date: '2026-10-16', amount: 0, currency: 'EUR' }, null, null, null],
      }],
    })
    const bytes = await workbook.xlsx.writeBuffer()
    const spreadsheet = XLSX.read(bytes, { type: 'buffer' })
    expect(spreadsheet.Sheets['Valuation history'].F5).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
    expect(spreadsheet.Sheets['Valuation history'].J5).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
    expect(spreadsheet.Sheets['Valuation history'].G5.v).toBe('For reference')
    expect(spreadsheet.Sheets['Valuation records'].E2).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
    expect(workbook.getWorksheet('Valuation records')!.rowCount).toBe(2)
  })

  it('exports dated insurance comparisons and undated legacy values without appending a current snapshot column', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showInsurance: true,
      columns: [
        { date: '2026-10-16', expert: 'Blondeau & Cie' },
        { date: '2026-10-16', expert: 'Insurance value', kind: 'insurance' },
        { date: '2025-01-01', expert: 'Insurance value', kind: 'insurance' },
        { date: '', expert: 'Insurance value', kind: 'insurance' },
      ],
      rows: [
        {
          ...data.rows[0], imageUrl: null, insuranceValue: 9999, insuranceCurrency: 'CHF',
          valuations: [
            { valuation_date: '2026-10-16', amount: 1200, currency: 'EUR' },
            { valuation_date: '2026-10-16', amount: 500, currency: 'CHF' },
            { valuation_date: '2025-01-01', amount: 0, currency: 'CHF' },
            { valuation_date: '', amount: 0, currency: null },
          ],
        },
        { ...data.rows[0], imageUrl: null, valuations: [null, null, null, null] },
      ],
      totals: [[['EUR', 1200]], [['CHF', 500]], [['CHF', 0]], []],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.columnCount).toBe(9)
    expect(sheet.getCell('F3').value).toEqual(new Date('2026-10-16T00:00:00Z'))
    expect(sheet.getCell('G3').master.address).toBe('F3')
    expect(sheet.getCell('H3').value).toEqual(new Date('2025-01-01T00:00:00Z'))
    expect(sheet.getCell('I3').value).toBe('Undated')
    for (const address of ['G4', 'H4', 'I4']) expect(sheet.getCell(address).value).toBe('Insurance value')
    expect(workbook.getWorksheet('Valuation records')!.getCell('D5').value).toBe('')
    const sheets = XLSX.read(await workbook.xlsx.writeBuffer(), { type: 'buffer' }).Sheets
    expect(sheets['Valuation history'].G5).toMatchObject({ t: 'n', v: 500, w: 'CHF 500' })
    expect(sheets['Valuation history'].H5).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
    expect(sheets['Valuation history'].I5).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
    expect(sheets['Valuation history'].G6.v).toBe('For reference')
    expect(sheets['Valuation history'].G8).toMatchObject({ t: 'n', v: 500, w: 'CHF 500' })
    expect(sheets['Valuation history'].H8).toMatchObject({ t: 'n', v: 0, w: 'CHF 0' })
    expect(sheets['Valuation records'].E5).toMatchObject({ t: 'n', v: 0, w: 'For reference' })
  })

  it('rounds valuation displays without rounding numeric values or acquisition costs', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      totals: [[['EUR', 1234.55]], [], [], []],
      rows: [{
        ...data.rows[0], imageUrl: null, acquisitionCost: 123.45,
        valuations: [{ valuation_date: '2026-10-16', amount: 1234.55, currency: 'EUR' }, null, null, null],
      }],
    })
    const bytes = await workbook.xlsx.writeBuffer()
    const sheets = XLSX.read(bytes, { type: 'buffer' }).Sheets
    expect(sheets['Valuation history'].E5).toMatchObject({ t: 'n', v: 123.45, w: 'EUR 123.45' })
    expect(sheets['Valuation history'].F5).toMatchObject({ t: 'n', v: 1234.55, w: 'EUR 1,235' })
    expect(sheets['Valuation history'].F6).toMatchObject({ t: 'n', v: 1234.55, w: 'EUR 1,235' })
    expect(sheets['Valuation records'].E2).toMatchObject({ t: 'n', v: 1234.55, w: 'EUR 1,235' })
  })

  it('fits wrapped descriptions and continues unusually long ones without losing text', async () => {
    const wrapped = 'Composition Rouge et Bleue, 1979\nHuile sur toile\nSignée et datée ’79 en bas à gauche; également signée et datée "79" au dos\n120 x 97 cm'
    const long = `Very long artwork title\n${Array(30).fill('Description line').join('\n')}`
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      rows: [
        { ...data.rows[0], imageUrl: null, description: wrapped },
        { ...data.rows[0], imageUrl: null, description: long },
      ],
    })
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(await workbook.xlsx.writeBuffer())
    const sheet = restored.getWorksheet('Valuation history')!
    expect(sheet.getRow(5).height).toBeGreaterThan(4 * 15 + 8)
    const textOf = (cell: ExcelJS.Cell) => {
      const value = cell.value
      return typeof value === 'string' ? value : value && typeof value === 'object' && 'richText' in value
        ? value.richText.map(part => part.text).join('') : ''
    }
    let restoredDescription = ''
    let row = 6
    while (textOf(sheet.getCell(`D${row}`)) !== 'Total (EUR)') {
      expect(sheet.getRow(row).height).toBeLessThanOrEqual(409)
      restoredDescription += textOf(sheet.getCell(`D${row}`))
      if (row > 6) expect(sheet.getCell(`F${row}`).value).toBeNull()
      row++
    }
    expect(row).toBeGreaterThan(7)
    expect(restoredDescription).toBe(long)
  })

  it('keeps the entire multiline report text in one wrapped cell', async () => {
    const text = `${'a'.repeat(650)}\n\nSigned`
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      reportText: text,
      rows: [{ ...data.rows[0], imageUrl: null }],
    })
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(await workbook.xlsx.writeBuffer())
    const sheet = restored.getWorksheet('Valuation history')!
    expect(sheet.getCell('A9').value).toBe(text)
    expect(sheet.getCell('A9').alignment.wrapText).toBe(true)
    expect(sheet.getCell('I9').master.address).toBe('A9')
    expect(sheet.getRow(9).height).toBeGreaterThan(60)
    expect(sheet.rowCount).toBe(9)
  })

  it('uses one vertically merged cell for report text taller than an Excel row', async () => {
    const text = `${Array(50).fill('Report line').join('\r\n')}\r\nSigned`
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      reportText: text,
      rows: [{ ...data.rows[0], imageUrl: null }],
    })
    const restored = new ExcelJS.Workbook()
    await restored.xlsx.load(await workbook.xlsx.writeBuffer())
    const sheet = restored.getWorksheet('Valuation history')!
    expect(sheet.getCell('A9').value).toBe(text.replace(/\r\n/g, '\n'))
    expect(sheet.getCell('I10').master.address).toBe('A9')
    expect(sheet.getRow(9).height! + sheet.getRow(10).height!).toBeGreaterThanOrEqual(51 * 15)
    expect(sheet.getRow(9).height).toBeLessThanOrEqual(409)
    expect(sheet.getRow(10).height).toBeLessThanOrEqual(409)
  })

  it('rejects report text exceeding the Excel cell limit', async () => {
    await expect(buildValuationHistoryWorkbook({ ...data, reportText: 'x'.repeat(32768) }))
      .rejects.toThrow('The report text exceeds the Excel cell limit of 32,767 characters.')
  })

  it('sizes artwork rows according to measured wrapped lines', async () => {
    const context = { font: '', measureText: (text: string) => ({ width: text.length * 7 }) }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
    try {
      const short = 'Title\nMedium\nSigned\nDimensions'
      const long = `Title\nMedium\n${'Word '.repeat(11).trim()}\nDimensions`
      const workbook = await buildValuationHistoryWorkbook({
        ...data,
        rows: [
          { ...data.rows[0], imageUrl: null, description: short },
          { ...data.rows[0], imageUrl: null, description: long },
          { ...data.rows[0], imageUrl: null, description: short },
        ],
      })
      const sheet = workbook.getWorksheet('Valuation history')!
      expect(context.font).toBe('11pt Calibri')
      expect(sheet.getRow(5).height).toBe(64)
      expect(sheet.getRow(6).height).toBe(79)
      expect(sheet.getRow(7).height).toBe(64)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('omits acquisition costs when hidden and reports image failures', async () => {
    const noCosts = { ...data, showAcquisitionCost: false, rows: [{ ...data.rows[0], imageUrl: null }] }
    const workbook = await buildValuationHistoryWorkbook(noCosts)
    expect(workbook.getWorksheet('Valuation history')!.getRow(3).values).not.toContain('Acquisition cost (EUR)')
    expect(workbook.getWorksheet('Valuation history')!.getCell('E5').border.left?.style).toBe('medium')
    await expect(buildValuationHistoryWorkbook(data, vi.fn().mockRejectedValue(new Error('Network failed'))))
      .rejects.toThrow('Unable to export the image for Title, 1957')
  })

  it('exports insurance without fair market value columns or records', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      columns: [],
      totals: [],
      showInsurance: true,
      rows: [{ ...data.rows[0], imageUrl: null, valuations: [], insuranceValue: 500, insuranceCurrency: 'CHF' }],
    })
    const history = workbook.getWorksheet('Valuation history')!
    expect(history.getRow(3).values).toContain('Insurance value')
    expect(history.getCell('F5').value).toBe(500)
    expect(workbook.getWorksheet('Valuation records')!.rowCount).toBe(1)
    expect((await workbook.xlsx.writeBuffer()).byteLength).toBeGreaterThan(0)
  })

  it('omits the acquisition date column when hidden', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showAcquisitionDate: false,
      rows: [{ ...data.rows[0], imageUrl: null }],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.getRow(3).values).not.toContain('Acquisition date')
    expect(sheet.getCell('B5').value).toBe('Artist Name')
    const description = sheet.getCell('C5').value as ExcelJS.CellRichTextValue
    expect(description.richText[0].text).toBe('Title, 1957')
    expect(sheet.getCell('C6').value).toBe('Total (EUR)')
    expect(sheet.getCell('D6').value).toBe(123)
    expect(sheet.getCell('E5').value).toBe(1200)
  })

  it('inserts a location column between description and cost when enabled', async () => {
    const workbook = await buildValuationHistoryWorkbook({
      ...data,
      showLocation: true,
      rows: [{ ...data.rows[0], imageUrl: null, location: 'Geneva Freeport — Route du Grand-Lancy' }],
    })
    const sheet = workbook.getWorksheet('Valuation history')!
    expect(sheet.getCell('E3').value).toBe('Location')
    expect(sheet.getCell('E5').value).toBe('Geneva Freeport — Route du Grand-Lancy')
    expect(sheet.getCell('F5').value).toBe(123)
    expect(sheet.getCell('G5').value).toBe(1200)
    expect(sheet.getCell('D6').value).toBe('Total (EUR)')
    expect(sheet.getCell('E6').value).toBe('')
    expect(sheet.getCell('F6').value).toBe(123)
    expect(sheet.getCell('G6').value).toBe(1200)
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
    expect(sheet.getCell('J3').value).toBe('Insurance value')
    expect(sheet.getCell('J3').isMerged).toBe(true)
    expect(sheet.getCell('J5').value).toBe(500)
    expect(sheet.getCell('J5').numFmt).toBe('"CHF" #,##0')
    expect(sheet.getCell('D6').value).toBe('Total (EUR)')
    expect(sheet.getCell('J6').value).toBe('')
    expect(sheet.getCell('D7').value).toBe('Total (CHF)')
    expect(sheet.getCell('J7').value).toBe(500)
    expect(sheet.getCell('J5').border.left?.style).toBe('medium')
    expect(sheet.getCell('J5').border.right?.style).toBe('medium')
  })

  it('exports the complete original image instead of the cropped list thumbnail', async () => {
    const url = 'https://db.test/storage/v1/object/public/artwork-images/work/photo.jpg'
    const bitmap = { width: 400, height: 1000, close: vi.fn() }
    const drawImage = vi.fn()
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockReturnValue({ drawImage, measureText: (text: string) => ({ width: text.length * 7 }) }),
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
      const row = sheet.getRow(index + 5)
      const rowPixels = row.height! * 96 / 72
      const scale = Math.min(72 / size.width, 72 / size.height)
      const width = size.width * scale
      const height = size.height * scale
      expect(images[index].range).toMatchObject({
        editAs: 'oneCell',
        tl: {
          nativeCol: 0,
          nativeRow: index + 4,
          nativeColOff: Math.round((98 - width) / 2 * 9525),
          nativeRowOff: Math.round((rowPixels - height) / 2 * 9525),
        },
        ext: { width, height },
      })
      expect((98 - width) / 2).toBeGreaterThanOrEqual(4)
      expect((rowPixels - height) / 2).toBeGreaterThanOrEqual(4)
    })
    expect(sheet.getRow(5).height).toBe(60)
    expect(sheet.getRow(6).height).toBe(94)
    expect(sheet.getRow(7).height).toBeLessThanOrEqual(409)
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
    expect(sheet.getCell('D6').value).toBe('Total (EUR)')
    expect(sheet.getCell('E6').value).toBe('Incomplete (missing cost or rate)')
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
    expect(sheet.getCell('D6').value).toBe('Total (EUR)')
    expect(sheet.getCell('E6').value).toBe(14.5)
    expect(sheet.getCell('E6').numFmt).toBe('"EUR" #,##0')
    expect(sheet.getCell('D7').value).toBe('Total (CHF)')
    expect(sheet.getCell('E7').value).toBe(0)
    expect(sheet.getCell('F7').value).toBe(42)
    expect(sheet.getCell('E7').numFmt).toBe('"CHF" #,##0')
    expect(sheet.getCell('F7').numFmt).toBe('"CHF" #,##0')
    expect(sheet.getCell('F6').value).toBe('')
  })

  it('rejects invalid currency codes instead of producing an invalid Excel format', async () => {
    await expect(buildValuationHistoryWorkbook({
      ...data,
      rows: [{ ...data.rows[0], imageUrl: null, valuations: [{ ...data.rows[0].valuations[0]!, currency: 'bad"format' }] }],
    })).rejects.toThrow('Invalid currency in valuation export')
  })
})

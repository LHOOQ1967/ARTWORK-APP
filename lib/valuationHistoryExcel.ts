import ExcelJS from 'exceljs'
import { excelPageMargins } from '@/lib/excelPageMargins'
import { privateImageUrl } from '@/lib/privateImageUrl'

type ExportValuation = {
  valuation_date: string
  amount: number
  currency: string | null
}

type ExportImage = {
  base64: string
  width: number
  height: number
}

export type ValuationHistoryExport = {
  title: string
  subtitle: string
  reportText: string
  columns: { date: string; expert: string; kind?: 'insurance' }[]
  showAcquisitionDate: boolean
  showAcquisitionCost: boolean
  showLocation: boolean
  showInsurance: boolean
  acquisitionTotal: number | null
  rows: {
    imageUrl: string | null
    artist: string
    description: string
    location: string
    acquisitionDate: string | null
    acquisitionCost: number | null
    insuranceValue: number | null
    insuranceCurrency: string | null
    valuations: (ExportValuation | null)[]
    notAcquired?: boolean[]
  }[]
  totals: [string, number][][]
}

async function loadExportImage(url: string): Promise<ExportImage> {
  const response = await fetch(privateImageUrl(url))
  if (!response.ok) throw new Error(`Image request failed (${response.status}).`)
  const bitmap = await createImageBitmap(await response.blob())
  try {
    const scale = Math.min(1, 200 / bitmap.width, 200 / bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Unable to prepare image for Excel.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return { base64: canvas.toDataURL('image/png'), width: bitmap.width, height: bitmap.height }
  } finally {
    bitmap.close()
  }
}

function monetaryFormat(currency: string) {
  if (!/^[A-Za-z]{3}$/.test(currency)) throw new Error(`Invalid currency in valuation export: ${currency}`)
  return `"${currency.toUpperCase()}" #,##0.00`
}

function valuationMonetaryFormat(currency: string) {
  if (!/^[A-Za-z]{3}$/.test(currency)) throw new Error(`Invalid currency in valuation export: ${currency}`)
  return `"${currency.toUpperCase()}" #,##0`
}

function valuationFormat(currency: string) {
  const format = valuationMonetaryFormat(currency)
  return `${format};-${format};"For reference"`
}

function textMeasurer() {
  if (typeof document === 'undefined') {
    return (text: string) => Array.from(text).reduce((width, character) =>
      width + (/[MW@%]/u.test(character) ? 12 : /[il.,' ]/u.test(character) ? 4 : /[^\u0000-\u00FF]/u.test(character) ? 14 : 7), 0)
  }
  const context = document.createElement('canvas').getContext('2d')
  if (!context || typeof context.measureText !== 'function') throw new Error('Unable to measure text for the Excel export.')
  context.font = '11pt Calibri'
  return (text: string) => context.measureText(text).width
}

function wrappedTextLines(text: string, width: number, measure: (text: string) => number) {
  const lines: string[] = []
  let line = ''
  let lineWidth = 0
  for (const token of text.match(/\r\n|\r|\n|[^\S\r\n]+|[^\s]+/gu) ?? []) {
    if (token === '\n' || token === '\r' || token === '\r\n') {
      lines.push(line + token)
      line = ''
      lineWidth = 0
      continue
    }
    const tokenWidth = measure(token)
    if (line && lineWidth + tokenWidth > width) {
      lines.push(line)
      line = ''
      lineWidth = 0
    }
    if (tokenWidth <= width) {
      line += token
      lineWidth += tokenWidth
    } else {
      for (const character of Array.from(token)) {
        const characterWidth = measure(character)
        if (line && lineWidth + characterWidth > width) {
          lines.push(line)
          line = ''
          lineWidth = 0
        }
        line += character
        lineWidth += characterWidth
      }
    }
  }
  lines.push(line)
  return lines
}

export async function buildValuationHistoryWorkbook(
  data: ValuationHistoryExport,
  loadImage: (url: string) => Promise<ExportImage> = loadExportImage
) {
  if (data.reportText.length > 32767) throw new Error('The report text exceeds the Excel cell limit of 32,767 characters.')
  const measure = textMeasurer()
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Valuation history', {
    pageSetup: {
      orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { ...excelPageMargins }, printTitlesRow: '3:4',
    },
  })
  const imageColumnWidth = 14
  // Excel's default Calibri 11 font has a seven-pixel maximum digit width at 96 dpi.
  const imageColumnPixels = Math.floor(imageColumnWidth * 7 + 0.5)
  const headers = ['Image']
  if (data.showAcquisitionDate) headers.push('Acquisition date')
  headers.push('Artist', 'Title and description')
  if (data.showLocation) headers.push('Location')
  if (data.showAcquisitionCost) headers.push('Acquisition cost (EUR)')
  const fixedColumns = headers.length
  const dateColumn = data.showAcquisitionDate ? 2 : null
  const artistColumn = data.showAcquisitionDate ? 3 : 2
  const descriptionColumn = artistColumn + 1
  const locationColumn = data.showLocation ? descriptionColumn + 1 : null
  const costColumn = data.showAcquisitionCost ? descriptionColumn + (data.showLocation ? 2 : 1) : null
  const insuranceColumn = data.showInsurance && !data.columns.some(column => column.kind === 'insurance')
    ? fixedColumns + data.columns.length + 1 : null
  const lastColumn = fixedColumns + data.columns.length + (insuranceColumn ? 1 : 0)
  sheet.addRow([data.title])
  sheet.mergeCells(1, 1, 1, lastColumn)
  sheet.getCell('A1').font = { bold: true, underline: true, size: 14.3 }
  sheet.getCell('A1').alignment = { vertical: 'middle', wrapText: true }
  sheet.getRow(1).height = 40
  sheet.addRow([data.subtitle])
  sheet.mergeCells(2, 1, 2, lastColumn)
  sheet.getCell('A2').font = { size: 14.3 }
  sheet.getCell('A2').alignment = { vertical: 'middle', wrapText: true }
  sheet.getRow(2).height = 40
  sheet.addRow([
    ...headers,
    ...data.columns.map(column => column.date ? new Date(`${column.date}T00:00:00Z`) : 'Undated'),
    ...(insuranceColumn ? ['Insurance value'] : []),
  ])
  sheet.addRow([
    ...Array<string>(fixedColumns).fill(''),
    ...data.columns.map(column => column.kind === 'insurance' ? 'Insurance value' : `Fair market value - ${column.expert}`),
    ...(insuranceColumn ? [''] : []),
  ])
  for (let column = 1; column <= fixedColumns; column++) sheet.mergeCells(3, column, 4, column)
  if (insuranceColumn) sheet.mergeCells(3, insuranceColumn, 4, insuranceColumn)
  for (let index = 0; index < data.columns.length;) {
    let end = index + 1
    while (end < data.columns.length && data.columns[end].date === data.columns[index].date) end++
    if (end - index > 1) sheet.mergeCells(3, fixedColumns + index + 1, 3, fixedColumns + end)
    index = end
  }
  sheet.columns.forEach((column, index) => {
    const columnNumber = index + 1
    column.width =
      columnNumber === 1 ? imageColumnWidth
        : columnNumber === dateColumn ? 14
          : columnNumber === artistColumn ? 24
            : columnNumber === descriptionColumn ? 45
              : columnNumber === locationColumn ? 28
                : 18
  })
  for (const index of [3, 4]) {
    sheet.getRow(index).font = { bold: true }
    sheet.getRow(index).alignment = { vertical: 'middle', wrapText: true }
  }
  for (let index = 0; index < data.columns.length; index++) {
    sheet.getRow(3).getCell(fixedColumns + index + 1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    sheet.getRow(3).getCell(fixedColumns + index + 1).numFmt = 'mm-dd-yy'
  }
  sheet.views = [{ state: 'frozen', ySplit: 4 }]
  sheet.headerFooter.oddFooter = '&R&9&P/&N'

  const records = workbook.addWorksheet('Valuation records')
  records.pageSetup.margins = { ...excelPageMargins }
  records.headerFooter.oddFooter = '&R&9&P/&N'
  records.addRow(['Artist', 'Title and description', 'Expert', 'Valuation date', 'Amount', 'Currency'])
  records.columns.forEach((column, index) => { column.width = index === 1 ? 45 : 22 })
  records.getRow(1).font = { bold: true }
  records.views = [{ state: 'frozen', ySplit: 1 }]

  const imageCache = new Map<string, ExportImage>()
  const descriptionWidth = Math.floor((sheet.getColumn(descriptionColumn).width ?? 45) * 7 * 0.95)
  for (const artwork of data.rows) {
    const values: (string | number | Date)[] = ['']
    if (data.showAcquisitionDate) {
      values.push(artwork.acquisitionDate ? new Date(`${artwork.acquisitionDate}T00:00:00Z`) : '')
    }
    values.push(artwork.artist, artwork.description)
    if (locationColumn) values.push(artwork.location)
    if (data.showAcquisitionCost) values.push(artwork.acquisitionCost ?? '')
    for (const [index, valuation] of artwork.valuations.entries()) {
      if (artwork.notAcquired?.[index]) values.push('Not acquired')
      else if (valuation) values.push(valuation.currency || valuation.amount === 0 ? valuation.amount : '—')
      else values.push('For reference')
    }
    if (insuranceColumn) values.push(artwork.insuranceValue ?? 'For reference')
    const row = sheet.addRow(values)
    const descriptionLines = wrappedTextLines(artwork.description, descriptionWidth, measure)
    const chunks = Array.from({ length: Math.ceil(descriptionLines.length / 26) }, (_, index) => {
      const lines = descriptionLines.slice(index * 26, (index + 1) * 26)
      return { text: lines.join(''), lines: lines.length }
    })
    const [titleLine, ...detailLines] = artwork.description.split('\n')
    const descriptionRichText = titleLine
      ? [
        { text: titleLine, font: { underline: true } },
        ...(detailLines.length ? [{ text: `\n${detailLines.join('\n')}` }] : []),
      ]
      : null
    function setDescription(cell: ExcelJS.Cell, text: string, offset: number) {
      const titleLength = Math.max(0, Math.min(text.length, titleLine.length - offset))
      cell.value = titleLength
        ? { richText: [
          { text: text.slice(0, titleLength), font: { underline: true } },
          ...(titleLength < text.length ? [{ text: text.slice(titleLength) }] : []),
        ] }
        : text
    }
    setDescription(row.getCell(descriptionColumn), chunks[0].text, 0)
    row.height = Math.max(60, chunks[0].lines * 15 + 4)
    row.alignment = { vertical: 'top', wrapText: true }
    if (dateColumn) {
      row.getCell(dateColumn).alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
      row.getCell(dateColumn).numFmt = 'mm-dd-yy'
    }
    if (costColumn) {
      row.getCell(costColumn).alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
      row.getCell(costColumn).numFmt = monetaryFormat('EUR')
    }
    for (let index = 0; index < data.columns.length; index++) {
      row.getCell(fixedColumns + index + 1).alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
      const valuation = artwork.valuations[index]
      if (valuation?.currency) row.getCell(fixedColumns + index + 1).numFmt = valuation.amount === 0
        ? valuationFormat(valuation.currency) : valuationMonetaryFormat(valuation.currency)
      else if (valuation?.amount === 0) row.getCell(fixedColumns + index + 1).numFmt = '0;-0;"For reference"'
    }
    if (insuranceColumn) {
      const cell = row.getCell(insuranceColumn)
      cell.alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
      if (artwork.insuranceValue != null && artwork.insuranceCurrency && /^[A-Za-z]{3}$/.test(artwork.insuranceCurrency)) {
        cell.numFmt = artwork.insuranceValue === 0
          ? valuationFormat(artwork.insuranceCurrency) : valuationMonetaryFormat(artwork.insuranceCurrency)
      } else if (artwork.insuranceValue === 0) cell.numFmt = '0;-0;"For reference"'
    }

    artwork.valuations.forEach((value, index) => {
      if (!value) return
      const record = records.addRow([
        artwork.artist, artwork.description, data.columns[index].expert,
        value.valuation_date ? new Date(`${value.valuation_date}T00:00:00Z`) : '', value.amount, value.currency,
      ])
      if (descriptionRichText) record.getCell(2).value = { richText: descriptionRichText }
      record.alignment = { vertical: 'top', wrapText: true }
      record.getCell(4).numFmt = 'mm-dd-yy'
      if (value.currency) record.getCell(5).numFmt = value.amount === 0 ? valuationFormat(value.currency) : valuationMonetaryFormat(value.currency)
      else if (value.amount === 0) record.getCell(5).numFmt = '0;-0;"For reference"'
    })

    if (artwork.imageUrl) {
      let image = imageCache.get(artwork.imageUrl)
      if (!image) {
        try {
          image = await loadImage(artwork.imageUrl)
        } catch (error) {
          throw new Error(`Unable to export the image for ${artwork.description || artwork.artist || 'an artwork'}.`, { cause: error })
        }
        imageCache.set(artwork.imageUrl, image)
      }
      const imageId = workbook.addImage({ base64: image.base64, extension: 'png' })
      const rowPixels = row.height * 96 / 72
      const scale = Math.min(72 / image.width, 72 / image.height, (imageColumnPixels - 8) / image.width, (rowPixels - 8) / image.height)
      const width = image.width * scale
      const height = image.height * scale
      // ExcelJS fractional anchors do not convert cell dimensions to EMUs correctly.
      const topLeft = {
        col: 0,
        row: row.number - 1,
        nativeCol: 0,
        nativeRow: row.number - 1,
        nativeColOff: Math.round((imageColumnPixels - width) / 2 * 9525),
        nativeRowOff: Math.round((rowPixels - height) / 2 * 9525),
      }
      sheet.addImage(imageId, {
        tl: topLeft,
        ext: { width, height },
        editAs: 'oneCell',
      })
    }
    let descriptionOffset = chunks[0].text.length
    for (const chunk of chunks.slice(1)) {
      const continuation = sheet.addRow([])
      continuation.height = Math.max(15, chunk.lines * 15 + 4)
      continuation.alignment = { vertical: 'top', wrapText: true }
      setDescription(continuation.getCell(descriptionColumn), chunk.text, descriptionOffset)
      descriptionOffset += chunk.text.length
    }
  }

  if (data.rows.length && (data.columns.length || data.showAcquisitionCost || data.showInsurance)) {
    const currencies = new Set(data.totals.flatMap(amounts => amounts.map(([currency]) => currency.toUpperCase())))
    if (data.showAcquisitionCost) currencies.add('EUR')
    if (insuranceColumn) {
      for (const artwork of data.rows) {
        if (artwork.insuranceValue != null && artwork.insuranceCurrency) currencies.add(artwork.insuranceCurrency.toUpperCase())
      }
    }
    const totalCurrencies: (string | null)[] = [...currencies].sort((first, second) =>
      first === 'EUR' ? -1 : second === 'EUR' ? 1 : first.localeCompare(second))
    if (!totalCurrencies.length) totalCurrencies.push(null)
    for (const currency of totalCurrencies) {
      const prefix: (string | number)[] = [...Array<string>(descriptionColumn - 1).fill(''), currency ? `Total (${currency})` : 'Total']
      if (locationColumn) prefix.push('')
      if (data.showAcquisitionCost) {
        prefix.push(currency === 'EUR' ? data.acquisitionTotal ?? 'Incomplete (missing cost or rate)' : '')
      }
      const rowValues: (string | number)[] = [
        ...prefix,
        ...data.totals.map(amounts => {
          const matching = amounts.filter(([code]) => code.toUpperCase() === currency)
          return matching.length ? matching.reduce((sum, [, amount]) => sum + amount, 0) : ''
        }),
      ]
      if (insuranceColumn) {
        const matching = data.rows.filter(artwork =>
          artwork.insuranceValue != null && artwork.insuranceCurrency?.toUpperCase() === currency)
        rowValues.push(matching.length ? matching.reduce((sum, artwork) => sum + (artwork.insuranceValue ?? 0), 0) : '')
      }
      const row = sheet.addRow(rowValues)
      row.font = { bold: true }
      row.height = sheet.properties.defaultRowHeight * 2
      row.alignment = { vertical: 'middle', wrapText: true }
      for (let column = descriptionColumn + 1; column <= lastColumn; column++) {
        const cell = row.getCell(column)
        cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true }
        if (typeof cell.value === 'number' && currency) {
          cell.numFmt = column === costColumn ? monetaryFormat(currency) : valuationMonetaryFormat(currency)
        }
      }
    }
  }

  const border: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF6B7280' } }
  const thinBorder: Partial<ExcelJS.Border> = { style: 'thin', color: { argb: 'FFD1D5DB' } }
  for (let row = 3; row <= sheet.rowCount; row++) {
    for (let column = 1; column <= lastColumn; column++) {
      sheet.getRow(row).getCell(column).border = {
        top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder,
      }
    }
  }
  for (let index = 0; index < data.columns.length; index++) {
    if (index > 0 && data.columns[index].date === data.columns[index - 1].date) continue
    for (let row = 3; row <= sheet.rowCount; row++) {
      const cell = sheet.getRow(row).getCell(fixedColumns + index + 1)
      cell.border = { ...cell.border, left: border }
    }
  }
  if (insuranceColumn) {
    for (let row = 3; row <= sheet.rowCount; row++) {
      const cell = sheet.getRow(row).getCell(insuranceColumn)
      cell.border = { ...cell.border, left: border }
    }
  }
  for (let column = 1; column <= lastColumn; column++) {
    const top = sheet.getRow(3).getCell(column)
    const bottom = sheet.getRow(sheet.rowCount).getCell(column)
    top.border = { ...top.border, top: border }
    bottom.border = { ...bottom.border, bottom: border }
  }
  for (let index = 3; index <= sheet.rowCount; index++) {
    const first = sheet.getRow(index).getCell(1)
    const last = sheet.getRow(index).getCell(lastColumn)
    first.border = { ...first.border, left: border }
    last.border = { ...last.border, right: border }
  }

  if (data.reportText) {
    sheet.addRow([]).height = sheet.properties.defaultRowHeight * 2
    const width = Math.floor(sheet.columns.reduce((total, column) => total + (column.width ?? 0) * 7, 0) * 0.95)
    const height = wrappedTextLines(data.reportText, width, measure).length * 15 + 8
    const firstRow = sheet.rowCount + 1
    const rowCount = Math.ceil(height / 409)
    for (let index = 0; index < rowCount; index++) sheet.addRow([]).height = height / rowCount
    sheet.mergeCells(firstRow, 1, firstRow + rowCount - 1, lastColumn)
    const cell = sheet.getRow(firstRow).getCell(1)
    cell.value = data.reportText
    cell.alignment = { vertical: 'top', wrapText: true }
  }

  return workbook
}

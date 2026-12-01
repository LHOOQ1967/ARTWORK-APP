import ExcelJS from 'exceljs'
import { privateImageUrl } from '@/lib/privateImageUrl'

type ExportValuation = {
  valuation_date: string
  amount: number
  currency: string
}

type ExportImage = {
  base64: string
  width: number
  height: number
}

export type ValuationHistoryExport = {
  columns: { date: string; expert: string }[]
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

export async function buildValuationHistoryWorkbook(
  data: ValuationHistoryExport,
  loadImage: (url: string) => Promise<ExportImage> = loadExportImage
) {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Valuation history', {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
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
  const insuranceColumn = data.showInsurance ? fixedColumns + data.columns.length + 1 : null
  const lastColumn = fixedColumns + data.columns.length + (insuranceColumn ? 1 : 0)
  sheet.addRow([
    ...headers,
    ...data.columns.map(column => new Date(`${column.date}T00:00:00Z`)),
    ...(insuranceColumn ? ['Insurance value'] : []),
  ])
  sheet.addRow([
    ...Array<string>(fixedColumns).fill(''),
    ...data.columns.map(column => column.expert),
    ...(insuranceColumn ? [''] : []),
  ])
  for (let column = 1; column <= fixedColumns; column++) sheet.mergeCells(1, column, 2, column)
  if (insuranceColumn) sheet.mergeCells(1, insuranceColumn, 2, insuranceColumn)
  for (let index = 0; index < data.columns.length;) {
    let end = index + 1
    while (end < data.columns.length && data.columns[end].date === data.columns[index].date) end++
    if (end - index > 1) sheet.mergeCells(1, fixedColumns + index + 1, 1, fixedColumns + end)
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
  for (const index of [1, 2]) {
    sheet.getRow(index).font = { bold: true }
    sheet.getRow(index).alignment = { vertical: 'middle', wrapText: true }
  }
  for (let index = 0; index < data.columns.length; index++) {
    sheet.getRow(1).getCell(fixedColumns + index + 1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
    sheet.getRow(1).getCell(fixedColumns + index + 1).numFmt = 'mm-dd-yy'
  }
  sheet.views = [{ state: 'frozen', ySplit: 2 }]

  const records = workbook.addWorksheet('Valuation records')
  records.addRow(['Artist', 'Title and description', 'Expert', 'Valuation date', 'Amount', 'Currency'])
  records.columns.forEach((column, index) => { column.width = index === 1 ? 45 : 22 })
  records.getRow(1).font = { bold: true }
  records.views = [{ state: 'frozen', ySplit: 1 }]

  const imageCache = new Map<string, ExportImage>()
  for (const artwork of data.rows) {
    const values: (string | number | Date)[] = ['']
    if (data.showAcquisitionDate) {
      values.push(artwork.acquisitionDate ? new Date(`${artwork.acquisitionDate}T00:00:00Z`) : '')
    }
    values.push(artwork.artist, artwork.description)
    if (locationColumn) values.push(artwork.location)
    if (data.showAcquisitionCost) values.push(artwork.acquisitionCost ?? '')
    for (const valuation of artwork.valuations) {
      values.push(valuation ? valuation.amount : '')
    }
    if (insuranceColumn) values.push(artwork.insuranceValue ?? '')
    const row = sheet.addRow(values)
    const [titleLine, ...detailLines] = artwork.description.split('\n')
    const descriptionRichText = titleLine
      ? [
        { text: titleLine, font: { underline: true } },
        ...(detailLines.length ? [{ text: `\n${detailLines.join('\n')}` }] : []),
      ]
      : null
    if (descriptionRichText) row.getCell(descriptionColumn).value = { richText: descriptionRichText }
    const lines = Math.max(artwork.description.split('\n').length, 1)
    row.height = Math.min(409, Math.max(60, lines * 15 + 8))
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
      if (valuation) row.getCell(fixedColumns + index + 1).numFmt = monetaryFormat(valuation.currency)
    }
    if (insuranceColumn) {
      const cell = row.getCell(insuranceColumn)
      cell.alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
      if (artwork.insuranceValue != null && artwork.insuranceCurrency && /^[A-Za-z]{3}$/.test(artwork.insuranceCurrency)) {
        cell.numFmt = monetaryFormat(artwork.insuranceCurrency)
      }
    }

    artwork.valuations.forEach((value, index) => {
      if (!value) return
      const record = records.addRow([
        artwork.artist, artwork.description, data.columns[index].expert,
        new Date(`${value.valuation_date}T00:00:00Z`), value.amount, value.currency,
      ])
      if (descriptionRichText) record.getCell(2).value = { richText: descriptionRichText }
      record.alignment = { vertical: 'top', wrapText: true }
      record.getCell(4).numFmt = 'mm-dd-yy'
      record.getCell(5).numFmt = monetaryFormat(value.currency)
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
      for (let column = descriptionColumn + 1; column <= lastColumn; column++) {
        const cell = row.getCell(column)
        cell.alignment = { horizontal: 'right', vertical: 'top', wrapText: true }
        if (typeof cell.value === 'number' && currency) cell.numFmt = monetaryFormat(currency)
      }
    }
  }

  const border: Partial<ExcelJS.Border> = { style: 'medium', color: { argb: 'FF6B7280' } }
  for (let index = 0; index < data.columns.length; index++) {
    if (index > 0 && data.columns[index].date === data.columns[index - 1].date) continue
    for (let row = 1; row <= sheet.rowCount; row++) {
      const cell = sheet.getRow(row).getCell(fixedColumns + index + 1)
      cell.border = { ...cell.border, left: border }
    }
  }
  if (insuranceColumn) {
    for (let row = 1; row <= sheet.rowCount; row++) {
      const cell = sheet.getRow(row).getCell(insuranceColumn)
      cell.border = { ...cell.border, left: border }
    }
  }
  for (let column = 1; column <= lastColumn; column++) {
    const top = sheet.getRow(1).getCell(column)
    const bottom = sheet.getRow(sheet.rowCount).getCell(column)
    top.border = { ...top.border, top: border }
    bottom.border = { ...bottom.border, bottom: border }
  }
  for (let index = 1; index <= sheet.rowCount; index++) {
    const first = sheet.getRow(index).getCell(1)
    const last = sheet.getRow(index).getCell(lastColumn)
    first.border = { ...first.border, left: border }
    last.border = { ...last.border, right: border }
  }

  return workbook
}

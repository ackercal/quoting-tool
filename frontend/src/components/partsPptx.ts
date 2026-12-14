import pptxgen from 'pptxgenjs'
import type { QuoteResult, PartCostDetail } from '../types'
import { partDisplayName } from '../utils/manufacturing'
import { BG, CARD, OR, WH, MUTE, LINE, DIM, W, H, MX, money, initDeck, footer, pageTitle, titleSlide } from './pptxCommon'

// Editable PowerPoint (.pptx) version of the parts (assemblies) quote. Mirrors the branded
// PDF: letterhead (quote name + customer), pricing summary + category breakdown, per-part
// breakdown, and native (editable) charts for price-by-year and first-vs-duplicate.
const YEARS = [2026, 2027, 2028]

export function buildPartsPptx(quote: QuoteResult): pptxgen {
  const pptx = initDeck()
  const p = quote.project
  const branch = p.machina_branch || 'Labs'
  const client = p.code_customer || '[Client]'
  let pageNo = 0
  const pg = () => String(++pageNo).padStart(2, '0')

  const { total_cost, quoted_price, first_assembly_cost, dup_assembly_cost,
          first_assembly_price, dup_assembly_price, margin, part_details, parts, year_prices } = quote
  const firstAssemblyPrice = first_assembly_price ?? first_assembly_cost / (1 - margin)
  const dupAssemblyPrice = dup_assembly_price ?? dup_assembly_cost / (1 - margin)
  const priceFactor = total_cost > 0 ? quoted_price / total_cost : 0
  const pFirst = part_details.reduce((s, d) => s + d.first_assembly, 0)
  const pDup = part_details.reduce((s, d) => s + d.dup_assembly, 0)
  const partFirst = (d: PartCostDetail) => pFirst > 0 ? firstAssemblyPrice * d.first_assembly / pFirst : 0
  const partDup = (d: PartCostDetail) => pDup > 0 ? dupAssemblyPrice * d.dup_assembly / pDup : 0

  // ── Slide 1 — letterhead (quote name + customer) ──
  titleSlide(pptx, { branch, client, serial: p.serial, kindLabel: 'QUOTE', heroMode: 'quote', quoteName: p.name, pageNum: pg() })

  // ── Slide 2 — pricing summary + category breakdown ──
  const s2 = pptx.addSlide(); s2.background = { color: BG }
  pageTitle(s2, `${p.name} — Quote for ${client}`)
  const cardW = (W - MX * 2 - 0.4) / 3
  const figs: [string, string][] = [['TOTAL PRICE', money(quoted_price)], ['FIRST ASSEMBLY PRICE', money(firstAssemblyPrice)], ['DUPLICATE ASSEMBLY PRICE', money(dupAssemblyPrice)]]
  figs.forEach(([label, val], i) => {
    const cx = MX + i * (cardW + 0.2)
    s2.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.3, w: cardW, h: 0.95, fill: { color: CARD }, line: { type: 'none' }, rectRadius: 0.08 })
    s2.addText(label, { x: cx + 0.2, y: 1.42, w: cardW - 0.4, h: 0.3, fontSize: 9, bold: true, color: MUTE, fontFace: 'Arial', isTextBox: true })
    s2.addText(val, { x: cx + 0.2, y: 1.68, w: cardW - 0.4, h: 0.5, fontSize: 22, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
  })
  const details: [string, string][] = [
    ['YEAR', String(p.year_of_execution)], ['ASSEMBLIES', String(p.quantity_of_assemblies)], ['UNIQUE PARTS', String(parts.length)],
    ['BLENDED MARGIN', `${Math.round((quoted_price > 0 ? 1 - total_cost / quoted_price : 0) * 100)}%`],
    ...(p.material_type ? [['MATERIAL', p.material_type] as [string, string]] : []),
  ]
  const dW = (W - MX * 2) / 5
  details.forEach(([l, v], i) => {
    const cx = MX + i * dW
    s2.addText(l, { x: cx, y: 2.55, w: dW - 0.1, h: 0.25, fontSize: 8, bold: true, color: MUTE, fontFace: 'Arial', isTextBox: true })
    s2.addText(v, { x: cx, y: 2.8, w: dW - 0.1, h: 0.35, fontSize: 12, color: 'D2D2D2', fontFace: 'Arial', isTextBox: true })
  })

  s2.addText('Price Breakdown by Category', { x: MX, y: 3.4, w: 8, h: 0.35, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  const cb = quote.project_category_breakdown
  if (cb) {
    const cats = ([['Labor', cb.labor], ['Robot', cb.robot], ['Materials', cb.materials], ['Heat Treat', cb.heat_treat], ['Shipping', cb.shipping], ['Non-Roboformed Parts', cb.non_roboformed]] as [string, number][])
      .map(([n, v]) => [n, v * priceFactor] as [string, number]).filter(([, v]) => v > 0)
    const hopt = { fill: { color: OR }, color: '141414', bold: true, fontSize: 9.5 }
    const head = [
      { text: 'Category', options: hopt },
      { text: 'Total Price', options: { ...hopt, align: 'right' as const } },
      { text: '% of Total', options: { ...hopt, align: 'right' as const } },
    ]
    const body = cats.map(([n, v]) => ([
      { text: n, options: { color: WH, fontSize: 9, valign: 'middle' as const } },
      { text: money(v), options: { color: 'E1E1E1', fontSize: 9, align: 'right' as const } },
      { text: quoted_price > 0 ? ((v / quoted_price) * 100).toFixed(1) + '%' : '—', options: { color: 'E1E1E1', fontSize: 9, align: 'right' as const } },
    ]))
    const foot = [
      { text: 'Total', options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9.5 } },
      { text: money(quoted_price), options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9.5, align: 'right' as const } },
      { text: '100%', options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9.5, align: 'right' as const } },
    ]
    s2.addTable([head, ...body, foot], {
      x: MX, y: 3.75, w: 7.2, colW: [3.6, 1.9, 1.7],
      border: { type: 'solid', color: LINE, pt: 0.5 }, fill: { color: CARD }, fontFace: 'Arial', margin: 5,
    })
  }
  footer(s2, pg())

  // ── Slide 3(+) — per-part breakdown (paginated) ──
  const hopt = { fill: { color: OR }, color: '141414', bold: true, fontSize: 9.5 }
  const pHead = [
    { text: 'Part', options: hopt },
    { text: 'Qty / Assy', options: { ...hopt, align: 'right' as const } },
    { text: 'First Assy Price', options: { ...hopt, align: 'right' as const } },
    { text: 'Dup Assy Price', options: { ...hopt, align: 'right' as const } },
  ]
  const pBody = parts.map((pt, i) => { const d = part_details[i]; return [
    { text: partDisplayName(pt.name, pt.manufacturing_method), options: { color: WH, fontSize: 9, valign: 'middle' as const } },
    { text: String(pt.quantity_per_assembly), options: { color: 'E1E1E1', fontSize: 9, align: 'right' as const } },
    { text: money(d ? partFirst(d) : 0), options: { color: 'E1E1E1', fontSize: 9, align: 'right' as const } },
    { text: money(d ? partDup(d) : 0), options: { color: 'E1E1E1', fontSize: 9, align: 'right' as const } },
  ]})
  const PER = 11
  const chunks: typeof pBody[] = []
  for (let i = 0; i < pBody.length; i += PER) chunks.push(pBody.slice(i, i + PER))
  if (!chunks.length) chunks.push([])
  chunks.forEach((chunk, ci) => {
    const sp = pptx.addSlide(); sp.background = { color: BG }
    pageTitle(sp, ci === 0 ? 'Part Breakdown' : 'Part Breakdown (continued)')
    sp.addTable([pHead, ...chunk], {
      x: MX, y: 1.25, w: W - MX * 2, colW: [6.0, 1.9, 2.1, 2.13],
      border: { type: 'solid', color: LINE, pt: 0.5 }, fill: { color: CARD }, fontFace: 'Arial', margin: 5,
    })
    footer(sp, pg())
  })

  // ── Final slide — charts (native, editable) ──
  const s4 = pptx.addSlide(); s4.background = { color: BG }
  pageTitle(s4, 'Price Projection & Per-Part Breakdown')
  const half = (W - MX * 2 - 0.4) / 2
  const chY = 1.4, chH = 4.6
  s4.addText('Total Price by Year of Execution', { x: MX, y: chY - 0.45, w: half, h: 0.35, fontSize: 11, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  s4.addText('Price per Part — First vs Duplicate Assembly', { x: MX + half + 0.4, y: chY - 0.45, w: half, h: 0.35, fontSize: 11, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  // white chart cards so native charts render cleanly on the dark deck
  s4.addShape(pptx.ShapeType.roundRect, { x: MX, y: chY, w: half, h: chH, fill: { color: 'FFFFFF' }, line: { type: 'none' }, rectRadius: 0.06 })
  s4.addShape(pptx.ShapeType.roundRect, { x: MX + half + 0.4, y: chY, w: half, h: chH, fill: { color: 'FFFFFF' }, line: { type: 'none' }, rectRadius: 0.06 })

  const yearVals = YEARS.map(y => year_prices?.[y]?.quoted_price ?? (y === p.year_of_execution ? quoted_price : 0))
  const axOpt = {
    showValue: true, dataLabelColor: '333333', dataLabelFontSize: 8, dataLabelFontFace: 'Arial', dataLabelFormatCode: '$#,##0',
    catAxisLabelColor: '555555', valAxisLabelColor: '555555', catAxisLabelFontFace: 'Arial', valAxisLabelFontFace: 'Arial',
    catAxisLabelFontSize: 9, valAxisLabelFontSize: 8, valAxisLabelFormatCode: '$#,##0',
    valGridLine: { color: 'E5E5E5', size: 0.5 }, catGridLine: { style: 'none' as const },
  }
  s4.addChart(pptx.ChartType.bar, [{ name: 'Total Price', labels: YEARS.map(String), values: yearVals }], {
    x: MX + 0.15, y: chY + 0.15, w: half - 0.3, h: chH - 0.3, barDir: 'col', chartColors: [OR],
    showLegend: false, showTitle: false, dataLabelPosition: 'outEnd', ...axOpt,
  })
  const partNames = parts.map(pt => partDisplayName(pt.name, pt.manufacturing_method))
  s4.addChart(pptx.ChartType.bar, [
    { name: 'First assembly', labels: partNames, values: part_details.map(d => Math.round(partFirst(d))) },
    { name: 'Duplicate', labels: partNames, values: part_details.map(d => Math.round(partDup(d))) },
  ], {
    x: MX + half + 0.55, y: chY + 0.15, w: half - 0.3, h: chH - 0.3, barDir: 'col', barGrouping: 'clustered',
    chartColors: [OR, DIM], showLegend: true, legendPos: 'b', legendColor: '333333', legendFontFace: 'Arial', legendFontSize: 9,
    showTitle: false, showValue: false, catAxisLabelColor: '555555', valAxisLabelColor: '555555',
    catAxisLabelFontFace: 'Arial', valAxisLabelFontFace: 'Arial', catAxisLabelFontSize: 8, valAxisLabelFontSize: 8,
    valAxisLabelFormatCode: '$#,##0', valGridLine: { color: 'E5E5E5', size: 0.5 }, catGridLine: { style: 'none' },
  })
  s4.addText('Later years reflect faster robot forming and fewer trial iterations needed to qualify a part. Shipping excluded unless itemized.',
    { x: MX, y: chY + chH + 0.15, w: W - MX * 2, h: 0.3, fontSize: 8, italic: true, color: '828282', fontFace: 'Arial', isTextBox: true })
  footer(s4, pg())

  return pptx
}

export function downloadPartsPptx(quote: QuoteResult) {
  const p = quote.project
  const name = `Quote ${p.serial || ''} — ${p.name || 'Machina'}.pptx`.replace(/\s+—/, ' —')
  buildPartsPptx(quote).writeFile({ fileName: name })
}

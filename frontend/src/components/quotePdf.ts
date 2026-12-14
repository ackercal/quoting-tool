import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { QuoteResult, PartCostDetail } from '../types'
import { partDisplayName } from '../utils/manufacturing'
import { ORANGE, WHITE, MUTE, CARD, M, money, fillPage, pageTitle, footer, titlePage, quoteFileName } from './pdfCommon'

// Branded 16:9 parts (assemblies) quote: letterhead (quote name + customer), a pricing page
// (figures, price breakdown by category, per-part breakdown), and a charts page (price by year
// of execution + price per part). Selectable text PDF.
const YEARS = [2026, 2027, 2028]
const niceMax = (v: number) => { if (v <= 0) return 1000; const mag = Math.pow(10, Math.floor(Math.log10(v))); return Math.ceil(v / mag) * mag }
const k = (n: number) => n >= 1000 ? '$' + Math.round(n / 1000) + 'k' : '$' + Math.round(n)
const DIM: [number, number, number] = [196, 126, 40]

function drawYearChart(doc: jsPDF, ox: number, oy: number, w: number, h: number, yp: Record<number, { quoted_price: number }>, currentYear: number) {
  const ml = 46, mt = 16, mb = 26
  const cw = w - ml, ch = h - mt - mb
  const vals = YEARS.map(y => yp[y]?.quoted_price ?? 0)
  const ymax = niceMax(Math.max(...vals, 0))
  const baseY = oy + mt + ch
  doc.setFontSize(7)
  for (let t = 0; t <= 4; t++) {
    const val = ymax * t / 4, yy = baseY - (val / ymax) * ch
    doc.setDrawColor(55, 55, 55); doc.setLineWidth(0.4); doc.line(ox + ml, yy, ox + w, yy)
    doc.setTextColor(140, 140, 140); doc.text(k(val), ox + ml - 4, yy + 3, { align: 'right' })
  }
  const groupW = cw / YEARS.length, barW = Math.min(groupW * 0.42, 54), base = vals[0]
  YEARS.forEach((yr, i) => {
    const cx = ox + ml + (i + 0.5) * groupW, val = vals[i], bh = (val / ymax) * ch
    const sel = yr === currentYear
    doc.setFillColor(...(sel ? ORANGE : DIM)); doc.rect(cx - barW / 2, baseY - bh, barW, bh, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...WHITE); doc.text(k(val), cx, baseY - bh - 5, { align: 'center' })
    if (yr > YEARS[0] && base > 0) { doc.setTextColor(90, 200, 130); doc.setFontSize(7); doc.text(`-${Math.round((1 - val / base) * 100)}%`, cx, baseY - bh - 15, { align: 'center' }) }
    doc.setFont(sel ? 'helvetica' : 'helvetica', sel ? 'bold' : 'normal'); doc.setFontSize(8.5); doc.setTextColor(sel ? 255 : 170, sel ? 153 : 170, sel ? 0 : 170)
    doc.text(String(yr), cx, baseY + 14, { align: 'center' })
  })
  doc.setDrawColor(90, 90, 90); doc.setLineWidth(0.6); doc.line(ox + ml, baseY, ox + w, baseY)
}

function drawPartChart(doc: jsPDF, ox: number, oy: number, w: number, h: number, rows: { name: string; first: number; dup: number }[]) {
  const ml = 46, mt = 22, mb = 34
  const cw = w - ml, ch = h - mt - mb
  const maxv = niceMax(Math.max(...rows.flatMap(r => [r.first, r.dup]), 0))
  const baseY = oy + mt + ch
  doc.setFontSize(7)
  for (let t = 0; t <= 4; t++) {
    const val = maxv * t / 4, yy = baseY - (val / maxv) * ch
    doc.setDrawColor(55, 55, 55); doc.setLineWidth(0.4); doc.line(ox + ml, yy, ox + w, yy)
    doc.setTextColor(140, 140, 140); doc.text(k(val), ox + ml - 4, yy + 3, { align: 'right' })
  }
  // legend
  doc.setFillColor(...ORANGE); doc.rect(ox + ml, oy + 2, 8, 8, 'F')
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(200, 200, 200); doc.text('First assembly', ox + ml + 12, oy + 9)
  doc.setFillColor(...DIM); doc.rect(ox + ml + 86, oy + 2, 8, 8, 'F'); doc.text('Duplicate', ox + ml + 98, oy + 9)
  const groupW = cw / Math.max(rows.length, 1), barW = Math.min(groupW * 0.3, 26)
  rows.forEach((r, i) => {
    const cx = ox + ml + (i + 0.5) * groupW
    const fb = (r.first / maxv) * ch, db = (r.dup / maxv) * ch
    doc.setFillColor(...ORANGE); doc.rect(cx - barW - 2, baseY - fb, barW, fb, 'F')
    doc.setFillColor(...DIM); doc.rect(cx + 2, baseY - db, barW, db, 'F')
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(170, 170, 170)
    doc.text(doc.splitTextToSize(r.name, groupW - 8), cx, baseY + 13, { align: 'center' })
  })
  doc.setDrawColor(90, 90, 90); doc.setLineWidth(0.6); doc.line(ox + ml, baseY, ox + w, baseY)
}

export function buildPartsProposal(quote: QuoteResult): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [960, 540] })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const p = quote.project
  const branch = p.machina_branch || 'Labs'
  const client = p.code_customer || '[Client]'
  const { total_cost, quoted_price, first_assembly_cost, dup_assembly_cost,
          first_assembly_price, dup_assembly_price, margin, part_details, parts, year_prices } = quote
  const firstAssemblyPrice = first_assembly_price ?? first_assembly_cost / (1 - margin)
  const dupAssemblyPrice = dup_assembly_price ?? dup_assembly_cost / (1 - margin)
  const priceFactor = total_cost > 0 ? quoted_price / total_cost : 0
  const pFirst = part_details.reduce((s, d) => s + d.first_assembly, 0)
  const pDup = part_details.reduce((s, d) => s + d.dup_assembly, 0)
  const partFirst = (d: PartCostDetail) => pFirst > 0 ? firstAssemblyPrice * d.first_assembly / pFirst : 0
  const partDup = (d: PartCostDetail) => pDup > 0 ? dupAssemblyPrice * d.dup_assembly / pDup : 0

  // ── Page 1 — letterhead (quote name + customer) ──
  titlePage(doc, W, H, { branch, client, serial: p.serial, kindLabel: 'QUOTE', heroMode: 'quote', quoteName: p.name })

  // ── Page 2 — pricing ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, `${p.name} — Quote for ${client}`)

  const cardW = (W - M * 2 - 24) / 3
  const sumY = 80
  const figs: [string, string][] = [['TOTAL PRICE', money(quoted_price)], ['FIRST ASSEMBLY PRICE', money(firstAssemblyPrice)], ['DUPLICATE ASSEMBLY PRICE', money(dupAssemblyPrice)]]
  figs.forEach(([label, val], i) => {
    const cx = M + i * (cardW + 12)
    doc.setFillColor(...CARD); doc.roundedRect(cx, sumY, cardW, 52, 8, 8, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...MUTE); doc.text(label, cx + 14, sumY + 20)
    doc.setFontSize(17); doc.setTextColor(...ORANGE); doc.text(val, cx + 14, sumY + 42)
  })

  const dy = sumY + 74
  const details: [string, string][] = [
    ['YEAR', String(p.year_of_execution)], ['ASSEMBLIES', String(p.quantity_of_assemblies)], ['UNIQUE PARTS', String(parts.length)],
    ['BLENDED MARGIN', `${Math.round((quoted_price > 0 ? 1 - total_cost / quoted_price : 0) * 100)}%`],
    ...(p.material_type ? [['MATERIAL', p.material_type] as [string, string]] : []),
  ]
  let dx = M
  for (const [l, v] of details) {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...MUTE); doc.text(l, dx, dy)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(210, 210, 210); doc.text(doc.splitTextToSize(v, 150), dx, dy + 13)
    dx += 165
  }

  const half = (W - M * 2 - 24) / 2
  const labelY = dy + 34, tableY = labelY + 8
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...WHITE)
  doc.text('Price Breakdown by Category', M, labelY)
  doc.text('Part Breakdown', M + half + 24, labelY)

  const cb = quote.project_category_breakdown
  if (cb) {
    const cats = ([['Labor', cb.labor], ['Robot', cb.robot], ['Materials', cb.materials], ['Heat Treat', cb.heat_treat], ['Shipping', cb.shipping], ['Non-Roboformed Parts', cb.non_roboformed]] as [string, number][])
      .map(([n, v]) => [n, v * priceFactor] as [string, number]).filter(([, v]) => v > 0)
    autoTable(doc, {
      startY: tableY, head: [['Category', 'Total Price', '% of Total']],
      body: cats.map(([n, v]) => [n, money(v), quoted_price > 0 ? ((v / quoted_price) * 100).toFixed(1) + '%' : '—']),
      foot: [['Total', money(quoted_price), '100%']], theme: 'plain',
      styles: { fontSize: 8.5, cellPadding: 5, textColor: [225, 225, 225], lineColor: [45, 45, 45], lineWidth: 0.5, fillColor: [22, 22, 22] },
      headStyles: { fillColor: ORANGE, textColor: [20, 20, 20], fontStyle: 'bold' },
      footStyles: { fillColor: [38, 38, 38], textColor: ORANGE, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [28, 28, 28] },
      columnStyles: { 0: { textColor: WHITE }, 1: { halign: 'right' }, 2: { halign: 'right' } },
      margin: { left: M, right: W - (M + half) },
    })
  }
  autoTable(doc, {
    startY: tableY, head: [['Part', 'Qty / Assy', 'First Assy Price', 'Dup Assy Price']],
    body: parts.map((pt, i) => { const d = part_details[i]; return [partDisplayName(pt.name, pt.manufacturing_method), String(pt.quantity_per_assembly), money(d ? partFirst(d) : 0), money(d ? partDup(d) : 0)] }),
    theme: 'plain',
    styles: { fontSize: 8.5, cellPadding: 5, textColor: [225, 225, 225], lineColor: [45, 45, 45], lineWidth: 0.5, fillColor: [22, 22, 22] },
    headStyles: { fillColor: ORANGE, textColor: [20, 20, 20], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [28, 28, 28] },
    columnStyles: { 0: { textColor: WHITE }, 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    margin: { left: M + half + 24, right: M, top: 76, bottom: 44 },
    willDrawPage: (data) => {
      if (data.pageNumber > 1) { fillPage(doc, W, H); pageTitle(doc, W, 'Part breakdown (continued)'); footer(doc, W, H, String(data.pageNumber + 1).padStart(2, '0')) }
    },
  })
  footer(doc, W, H, '02')

  // ── Page 3 — charts ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, 'Price Projection & Per-Part Breakdown')
  const chartY = 96, chartH = H - chartY - 70
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...WHITE)
  doc.text('Total Price by Year of Execution', M, chartY - 10)
  doc.text('Price per Part — First vs Duplicate Assembly', M + half + 24, chartY - 10)
  doc.setFillColor(22, 22, 22); doc.roundedRect(M, chartY, half, chartH, 8, 8, 'F')
  doc.setFillColor(22, 22, 22); doc.roundedRect(M + half + 24, chartY, half, chartH, 8, 8, 'F')
  drawYearChart(doc, M + 8, chartY + 8, half - 16, chartH - 16, (year_prices ?? {}) as Record<number, { quoted_price: number }>, p.year_of_execution)
  drawPartChart(doc, M + half + 32, chartY + 8, half - 16, chartH - 16,
    parts.map((pt, i) => ({ name: partDisplayName(pt.name, pt.manufacturing_method), first: part_details[i] ? partFirst(part_details[i]) : 0, dup: part_details[i] ? partDup(part_details[i]) : 0 })))
  doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(130, 130, 130)
  doc.text('Later years reflect faster robot forming and fewer trial iterations needed to qualify a part. Shipping excluded unless itemized.', M, H - 44)
  footer(doc, W, H, '03')
  return doc
}

export function downloadPartsPdf(quote: QuoteResult) {
  const p = quote.project
  buildPartsProposal(quote).save(quoteFileName(p.serial, p.name))
}

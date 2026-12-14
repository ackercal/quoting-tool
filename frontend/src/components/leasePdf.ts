import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { QuoteResult } from '../types'
import { leaseLineRows } from './leaseRows'
import {
  ORANGE, WHITE, MUTE, CARD, M, money,
  fillPage, pageTitle, footer, titlePage, quoteFileName,
} from './pdfCommon'

// Full landscape Edge Factory quote (deck format): letterhead, pricing table, detailed scope
// per SKU, dedicated engineering support, and key terms & conditions. Selectable text PDF.
export function buildLeaseProposal(quote: QuoteResult): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: [960, 540] })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const p = quote.project
  const branch = p.machina_branch || 'Labs'
  const client = p.code_customer || '[Client]'
  const purchase = quote.lease_mode === 'purchase'
  const years = quote.lease_years ?? 0

  const bullets = (items: string[], x: number, y: number, w: number, size = 8.5, lh = 11) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size)
    for (const it of items) {
      const sub = it.startsWith('– ')
      const bx = sub ? x + 12 : x
      const lines = doc.splitTextToSize(sub ? it.slice(2) : it, w - (sub ? 24 : 12))
      doc.setTextColor(...ORANGE); doc.text(sub ? '–' : '•', bx, y)
      doc.setTextColor(210, 210, 210); doc.text(lines, bx + 10, y)
      y += lines.length * lh + 4
    }
    return y
  }
  const paras = (text: string, x: number, y: number, w: number, size = 8.5, lh = 11, color = MUTE) => {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(size); doc.setTextColor(...color)
    const lines = doc.splitTextToSize(text, w)
    doc.text(lines, x, y)
    return y + lines.length * lh
  }

  // ── Page 1 — letterhead ──
  titlePage(doc, W, H, { branch, client, serial: p.serial, kindLabel: 'EDGE FACTORY QUOTE' })

  // ── Page 2 — the quote ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, `Machina Edge Factory Quote for ${client}`)
  const rows = leaseLineRows(quote)
  autoTable(doc, {
    startY: 88,
    head: [['Item', 'Description', 'Unit Price', 'Qty', 'Term', 'Year 1', `${years}-Year Total`]],
    body: rows.map(r => [r.item, r.description, money(r.unitPrice), String(r.quantity), r.term, money(r.year1), money(r.total)]),
    foot: [['Total', '', '', '', '', money(quote.year1_total ?? 0), money(quote.total_contract ?? 0)]],
    // One continued table: show the Total once, on the final page only (not repeated per page).
    showFoot: 'lastPage',
    theme: 'plain',
    styles: { fontSize: 8, cellPadding: 5, valign: 'top', textColor: [225, 225, 225], lineColor: [45, 45, 45], lineWidth: 0.5, fillColor: [22, 22, 22] },
    headStyles: { fillColor: ORANGE, textColor: [20, 20, 20], fontStyle: 'bold', fontSize: 8 },
    footStyles: { fillColor: [38, 38, 38], textColor: ORANGE, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [28, 28, 28] },
    columnStyles: {
      0: { cellWidth: 110, fontStyle: 'bold', textColor: WHITE },
      1: { cellWidth: 200, textColor: [170, 170, 170], fontSize: 7 },
      2: { halign: 'right' }, 3: { halign: 'right', cellWidth: 28 },
      4: { halign: 'center', cellWidth: 56 }, 5: { halign: 'right' }, 6: { halign: 'right' },
    },
    margin: { left: M, right: M, top: 76, bottom: 44 },
    // If the table spills onto extra pages, paint them dark (autotable adds blank/white
    // pages by default) and keep the mark + footer on every page.
    willDrawPage: (data) => {
      if (data.pageNumber > 1) { fillPage(doc, W, H); pageTitle(doc, W, 'Pricing (continued)') }
      footer(doc, W, H, String(data.pageNumber + 1).padStart(2, '0'))
    },
  })
  const endY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 300
  if (endY + 24 <= H - 38) {   // only when the table leaves room above the footer
    doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(130, 130, 130)
    doc.text(doc.splitTextToSize(
      `${quote.total_cells ?? 0} RoboCraftsman cell(s) ${purchase ? 'purchased' : 'subscribed'}, ${years}-year commitment${purchase ? '; Cell Maintenance mandatory for the maintenance term (3-year minimum)' : ''}. Engineering support priced per unit per year. Excludes shipping.`,
      W - M * 2), M, endY + 16)
  }

  // ── Page 3 — detailed scope per SKU ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, 'Machina Edge Factory — Detailed Scope per SKU')
  const colW = (W - M * 2 - 24) / 3
  const cardY = 76, cardH = 296
  const cards: { num: string; title: string; tag?: string; items: string[] }[] = [
    { num: '1', title: 'Cell Subscription', items: [
      'Cell model recommended based on target applications served.',
      'Fee includes the cell, calibrations, repairs and supply of spare parts for maintenance as needed.',
      'Fee includes SW for tool path generation, cell operation and analysis, including future SW updates/upgrades:',
      '– (1) Machina Roboform — cell operations, build file and monitoring',
      '– (2) Machina Architect — tool path planning and analysis',
      'Fee excludes customer-specific shipping costs and does not include dedicated forward-deployed engineer(s) (see dedicated engineering support packages).',
    ] },
    { num: '2', title: 'Cell Installation & Training', tag: 'REQUIRED PER SITE', items: [
      'Two domains:',
      '– (i) Manufacturing Engineering — cell installation procedures and overall factory process flow, including setting work instructions, monitoring cell health, and ongoing maintenance.',
      '– (ii) Robotic Process Engineering — creation of path plans from CAD files to produce formed parts to specification, including iteration, analysis, and optimization.',
      'Cell Training and Installation is required for each Customer Site operating Machina leased equipment.',
    ] },
    { num: '3', title: 'Manufacturing Installation & Training', tag: 'OPTIONAL', items: [
      'Processes and methods to build full assemblies, including:',
      '– Laser and TIG welding',
      '– Fabrication (grind and polish)',
      '– Fit-up',
    ] },
  ]
  cards.forEach((c, i) => {
    const cx = M + i * (colW + 12)
    doc.setFillColor(...CARD); doc.roundedRect(cx, cardY, colW, cardH, 8, 8, 'F')
    doc.setFillColor(...ORANGE); doc.circle(cx + 20, cardY + 24, 9, 'F')
    doc.setTextColor(20, 20, 20); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(c.num, cx + 20, cardY + 27.5, { align: 'center' })
    doc.setTextColor(...WHITE); doc.setFontSize(11); doc.text(doc.splitTextToSize(c.title, colW - 46), cx + 36, cardY + 22)
    let yy = cardY + 56
    if (c.tag) {
      doc.setDrawColor(...ORANGE); doc.setLineWidth(0.8); doc.roundedRect(cx + 14, yy - 11, doc.getTextWidth(c.tag) + 14, 15, 7, 7, 'S')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.setTextColor(...ORANGE); doc.text(c.tag, cx + 21, yy - 1)
      yy += 16
    }
    bullets(c.items, cx + 14, yy, colW - 20, 7.8, 9.5)
  })
  const bandY = cardY + cardH + 16
  doc.setFillColor(22, 22, 22); doc.roundedRect(M, bandY, W - M * 2, 92, 8, 8, 'F')
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...ORANGE)
  doc.text(['Onboarding &', 'Refresher Training'], M + 16, bandY + 30)
  paras('Initial training in each ordered domain is conducted at Machina’s U.S. facility over an estimated period of several weeks, alongside the Machina engineers designated to support the Customer Site ("Onboarding Training"). Following installation, Machina conducts shorter refresher training at the Customer Site, and annual refresher training thereafter for so long as Machina equipment remains deployed. Customer will make available at least one representative for each ordered domain.',
    M + 170, bandY + 20, W - M * 2 - 186, 8.5, 11, [205, 205, 205])
  footer(doc, W, H, '03')

  // ── Page 4 — dedicated engineering support ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, 'Dedicated Engineering Support')
  paras('Machina offers Dedicated Engineering Support in three domains:', M, 96, W - M * 2, 10, 12, WHITE)
  const domains = ['Manufacturing Engineering', 'Robotic Process Engineering', 'Manufacturing (Welding, Fabrication & Fit-up)']
  domains.forEach((d, i) => {
    const cx = M + i * (colW + 12)
    doc.setFillColor(...CARD); doc.roundedRect(cx, 112, colW, 54, 8, 8, 'F')
    doc.setFillColor(...ORANGE); doc.circle(cx + 20, 134, 9, 'F')
    doc.setTextColor(20, 20, 20); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(String(i + 1), cx + 20, 137.5, { align: 'center' })
    doc.setTextColor(...WHITE); doc.setFontSize(10.5); doc.text(doc.splitTextToSize(d, colW - 46), cx + 36, 130)
  })
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...WHITE); doc.text('Each support unit ordered includes:', M, 210)
  const includes: [string, string, string][] = [
    ['(i)', 'Dedicated engineer', 'One dedicated Machina engineer, located at the Customer Site or Machina’s facility as defined by the parties.'],
    ['(ii)', 'Machina know-how', 'Access to Machina’s internal engineering teams, reference projects, and playbooks in the applicable domain.'],
    ['(iii)', 'Hiring support', 'Support Customer in hiring personnel to run its manufacturing operations (advise on job descriptions, interview process, etc.).'],
  ]
  includes.forEach((inc, i) => {
    const cx = M + i * (colW + 12)
    doc.setFillColor(...CARD); doc.roundedRect(cx, 226, colW, 160, 8, 8, 'F')
    doc.setFont('helvetica', 'bold'); doc.setFontSize(24); doc.setTextColor(...ORANGE); doc.text(inc[0], cx + 16, 264)
    doc.setFontSize(11); doc.setTextColor(...WHITE); doc.text(inc[1], cx + 16, 288)
    paras(inc[2], cx + 16, 306, colW - 30, 8.5, 11, [200, 200, 200])
  })
  footer(doc, W, H, '04')

  // ── Page 5 — key terms & conditions ──
  doc.addPage(); fillPage(doc, W, H)
  pageTitle(doc, W, 'Key Terms & Conditions')
  const tc: [string, string][] = purchase ? [
    ['Commitment Period', 'Cell Purchase — N/A.\nCell Maintenance — mandatory for the maintenance term (3-year minimum).\nTraining & Installation — N/A, one time only.\nDedicated Engineering Support — 1-year minimum commitment for one cell-related service (RPE or ME); manufacturing services optional.'],
    ['Customer Termination Rights', 'Customer may terminate at any time by paying the remaining amounts due for the commitment period.'],
    ['Payment Terms (Net 30)', 'Cell Purchase — 50% upon execution of the Order Form; 40% upon completion of Factory Acceptance Testing (FAT) and notice of readiness to ship; 10% upon the earlier of (i) completion of Site Acceptance Testing (SAT) or (ii) 30 days after delivery.\nTraining & Installation — upon completion of Onboarding Training and SAT at customer site.\nDedicated Engineering Support — fees for each subsequent Service Year are payable in advance at the start of that Service Year.'],
  ] : [
    ['Commitment Period', 'Cell Subscription — 3-year minimum commitment.\nTraining & Installation — N/A, one time only.\nDedicated Engineering Support — 1-year minimum commitment for one cell-related support service (RPE or ME); manufacturing support optional.'],
    ['Customer Termination Rights', 'Customer may terminate at any time by paying the remaining amounts due for the commitment period, plus any costs associated with the return of the cell(s).'],
    ['Payment Terms (Net 30)', 'Cell Subscription — 20% upon execution of the Order Form; remaining fees for each subsequent Subscription Year are payable in advance at the start of that Subscription Year.\nTraining & Installation — upon completion of Onboarding Training and SAT at customer site.\nDedicated Engineering Support — fees for each subsequent Service Year are payable in advance at the start of that Service Year.'],
  ]
  autoTable(doc, {
    startY: 88,
    head: [['Item', 'Description']],
    body: tc,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 9, valign: 'top', textColor: [215, 215, 215], lineColor: [45, 45, 45], lineWidth: 0.5, fillColor: [22, 22, 22] },
    headStyles: { fillColor: ORANGE, textColor: [20, 20, 20], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 180, fontStyle: 'bold', textColor: WHITE }, 1: { textColor: [205, 205, 205] } },
    margin: { left: M, right: M },
  })
  footer(doc, W, H, '05')

  return doc
}

export function downloadLeasePdf(quote: QuoteResult) {
  const p = quote.project
  buildLeaseProposal(quote).save(quoteFileName(p.serial, p.name))
}

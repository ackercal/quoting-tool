import pptxgen from 'pptxgenjs'
import type { QuoteResult } from '../types'
import { leaseLineRows } from './leaseRows'
import { money } from './pdfCommon'
import { FACTORY_PHOTO, MACHINA_HORIZ_WHITE, MACHINA_MARK_WHITE, REBELLIS_WHITE, LOGO_AR } from './pdfAssets'

// Editable PowerPoint (.pptx) version of the Edge Factory quote. Mirrors the branded PDF
// deck (letterhead, pricing table, scope per SKU, engineering support, terms) but every
// text box and table cell is natively editable in PowerPoint.

// Colors (pptxgenjs wants hex WITHOUT '#').
const BG = '0A0A0A', CARD = '161616', OR = 'FF9900', WH = 'F5F5F5', MUTE = 'A5A5A5', LINE = '2D2D2D'
const W = 13.33, H = 7.5, MX = 0.6

type Slide = ReturnType<pptxgen['addSlide']>

function footer(slide: Slide, n: string) {
  slide.addText('MACHINA LABS, INC. PROPRIETARY', { x: MX, y: H - 0.42, w: 6, h: 0.3, fontSize: 7.5, color: '6E6E6E', fontFace: 'Arial', isTextBox: true })
  slide.addText(n, { x: W - MX - 1, y: H - 0.42, w: 1, h: 0.3, fontSize: 7.5, color: '6E6E6E', align: 'right', fontFace: 'Arial', isTextBox: true })
}

function markCorner(slide: Slide) {
  const h = 0.28, w = h * LOGO_AR.machinaMark
  slide.addImage({ data: MACHINA_MARK_WHITE, x: W - MX - w, y: 0.42, w, h })
}

function brandLogo(slide: Slide, branch: string) {
  if (branch === 'Rebellis') {
    const h = 0.36; slide.addImage({ data: REBELLIS_WHITE, x: MX, y: 0.5, w: h * LOGO_AR.rebellis, h })
  } else if (branch === 'Bellator') {
    slide.addText('BELLATOR', { x: MX, y: 0.44, w: 4, h: 0.4, fontSize: 24, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
    slide.addText('BY MACHINA', { x: MX + 0.02, y: 0.86, w: 3, h: 0.2, fontSize: 8, color: MUTE, fontFace: 'Arial', isTextBox: true })
  } else {
    const h = 0.30; slide.addImage({ data: MACHINA_HORIZ_WHITE, x: MX, y: 0.5, w: h * LOGO_AR.machinaHoriz, h })
  }
}

function pageTitle(slide: Slide, t: string) {
  markCorner(slide)
  slide.addText(t, { x: MX, y: 0.55, w: W - MX * 2 - 0.8, h: 0.6, fontSize: 22, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
}

export function buildLeasePptx(quote: QuoteResult): pptxgen {
  const pptx = new pptxgen()
  pptx.defineLayout({ name: 'EF', width: W, height: H })
  pptx.layout = 'EF'
  const p = quote.project
  const branch = p.machina_branch || 'Labs'
  const client = p.code_customer || '[Client]'
  const purchase = quote.lease_mode === 'purchase'
  const years = quote.lease_years ?? 0
  let pageNo = 0
  const pg = () => String(++pageNo).padStart(2, '0')

  // ── Slide 1 — letterhead ──
  const s1 = pptx.addSlide(); s1.background = { color: BG }
  s1.addImage({ data: FACTORY_PHOTO, x: 7.3, y: 0, w: 6.03, h: H, sizing: { type: 'cover', w: 6.03, h: H } })
  s1.addShape(pptx.ShapeType.rect, { x: 6.6, y: 0, w: 1.4, h: H, fill: { color: BG, transparency: 35 } })
  s1.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 6.7, h: H, fill: { color: BG } })
  brandLogo(s1, branch)
  s1.addText('ADVANCED\nSTRUCTURES\nMANUFACTURING', { x: MX, y: 2.2, w: 6.1, h: 2.2, fontSize: 34, bold: true, color: WH, fontFace: 'Arial', lineSpacingMultiple: 0.95, isTextBox: true })
  s1.addText('Agile. Networked. Distributed.', { x: MX, y: 4.35, w: 6, h: 0.4, fontSize: 14, color: 'D2D2D2', fontFace: 'Arial', isTextBox: true })
  s1.addText(`EDGE FACTORY QUOTE TO ${client.toUpperCase()}`, { x: MX, y: 5.95, w: 6.2, h: 0.3, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  if (p.serial) s1.addText(`QUOTE ${p.serial}`, { x: MX, y: 6.3, w: 5, h: 0.3, fontSize: 12, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
  s1.addText(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), { x: MX, y: 6.62, w: 5, h: 0.3, fontSize: 10, color: MUTE, fontFace: 'Arial', isTextBox: true })
  footer(s1, pg())

  // ── Slide 2(+) — pricing table (paginated across slides for long quotes) ──
  const rows = leaseLineRows(quote)
  const headOpt = { fill: { color: OR }, color: '141414', bold: true, fontSize: 9, align: 'left' as const, valign: 'middle' as const }
  const tblHead = ['Item', 'Description', 'Unit Price', 'Qty', 'Term', 'Year 1', `${years}-Year Total`]
    .map((t, i) => ({ text: t, options: { ...headOpt, align: (i >= 2 ? (i === 3 || i === 4 ? 'center' : 'right') : 'left') as 'left' | 'right' | 'center' } }))
  const body = rows.map(r => ([
    { text: r.item, options: { color: WH, bold: true, fontSize: 8.5, valign: 'top' as const } },
    { text: r.description, options: { color: 'AAAAAA', fontSize: 7.5, valign: 'top' as const } },
    { text: money(r.unitPrice), options: { color: 'E1E1E1', fontSize: 8.5, align: 'right' as const, valign: 'top' as const } },
    { text: String(r.quantity), options: { color: 'E1E1E1', fontSize: 8.5, align: 'center' as const, valign: 'top' as const } },
    { text: r.term, options: { color: 'E1E1E1', fontSize: 8.5, align: 'center' as const, valign: 'top' as const } },
    { text: money(r.year1), options: { color: 'E1E1E1', fontSize: 8.5, align: 'right' as const, valign: 'top' as const } },
    { text: money(r.total), options: { color: 'E1E1E1', fontSize: 8.5, align: 'right' as const, valign: 'top' as const } },
  ]))
  const footRow = [
    { text: 'Total', options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9 } },
    { text: '', options: { fill: { color: '262626' } } }, { text: '', options: { fill: { color: '262626' } } },
    { text: '', options: { fill: { color: '262626' } } }, { text: '', options: { fill: { color: '262626' } } },
    { text: money(quote.year1_total ?? 0), options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9, align: 'right' as const } },
    { text: money(quote.total_contract ?? 0), options: { fill: { color: '262626' }, color: OR, bold: true, fontSize: 9, align: 'right' as const } },
  ]
  const PER = 10
  const chunks: typeof body[] = []
  for (let i = 0; i < body.length; i += PER) chunks.push(body.slice(i, i + PER))
  if (!chunks.length) chunks.push([])
  chunks.forEach((chunk, ci) => {
    const sp = pptx.addSlide(); sp.background = { color: BG }
    pageTitle(sp, ci === 0 ? `Machina Edge Factory Quote for ${client}` : 'Pricing (continued)')
    const last = ci === chunks.length - 1
    sp.addTable([tblHead, ...chunk, ...(last ? [footRow] : [])], {
      x: MX, y: 1.25, w: W - MX * 2,
      colW: [2.35, 3.15, 1.45, 0.6, 1.1, 1.55, 1.72],
      border: { type: 'solid', color: LINE, pt: 0.5 },
      fill: { color: CARD }, fontFace: 'Arial', margin: 4,
    })
    footer(sp, pg())
  })

  // ── Slide 3 — scope per SKU ──
  const s3 = pptx.addSlide(); s3.background = { color: BG }
  pageTitle(s3, 'Machina Edge Factory — Detailed Scope per SKU')
  const colW = (W - MX * 2 - 0.4) / 3
  const scope: { num: string; title: string; tag?: string; body: string }[] = [
    { num: '1', title: purchase ? 'Cell Purchase' : 'Cell Subscription', body:
      (purchase
        ? 'Cell and the Machina software to operate it. Fee excludes customer-specific shipping. '
        : 'Cell model recommended based on target applications. Fee includes the cell, calibrations, repairs and spare parts for maintenance as needed. ') +
      'Includes software for tool path generation, cell operation and analysis, with future updates: (1) Machina Roboform — cell operations and monitoring; (2) Machina Architect — tool path planning and analysis. Excludes dedicated engineering support (priced separately).' },
    { num: '2', title: 'Cell Installation & Training', tag: 'REQUIRED PER SITE', body:
      'Two domains: (i) Manufacturing Engineering — cell installation and overall factory process flow, work instructions, cell health monitoring and ongoing maintenance; (ii) Robotic Process Engineering — path plans from CAD to formed parts to spec, including iteration, analysis and optimization. Required for each customer site operating Machina equipment.' },
    { num: '3', title: 'Manufacturing Installation & Training', tag: 'OPTIONAL', body:
      'Processes and methods to build full assemblies: laser and TIG welding; fabrication (grind and polish); fit-up.' },
  ]
  scope.forEach((c, i) => {
    const cx = MX + i * (colW + 0.2)
    s3.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.25, w: colW, h: 4.0, fill: { color: CARD }, line: { type: 'none' }, rectRadius: 0.08 })
    s3.addShape(pptx.ShapeType.ellipse, { x: cx + 0.18, y: 1.45, w: 0.3, h: 0.3, fill: { color: OR }, line: { type: 'none' } })
    s3.addText(c.num, { x: cx + 0.18, y: 1.45, w: 0.3, h: 0.3, fontSize: 12, bold: true, color: '141414', align: 'center', valign: 'middle', fontFace: 'Arial', isTextBox: true })
    s3.addText(c.title, { x: cx + 0.58, y: 1.42, w: colW - 0.7, h: 0.5, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
    let ty = 2.1
    if (c.tag) { s3.addText(c.tag, { x: cx + 0.2, y: ty, w: colW - 0.4, h: 0.25, fontSize: 8, bold: true, color: OR, fontFace: 'Arial', isTextBox: true }); ty += 0.32 }
    s3.addText(c.body, { x: cx + 0.2, y: ty, w: colW - 0.4, h: 4.0 - (ty - 1.25) - 0.2, fontSize: 9, color: 'D2D2D2', fontFace: 'Arial', lineSpacingMultiple: 1.05, valign: 'top', isTextBox: true })
  })
  s3.addShape(pptx.ShapeType.roundRect, { x: MX, y: 5.45, w: W - MX * 2, h: 1.25, fill: { color: '161616' }, line: { type: 'none' }, rectRadius: 0.08 })
  s3.addText('Onboarding &\nRefresher Training', { x: MX + 0.22, y: 5.6, w: 2.3, h: 1, fontSize: 12, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
  s3.addText('Initial training in each ordered domain is conducted at Machina’s U.S. facility over an estimated period of several weeks, alongside the Machina engineers designated to support the customer site ("Onboarding Training"). Following installation, Machina conducts shorter refresher training at the customer site, and annual refresher training thereafter for as long as Machina equipment remains deployed. Customer will make available at least one representative for each ordered domain.',
    { x: MX + 2.6, y: 5.55, w: W - MX * 2 - 2.8, h: 1.05, fontSize: 9, color: 'CDCDCD', fontFace: 'Arial', lineSpacingMultiple: 1.05, valign: 'top', isTextBox: true })
  footer(s3, pg())

  // ── Slide 4 — dedicated engineering support ──
  const s4 = pptx.addSlide(); s4.background = { color: BG }
  pageTitle(s4, 'Dedicated Engineering Support')
  s4.addText('Machina offers Dedicated Engineering Support in three domains:', { x: MX, y: 1.3, w: W - MX * 2, h: 0.4, fontSize: 12, color: WH, fontFace: 'Arial', isTextBox: true })
  const domains = ['Manufacturing Engineering', 'Robotic Process Engineering', 'Manufacturing (welding, fabrication & fit-up)']
  domains.forEach((d, i) => {
    const cx = MX + i * (colW + 0.2)
    s4.addShape(pptx.ShapeType.roundRect, { x: cx, y: 1.8, w: colW, h: 0.8, fill: { color: CARD }, line: { type: 'none' }, rectRadius: 0.08 })
    s4.addShape(pptx.ShapeType.ellipse, { x: cx + 0.18, y: 2.05, w: 0.3, h: 0.3, fill: { color: OR }, line: { type: 'none' } })
    s4.addText(String(i + 1), { x: cx + 0.18, y: 2.05, w: 0.3, h: 0.3, fontSize: 12, bold: true, color: '141414', align: 'center', valign: 'middle', fontFace: 'Arial', isTextBox: true })
    s4.addText(d, { x: cx + 0.58, y: 1.95, w: colW - 0.7, h: 0.5, fontSize: 11, bold: true, color: WH, fontFace: 'Arial', valign: 'middle', isTextBox: true })
  })
  s4.addText('Each support unit ordered includes:', { x: MX, y: 3.0, w: 6, h: 0.4, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  const inc: [string, string, string][] = [
    ['(i)', 'Dedicated engineer', 'One dedicated Machina engineer, located at the customer site or Machina’s facility as defined by the parties.'],
    ['(ii)', 'Machina know-how', 'Access to Machina’s internal engineering teams, reference projects and playbooks in the applicable domain.'],
    ['(iii)', 'Hiring support', 'Support the customer in hiring personnel to run its manufacturing operations (job descriptions, interview process, etc.).'],
  ]
  inc.forEach((c, i) => {
    const cx = MX + i * (colW + 0.2)
    s4.addShape(pptx.ShapeType.roundRect, { x: cx, y: 3.5, w: colW, h: 2.6, fill: { color: CARD }, line: { type: 'none' }, rectRadius: 0.08 })
    s4.addText(c[0], { x: cx + 0.22, y: 3.7, w: colW - 0.4, h: 0.6, fontSize: 24, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
    s4.addText(c[1], { x: cx + 0.22, y: 4.35, w: colW - 0.4, h: 0.4, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
    s4.addText(c[2], { x: cx + 0.22, y: 4.8, w: colW - 0.44, h: 1.2, fontSize: 9, color: 'C8C8C8', fontFace: 'Arial', lineSpacingMultiple: 1.05, valign: 'top', isTextBox: true })
  })
  footer(s4, pg())

  // ── Slide 5 — key terms ──
  const s5 = pptx.addSlide(); s5.background = { color: BG }
  pageTitle(s5, 'Key Terms & Conditions')
  const terms: [string, string][] = purchase ? [
    ['Commitment Period', 'Cell Purchase — N/A.  Cell Maintenance — mandatory for 3 years.  Training & Installation — N/A, one time only.  Dedicated Engineering Support — 1-year minimum commitment for one cell-related service (RPE or ME); manufacturing services optional.'],
    ['Customer Termination Rights', 'Customer may terminate at any time by paying the remaining amounts due for the commitment period.'],
    ['Payment Terms (NET+30)', 'Cell Purchase — 50% upon execution of the Order Form; 40% upon completion of Factory Acceptance Testing (FAT) and notice of readiness to ship; 10% upon the earlier of (i) completion of Site Acceptance Testing (SAT) or (ii) 30 days after delivery.  Training & Installation — upon completion of Onboarding Training and SAT.  Dedicated Engineering Support — each subsequent Service Year payable in advance at the start of that year.'],
  ] : [
    ['Commitment Period', 'Cell Subscription — 3-year minimum commitment.  Training & Installation — N/A, one time only.  Dedicated Engineering Support — 1-year minimum commitment for one cell-related support service (RPE or ME); manufacturing support optional.'],
    ['Customer Termination Rights', 'Customer may terminate at any time by paying the remaining amounts due for the commitment period, plus any costs associated with the return of the cell(s).'],
    ['Payment Terms (NET+30)', 'Cell Subscription — 20% upon execution of the Order Form; remaining fees for each subsequent Subscription Year payable in advance at the start of that year.  Training & Installation — upon completion of Onboarding Training and SAT.  Dedicated Engineering Support — each subsequent Service Year payable in advance at the start of that year.'],
  ]
  const tHead = ['Item', 'Description'].map(t => ({ text: t, options: { fill: { color: OR }, color: '141414', bold: true, fontSize: 10 } }))
  const tBody = terms.map(([a, b]) => ([
    { text: a, options: { color: WH, bold: true, fontSize: 9.5, valign: 'top' as const } },
    { text: b, options: { color: 'CDCDCD', fontSize: 9.5, valign: 'top' as const } },
  ]))
  s5.addTable([tHead, ...tBody], {
    x: MX, y: 1.25, w: W - MX * 2, colW: [2.6, W - MX * 2 - 2.6],
    border: { type: 'solid', color: LINE, pt: 0.5 }, fill: { color: CARD }, fontFace: 'Arial', margin: 7,
  })
  footer(s5, pg())

  return pptx
}

export function downloadLeasePptx(quote: QuoteResult) {
  const p = quote.project
  const name = `Quote ${p.serial || ''} — ${p.name || 'Machina'}.pptx`.replace(/\s+—/, ' —')
  buildLeasePptx(quote).writeFile({ fileName: name })
}

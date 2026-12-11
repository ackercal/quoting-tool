import { jsPDF } from 'jspdf'
import { FACTORY_PHOTO, MACHINA_HORIZ_WHITE, REBELLIS_WHITE, MACHINA_MARK_WHITE, LOGO_AR } from './pdfAssets'

// Shared Machina letterhead / branding for the landscape quote PDFs (Edge Factory + parts).
export const ORANGE: [number, number, number] = [255, 153, 0]
export const WHITE: [number, number, number] = [245, 245, 245]
export const MUTE: [number, number, number] = [165, 165, 165]
export const BG: [number, number, number] = [10, 10, 10]
export const CARD: [number, number, number] = [26, 26, 26]
export const M = 44

type GStateCtor = { GState: new (x: { opacity: number }) => unknown }

export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US')
export const fillPage = (doc: jsPDF, W: number, H: number) => { doc.setFillColor(...BG); doc.rect(0, 0, W, H, 'F') }

export function verticalLogo(doc: jsPDF, branch: string, x: number, y: number, maxH: number) {
  if (branch === 'Rebellis') {
    doc.addImage(REBELLIS_WHITE, 'PNG', x, y, maxH * LOGO_AR.rebellis, maxH)
  } else if (branch === 'Bellator') {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(maxH * 1.3); doc.setTextColor(...ORANGE)
    doc.text('BELLATOR', x, y + maxH)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...MUTE)
    doc.text('BY MACHINA', x + 1, y + maxH + 11)
  } else {
    doc.addImage(MACHINA_HORIZ_WHITE, 'PNG', x, y, maxH * LOGO_AR.machinaHoriz, maxH)
  }
}

export function markCorner(doc: jsPDF, W: number) {
  const h = 20, w = h * LOGO_AR.machinaMark
  doc.addImage(MACHINA_MARK_WHITE, 'PNG', W - M - w, 30, w, h)
}

export function footer(doc: jsPDF, W: number, H: number, n: string) {
  doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(110, 110, 110)
  doc.text('MACHINA LABS, INC. PROPRIETARY', M, H - 26)
  doc.text(n, W - M, H - 26, { align: 'right' })
}

export function pageTitle(doc: jsPDF, W: number, t: string) {
  markCorner(doc, W)
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...WHITE)
  doc.text(doc.splitTextToSize(t, W - M * 2 - 54), M, 60)
}

// Letterhead title page (page 1). heroMode 'brand' shows the Machina tagline (Edge Factory);
// 'quote' shows the quote name + customer, clearly labelled (parts quotes).
export function titlePage(doc: jsPDF, W: number, H: number, o: {
  branch: string; client: string; serial?: string | null; kindLabel: string;
  heroMode?: 'brand' | 'quote'; quoteName?: string;
}) {
  const gs = (op: number) => new (doc as unknown as GStateCtor).GState({ opacity: op })
  const pw = W, ph = W / LOGO_AR.factory
  doc.addImage(FACTORY_PHOTO, 'JPEG', 0, (H - ph) / 2, pw, ph)
  doc.setGState(gs(0.45)); doc.setFillColor(...BG); doc.rect(0, 0, W, H, 'F')
  doc.setGState(gs(0.82)); doc.setFillColor(...BG); doc.rect(0, 0, W * 0.52, H, 'F')
  doc.setGState(gs(1))

  verticalLogo(doc, o.branch, M, 46, o.branch === 'Rebellis' ? 26 : 22)

  if (o.heroMode === 'quote') {
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(...ORANGE); doc.text('QUOTE', M, 192)
    doc.setFontSize(32); doc.setTextColor(...WHITE)
    const nameLines = doc.splitTextToSize(o.quoteName || 'Quote', W * 0.46)
    doc.text(nameLines, M, 222)
    const cy = 222 + nameLines.length * 36 + 22
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...MUTE); doc.text('PREPARED FOR', M, cy)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...WHITE); doc.text(o.client, M, cy + 24)
  } else {
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...WHITE); doc.setFontSize(34)
    doc.text(['ADVANCED', 'STRUCTURES', 'MANUFACTURING'], M, 192)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(14); doc.setTextColor(210, 210, 210)
    doc.text('Agile. Networked. Distributed.', M, 300)
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...WHITE)
    doc.text(`${o.kindLabel} TO ${o.client.toUpperCase()}`, M, H - 96)
  }
  if (o.serial) { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...ORANGE); doc.text(`QUOTE ${o.serial}`, M, H - 78) }
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...MUTE)
  doc.text(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), M, H - 60)
  footer(doc, W, H, '01')
}

export const quoteFileName = (serial: string | null | undefined, name: string) =>
  `Quote ${serial || ''} — ${name || 'Machina'}.pdf`.replace(/\s+—/, ' —')

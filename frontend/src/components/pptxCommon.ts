import pptxgen from 'pptxgenjs'
import { FACTORY_PHOTO, MACHINA_HORIZ_WHITE, MACHINA_MARK_WHITE, REBELLIS_WHITE, LOGO_AR } from './pdfAssets'

// Shared Machina branding for the landscape .pptx quote decks (Edge Factory + parts).
// Colors are hex WITHOUT '#' (pptxgenjs requirement).
export const BG = '0A0A0A', CARD = '161616', OR = 'FF9900', WH = 'F5F5F5', MUTE = 'A5A5A5', LINE = '2D2D2D', DIM = 'C47E28'
export const W = 13.33, H = 7.5, MX = 0.6
export const LAYOUT = 'EF'

export type PSlide = ReturnType<pptxgen['addSlide']>

export const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US')

export function initDeck(): pptxgen {
  const pptx = new pptxgen()
  pptx.defineLayout({ name: LAYOUT, width: W, height: H })
  pptx.layout = LAYOUT
  return pptx
}

export function footer(slide: PSlide, n: string) {
  slide.addText('MACHINA LABS, INC. PROPRIETARY', { x: MX, y: H - 0.42, w: 6, h: 0.3, fontSize: 7.5, color: '6E6E6E', fontFace: 'Arial', isTextBox: true })
  slide.addText(n, { x: W - MX - 1, y: H - 0.42, w: 1, h: 0.3, fontSize: 7.5, color: '6E6E6E', align: 'right', fontFace: 'Arial', isTextBox: true })
}

export function markCorner(slide: PSlide) {
  const h = 0.28, w = h * LOGO_AR.machinaMark
  slide.addImage({ data: MACHINA_MARK_WHITE, x: W - MX - w, y: 0.42, w, h })
}

export function brandLogo(slide: PSlide, branch: string) {
  if (branch === 'Rebellis') {
    const h = 0.36; slide.addImage({ data: REBELLIS_WHITE, x: MX, y: 0.5, w: h * LOGO_AR.rebellis, h })
  } else if (branch === 'Bellator') {
    slide.addText('BELLATOR', { x: MX, y: 0.44, w: 4, h: 0.4, fontSize: 24, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
    slide.addText('BY MACHINA', { x: MX + 0.02, y: 0.86, w: 3, h: 0.2, fontSize: 8, color: MUTE, fontFace: 'Arial', isTextBox: true })
  } else {
    const h = 0.30; slide.addImage({ data: MACHINA_HORIZ_WHITE, x: MX, y: 0.5, w: h * LOGO_AR.machinaHoriz, h })
  }
}

export function pageTitle(slide: PSlide, t: string) {
  markCorner(slide)
  slide.addText(t, { x: MX, y: 0.55, w: W - MX * 2 - 0.8, h: 0.6, fontSize: 22, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
}

// Slide 1 letterhead. heroMode 'brand' = the Machina tagline (Edge Factory);
// 'quote' = quote name + customer, clearly labelled (parts quotes).
export function titleSlide(pptx: pptxgen, o: {
  branch: string; client: string; serial?: string | null; kindLabel: string;
  heroMode?: 'brand' | 'quote'; quoteName?: string; pageNum: string;
}): PSlide {
  const s = pptx.addSlide(); s.background = { color: BG }
  s.addImage({ data: FACTORY_PHOTO, x: 7.3, y: 0, w: 6.03, h: H, sizing: { type: 'cover', w: 6.03, h: H } })
  s.addShape(pptx.ShapeType.rect, { x: 6.6, y: 0, w: 1.4, h: H, fill: { color: BG, transparency: 35 } })
  s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 6.7, h: H, fill: { color: BG } })
  brandLogo(s, o.branch)

  if (o.heroMode === 'quote') {
    s.addText('QUOTE', { x: MX, y: 2.2, w: 5, h: 0.3, fontSize: 12, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
    s.addText(o.quoteName || 'Quote', { x: MX, y: 2.55, w: 6.0, h: 1.4, fontSize: 28, bold: true, color: WH, fontFace: 'Arial', valign: 'top', isTextBox: true })
    s.addText('PREPARED FOR', { x: MX, y: 4.5, w: 5, h: 0.25, fontSize: 9, bold: true, color: MUTE, fontFace: 'Arial', isTextBox: true })
    s.addText(o.client, { x: MX, y: 4.78, w: 6.0, h: 0.5, fontSize: 20, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  } else {
    s.addText('ADVANCED\nSTRUCTURES\nMANUFACTURING', { x: MX, y: 2.2, w: 6.1, h: 2.2, fontSize: 34, bold: true, color: WH, fontFace: 'Arial', lineSpacingMultiple: 0.95, isTextBox: true })
    s.addText('Agile. Networked. Distributed.', { x: MX, y: 4.35, w: 6, h: 0.4, fontSize: 14, color: 'D2D2D2', fontFace: 'Arial', isTextBox: true })
    s.addText(`${o.kindLabel} TO ${o.client.toUpperCase()}`, { x: MX, y: 5.95, w: 6.2, h: 0.3, fontSize: 12, bold: true, color: WH, fontFace: 'Arial', isTextBox: true })
  }
  if (o.serial) s.addText(`QUOTE ${o.serial}`, { x: MX, y: 6.3, w: 5, h: 0.3, fontSize: 12, bold: true, color: OR, fontFace: 'Arial', isTextBox: true })
  s.addText(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }), { x: MX, y: 6.62, w: 5, h: 0.3, fontSize: 10, color: MUTE, fontFace: 'Arial', isTextBox: true })
  footer(s, o.pageNum)
  return s
}

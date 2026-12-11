import type { QuoteResult } from '../types'

// A quote line in the Edge Factory format. The backend already produces display-ready
// line items (ordered, aggregated, priced), so this just maps them 1:1.
// Columns on the quote: Item | Description | Unit Price | Qty | Term | Year 1 | N-Year Total.
export interface LeaseRow {
  item: string
  description: string
  unitPrice: number
  discounted: boolean
  quantity: number
  term: string
  year1: number
  total: number
  recurring: boolean
}

export function leaseLineRows(quote: QuoteResult): LeaseRow[] {
  return (quote.line_items ?? []).map(l => ({
    item: l.label,
    description: l.description ?? '',
    unitPrice: l.unit_price,
    discounted: !!l.discounted,
    quantity: l.quantity,
    term: l.term,
    year1: l.year1,
    total: l.total,
    recurring: l.recurring,
  }))
}

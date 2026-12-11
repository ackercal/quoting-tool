import type { QuoteResult } from '../types'
import LeaseYearChart from './LeaseYearChart'
import { leaseLineRows } from './leaseRows'

interface Props { quote: QuoteResult }

const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

const th: React.CSSProperties = { padding: '10px 16px', fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B6B6B', borderBottom: '2px solid #E8E8E8' }
const td: React.CSSProperties = { padding: '9px 16px', fontSize: 13, borderBottom: '1px solid #eee' }

export default function LeaseQuotePDFContent({ quote }: Props) {
  const years = quote.lease_years ?? 0
  const schedule = quote.year_schedule ?? []
  const rows = leaseLineRows(quote)
  const mode = quote.lease_mode ?? 'subscription'
  const totalCol = `${years}-Year Total`

  return (
    <div style={{ fontFamily: "'Roboto', sans-serif", background: '#fff', color: '#191919', width: 800, padding: 0 }}>
      {/* Header */}
      <div style={{ background: '#191919', padding: '28px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#FF9900', marginBottom: 4 }}>Machina Labs</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#FCFCFC' }}>{quote.project.name}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 11, color: 'rgba(252,252,252,0.5)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4 }}>Edge Factory Quote</div>
          {quote.project.serial && <div style={{ fontSize: 15, fontWeight: 700, color: '#FF9900', fontFamily: 'monospace', marginBottom: 4 }}>{quote.project.serial}</div>}
          <div style={{ fontSize: 13, color: 'rgba(252,252,252,0.75)' }}>{new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
        </div>
      </div>

      {/* Details bar */}
      <div style={{ background: '#F5F5F5', padding: '14px 40px', display: 'flex', gap: 40, borderBottom: '1px solid #E8E8E8' }}>
        {[
          ...(quote.project.machina_branch ? [['Vertical', quote.project.machina_branch]] : []),
          ['Model', mode === 'purchase' ? 'Cell Purchase' : 'Cell Subscription'],
          ['Commitment', `${years} years`],
          ['RoboCraftsman Cells', `${quote.total_cells ?? 0}`],
          ...(quote.discount_applied ? [['Multi-year Discount', '5% (5+ years)']] : []),
        ].map(([label, value]) => (
          <div key={label}>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B6B6B', marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{value}</div>
          </div>
        ))}
      </div>

      <div style={{ padding: '28px 40px' }}>
        {/* Summary cards */}
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', color: '#1A1A1A', marginBottom: 12 }}>Pricing Summary</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 24 }}>
          {[
            ['Total Contract Price', $(quote.total_contract ?? 0)],
            ['Year 1', $(quote.year1_total ?? 0)],
            ['Annual (recurring)', $(quote.annual_total ?? 0)],
          ].map(([label, value]) => (
            <div key={label} style={{ background: '#191919', borderRadius: 8, padding: '14px 18px' }}>
              <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(252,252,252,0.5)', marginBottom: 6 }}>{label}</div>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#FF9900' }}>{value}</div>
            </div>
          ))}
        </div>

        {/* Annual cost by year (chart) */}
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', color: '#1A1A1A', marginBottom: 12 }}>Annual Cost by Year</div>
        <div style={{ border: '1px solid #E8E8E8', borderRadius: 8, padding: '14px 10px 4px', marginBottom: 28 }}>
          <LeaseYearChart schedule={schedule} />
        </div>

        {/* Line-item pricing (finance "Edge Factory" format) */}
        <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.04em', color: '#1A1A1A', marginBottom: 12 }}>Quote Detail</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <thead>
            <tr style={{ background: '#F5F5F5' }}>
              <th style={{ ...th, textAlign: 'left', width: '17%' }}>Item</th>
              <th style={{ ...th, textAlign: 'left', width: '34%' }}>Description</th>
              <th style={{ ...th, textAlign: 'right', width: '13%' }}>Unit Price</th>
              <th style={{ ...th, textAlign: 'right', width: '6%' }}>Qty</th>
              <th style={{ ...th, textAlign: 'center', width: '10%' }}>Term</th>
              <th style={{ ...th, textAlign: 'right', width: '10%' }}>Year 1</th>
              <th style={{ ...th, textAlign: 'right', width: '13%' }}>{totalCol}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td style={{ ...td, fontWeight: 600, verticalAlign: 'top' }}>{r.item}{r.discounted && <span style={{ color: '#256a3a', fontWeight: 600, fontSize: 10, marginLeft: 4 }}>−5%</span>}</td>
                <td style={{ ...td, fontSize: 11, color: '#555', verticalAlign: 'top' }}>{r.description}</td>
                <td style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{$(r.unitPrice)}</td>
                <td style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{r.quantity}</td>
                <td style={{ ...td, textAlign: 'center', verticalAlign: 'top' }}>{r.term}</td>
                <td style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{$(r.year1)}</td>
                <td style={{ ...td, textAlign: 'right', verticalAlign: 'top' }}>{$(r.total)}</td>
              </tr>
            ))}
            <tr style={{ background: '#F5F5F5' }}>
              <td style={{ ...td, fontWeight: 700 }} colSpan={5}>Total</td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{$(quote.year1_total ?? 0)}</td>
              <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: '#FF9900' }}>{$(quote.total_contract ?? 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

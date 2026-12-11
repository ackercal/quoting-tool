import { useState, useEffect } from 'react'
import { api } from '../api/client'
import type { QuoteResult } from '../types'
import LeaseYearChart from './LeaseYearChart'
import { leaseLineRows } from './leaseRows'
import { downloadLeasePdf, buildLeaseProposal } from './leasePdf'

interface Props { projectId: number }

const $ = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const fmtWhen = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso.replace(' ', 'T') + 'Z')
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
const smallPrimaryBtn: React.CSSProperties = { background: 'var(--orange, #FF9900)', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }
const th: React.CSSProperties = { textAlign: 'left', fontSize: 11, fontWeight: 700, color: 'var(--gray-500)', textTransform: 'uppercase', letterSpacing: 0.4, padding: '10px 12px', background: 'var(--gray-100)', borderBottom: '1px solid var(--gray-200)' }
const td: React.CSSProperties = { fontSize: 13, color: 'var(--gray-800)', padding: '10px 12px', borderBottom: '1px solid var(--gray-100)' }

export default function LeaseQuoteView({ projectId }: Props) {
  const [quote, setQuote] = useState<QuoteResult | null>(null)
  const [loading, setLoad] = useState(true)
  const [error, setError] = useState('')
  const [exporting, setExport] = useState(false)
  const [preview, setPreview] = useState(false)
  const [pdfUrl, setPdfUrl] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  // Build the real proposal PDF as a blob and show it in the preview (what you see downloads).
  useEffect(() => {
    if (!preview || !quote) { setPdfUrl(''); return }
    const url = buildLeaseProposal(quote).output('bloburl') as unknown as string
    setPdfUrl(url)
    return () => { try { URL.revokeObjectURL(url) } catch { /* noop */ } }
  }, [preview, quote])

  useEffect(() => {
    setLoad(true)
    api.getQuote(projectId).then(setQuote).catch(e => setError(e.message)).finally(() => setLoad(false))
  }, [projectId, reloadKey])

  async function doRefresh() {
    setRefreshing(true)
    try { await api.refreshQuote(projectId); setReloadKey(k => k + 1) }
    finally { setRefreshing(false) }
  }

  useEffect(() => {
    if (!preview) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  async function downloadPDF() {
    if (!quote) return
    setExport(true)
    try { downloadLeasePdf(quote) } finally { setExport(false) }
  }

  if (loading) return <div className="loading">Calculating quote…</div>
  if (error)   return <div style={{ padding: 32, color: '#c0392b' }}>Error: {error}</div>
  if (!quote)  return null

  const years = quote.lease_years ?? 0
  const lines = quote.line_items ?? []
  const schedule = quote.year_schedule ?? []
  const hasItems = lines.length > 0
  const rows = leaseLineRows(quote)
  const mode = quote.lease_mode ?? 'subscription'
  const modeLabel = mode === 'purchase' ? 'purchase' : 'subscription'
  const totalCol = `${years}-Year Total`
  const missingMeta = !quote.project.machina_branch || !quote.project.project_code
  const missingSupport = hasItems && !quote.support_ok
  const blocked = missingMeta || missingSupport
  const blockMsg = (() => {
    const needs: string[] = []
    if (missingMeta) needs.push('Machina Vertical & Billing Code')
    if (missingSupport) needs.push('at least 1 unit of ME or RPE support (Year 1)')
    return needs.length ? `Required to download: ${needs.join('; ')}` : ''
  })()

  const card = (label: string, value: string, sub?: string) => (
    <div style={{ background: '#191919', borderRadius: 10, padding: '14px 18px', flex: 1, minWidth: 180 }}>
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'rgba(252,252,252,0.5)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--orange, #FF9900)' }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'rgba(252,252,252,0.6)', marginTop: 4 }}>{sub}</div>}
    </div>
  )

  return (
    <div className="quote-page">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
        <div className="quote-title">{quote.project.name} — Edge Factory Quote</div>
        <div style={{ textAlign: 'right' }}>
          <button className="btn-primary" onClick={() => setPreview(true)} disabled={!hasItems || blocked}
            title={blockMsg || undefined}
            style={blocked ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}>Download Quote</button>
          {blocked && hasItems && <div style={{ fontSize: 11.5, color: '#c0392b', marginTop: 4 }}>{blockMsg}</div>}
        </div>
      </div>
      <div style={{ borderBottom: '1px solid var(--gray-200)', marginBottom: 20 }} />

      {/* Snapshot / update status */}
      {quote.snapshot && (
        <div style={{ marginBottom: 22 }}>
          {(quote.stale || quote.inputs_stale) ? (
            <div style={{ background: 'var(--orange-soft, #fff3e0)', border: '1px solid var(--orange, #FF9900)', borderRadius: 10, padding: '12px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>
                  {quote.inputs_stale
                    ? <><strong>Inputs have changed since this quote</strong> (saved {fmtWhen(quote.snapshot.created_at)}). Update it to apply your edits.</>
                    : <><strong>This quote uses older pricing</strong> (saved {fmtWhen(quote.snapshot.created_at)}). Newer pricing is available.</>}
                </span>
                <button onClick={doRefresh} disabled={refreshing} style={smallPrimaryBtn}>{refreshing ? 'Updating…' : 'Update quote'}</button>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 13, color: 'var(--gray-500)' }}>Up to date · saved {fmtWhen(quote.snapshot.created_at)}</div>
          )}
        </div>
      )}

      {!hasItems ? (
        <div style={{ padding: '24px 0', color: 'var(--gray-500)' }}>
          Add RoboCraftsman cells (and optionally laser welding) on the Cell Lease tab to generate a quote.
        </div>
      ) : (
        <>
          {!quote.support_ok && (
            <div style={{ background: 'var(--orange-soft, #fff3e0)', border: '1px solid var(--orange, #FF9900)', borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#8a4b00' }}>
              ⚠ At least 1 unit of ME or RPE support is required in the first Service Year. Add it on the details tab.
            </div>
          )}

          {/* Summary cards */}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            {card('Total Contract Price', $(quote.total_contract ?? 0), `${years}-year ${modeLabel}`)}
            {card('Year 1', $(quote.year1_total ?? 0), 'First-year invoice')}
            {card('Annual (recurring)', $(quote.annual_total ?? 0), quote.discount_applied ? '5% discount applied' : 'per year')}
          </div>

          {quote.discount_applied && (
            <div style={{ background: '#e6f4ea', border: '1px solid #b7e0c3', borderRadius: 10, padding: '10px 14px', marginBottom: 20, fontSize: 13, color: '#256a3a' }}>
              <strong>5% multi-year discount applied</strong> — the term is {years} years (5+), so the recurring annual {mode === 'purchase' ? 'maintenance' : 'cell'} price is reduced by 5% (saving {$(quote.annual_savings ?? 0)} over the term).
            </div>
          )}

          {/* Annual cost by year (chart) */}
          <div className="section-heading" style={{ marginTop: 0 }}>Annual Cost by Year</div>
          <div style={{ border: '1px solid var(--gray-200)', borderRadius: 10, padding: '16px 10px 6px', marginBottom: 28 }}>
            <LeaseYearChart schedule={schedule} />
          </div>

          {/* Line-item pricing (Edge Factory format) */}
          <div className="section-heading" style={{ marginTop: 0 }}>Quote Detail</div>
          <div style={{ border: '1px solid var(--gray-200)', borderRadius: 10, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 680 }}>
              <thead>
                <tr>
                  <th style={th}>Item</th>
                  <th style={{ ...th, textAlign: 'right' }}>Unit Price</th>
                  <th style={{ ...th, textAlign: 'right' }}>Qty</th>
                  <th style={{ ...th, textAlign: 'center' }}>Term</th>
                  <th style={{ ...th, textAlign: 'right' }}>Year 1</th>
                  <th style={{ ...th, textAlign: 'right' }}>{totalCol}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td style={{ ...td, fontWeight: 600 }}>{r.item}{r.discounted && <span style={{ color: '#256a3a', fontWeight: 600, fontSize: 11, marginLeft: 6 }}>−5%</span>}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{$(r.unitPrice)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{r.quantity}</td>
                    <td style={{ ...td, textAlign: 'center' }}>{r.term}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{$(r.year1)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{$(r.total)}</td>
                  </tr>
                ))}
                <tr style={{ background: 'var(--gray-50, #f9f9f9)' }}>
                  <td style={{ ...td, fontWeight: 700 }}>Total</td>
                  <td style={td} /><td style={td} /><td style={td} />
                  <td style={{ ...td, textAlign: 'right', fontWeight: 700 }}>{$(quote.year1_total ?? 0)}</td>
                  <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: 'var(--orange, #d97800)' }}>{$(quote.total_contract ?? 0)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* In-app quote preview */}
      {preview && (
        <div className="modal-overlay" onClick={() => setPreview(false)}>
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: 'var(--white)', borderRadius: 12, width: 'min(1080px, 95vw)',
              height: '92vh', display: 'flex', flexDirection: 'column',
              boxShadow: '0 16px 48px rgba(0,0,0,0.2)', overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: '1px solid var(--gray-200)' }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{quote.project.name} — Edge Factory Quote</div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button className="btn-ghost" onClick={downloadPDF} disabled={exporting}>
                  {exporting ? 'Exporting…' : 'Download PDF'}
                </button>
                <button className="btn-ghost" onClick={() => setPreview(false)} style={{ padding: '8px 12px' }}>Close</button>
              </div>
            </div>
            <div style={{ background: 'var(--gray-100)', flex: 1, minHeight: 0 }}>
              {pdfUrl
                ? <iframe src={pdfUrl} title="Quote" style={{ width: '100%', height: '100%', border: 'none', display: 'block' }} />
                : <div style={{ padding: 40, textAlign: 'center', color: 'var(--gray-500)' }}>Preparing quote…</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

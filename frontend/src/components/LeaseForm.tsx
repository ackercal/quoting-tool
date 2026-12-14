import { useState, useEffect, useRef } from 'react'
import { api } from '../api/client'
import type { ProjectCode } from '../api/client'
import type { Project, LeaseItem, LeaseMisc } from '../types'
import NumInput from './NumInput'
import { ProjectCodeSelect } from './ProjectForm'

const ROBOT_SLOTS: { key: 'Small' | 'Medium' | 'Large'; label: string }[] = [
  { key: 'Small',  label: 'Small (KR500, M900)' },
  { key: 'Medium', label: 'Medium (KR1500, M1000)' },
  { key: 'Large',  label: 'Large (M2000)' },
]
type SlotKey = 'Small' | 'Medium' | 'Large' | 'laser'

interface Props {
  project: Project
  onUpdate: (p: Project) => void
}

function initQty(items: LeaseItem[]): Record<SlotKey, number> {
  const q: Record<SlotKey, number> = { Small: 0, Medium: 0, Large: 0, laser: 0 }
  for (const it of items) {
    if (it.kind === 'laser') q.laser += it.quantity
    else if (it.robot_type) q[it.robot_type] += it.quantity
  }
  return q
}

// Merge any duplicate slot items (same kind/type) into one — legacy data or a rare
// create race. Keeps the first, sums quantities into it, deletes the rest.
async function consolidate(pid: number, items: LeaseItem[]): Promise<LeaseItem[]> {
  const groups = new Map<string, LeaseItem[]>()
  for (const it of items) {
    const key = it.kind === 'laser' ? 'laser' : `robot:${it.robot_type}`
    const arr = groups.get(key); if (arr) arr.push(it); else groups.set(key, [it])
  }
  const dupes = [...groups.values()].filter(a => a.length > 1)
  if (!dupes.length) return items
  for (const [keep, ...extra] of dupes) {
    const total = [keep, ...extra].reduce((s, x) => s + x.quantity, 0)
    await api.updateLeaseItem(keep.id, { kind: keep.kind, robot_type: keep.robot_type, quantity: total })
    for (const e of extra) await api.deleteLeaseItem(e.id)
  }
  return (await api.getProject(pid)).lease_items ?? []
}

export default function LeaseForm({ project, onUpdate }: Props) {
  const [form, setForm]       = useState(project)
  const [items, setItems]     = useState<LeaseItem[]>(project.lease_items ?? [])
  const [qty, setQty]         = useState<Record<SlotKey, number>>(initQty(project.lease_items ?? []))
  const [misc, setMisc]       = useState<LeaseMisc[]>(project.lease_misc ?? [])
  const [codes, setCodes]     = useState<ProjectCode[]>([])
  const [saveStatus, setSave] = useState<'idle' | 'saving' | 'saved'>('idle')

  const savedRef  = useRef<string>(JSON.stringify(project))
  const itemsRef  = useRef(items);  useEffect(() => { itemsRef.current = items }, [items])
  const qtyRef    = useRef(qty);    useEffect(() => { qtyRef.current = qty }, [qty])
  const miscRef   = useRef(misc);   useEffect(() => { miscRef.current = misc }, [misc])
  const timers    = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const creatingRef = useRef<Set<SlotKey>>(new Set())

  useEffect(() => {
    setForm(project)
    savedRef.current = JSON.stringify(project)
    // Load the latest lease items directly — the parent's copy can be stale after a
    // project-level save or a tab switch (the PUT /projects response omits lease data).
    let alive = true
    api.getProject(project.id)
      .then(async p => {
        const li = await consolidate(project.id, p.lease_items ?? [])
        if (alive) { setItems(li); setQty(initQty(li)); setMisc(p.lease_misc ?? []) }
      })
      .catch(() => { if (alive) { const li = project.lease_items ?? []; setItems(li); setQty(initQty(li)); setMisc(project.lease_misc ?? []) } })
    return () => { alive = false }
  }, [project.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.listProjectCodes({ show_all: true }).then(d => setCodes(d.codes)).catch(() => setCodes([])) }, [])

  const selectedCode = codes.find(c => c.code === form.project_code) || null
  const set = (key: keyof Project, value: unknown) => setForm(f => ({ ...f, [key]: value }))
  const purchase = (form.lease_mode ?? 'subscription') === 'purchase'
  const totalCells = qty.Small + qty.Medium + qty.Large
  const CELL_INSTALL = 103000  // display only; must match LEASE_CELL_INSTALL in backend/calculations.py
  const installList = totalCells * CELL_INSTALL
  const installPrice = form.cell_install_price ?? installList
  const installDiscounted = form.cell_install_price != null && form.cell_install_price < installList

  // Auto-save project-level fields (name, status, code link, lease length).
  useEffect(() => {
    const serialized = JSON.stringify(form)
    if (serialized === savedRef.current) return
    if (!form.name.trim()) return
    setSave('saving')
    const t = setTimeout(async () => {
      try {
        const updated = await api.updateProject(form.id, form)
        savedRef.current = serialized
        // Keep lease data on the parent project — the PUT response doesn't include it.
        onUpdate({ ...updated, lease_items: itemsRef.current, lease_misc: miscRef.current })
        setSave('saved'); setTimeout(() => setSave(s => (s === 'saved' ? 'idle' : s)), 1500)
      } catch { setSave('idle') }
    }, 600)
    return () => clearTimeout(t)
  }, [form, onUpdate])

  // Persist a slot's quantity: update the matching lease item, or create one when needed.
  async function reconcile(slot: SlotKey) {
    const n = qtyRef.current[slot]
    const list = itemsRef.current
    const item = slot === 'laser'
      ? list.find(i => i.kind === 'laser')
      : list.find(i => i.kind === 'robot' && i.robot_type === slot)
    try {
      if (item) {
        if (item.quantity !== n) {
          await api.updateLeaseItem(item.id, { kind: item.kind, robot_type: item.robot_type, quantity: n })
          setItems(prev => prev.map(i => (i.id === item.id ? { ...i, quantity: n } : i)))
        }
      } else if (n > 0) {
        // Guard against a double-create if edits land while a create is in flight.
        if (creatingRef.current.has(slot)) return
        creatingRef.current.add(slot)
        try {
          const created = await api.createLeaseItem(form.id, slot === 'laser' ? { kind: 'laser', quantity: n } : { kind: 'robot', robot_type: slot, quantity: n })
          setItems(prev => [...prev, created])
        } finally {
          creatingRef.current.delete(slot)
          // Apply any newer quantity typed while the create was in flight.
          if (qtyRef.current[slot] !== n) reconcile(slot)
        }
      }
      setSave('saved'); setTimeout(() => setSave(s => (s === 'saved' ? 'idle' : s)), 1500)
    } catch { setSave('idle') }
  }

  function changeQty(slot: SlotKey, raw: number) {
    const n = Math.max(0, Math.round(raw))
    setQty(q => ({ ...q, [slot]: n }))
    setSave('saving')
    clearTimeout(timers.current[slot])
    timers.current[slot] = setTimeout(() => reconcile(slot), 500)
  }

  // ── Additional misc priced items ──
  async function addMisc() {
    setSave('saving')
    try {
      const created = await api.createLeaseMisc(form.id, { name: '', setup_price: 0, annual_price: 0 })
      setMisc(prev => [...prev, created])
      setSave('saved'); setTimeout(() => setSave(s => (s === 'saved' ? 'idle' : s)), 1500)
    } catch { setSave('idle') }
  }
  function changeMisc(id: number, patch: Partial<LeaseMisc>) {
    setMisc(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)))
    setSave('saving')
    const key = `misc-${id}`
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(async () => {
      const m = miscRef.current.find(x => x.id === id)
      if (!m) return
      try {
        await api.updateLeaseMisc(id, { name: m.name, setup_price: m.setup_price, annual_price: m.annual_price })
        setSave('saved'); setTimeout(() => setSave(s => (s === 'saved' ? 'idle' : s)), 1500)
      } catch { setSave('idle') }
    }, 600)
  }
  async function removeMisc(id: number) {
    setSave('saving')
    try {
      await api.deleteLeaseMisc(id)
      setMisc(prev => prev.filter(m => m.id !== id))
      setSave('saved'); setTimeout(() => setSave(s => (s === 'saved' ? 'idle' : s)), 1500)
    } catch { setSave('idle') }
  }

  const lockInput: React.CSSProperties = { background: 'var(--gray-100)', color: 'var(--gray-500)', cursor: 'not-allowed' }
  const qtyRow: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '10px 0', borderBottom: '1px solid var(--gray-100)', maxWidth: 440 }

  return (
    <div className="content-area">
      {form.serial && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gray-400)', fontFamily: 'monospace', letterSpacing: '0.04em', marginBottom: 2 }}>{form.serial}</div>}
      <div className="page-title">{form.name}</div>

      <div className="section-heading">Quote Details</div>
      <div className="form-grid">
        <div className="field">
          <label>Quote Name <span className="required">*</span></label>
          <input value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Acme Edge Factory Lease" />
        </div>
        <div className="field">
          <label>Status</label>
          <select value={form.quote_status ?? 'Open'} onChange={e => set('quote_status', e.target.value)}>
            <option value="Open">Open</option>
            <option value="Closed Won">Closed Won</option>
            <option value="Not Used">Not Used</option>
          </select>
        </div>
        <div className="field span2">
          <label>Machina Vertical <span className="required">*</span></label>
          <select value={form.machina_branch ?? ''} onChange={e => set('machina_branch', e.target.value || null)}>
            <option value="">Select a vertical…</option>
            <option value="Labs">Labs</option>
            <option value="Bellator">Bellator</option>
            <option value="Rebellis">Rebellis</option>
          </select>
          {!form.machina_branch && <div className="field-hint" style={{ color: '#c0392b' }}>Required to download the quote.</div>}
        </div>
        <div className="field span2">
          <label>Billing Code <span className="required">*</span></label>
          <ProjectCodeSelect codes={codes} value={form.project_code ?? null} onSelect={c => set('project_code', c ? c.code : null)} />
          {!form.project_code && <div className="field-hint" style={{ color: '#c0392b' }}>Required to download the quote.</div>}
        </div>
        <div className="field">
          <label>Account Name</label>
          <input value={selectedCode?.customer ?? ''} placeholder={form.project_code ? '—' : 'Select a billing code'} disabled readOnly style={lockInput} />
        </div>
        <div className="field">
          <label>Project Name</label>
          <input value={selectedCode?.project_name ?? ''} placeholder={form.project_code ? '—' : 'Select a billing code'} disabled readOnly style={lockInput} />
        </div>
      </div>

      <div className="section-heading">Edge Factory Model</div>
      <div style={{ display: 'flex', gap: 10, marginBottom: 8, maxWidth: 520 }}>
        {([['subscription', 'Cell Subscription', 'Lease the cells — annual price, includes maintenance'],
           ['purchase', 'Cell Purchase', 'Buy the cells outright + mandatory annual maintenance']] as const).map(([val, title, sub]) => {
          const active = (form.lease_mode ?? 'subscription') === val
          return (
            <button key={val} type="button" onClick={() => set('lease_mode', val)}
              style={{ flex: 1, textAlign: 'left', padding: '11px 13px', borderRadius: 8, cursor: 'pointer',
                       border: active ? '2px solid var(--orange, #FF9900)' : '1px solid var(--gray-300)',
                       background: active ? 'var(--orange-soft, #fff7ec)' : '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--gray-800)' }}>{title}</div>
              <div style={{ fontSize: 11.5, color: 'var(--gray-500)', marginTop: 2 }}>{sub}</div>
            </button>
          )
        })}
      </div>

      <div className="section-heading">Commitment</div>
      <div className="form-grid">
        <div className="field">
          <label>{purchase ? 'Years of Maintenance' : 'Commitment Length (years)'} <span className="required">*</span></label>
          <NumInput min={3} step={1} value={form.lease_years ?? 3}
            onChange={v => set('lease_years', Math.max(3, Math.round(v)))} />
          <div className="field-hint">{purchase ? 'Minimum 3 years of mandatory Cell Maintenance.' : 'Minimum 3 years.'}</div>
        </div>
      </div>

      <div className="section-heading">RoboCraftsman Cells</div>
      <div className="field-hint" style={{ marginTop: -4, marginBottom: 10 }}>
        {purchase
          ? 'One-time purchase price per cell (graduated by total cell count).'
          : 'Annual subscription per cell (graduated by total cell count); price includes cell maintenance.'}
      </div>
      <div style={{ marginBottom: 8 }}>
        {ROBOT_SLOTS.map(s => (
          <div key={s.key} style={qtyRow}>
            <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>{s.label}</span>
            <div className="field" style={{ width: 110 }}>
              <NumInput min={0} step={1} value={qty[s.key]} onChange={v => changeQty(s.key, v)} />
            </div>
          </div>
        ))}
      </div>

      <div className="section-heading">Cell Installation &amp; Training</div>
      <div className="field-hint" style={{ marginTop: -4, marginBottom: 10 }}>
        Required — one installation &amp; training per cell. List price $103,000 per cell. Enter a negotiated price for multi-cell discount deals.
      </div>
      <div style={{ maxWidth: 520 }}>
        <div style={qtyRow}>
          <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>Cells to install</span>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--gray-700)' }}>{totalCells}</span>
        </div>
        <div style={{ ...qtyRow, borderBottom: 'none', alignItems: 'flex-end' }}>
          <div>
            <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>Installation &amp; Training price ($)</span>
            <div style={{ fontSize: 11.5, color: 'var(--gray-400)' }}>
              List: ${installList.toLocaleString()} ({totalCells} × $103,000)
              {installDiscounted && <span style={{ color: '#256a3a', fontWeight: 600 }}> · {Math.round((1 - (form.cell_install_price! / installList)) * 100)}% discount</span>}
            </div>
          </div>
          <div className="field" style={{ width: 150 }}>
            <NumInput min={0} step={1000} value={installPrice} onChange={v => set('cell_install_price', Math.max(0, Math.round(v)))} />
          </div>
        </div>
        {form.cell_install_price != null && (
          <button onClick={() => set('cell_install_price', null)}
            style={{ fontSize: 12, border: 'none', background: 'none', color: 'var(--orange, #FF9900)', cursor: 'pointer', padding: 0, marginTop: 4 }}>
            Reset to list price
          </button>
        )}
      </div>

      {purchase && (
        <>
          <div className="section-heading">Cell Maintenance</div>
          <div className="field-hint" style={{ marginTop: -4 }}>
            Mandatory with a purchase — {totalCells} cell(s), annual (graduated by cell count), for {form.lease_years ?? 3} years (3 minimum). Priced automatically in the quote. In a subscription this is already included in the cell fee.
          </div>
        </>
      )}

      <div className="section-heading">Laser Welding</div>
      <div style={qtyRow}>
        <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>Quantity</span>
        <div className="field" style={{ width: 110 }}>
          <NumInput min={0} step={1} value={qty.laser} onChange={v => changeQty('laser', v)} />
        </div>
      </div>

      <div className="section-heading">Dedicated Engineering Support</div>
      <div className="field-hint" style={{ marginTop: -4, marginBottom: 10 }}>
        Annual price per unit. Choose how many units and for how many years. At least 1 unit of ME or RPE is required in Year 1; everything else is optional.
      </div>
      {([
        ['rpe', 'Robotic Process Engineering (RPE)', '$309,000 / unit / yr'],
        ['me',  'Manufacturing Engineering (ME)',    '$309,000 / unit / yr'],
        ['mfg', 'Manufacturing (Welding, Fabrication & Fit-up)', '$221,000 / unit / yr'],
      ] as const).map(([key, label, price]) => {
        const uKey = `support_${key}_units` as keyof Project
        const yKey = `support_${key}_years` as keyof Project
        return (
          <div key={key} style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14, padding: '10px 0', borderBottom: '1px solid var(--gray-100)', maxWidth: 520, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 200 }}>
              <div style={{ fontSize: 14, color: 'var(--gray-800)' }}>{label}</div>
              <div style={{ fontSize: 11.5, color: 'var(--gray-400)' }}>{price}</div>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="field" style={{ width: 90 }}>
                <label>Units</label>
                <NumInput min={0} step={1} value={(form[uKey] as number) ?? 0} onChange={v => set(uKey, Math.max(0, Math.round(v)))} />
              </div>
              <div className="field" style={{ width: 90 }}>
                <label>Years</label>
                <NumInput min={0} step={1} value={(form[yKey] as number) ?? 0} onChange={v => set(yKey, Math.max(0, Math.round(v)))} />
              </div>
            </div>
          </div>
        )
      })}
      {!(((form.support_rpe_units ?? 0) >= 1 && (form.support_rpe_years ?? 0) >= 1) ||
         ((form.support_me_units ?? 0) >= 1 && (form.support_me_years ?? 0) >= 1)) && (
        <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--orange, #FF9900)', fontWeight: 600 }}>
          ⚠ At least 1 unit of ME or RPE for 1+ year is required in the first Service Year.
        </div>
      )}

      <div className="section-heading">Manufacturing Installation &amp; Training</div>
      <div style={qtyRow}>
        <div>
          <span style={{ fontSize: 14, color: 'var(--gray-800)' }}>Units (optional)</span>
          <div style={{ fontSize: 11.5, color: 'var(--gray-400)' }}>$103,000 one-time per unit — welding, fabrication &amp; fit-up setup</div>
        </div>
        <div className="field" style={{ width: 110 }}>
          <NumInput min={0} step={1} value={form.mfg_install_units ?? 0} onChange={v => set('mfg_install_units', Math.max(0, Math.round(v)))} />
        </div>
      </div>

      {/* ── Additional misc prices ── */}
      <div className="section-heading">Additional Misc Price</div>
      <div className="field-hint" style={{ marginTop: -8, marginBottom: 12 }}>
        Add any other line items. All values are <strong>prices</strong> (what the customer pays), not costs.
      </div>
      {misc.map(m => (
        <div key={m.id} style={{ display: 'flex', gap: 14, alignItems: 'flex-end', marginBottom: 12, flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: '2 1 220px', minWidth: 180 }}>
            <label>Name</label>
            <input value={m.name} onChange={e => changeMisc(m.id, { name: e.target.value })} placeholder="e.g. Spare parts package" />
          </div>
          <div className="field" style={{ flex: '0 0 170px' }}>
            <label>One-Time Setup Price ($)</label>
            <NumInput min={0} step={0.01} value={m.setup_price} onChange={v => changeMisc(m.id, { setup_price: Math.max(0, v) })} />
          </div>
          <div className="field" style={{ flex: '0 0 150px' }}>
            <label>Annual Price ($)</label>
            <NumInput min={0} step={0.01} value={m.annual_price} onChange={v => changeMisc(m.id, { annual_price: Math.max(0, v) })} />
          </div>
          <button onClick={() => removeMisc(m.id)} title="Remove"
            style={{ border: 'none', background: 'none', color: 'var(--gray-400)', cursor: 'pointer', fontSize: 20, lineHeight: 1, padding: '0 4px', marginBottom: 8, flexShrink: 0 }}>×</button>
        </div>
      ))}
      <button onClick={addMisc}
        style={{ fontSize: 13, fontWeight: 600, border: '1px dashed var(--gray-300)', background: '#fff', color: 'var(--gray-700)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer' }}>
        + Add misc price
      </button>

      <div className="save-bar" style={{ marginTop: 28 }}>
        <span className="save-status" style={{ color: 'var(--gray-500)', fontSize: 13 }}>
          {saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? '✓ Saved' : 'Changes save automatically'}
        </span>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { api } from '../api/client'
import type { Project, Constant, AppUser } from '../types'
import { RELEASES, CURRENT_VERSION, type ChangeType } from '../releaseNotes'
import { useUser } from '../user'
import OwnerPicker from '../components/OwnerPicker'
import ProjectCodeTab from '../components/ProjectCodeTab'

type Section = 'projects' | 'devtools' | 'readme' | 'helpers' | 'projectcode' | 'releases' | 'admin'

const YEARS = [2026, 2027, 2028]

// Release-note change-type styling (pill background/text colors + label)
const CHANGE_LABEL: Record<ChangeType, string> = {
  added: 'Added', changed: 'Changed', fixed: 'Fixed', removed: 'Removed',
}
const CHANGE_PILL: Record<ChangeType, { background: string; color: string }> = {
  added:   { background: '#e6f4ea', color: '#1e7e34' },
  changed: { background: '#e7f0fb', color: '#1c5fb0' },
  fixed:   { background: '#fdf2e0', color: '#a86412' },
  removed: { background: '#fbe6e6', color: '#b02a2a' },
}

function fmtVal(v: number) {
  return v % 1 === 0 ? v.toFixed(0) : v.toFixed(4)
}

// Split "pre_if_RPE_2026" → { base: "pre_if_RPE", year: 2026 }
// or "rate_RPE"           → { base: "rate_RPE",   year: null }
function parseKey(key: string): { base: string; year: number | null } {
  const m = key.match(/^(.+)_(\d{4})$/)
  return m ? { base: m[1], year: parseInt(m[2]) } : { base: key, year: null }
}

// Human-readable label for a base key
const BASE_LABELS: Record<string, string> = {
  pre_if_RPE:  'Pre-IF Forming · RPE',
  pre_if_ME:   'Pre-IF Forming · ME',
  pre_if_Tech: 'Pre-IF Forming · Tech',
  if_RPE:      'IF Forming · RPE',
  if_ME:       'IF Forming · ME',
  if_Tech:     'IF Forming · Tech',
  dup_RPE:     'Duplicate Forming · RPE',
  dup_ME:      'Duplicate Forming · ME',
  dup_Tech:    'Duplicate Forming · Tech',
  scan_RPE:    'Scanning · RPE',
  scan_ME:     'Scanning · ME',
  scan_Tech:   'Scanning · Tech',
  cut_RPE:     'Cutting · RPE',
  cut_ME:      'Cutting · ME',
  cut_Tech:    'Cutting · Tech',
  unistrut_Tech: 'Unistrut · Tech',
}

function label(base: string) {
  return BASE_LABELS[base] ?? base
}

interface YearGrid { base: string; desc: string; values: Record<number, number | undefined> }

function buildYearGrid(constants: Constant[]): YearGrid[] {
  const map = new Map<string, YearGrid>()
  for (const c of constants) {
    const { base, year } = parseKey(c.key)
    if (year === null) continue
    if (!map.has(base)) map.set(base, { base, desc: c.description ?? '', values: {} })
    map.get(base)!.values[year] = c.value
  }
  return Array.from(map.values())
}

function flatConstants(constants: Constant[]) {
  return constants.filter(c => parseKey(c.key).year === null)
}

function CalcField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="field-dollar">
        <input type="number" min="0" step="0.01" value={value} onChange={e => onChange(e.target.value)} />
      </div>
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  )
}

// Material properties: density (g/cm³) and cost ($/kg)
// Update these values to match current supplier pricing
const MATERIAL_PROPS: Record<string, { density: number; costPerKg: number }> = {
  'AA-6061-0':       { density: 2.70, costPerKg: 3.50 },
  'AA-5052-0':       { density: 2.68, costPerKg: 4.00 },
  'AA-7075-0':       { density: 2.80, costPerKg: 6.00 },
  'Ti-6Al-4V sheet': { density: 4.43, costPerKg: 50.00 },
}
const MATERIAL_TYPES_LIST = Object.keys(MATERIAL_PROPS)

// Full frame sheet dimensions in mm — update to match your forming frame
const FRAME_WIDTH_MM  = 1200
const FRAME_HEIGHT_MM = 1200

function SheetCostCalculator() {
  return (
    <div style={{ marginBottom: 32 }}>
      <div className="section-heading" style={{ marginTop: 0, fontSize: 22 }}>Sheet Cost Calculator</div>
      <p style={{ fontSize: 13, color: 'var(--gray-500)', marginBottom: 16, lineHeight: 1.6 }}>
        The best way to estimate sheet cost is to look it up directly on{' '}
        <a href="https://www.ryerson.com/store/cart/" target="_blank" rel="noreferrer" style={{ color: 'var(--orange)', textDecoration: 'underline' }}>ryerson.com</a>.
        Search for a sheet that is <strong>144 × 60 inches</strong> in whatever thickness and alloy you need,
        then set the order quantity to <strong>10 sheets</strong> to get a representative per-sheet price — unless it is a small part with a low order quantity, in which case adjust accordingly.
      </p>

      <div style={{ marginTop: 24, paddingTop: 20, borderTop: '1px solid var(--gray-200)' }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gray-700)', marginBottom: 6 }}>Previous Quotes — Specialty Materials</div>
        <p style={{ fontSize: 13, color: 'var(--gray-500)', marginBottom: 14, lineHeight: 1.6 }}>
          For more rare materials, standard suppliers may not have pricing readily available. The following are real quotes we have received in the past as a reference point.
        </p>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: 'var(--gray-100)' }}>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontWeight: 600, color: 'var(--gray-600)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Material Type</th>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontWeight: 600, color: 'var(--gray-600)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Dimensions (T × W × L inches)</th>
              <th style={{ textAlign: 'right', padding: '8px 12px', fontWeight: 600, color: 'var(--gray-600)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Qty</th>
              <th style={{ textAlign: 'right', padding: '8px 12px', fontWeight: 600, color: 'var(--gray-600)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Price / Sheet</th>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontWeight: 600, color: 'var(--gray-600)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Supplier</th>
            </tr>
          </thead>
          <tbody>
            {[
              { material: 'Steel Sheet', supplier: 'Re-Steel', dims: '0.125 × 48.0 × 96', qty: 3, price: 5280 },
              { material: 'Steel Sheet', supplier: 'Re-Steel', dims: '0.125 × 35.0 × 105', qty: 3, price: 3500 },
              { material: '6061-O Aluminum', supplier: 'A. M. Castle & Co. — West US', dims: '0.160 × 60 × 144', qty: 120, price: 549.20 },
              { material: '6061-O Aluminum', supplier: 'A. M. Castle & Co. — West US', dims: '0.190 × 60 × 144', qty: 107, price: 683.33 },
            ].map((row, i) => (
              <tr key={i} style={{ borderBottom: '1px solid var(--gray-200)' }}>
                <td style={{ padding: '9px 12px', color: 'var(--gray-700)', fontWeight: 500 }}>{row.material}</td>
                <td style={{ padding: '9px 12px', color: 'var(--gray-600)', fontFamily: 'monospace', fontSize: 12 }}>{row.dims}"</td>
                <td style={{ padding: '9px 12px', color: 'var(--gray-600)', textAlign: 'right' }}>{row.qty}</td>
                <td style={{ padding: '9px 12px', color: 'var(--gray-700)', fontWeight: 600, textAlign: 'right' }}>${row.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                <td style={{ padding: '9px 12px', color: 'var(--gray-600)' }}>{row.supplier}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

const S: React.CSSProperties = { fontSize: 13, color: 'var(--gray-600)', lineHeight: 1.7 }
const SH: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--gray-700)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6, marginTop: 20 }
const ROW = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
    <span style={{ ...S, fontWeight: 600, minWidth: 180 }}>{label}</span>
    <span style={S}>{value}</span>
  </div>
)

function HTCostCalculator() {
  return (
    <div style={{ marginBottom: 32 }}>
      <div className="section-heading" style={{ marginTop: 0, fontSize: 22 }}>HT Cost Context</div>

      <p style={S}>
        To figure out your cost, your goal is to figure out how many of your parts you can fit in the necessary oven.
        The salespeople at these suppliers will do the final calculation of what can fit, but if you want to get a close
        estimate by hand, the following information will allow this.
      </p>

      <p style={{ ...S, marginTop: 12 }}>
        <strong>Two notes on HT:</strong> Parts can nest but with at least 6" between any two points.
        Unistruts can interfere with your ability to nest.
      </p>

      {/* Solar Atmosphere */}
      <div style={{ marginTop: 28, paddingTop: 20, borderTop: '1px solid var(--gray-200)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--gray-700)' }}>Solar Atmosphere</span>
          <a href="https://solaratm.com/" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--orange)', textDecoration: 'underline' }}>solaratm.com</a>
        </div>
        <p style={S}>
          For materials sensitive to oxidation or other surface reactions at high temperatures, we send them here for vacuum heat treatment.
        </p>
        <p style={{ ...S, marginTop: 4 }}>
          <strong>Relevant materials:</strong> most steels (stainless, carbon, tool, etc.), Invar, titanium, superalloys (e.g. Inconel)
        </p>

        <div style={SH}>Larger Oven</div>
        <ROW label="Dimensions" value='60" × 60" × 288" L' />
        <ROW label="Spacing" value='6" apart when stacked' />
        <ROW label="Cost per run" value="$3,250 + $125/each + 7% energy surcharge" />
        <ROW label="Typical capacity" value="Up to 9 large parts (even if 12 would fit)" />

        <div style={SH}>Smaller Oven</div>
        <ROW label="Dimensions" value='54" × 54" × 144" L' />
        <ROW label="Spacing" value='6" apart when stacked' />
        <ROW label="Cost per run" value="$2,100 + $125/each + 7% energy surcharge (min. $2,225)" />

        <div style={SH}>Shipping & Lead Time</div>
        <ROW label="Lead time" value="8–10 days on PO (typically comes back sooner)" />
        <ROW label="Shipping" value="$200 each way ($400 total)" />
        <ROW label="Expedite — 5 business days" value="50% fee" />
        <ROW label="Expedite — 4 business days" value="100% fee" />
        <ROW label="Expedite — 3 business days" value="150% fee" />
      </div>

      {/* Newton Heat Treating */}
      <div style={{ marginTop: 28, paddingTop: 20, borderTop: '1px solid var(--gray-200)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--gray-700)' }}>Newton Heat Treating</span>
          <a href="https://www.newtonheattreating.com/" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: 'var(--orange)', textDecoration: 'underline' }}>newtonheattreating.com</a>
        </div>
        <p style={S}>
          For other materials we send them here for traditional heat treatment.
        </p>
        <p style={{ ...S, marginTop: 4 }}>
          <strong>Relevant materials:</strong> mostly aluminum
        </p>

        <div style={SH}>Oven</div>
        <ROW label="Dimensions" value='78" × 80" × 173.5"' />
        <ROW label="Cost per run" value="$505.30 + 10% environmental fee" />
        <ROW label="Typical capacity" value="4–6 parts depending on geometry" />

        <div style={SH}>Shipping & Lead Time</div>
        <ROW label="Lead time" value="8–10 days on PO (typically comes back sooner)" />
        <ROW label="Shipping" value="$200 per PO" />
        <ROW label="Expedite" value="$650" />
      </div>
    </div>
  )
}

const QUOTE_STATUSES = ['Open', 'Closed Won', 'Not Used'] as const

function quoteStatusPill(status: string): React.CSSProperties {
  const colors: Record<string, [string, string]> = {
    'Open':       ['rgba(255,153,0,0.12)', '#b46b00'],
    'Closed Won': ['#e6f4ea', '#256a3a'],
    'Not Used':   ['var(--gray-100)', 'var(--gray-500)'],
  }
  const [bg, fg] = colors[status] || ['var(--gray-100)', 'var(--gray-500)']
  return { fontSize: 10, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: fg, background: bg, borderRadius: 4, padding: '2px 6px', whiteSpace: 'nowrap' }
}

export default function Home() {
  type Filter = 'all' | 'Open' | 'Closed Won' | 'Not Used' | 'Archived'
  const location = useLocation()
  const initialSection = (): Section => {
    const s = new URLSearchParams(location.search).get('section')
    if (s === 'helpers' || s === 'devtools' || s === 'readme' || s === 'projectcode' || s === 'releases' || s === 'admin') return s
    return 'projects'
  }
  const [section, setSection]   = useState<Section>(initialSection)
  const [projects, setProjects] = useState<Project[]>([])
  const [archivedProjects, setArchivedProjects] = useState<Project[]>([])
  const [archivedLoaded, setArchivedLoaded] = useState(false)
  const [constants, setConstants] = useState<Constant[]>([])
  const [laborSets, setLaborSets] = useState<{
    labor_sets: Record<string, Record<string, Record<number, Record<string, number>>>>;
    part_sets: Record<string, Record<string, unknown>>;
    project_hours: Record<string, Record<number, number>>;
    robot_improvement: Record<string, Record<number, number>>;
    trial_reduction: Record<number, number>;
  } | null>(null)
  const [loading, setLoading]   = useState(true)
  const [showNew, setShowNew]       = useState(false)
  const [newName, setNewName]       = useState('')
  const [newModel, setNewModel]     = useState<'parts' | 'lease'>('parts')
  const [creating, setCreating]     = useState(false)
  const [openMenu, setOpenMenu]     = useState<number | null>(null)
  const [duplicating, setDuplicating] = useState<number | null>(null)
  const [deleting, setDeleting]     = useState<number | null>(null)
  const [ownerEdit, setOwnerEdit]   = useState<Project | null>(null)
  const [filter, setFilter]         = useState<Filter>('all')
  // Field-scoped filter menu (combinable).
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [fName, setFName]       = useState('')
  const [fCode, setFCode]       = useState('')
  const [fAccount, setFAccount] = useState('')
  const [fCreator, setFCreator] = useState('')
  const { me, isAdmin, adminMode, setAdminMode, acknowledgeVersion, logout } = useUser()
  const [profileOpen, setProfileOpen] = useState(false)
  const [users, setUsers] = useState<AppUser[] | null>(null)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  // A new update is unseen until THIS user acknowledges the current version (per-user, server-side).
  const hasUnseenUpdate = !!me && me.acknowledged_version !== CURRENT_VERSION
  const acknowledgeUpdate = () => acknowledgeVersion(CURRENT_VERSION)
  const navigate = useNavigate()

  // Viewing the Release Notes counts as acknowledging the current version.
  useEffect(() => {
    if (section === 'releases' && hasUnseenUpdate) acknowledgeUpdate()
  }, [section, hasUnseenUpdate])

  // Admin: load the user roster when entering the admin section.
  useEffect(() => {
    if (section === 'admin' && isAdmin) api.listUsers().then(setUsers).catch(() => setUsers([]))
  }, [section, isAdmin])

  useEffect(() => {
    const close = () => { setOpenMenu(null); setProfileOpen(false) }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])

  useEffect(() => {
    Promise.all([api.listProjects(), api.listConstants(), api.getLaborSets()])
      .then(([p, c, ls]) => { setProjects(p); setConstants(c); setLaborSets(ls) })
      .finally(() => setLoading(false))
  }, [])

  // Lazy-load the Archive tab the first time it's opened.
  useEffect(() => {
    if (filter === 'Archived' && !archivedLoaded) {
      api.listProjects(true).then(p => { setArchivedProjects(p); setArchivedLoaded(true) }).catch(() => {})
    }
  }, [filter, archivedLoaded])

  async function handleDuplicate(e: React.MouseEvent, id: number) {
    e.stopPropagation()
    setOpenMenu(null)
    setDuplicating(id)
    try {
      const copy = await api.duplicateProject(id)
      setProjects(prev => [copy, ...prev])
    } finally {
      setDuplicating(null)
    }
  }

  async function handleArchive(e: React.MouseEvent, id: number) {
    e.stopPropagation()
    setOpenMenu(null)
    setDeleting(id)
    try {
      await api.archiveProject(id)
      setProjects(prev => prev.filter(p => p.id !== id))
      setArchivedLoaded(false)   // refetch the Archive tab next time it opens
    } finally {
      setDeleting(null)
    }
  }

  async function handleRestore(e: React.MouseEvent, id: number) {
    e.stopPropagation()
    setOpenMenu(null)
    setDeleting(id)
    try {
      await api.unarchiveProject(id)
      setArchivedProjects(prev => prev.filter(p => p.id !== id))
      api.listProjects().then(setProjects).catch(() => {})
    } finally {
      setDeleting(null)
    }
  }

  async function handlePermanentDelete(e: React.MouseEvent, id: number) {
    e.stopPropagation()
    setOpenMenu(null)
    if (!window.confirm('Permanently delete this quote? This cannot be undone.')) return
    setDeleting(id)
    try {
      await api.deleteProject(id)
      setArchivedProjects(prev => prev.filter(p => p.id !== id))
    } finally {
      setDeleting(null)
    }
  }

  async function handleCreate() {
    if (!newName.trim()) return
    setCreating(true)
    try {
      const proj = await api.createProject({ name: newName.trim(), business_model: newModel })
      navigate(`/projects/${proj.id}`)
    } finally {
      setCreating(false)
    }
  }

  async function saveOwnerEdit(fields: { author_name: string; author_email: string; access_tag: string }) {
    if (!ownerEdit) return
    const updated = await api.updateProject(ownerEdit.id, { ...ownerEdit, ...fields })
    setProjects(prev => prev.map(p => (p.id === updated.id ? { ...p, ...updated } : p)))
    setOwnerEdit(null)
  }

  function fmt(d: string) {
    return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  }


  return (
    <div className="app-layout">
      {/* ── Sidebar ── */}
      <div className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo"><span>Quoter</span></div>
        </div>
        <nav className="sidebar-nav">
          <div
            className={`sidebar-item${section === 'projects' ? ' active' : ''}`}
            onClick={() => setSection('projects')}
          >
            <svg className="sidebar-item-icon" fill="currentColor" viewBox="0 0 20 20">
              <path d="M2 6a2 2 0 012-2h5l2 2h5a2 2 0 012 2v6a2 2 0 01-2 2H4a2 2 0 01-2-2V6z" />
            </svg>
            Quotes
          </div>
          <div
            className={`sidebar-item${section === 'projectcode' ? ' active' : ''}`}
            onClick={() => setSection('projectcode')}
          >
            <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 8l-3 2 3 2m6-4l3 2-3 2M11 5l-2 10" />
            </svg>
            Billing Code
          </div>
          <div
            className={`sidebar-item${section === 'devtools' ? ' active' : ''}`}
            onClick={() => setSection('devtools')}
          >
            <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
            </svg>
            Process Constants
          </div>
          <div
            className={`sidebar-item${section === 'helpers' ? ' active' : ''}`}
            onClick={() => setSection('helpers')}
          >
            <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 2a7 7 0 100 14A7 7 0 009 2zm0 11v-1m0-3a1 1 0 01-1-1V7a1 1 0 012 0v2a1 1 0 01-1 1z" />
            </svg>
            Estimation Context
          </div>
          <div className="sidebar-divider" style={{ marginTop: 'auto' }} />
          <div
            className={`sidebar-item${section === 'readme' ? ' active' : ''}`}
            onClick={() => setSection('readme')}
          >
            <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 4H5a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M13 4h4v4M10 10l7-7" />
            </svg>
            Read Me
          </div>
          <div
            className={`sidebar-item${section === 'releases' ? ' active' : ''}`}
            onClick={() => setSection('releases')}
          >
            <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 5a2 2 0 012-2h8a2 2 0 012 2v12l-6-3-6 3V5z" />
            </svg>
            Release Notes
            {hasUnseenUpdate && (
              <span
                title="New update — click to view"
                style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--orange, #FF9900)', marginLeft: 6, flexShrink: 0 }}
              />
            )}
            <span
              style={{
                marginLeft: 'auto',
                fontSize: 11,
                fontWeight: 600,
                color: hasUnseenUpdate ? '#fff' : 'var(--gray-500)',
                background: hasUnseenUpdate ? 'var(--orange, #FF9900)' : 'var(--gray-100)',
                borderRadius: 6,
                padding: '1px 6px',
              }}
            >
              v{CURRENT_VERSION}
            </span>
          </div>
          {adminMode && (
            <div
              className={`sidebar-item${section === 'admin' ? ' active' : ''}`}
              onClick={() => setSection('admin')}
            >
              <svg className="sidebar-item-icon" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 2l6 3v5c0 4-2.7 6.5-6 8-3.3-1.5-6-4-6-8V5l6-3z" />
              </svg>
              Admin
            </div>
          )}
        </nav>

        {/* ── Profile (bottom-left) ── */}
        <div className="sidebar-profile" style={{ position: 'relative', borderTop: '1px solid var(--gray-200)', padding: 10 }}>
          {profileOpen && me && (
            <div
              onClick={e => e.stopPropagation()}
              style={{
                position: 'absolute', bottom: 'calc(100% - 2px)', left: 10, right: 10,
                background: 'var(--surface, #fff)', border: '1px solid var(--gray-200)',
                borderRadius: 10, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', padding: 14, marginBottom: 6,
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700 }}>{me.display_name}</div>
              <div style={{ fontSize: 12, color: 'var(--gray-500)', marginBottom: 10, wordBreak: 'break-all' }}>{me.email}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <span style={{ fontSize: 11, color: 'var(--gray-500)' }}>Permission:</span>
                <span style={{ fontSize: 11, fontWeight: 600, background: 'var(--gray-100)', borderRadius: 5, padding: '1px 7px' }}>
                  {me.is_admin ? 'Admin' : 'User'} · sees {me.access_scope === 'all' ? 'all quotes' : me.access_scope}
                </span>
              </div>
              {isAdmin && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '12px 0', cursor: 'pointer' }}>
                  <input type="checkbox" checked={adminMode} onChange={e => setAdminMode(e.target.checked)} />
                  Admin mode
                </label>
              )}
              <button
                onClick={logout}
                style={{
                  width: '100%', marginTop: 6, background: 'none', border: '1px solid var(--gray-300)',
                  borderRadius: 8, padding: '7px 0', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: 'var(--gray-700)',
                }}
              >
                Log out
              </button>
            </div>
          )}
          <div
            onClick={e => { e.stopPropagation(); setProfileOpen(o => !o) }}
            style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: 6, borderRadius: 8 }}
          >
            <div style={{
              width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
              background: me?.is_admin ? 'var(--orange, #FF9900)' : 'var(--gray-400)', color: '#fff',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700,
            }}>
              {(me?.display_name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {me ? me.display_name : 'Signing in…'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--gray-500)' }}>
                {me?.is_admin ? (adminMode ? 'Admin mode' : 'Admin') : 'User'}
              </div>
            </div>
            <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="var(--gray-400)" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 8l4 4 4-4" />
            </svg>
          </div>
        </div>
      </div>

      {/* ── Main ── */}
      <div className="main-content">
        {hasUnseenUpdate && !bannerDismissed && section !== 'releases' && (
          <div
            style={{
              display: 'flex', alignItems: 'center', gap: 12,
              background: 'var(--orange-soft, #fff3e0)',
              border: '1px solid var(--orange, #FF9900)',
              borderRadius: 10, padding: '12px 16px', margin: '0 0 20px',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="var(--orange, #FF9900)" strokeWidth="1.6" style={{ flexShrink: 0 }}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 2a5 5 0 015 5v3l1.5 2.5H3.5L5 10V7a5 5 0 015-5zM8 16a2 2 0 004 0" />
            </svg>
            <div style={{ flex: 1, fontSize: 14, color: 'var(--gray-800, #333)' }}>
              <strong>Quoter was updated to v{CURRENT_VERSION}.</strong> See what changed in this release.
            </div>
            <button
              onClick={() => { acknowledgeUpdate(); setSection('releases') }}
              style={{
                background: 'var(--orange, #FF9900)', color: '#fff', border: 'none',
                borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', flexShrink: 0,
              }}
            >
              View updates
            </button>
            <button
              onClick={() => { setBannerDismissed(true); acknowledgeUpdate() }}
              aria-label="Dismiss"
              title="Dismiss"
              style={{ background: 'none', border: 'none', color: 'var(--gray-500)', fontSize: 20, lineHeight: 1, cursor: 'pointer', padding: '0 4px', flexShrink: 0 }}
            >
              ×
            </button>
          </div>
        )}
        {section === 'projects' && (
          <div className="home-page">
            <div className="home-header">
              <div>
                <div className="home-title">Quotes</div>
                <div className="home-subtitle">Select a quote or create a new one</div>
              </div>
              <button className="btn-primary" onClick={() => { setNewName(''); setNewModel('parts'); setShowNew(true) }}>
                <svg width="14" height="14" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
                New Quote
              </button>
            </div>

            {/* Status tabs + field filter menu */}
            <div style={{ display: 'flex', gap: 4, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              {(['all', 'Open', 'Closed Won', 'Not Used', 'Archived'] as Filter[]).map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  style={{
                    padding: '6px 14px', borderRadius: 6, border: '1px solid',
                    fontSize: 13, fontWeight: 500, cursor: 'pointer',
                    borderColor: filter === f ? 'var(--orange)' : 'var(--gray-200)',
                    background: filter === f ? 'var(--orange)' : 'var(--white)',
                    color: filter === f ? '#fff' : 'var(--gray-600)',
                  }}
                >
                  {f === 'all' ? 'All' : f}
                </button>
              ))}
              {(() => {
                const active = [fName, fCode, fAccount, fCreator].filter(v => v.trim()).length
                return (
                  <button onClick={() => setFiltersOpen(o => !o)} style={{
                    marginLeft: 'auto', padding: '6px 14px', borderRadius: 6, border: '1px solid',
                    fontSize: 13, fontWeight: 500, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
                    borderColor: active || filtersOpen ? 'var(--orange)' : 'var(--gray-200)',
                    background: active ? 'rgba(255,153,0,0.10)' : 'var(--white)', color: 'var(--gray-700)',
                  }}>
                    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 5h14M6 10h8M9 15h2" strokeLinecap="round" /></svg>
                    Filters{active ? ` (${active})` : ''}
                  </button>
                )
              })()}
            </div>

            {filtersOpen && (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: '14px 16px', border: '1px solid var(--gray-200)', borderRadius: 10, marginBottom: 16, background: 'var(--gray-50, #f9f9f9)' }}>
                {([
                  ['Quote name', fName, setFName],
                  ['Billing code', fCode, setFCode],
                  ['Account name', fAccount, setFAccount],
                  ['Created by', fCreator, setFCreator],
                ] as [string, string, (v: string) => void][]).map(([label, val, setter]) => (
                  <div key={label} style={{ flex: '1 1 160px', minWidth: 140 }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--gray-500)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>{label}</div>
                    <input value={val} onChange={e => setter(e.target.value)} placeholder={`Filter by ${label.toLowerCase()}…`}
                      style={{ width: '100%', boxSizing: 'border-box', border: '1px solid var(--gray-300)', borderRadius: 6, padding: '7px 9px', fontSize: 13, outline: 'none' }} />
                  </div>
                ))}
                {[fName, fCode, fAccount, fCreator].some(v => v.trim()) && (
                  <button onClick={() => { setFName(''); setFCode(''); setFAccount(''); setFCreator('') }}
                    style={{ alignSelf: 'flex-end', fontSize: 12, fontWeight: 600, color: 'var(--orange, #d97800)', background: 'none', border: 'none', cursor: 'pointer', padding: '7px 4px' }}>
                    Clear
                  </button>
                )}
              </div>
            )}

            {loading && <div className="loading">Loading…</div>}

            {!loading && (() => {
              const has = (field: string | null | undefined, q: string) =>
                !q.trim() || (field || '').toLowerCase().includes(q.trim().toLowerCase())
              const archivedView = filter === 'Archived'
              const source = archivedView ? archivedProjects : projects
              const visible = source.filter(p =>
                (archivedView || filter === 'all' || p.quote_status === filter) &&
                (has(p.name, fName) || has(p.serial, fName)) &&
                has(p.project_code, fCode) &&
                has(p.code_customer, fAccount) &&
                has(p.author_name, fCreator)
              )
              if (visible.length === 0) return (
                <div className="empty-state">
                  <div className="empty-state-icon">{archivedView ? '🗄️' : '📋'}</div>
                  <div className="empty-state-title">{archivedView ? 'No archived quotes' : (projects.length === 0 ? 'No quotes yet' : `No ${filter} quotes`)}</div>
                  <div>{archivedView ? 'Archived quotes show up here and can be restored.' : (projects.length === 0 ? 'Create your first quote to get started.' : 'Switch the filter to see other quotes.')}</div>
                </div>
              )
              return (
                <div className="project-grid">
                  {visible.map(p => (
                    <div key={p.id} className="project-card" onClick={() => navigate(`/projects/${p.id}`)}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginBottom: 10 }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--gray-400)', letterSpacing: '0.04em', fontFamily: 'monospace', marginBottom: 2 }}>{p.serial || `M-${String(p.id).padStart(4, '0')}`}</div>
                          <div className="project-card-name" style={{ marginBottom: 0 }}>{p.name}</div>
                          {(p.code_customer || p.code_project_name) && (
                            <div style={{ fontSize: 12, color: 'var(--gray-500)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {[p.code_customer, p.code_project_name].filter(Boolean).join(' : ')}
                            </div>
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
                          <div style={quoteStatusPill(p.quote_status || 'Open')}>{p.quote_status || 'Open'}</div>
                          <div style={{ position: 'relative' }}>
                            <button
                              onClick={e => { e.stopPropagation(); setOpenMenu(openMenu === p.id ? null : p.id) }}
                              style={{ background: 'none', border: 'none', borderRadius: 5, padding: '2px 6px', cursor: 'pointer', color: 'var(--gray-400)', fontSize: 18, lineHeight: 1, display: 'flex', alignItems: 'center' }}
                            >
                              {(duplicating === p.id || deleting === p.id) ? '…' : '⋮'}
                            </button>
                            {openMenu === p.id && (
                              <div
                                onClick={e => e.stopPropagation()}
                                style={{ position: 'absolute', top: '100%', right: 0, marginTop: 4, background: '#fff', border: '1px solid var(--gray-200)', borderRadius: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.10)', zIndex: 100, minWidth: 160, overflow: 'hidden' }}
                              >
                                {archivedView ? (
                                  <>
                                    <button
                                      onClick={e => handleRestore(e, p.id)}
                                      style={{ width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: '#256a3a', display: 'flex', alignItems: 'center', gap: 8 }}
                                      onMouseEnter={e => (e.currentTarget.style.background = '#e6f4ea')}
                                      onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                                    >
                                      <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path d="M3 7v6h6"/><path d="M3 13a9 9 0 1 0 3-7.7L3 8"/></svg>
                                      Restore
                                    </button>
                                    {isAdmin && (
                                      <>
                                        <div style={{ height: 1, background: 'var(--gray-200)' }} />
                                        <button
                                          onClick={e => handlePermanentDelete(e, p.id)}
                                          style={{ width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: '#c0392b', display: 'flex', alignItems: 'center', gap: 8 }}
                                          onMouseEnter={e => (e.currentTarget.style.background = '#fff5f5')}
                                          onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                                        >
                                          <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                                          Delete permanently
                                        </button>
                                      </>
                                    )}
                                  </>
                                ) : (
                                  <>
                                    {isAdmin && (
                                      <>
                                        <button
                                          onClick={e => { e.stopPropagation(); setOpenMenu(null); setOwnerEdit(p) }}
                                          style={{ width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: 'var(--gray-600)', display: 'flex', alignItems: 'center', gap: 8 }}
                                          onMouseEnter={e => (e.currentTarget.style.background = 'var(--gray-100)')}
                                          onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                                        >
                                          <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="8" r="3.2"/><path d="M5 20c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5"/></svg>
                                          Owner & access
                                        </button>
                                        <div style={{ height: 1, background: 'var(--gray-200)' }} />
                                      </>
                                    )}
                                    <button
                                      onClick={e => handleDuplicate(e, p.id)}
                                      style={{ width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: 'var(--gray-600)', display: 'flex', alignItems: 'center', gap: 8 }}
                                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--gray-100)')}
                                      onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                                    >
                                      <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                                      Duplicate
                                    </button>
                                    <div style={{ height: 1, background: 'var(--gray-200)' }} />
                                    <button
                                      onClick={e => handleArchive(e, p.id)}
                                      style={{ width: '100%', padding: '10px 14px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 13, color: 'var(--gray-600)', display: 'flex', alignItems: 'center', gap: 8 }}
                                      onMouseEnter={e => (e.currentTarget.style.background = 'var(--gray-100)')}
                                      onMouseLeave={e => (e.currentTarget.style.background = 'none')}
                                    >
                                      <svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><rect x="2" y="4" width="20" height="4" rx="1"/><path d="M4 8v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V8"/><path d="M9 12h6"/></svg>
                                      Archive
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 20, marginBottom: 12 }}>
                        {(p.business_model === 'lease'
                          ? [
                              ['Deployed Cells', p.lease_cell_count ?? 0],
                              ['Total Price', p.quoted_price != null ? p.quoted_price.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : '—'],
                            ]
                          : [
                              ['Assemblies', p.quantity_of_assemblies],
                              ['Unique Parts', p.parts_count ?? 0],
                              ['Total Price', p.quoted_price != null ? p.quoted_price.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : '—'],
                            ]
                        ).map(([label, value]) => (
                          <div key={String(label)}>
                            <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--gray-400)', marginBottom: 2 }}>{label}</div>
                            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--gray-700)' }}>{value}</div>
                          </div>
                        ))}
                      </div>
                      <div className="project-card-meta">
                        <span>{p.author_name ? `By ${p.author_name}` : 'By —'}</span>
                        {p.pricing_stale
                          ? <span title="This quote uses older pricing — open it to review or refresh" style={{ color: 'var(--orange, #FF9900)', fontWeight: 600 }}>Outdated pricing</span>
                          : <span>Updated {fmt(p.updated_at)}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })()}
          </div>
        )}

        {section === 'devtools' && (
          <div className="home-page">
            <div className="home-header">
              <div>
                <div className="home-title">Process Constants</div>
                <div className="home-subtitle">Read-only view of stored data</div>
              </div>
            </div>

            {/* Projects table */}
            <div className="section-heading" style={{ marginTop: 0 }}>All Quotes</div>
            {loading && <div className="loading">Loading…</div>}
            {!loading && (
              <div className="quote-section" style={{ marginBottom: 32 }}>
                <table className="quote-table">
                  <thead>
                    <tr>
                      <th>Serial</th>
                      <th>ID</th>
                      <th>Name</th>
                      <th>Assemblies</th>
                      <th>Margin</th>
                      <th>Year</th>
                      <th>Created</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projects.length === 0 && (
                      <tr><td colSpan={8} style={{ color: 'var(--gray-400)', textAlign: 'center' }}>No quotes yet</td></tr>
                    )}
                    {projects.map(p => (
                      <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/projects/${p.id}`)}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{p.serial || `M-${String(p.id).padStart(4, '0')}`}</td>
                        <td style={{ color: 'var(--gray-400)', fontFamily: 'monospace' }}>{p.id}</td>
                        <td style={{ fontWeight: 600 }}>{p.name}</td>
                        <td>{p.quantity_of_assemblies}</td>
                        <td>{(p.internal_margin * 100).toFixed(0)}%</td>
                        <td>{p.year_of_execution}</td>
                        <td>{fmt(p.created_at)}</td>
                        <td>{fmt(p.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Constants Database */}
            <div className="section-heading">Constants Database</div>
            {!loading && laborSets && (() => {
              const flat  = flatConstants(constants)
              const getC  = (key: string)                => constants.find(c => c.key === key)?.value ?? 0

              const OPS = ['pre_if_forming', 'if_forming', 'dup_forming', 'first_scan', 'dup_scan', 'first_cut', 'dup_cut']
              const OP_LABELS: Record<string, string> = {
                pre_if_forming: 'Forming — Pre-IF',
                if_forming:     'Forming — IF',
                dup_forming:    'Forming — Duplicate',
                first_scan:     'Scanning — First',
                dup_scan:       'Scanning — Duplicate',
                first_cut:      'Cutting — First',
                dup_cut:        'Cutting — Duplicate',
              }
              const ROLES = ['RPE', 'ME', 'Tech']
              const SET_LABELS: Record<string, string> = { formed_parts: 'Formed Parts', custom_auto: 'Custom Auto' }

              const divider = (label: string) => (
                <tr key={label}>
                  <td colSpan={2 + YEARS.length} style={{ background: 'var(--gray-100)', fontSize: 10, fontWeight: 700, color: 'var(--gray-400)', letterSpacing: '0.06em', textTransform: 'uppercase', padding: '6px 16px' }}>
                    {label}
                  </td>
                </tr>
              )

              return (
                <>
                  {Object.entries(laborSets.labor_sets ?? laborSets).map(([setKey, setData]) => {
                    const ph = ((laborSets.part_sets ?? {})[setKey] ?? {}) as Record<string, unknown>
                    const getPhYear = (key: string, yr: number): number => {
                      const v = ph[key]
                      if (v && typeof v === 'object') return (v as Record<string, number>)[String(yr)] ?? 0
                      return typeof v === 'number' ? v : 0  // flat scalar → same value every year
                    }

                    return (
                      <div key={setKey} style={{ marginBottom: 28 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gray-400)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                          {SET_LABELS[setKey] ?? setKey}
                        </div>
                        <div className="quote-section">
                          <table className="quote-table">
                            <thead>
                              <tr>
                                <th>Item</th>
                                <th>Role</th>
                                {YEARS.map(y => <th key={y} className="right">{y}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {/* Operation Level */}
                              {divider('Operation Level')}
                              {OPS.flatMap(op => ROLES.map(role => (
                                <tr key={`${op}-${role}`}>
                                  <td style={{ color: role !== 'RPE' ? 'transparent' : undefined }}>{role === 'RPE' ? (OP_LABELS[op] ?? op) : ''}</td>
                                  <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>{role}</td>
                                  {YEARS.map(y => (
                                    <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                      {fmtVal((setData[op]?.[y] as Record<string, number>)?.[role] ?? 0)}
                                    </td>
                                  ))}
                                </tr>
                              )))}
                              {(['forming', 'scanning', 'cutting'] as const).map(cat => (
                                <tr key={`robot_${cat}`}>
                                  <td style={{ color: cat !== 'forming' ? 'transparent' : undefined }}>
                                    {cat === 'forming' ? 'Robot Time Improvement' : ''}
                                  </td>
                                  <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>{cat.charAt(0).toUpperCase() + cat.slice(1)}</td>
                                  {YEARS.map(y => (
                                    <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                      {fmtVal(laborSets.robot_improvement?.[cat]?.[y] ?? 1)}
                                    </td>
                                  ))}
                                </tr>
                              ))}

                              {/* Part Level */}
                              {divider('Part Level')}
                              {([
                                { label: 'Prep for Shipping', role: 'Tech',     key: 'palletize_tech', scope: 'Every part' },
                                { label: 'Unistrut',          role: 'Tech',     key: 'unistrut_tech',  scope: 'Every part' },
                              ] as { label: string; role: string; key: string; scope: string }[]).map(row => (
                                <tr key={row.key}>
                                  <td>{row.label} <span style={{ fontSize: 11, color: 'var(--gray-400)', fontWeight: 400 }}>— {row.scope}</span></td>
                                  <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>{row.role}</td>
                                  {YEARS.map(y => <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>{fmtVal(getPhYear(row.key, y))}</td>)}
                                </tr>
                              ))}
                              {([
                                { label: 'Purchaser Setup',    role: 'Purchaser', key: 'purchaser_setup',    scope: 'First part only' },
                                { label: 'PM Setup',           role: 'PM',        key: 'pm_setup',           scope: 'First part only' },
                                { label: 'Purchaser Overhead', role: 'Purchaser', key: 'purchaser_overhead', scope: 'Every part' },
                                { label: 'PM Overhead',        role: 'PM',        key: 'pm_overhead',        scope: 'Every part' },
                              ] as { label: string; role: string; key: string; scope: string }[]).map(row => (
                                <tr key={row.key}>
                                  <td>{row.label} <span style={{ fontSize: 11, color: 'var(--gray-400)', fontWeight: 400 }}>— {row.scope}</span></td>
                                  <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>{row.role}</td>
                                  {YEARS.map(y => <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>{fmtVal(getPhYear(row.key, y))}</td>)}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )
                  })}

                  {/* Project Level — global, not set-specific */}
                  <div style={{ marginBottom: 28 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gray-400)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                      Project Level
                    </div>
                    <div className="quote-section">
                      <table className="quote-table">
                        <thead>
                          <tr>
                            <th>Item</th>
                            <th>Role</th>
                            {YEARS.map(y => <th key={y} className="right">{y}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {divider('Project Level — First assembly only')}
                          {([
                            { label: 'Purchaser Overhead', role: 'Purchaser', key: 'purchaser' },
                            { label: 'PM Overhead',        role: 'PM',        key: 'pm' },
                          ] as { label: string; role: string; key: string }[]).map(row => (
                            <tr key={row.key}>
                              <td>{row.label}</td>
                              <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>{row.role}</td>
                              {YEARS.map(y => (
                                <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                  {fmtVal(laborSets.project_hours?.[row.key]?.[y] ?? 0)}
                                </td>
                              ))}
                            </tr>
                          ))}
                          <tr>
                            <td>Trial Reduction <span style={{ fontSize: 11, color: 'var(--gray-400)', fontWeight: 400 }}>— Pre-IF &amp; IF procedures × factor, rounded up</span></td>
                            <td style={{ color: 'var(--gray-400)', fontSize: 12 }}>multiplier</td>
                            {YEARS.map(y => (
                              <td key={y} className="right" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                {fmtVal(laborSets.trial_reduction?.[y] ?? 1)}
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Hourly Rates — global, not set-specific */}
                  <div style={{ marginBottom: 28 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gray-400)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 8 }}>
                      Hourly Rates
                    </div>
                    <div className="quote-section">
                      <table className="quote-table">
                        <thead><tr><th>Role / Cell</th><th className="right">$/hr</th></tr></thead>
                        <tbody>
                          {flat.filter(c => c.key.startsWith('rate_')).map(c => {
                            const isRobot = ['rate_Small', 'rate_Medium', 'rate_Large'].includes(c.key)
                            return (
                              <tr key={c.key}>
                                <td>{c.description ?? c.key}</td>
                                <td className="right" style={isRobot ? { fontFamily: 'monospace', fontWeight: 600 } : { color: 'var(--gray-400)', fontStyle: 'italic' }}>
                                  {isRobot ? fmtVal(c.value) : 'private'}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )
            })()}
          </div>
        )}

        {section === 'readme' && (
          <div className="home-page" style={{ maxWidth: 740 }}>
            <div className="home-header" style={{ marginBottom: 8 }}>
              <div>
                <div className="home-title">How Quoting Works</div>
                <div className="home-subtitle">A plain-language overview of the math behind every quote</div>
              </div>
            </div>

            {/* ── This Tool and Its Future ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>This Tool and Its Future</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                This tool is built around two inputs that mirror the way we internally talk about the difficulty of making a part: <strong>how long the robot will run</strong> and <strong>how many trials it will take</strong> to reach the customer's requirements. The hard part about using this tool well is getting an accurate run time estimate.
              </p>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75, marginTop: 12 }}>
                We will support you in this going forward. The first step is putting an accurate run time estimator into Architect — shortening the path from a skirted part to a reliable run time estimate. After that we will ship an improved auto-skirter so you can go all the way from a metric surface to a run time with minimal manual work. Eventually we may look at providing an estimator based only on the metric surface geometry.
              </p>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75, marginTop: 12 }}>
                The reason we are doing it in this order is that the forming settings an RPE chooses — things like layer height — can have an enormous impact on run time. Estimating directly from surface area or other simplified geometry assumptions doesn't work reliably given how much those choices matter.
              </p>
            </div>

            {/* ── First Part vs Duplicate ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>First Part vs Duplicate</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                One of the most important things this tool does is separate the cost of making the <strong>first deliverable part</strong> from the cost of <strong>duplicating it</strong>. This reflects a real pattern in how we work: it takes time and material to find the right recipe for a part, but once we have it the robots are repeatable and can duplicate their results with minimal human involvement.
              </p>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75, marginTop: 12 }}>
                We only stop IF trials when we have the recipe we want to duplicate — which means the last IF run <em>is</em> the first deliverable part. Take a customer who wants 5 parts and where you expect 5 pre-IF and 5 IF trials: you'd need to form <strong>14 sheets of metal</strong>. After 10 trial procedures you have made one finished part. You then duplicate that 4 more times. All 10 trial procedures are priced into the "first part" cost; the remaining 4 are priced as duplicates.
              </p>
            </div>

            {/* ── How This Tool Works ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>How This Tool Works</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                This is a <strong>cost-plus tool</strong>. We estimate our costs and add a margin to arrive at a price. Costs are broken into three buckets: <strong>labor</strong>, <strong>robot time</strong>, and <strong>parts and other</strong>.
              </p>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75, marginTop: 12 }}>
                You provide the robot hours. For labor, we have hard-coded the number of hours each role — RPE, ME, and Technician — is involved at each step, based on estimates from team managers and product. For example, a pre-IF forming procedure currently carries <strong>2 hrs of RPE time, 1 hr of ME time, and 1.5 hrs of Technician time</strong> per sheet of metal run. Those hours are multiplied by each role's hourly rate to get the labor cost for that procedure.
              </p>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75, marginTop: 12 }}>
                There are also overhead labor costs that aren't tied to a single procedure — things like Project Manager coordination, Purchaser sourcing, and unistrut fixturing setup. These are added on top of the per-procedure costs.
              </p>
            </div>

            {/* ── Improvement ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>Improvement Over Time</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                To capture our expected product improvements in pricing, we have estimates for how much labor per person will decrease year-over-year and how much faster the robots will form. These factors are applied automatically when you select a future year of execution. The underlying values are visible in the <strong>Process Constants</strong> tab. Labor reductions come from better tooling that removes manual steps or speeds up each person's process.
              </p>
            </div>

            {/* ── Margin ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>Margin</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                We draw a distinction between <strong>internal work</strong> and <strong>outside service providers (OSP)</strong>. We typically charge a <strong>70% margin</strong> on our own labor and robot time. For work done by someone else — heat treatment, external post-processing, purchased parts — we charge a <strong>10% margin</strong>, which covers our coordination effort. The tool applies these separately so the blended margin reflects the actual mix of internal and external costs on each project.
              </p>
            </div>

            {/* ── Edge Factory (subscription / purchase) rules ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>Edge Factory Quotes (Cell Subscription &amp; Purchase)</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                Alongside selling parts, the tool quotes <strong>Edge Factory</strong> deals — leasing or buying RoboCraftsman cells. When you create a quote you choose a business model, and the inputs and pricing follow these rules:
              </p>
              <ul style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.8, marginTop: 10, paddingLeft: 20 }}>
                <li><strong>Two models.</strong> <strong>Cell Subscription</strong> (default) is an annual price per cell that <em>includes</em> cell maintenance. <strong>Cell Purchase</strong> is a one-time purchase price per cell plus a <strong>mandatory annual Cell Maintenance</strong> line.</li>
                <li><strong>Graduated cell pricing.</strong> The per-cell rate steps down as the total cell count crosses brackets (1–5, 6–10, 11–15, 16–20, 21–25, 26+). Each bracket's rate applies only to the cells that fall in it — like tax brackets (e.g. 23 cells = 5 at the 1–5 rate + 5 at 6–10 + …).</li>
                <li><strong>Installation &amp; Training.</strong> $103,000 one-time per cell (required per site). <strong>Manufacturing</strong> Installation &amp; Training is optional, priced per unit.</li>
                <li><strong>Dedicated Engineering Support.</strong> Ordered separately as units × years: <strong>RPE</strong> and <strong>ME</strong> at $309,000/unit/yr, and <strong>Manufacturing (weld/fab/fit-up)</strong> at $221,000/unit/yr.</li>
                <li><strong>Commitment.</strong> Minimum 3-year term.</li>
                <li><strong>Laser welding</strong> is an optional annual subscription per system.</li>
              </ul>
              <div style={{ background: 'var(--orange-soft, #fff3e0)', border: '1px solid var(--orange, #FF9900)', borderRadius: 10, padding: '12px 16px', marginTop: 12, fontSize: 13.5, color: 'var(--gray-800)', lineHeight: 1.7 }}>
                <strong>Required to download a quote.</strong> Every quote needs a <strong>Machina Vertical</strong> (Labs / Bellator / Rebellis) and a <strong>Billing Code</strong>. Edge Factory quotes additionally require <strong>at least 1 unit of ME or RPE support in Year 1</strong> (per site). Until these are set, the Download button stays disabled.
              </div>
            </div>

            {/* ── Serial numbers & verticals ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>Serial Numbers &amp; Verticals</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                Every quote is assigned a unique <strong>serial number</strong> (e.g. <strong>M-0012</strong>) when it's created, so it can be tracked and referenced. The <strong>Machina Vertical</strong> you pick sets the branding on the downloadable quote — the Machina logo for Labs, the Rebellis logo for Rebellis, and an orange "Bellator" mark for Bellator — and the customer name is pulled from the linked Billing Code.
              </p>
            </div>

            {/* ── Frozen snapshots ── */}
            <div style={{ marginBottom: 36 }}>
              <div className="section-heading" style={{ marginTop: 0, marginBottom: 6, fontSize: 16 }}>Quotes Are Frozen Snapshots</div>
              <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.75 }}>
                A quote is a <strong>frozen snapshot</strong>, not a live recalculation. Editing a quote's inputs, or a change to the underlying pricing, never silently changes an existing quote — instead it's flagged as <strong>out of date</strong>, and you click <strong>Update quote</strong> to regenerate it (the prior version is archived). This keeps quotes you've already sent stable.
              </p>
            </div>

            <div style={{ borderBottom: '1px solid var(--gray-200)', margin: '8px 0 36px' }} />

            {/* ── Kept reference sections ── */}
            {[
              {
                heading: 'Robot Types (Small / Medium / Large)',
                body: `The robot cell used for forming has its own hourly cost, which varies by size — a Large robot costs significantly more per hour than a Small one. This rate is applied to the effective robot hours (after the improvement factor) for every forming, scanning, and cutting operation across all trials and the production run. Current rates: Small (KR500, M900) $10.79/hr, Medium (KR1500, M1000) $13.69/hr, Large (M2000) $18.50/hr.`,
              },
              {
                heading: 'Sheet Material Cost',
                body: `Each trial and each production run consumes a sheet of raw material. You enter the cost per full frame sheet and how many parts fit per sheet — the tool divides to get the material cost per part per procedure. Sheet cost is included in every trial procedure and in the duplicate production run.`,
              },
              {
                heading: 'Heat Treatment and Post-Processing',
                body: `HT cost per part covers the heat treatment cycle. Post-processing captures any manual finishing work — sanding, welding, quality checks, and similar operations. These are split into internal labor and external vendor (OSP) costs. The first part carries an additional setup charge. All post-processing costs are added on top of robot and labor costs.`,
              },
              {
                heading: 'Unistrut Fixturing',
                body: `Some parts require a unistrut fixture to hold the sheet during forming. When the unistrut toggle is on, the tool adds Technician time for building and setting up the fixture. That time decreases year-over-year as fixturing becomes more standardized.`,
              },
              {
                heading: 'Fixed Overhead Per Part',
                body: `Every part carries a small fixed overhead regardless of complexity: Purchaser time to source materials and manage suppliers, and Project Manager time to coordinate the work. Both roles contribute a setup charge on the first part and a smaller recurring overhead on every duplicate.`,
              },
              {
                heading: 'Project-Level Costs',
                body: `On top of per-part costs, the project carries its own overhead. RPE time for splitting and DFM analysis (turning a full CAD model into individual formable surfaces) is a one-time charge on the first assembly. Assembly-level post-processing — welding, final QC, integration work — is charged on every assembly.`,
              },
            ].map(({ heading, body }) => (
              <div key={heading} style={{ marginBottom: 28 }}>
                <div className="section-heading" style={{ marginTop: 0, marginBottom: 6 }}>{heading}</div>
                <p style={{ fontSize: 14, color: 'var(--gray-600)', lineHeight: 1.7 }}>{body}</p>
              </div>
            ))}
          </div>
        )}

        {section === 'releases' && (
          <div className="home-page" style={{ maxWidth: 760 }}>
            <div className="home-header" style={{ marginBottom: 8 }}>
              <div>
                <div className="home-title">Release Notes</div>
                <div className="home-subtitle">Version history and what changed in each update · currently on v{CURRENT_VERSION}</div>
              </div>
            </div>
            <div style={{ borderBottom: '1px solid var(--gray-200)', margin: '8px 0 28px' }} />

            {RELEASES.map((rel, i) => (
              <div key={rel.version} style={{ display: 'flex', gap: 20, marginBottom: 32 }}>
                {/* timeline rail */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: 12 }}>
                  <div style={{ width: 12, height: 12, borderRadius: '50%', background: i === 0 ? 'var(--orange, #FF9900)' : 'var(--gray-300)', marginTop: 4 }} />
                  {i < RELEASES.length - 1 && <div style={{ flex: 1, width: 2, background: 'var(--gray-200)', marginTop: 4 }} />}
                </div>
                {/* content */}
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 16, fontWeight: 700 }}>v{rel.version}</span>
                    {i === 0 && (
                      <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--orange, #FF9900)', background: 'var(--orange-soft, #fff3e0)', borderRadius: 6, padding: '1px 7px' }}>
                        Latest
                      </span>
                    )}
                    <span style={{ fontSize: 13, color: 'var(--gray-500)' }}>{rel.title}</span>
                    <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--gray-400)' }}>
                      {new Date(rel.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>
                  {rel.summary && (
                    <p style={{ fontSize: 13.5, color: 'var(--gray-600)', lineHeight: 1.6, margin: '6px 0 10px' }}>{rel.summary}</p>
                  )}
                  <ul style={{ listStyle: 'none', padding: 0, margin: rel.summary ? 0 : '8px 0 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {rel.changes.map((c, j) => (
                      <li key={j} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        <span style={{ ...CHANGE_PILL[c.type], flexShrink: 0, fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', borderRadius: 5, padding: '2px 7px', marginTop: 1, minWidth: 62, textAlign: 'center' }}>
                          {CHANGE_LABEL[c.type]}
                        </span>
                        <span style={{ fontSize: 14, color: 'var(--gray-700)', lineHeight: 1.6 }}>{c.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        )}

        {section === 'admin' && isAdmin && (
          <div className="home-page" style={{ maxWidth: 900 }}>
            <div className="home-header" style={{ marginBottom: 8 }}>
              <div>
                <div className="home-title">Admin · Users & Access</div>
                <div className="home-subtitle">Everyone who has used the app, when they were last active, and which quotes they can see.</div>
              </div>
            </div>
            <div style={{ borderBottom: '1px solid var(--gray-200)', margin: '8px 0 20px' }} />
            <AdminUsersTable users={users} onChange={u => setUsers(u)} />
          </div>
        )}

        {section === 'helpers' && (
          <div className="home-page" style={{ maxWidth: 640 }}>
            <div className="home-header" style={{ marginBottom: 4 }}>
              <div>
                <div className="home-title">Estimation Context</div>
                <div className="home-subtitle">Information useful to estimating the costs associated with our process.</div>
              </div>
            </div>
            <div style={{ borderBottom: '1px solid var(--gray-200)', marginBottom: 40 }} />

            <SheetCostCalculator />
            <div style={{ borderBottom: '1px solid var(--gray-200)', margin: '32px 0 40px' }} />
            <HTCostCalculator />
          </div>
        )}

        {section === 'projectcode' && <ProjectCodeTab />}
      </div>

      {showNew && (
        <div className="modal-overlay" onClick={() => setShowNew(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div className="modal-title">New Quote</div>
            <div className="field">
              <label>Business model <span className="required">*</span></label>
              <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
                {([
                  ['parts', 'Selling parts', 'Quote formed parts & assemblies'],
                  ['lease', 'Edge Factory', 'Lease or buy RoboCraftsman cells & support'],
                ] as const).map(([val, title, sub]) => (
                  <div key={val} onClick={() => setNewModel(val)}
                    style={{
                      flex: 1, padding: '12px 14px', borderRadius: 10, cursor: 'pointer',
                      border: `1.5px solid ${newModel === val ? 'var(--orange, #FF9900)' : 'var(--gray-300)'}`,
                      background: newModel === val ? 'rgba(255,153,0,0.08)' : '#fff',
                    }}>
                    <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--gray-900)' }}>{title}</div>
                    <div style={{ fontSize: 12, color: 'var(--gray-500)', marginTop: 2 }}>{sub}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="field">
              <label>Quote Name <span className="required">*</span></label>
              <input
                autoFocus
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleCreate()}
                placeholder={newModel === 'lease' ? 'e.g. Acme Edge Factory Lease' : 'e.g. JASSM Fuel Tank'}
              />
            </div>
            <div className="modal-actions">
              <button className="btn-ghost" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="btn-primary" onClick={handleCreate} disabled={creating || !newName.trim()}>
                {creating ? 'Creating…' : 'Create Quote'}
              </button>
            </div>
          </div>
        </div>
      )}

      {ownerEdit && (
        <OwnerAccessModal project={ownerEdit} onCancel={() => setOwnerEdit(null)} onSave={saveOwnerEdit} />
      )}
    </div>
  )
}


// ── Admin: users & access ─────────────────────────────────────────────────────

function relTime(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso.replace(' ', 'T') + 'Z')  // SQLite stores UTC 'YYYY-MM-DD HH:MM:SS'
  const diff = (Date.now() - d.getTime()) / 1000
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function AccessEditor({ value, saving, onSave }: { value: string; saving: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => { setV(value) }, [value])
  const dirty = v.trim() !== value
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input
        value={v}
        onChange={e => setV(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && dirty) onSave(v) }}
        title="'all' = every quote; or a vertical tag / comma-separated tags"
        style={{ width: 130, fontSize: 13, padding: '3px 6px', border: '1px solid var(--gray-300)', borderRadius: 6 }}
      />
      {dirty && (
        <button onClick={() => onSave(v)} disabled={saving}
          style={{ fontSize: 12, fontWeight: 600, border: 'none', background: 'var(--orange, #FF9900)', color: '#fff', borderRadius: 6, padding: '4px 9px', cursor: 'pointer' }}>
          {saving ? '…' : 'Save'}
        </button>
      )}
    </div>
  )
}

function AdminUsersTable({ users, onChange }: { users: AppUser[] | null; onChange: (u: AppUser[]) => void }) {
  const [savingEmail, setSavingEmail] = useState<string | null>(null)
  if (users === null) return <div style={{ color: 'var(--gray-500)', fontSize: 14 }}>Loading users…</div>
  if (users.length === 0) return <div style={{ color: 'var(--gray-500)', fontSize: 14 }}>No users have accessed the app yet.</div>

  async function save(email: string, scope: string) {
    setSavingEmail(email)
    try {
      const updated = await api.setUserAccess(email, scope.trim() || 'all')
      onChange(users!.map(u => (u.email === email ? updated : u)))
    } finally {
      setSavingEmail(null)
    }
  }

  return (
    <div className="quote-section" style={{ overflowX: 'auto' }}>
      <table className="quote-table" style={{ minWidth: 720 }}>
        <thead>
          <tr>
            <th>Name</th><th>Email</th><th>Role</th>
            <th style={{ whiteSpace: 'nowrap' }}>Last active</th><th className="right">Visits</th><th>Can see</th>
          </tr>
        </thead>
        <tbody>
          {users.map(u => (
            <tr key={u.email}>
              <td style={{ whiteSpace: 'nowrap' }}>{u.display_name || '—'}</td>
              <td style={{ color: 'var(--gray-500)', wordBreak: 'break-word' }}>{u.email}</td>
              <td>{u.is_admin ? 'Admin' : 'User'}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{relTime(u.last_seen)}</td>
              <td className="right">{u.access_count}</td>
              <td><AccessEditor value={u.access_scope} saving={savingEmail === u.email} onSave={v => save(u.email, v)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function OwnerAccessModal({ project, onCancel, onSave }: {
  project: Project
  onCancel: () => void
  onSave: (f: { author_name: string; author_email: string; access_tag: string }) => Promise<void>
}) {
  const [authorName, setAuthorName]   = useState(project.author_name ?? '')
  const [authorEmail, setAuthorEmail] = useState(project.author_email ?? '')
  const [accessTag, setAccessTag]     = useState(project.access_tag ?? 'all')
  const [saving, setSaving]           = useState(false)

  async function submit() {
    setSaving(true)
    try {
      await onSave({ author_name: authorName.trim(), author_email: authorEmail.trim(), access_tag: accessTag.trim() || 'all' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="modal-title">Owner &amp; Access</div>
        <div style={{ fontSize: 13, color: 'var(--gray-500)', marginTop: -6, marginBottom: 14 }}>{project.name}</div>

        <div className="field">
          <label>Owner</label>
          <OwnerPicker email={authorEmail} onChange={(em, nm) => { setAuthorEmail(em); setAuthorName(nm) }} />
        </div>
        <div className="field">
          <label>Who can see this quote</label>
          <input value={accessTag} onChange={e => setAccessTag(e.target.value)} placeholder="all" />
          <div className="field-hint">
            “all” = visible to everyone. A vertical tag (e.g. <em>automotive</em>) limits it to users whose access includes that tag.
          </div>
        </div>

        <div className="modal-actions">
          <button className="btn-ghost" onClick={onCancel}>Cancel</button>
          <button className="btn-primary" onClick={submit} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

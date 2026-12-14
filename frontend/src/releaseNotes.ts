// ─────────────────────────────────────────────────────────────────────────────
// Release history for the Machina Quote Tool.
//
// Add a new entry at the TOP of RELEASES for every deploy. Keep entries newest-
// first. CURRENT_VERSION is derived from the first entry and shown in the sidebar.
//
// change.type controls the colored pill in the UI:
//   'added'   – new capability
//   'changed' – behavior / values updated
//   'fixed'   – bug fix
//   'removed' – capability taken out
// ─────────────────────────────────────────────────────────────────────────────

export type ChangeType = 'added' | 'changed' | 'fixed' | 'removed'

export interface ReleaseChange {
  type: ChangeType
  text: string
}

export interface Release {
  version: string
  date: string // ISO YYYY-MM-DD
  title: string
  summary?: string
  changes: ReleaseChange[]
}

export const RELEASES: Release[] = [
  {
    version: '1.16.0',
    date: '2026-12-11',
    title: 'Edge Factory: subscription & purchase models',
    summary: 'Rebuilt Edge Factory pricing to the Dec 2026 model, with a subscribe-or-buy choice and modular engineering support.',
    changes: [
      { type: 'added', text: 'Edge Factory quotes now ask whether to subscribe (lease) or purchase the cells, and the inputs and quote update to match each model.' },
      { type: 'added', text: 'Dedicated Engineering Support is now modular: choose units and years for RPE, ME, and Manufacturing (weld/fab/fit-up) support. At least one ME or RPE unit is required in Year 1.' },
      { type: 'changed', text: 'Cell pricing is now graduated across volume brackets (1-5 / 6-10 / … / 26+). Subscription cells include maintenance; purchased cells carry a mandatory annual maintenance line.' },
      { type: 'changed', text: 'The quote and downloadable PDF now show Unit Price, Qty, Term, Year 1 and N-Year Total columns (with line descriptions on the PDF), matching the standard Edge Factory format.' },
      { type: 'changed', text: 'The downloadable Edge Factory quote is now a full multi-page proposal — Machina letterhead title page, the pricing table, detailed scope per SKU, dedicated engineering support, and key terms & conditions — as a true selectable/editable text PDF.' },
      { type: 'added', text: 'The proposal letterhead now auto-uses the vertical’s branding (Machina for Labs, the Rebellis logo for Rebellis, and “Bellator” for Bellator) and the client name from the Billing Code.' },
      { type: 'changed', text: 'Machina Vertical and Billing Code are now required on every quote — the quote can’t be downloaded until both are set.' },
      { type: 'fixed', text: '“Shipping Cost per Part” is now added to the part cost and priced at the outside-service margin. Before, it was left out of the cost and lowered the quoted price. Open quotes that use it should be updated.' },
      { type: 'fixed', text: 'The last line of a parts quote now shows the blended margin instead of the internal margin alone.' },
      { type: 'changed', text: 'The OSP Margin field now explains that it is a margin, not a markup (10% turns $100 into $111.11).' },
    ],
  },
  {
    version: '1.15.0',
    date: '2026-12-11',
    title: 'Serial numbers, Machina Vertical & easier quote viewing',
    summary: 'Every quote now has a trackable serial, a Machina Vertical field, and an in-app quote preview.',
    changes: [
      { type: 'added', text: 'Every quote now has a unique serial number (e.g. M-0007), shown on the home cards, the quote detail page, and the downloadable quote. Existing quotes were backfilled in order.' },
      { type: 'added', text: 'New “Machina Vertical” question on every quote (Labs / Bellator / Rebellis), shown just before the Billing Code on both parts and Edge Factory quotes, and printed on the quote.' },
      { type: 'changed', text: 'The quote’s “Download” button now opens an in-app preview first, with the download button inside it — so you can read the quote without downloading a file.' },
      { type: 'changed', text: 'Edge Factory home cards now show “Deployed Cells” and the total price, instead of the parts-quote assemblies/unique-parts fields.' },
      { type: 'fixed', text: 'Fixed the Admin · Users & Access table spacing so the “Can see” column is no longer cut off, and removed the extra helper text under it.' },
    ],
  },
  {
    version: '1.14.1',
    date: '2026-11-06',
    title: 'Project Code is now Billing Code',
    summary: 'Renamed the “Project Code” feature to “Billing Code” throughout the app.',
    changes: [
      { type: 'changed', text: 'The “Project Code” tab, list, and the code picker on a quote are now called “Billing Code.” The associated Project Name is unchanged.' },
    ],
  },
  {
    version: '1.14.0',
    date: '2026-10-23',
    title: 'Shipping cost is now per assembly',
    summary: 'Shipping applies to each assembly, so the first/duplicate prices add up to the total.',
    changes: [
      { type: 'changed', text: 'Renamed the project “Shipping Cost” field to “Shipping Cost per Assembly” — it now applies to the first assembly and every duplicate (still marked up at the 10% outside-service margin).' },
      { type: 'fixed', text: 'First Assembly Price + Duplicate Assembly Price × quantity now equals the Total (and the same for costs). Previously a flat project shipping cost was left out of both assembly figures, so they didn’t add up to the total.' },
    ],
  },
  {
    version: '1.13.3',
    date: '2026-10-22',
    title: 'Edge Factory: list vs discounted price + cell fixes',
    summary: 'Show list price and discounted price separately; fix duplicate cell rows.',
    changes: [
      { type: 'changed', text: 'Edge Factory quote detail (quote + PDF): when a multi-year discount applies, the list “Unit Price” and the “Discounted Price” are now shown in separate columns.' },
      { type: 'fixed', text: 'Fixed duplicate cell rows on a lease quote: cells now show one row per size (quantity summed), duplicate items are merged when the details tab is opened, and fast edits no longer create duplicates.' },
    ],
  },
  {
    version: '1.13.2',
    date: '2026-10-22',
    title: 'Edge Factory: misc prices + save fix',
    summary: 'Add custom priced line items to a lease quote; fixed cell quantities not reloading.',
    changes: [
      { type: 'added', text: 'Edge Factory quotes have an “Additional Misc Price” section: add any number of custom line items with a name, a one-time setup price, and an annual price. Each flows into the quote and PDF (annual and/or one-time rows) and into the totals.' },
      { type: 'fixed', text: 'Fixed cell and laser quantities showing as 0 when returning to the Edge Factory details tab (the values were saved, just not reloaded).' },
    ],
  },
  {
    version: '1.13.1',
    date: '2026-10-19',
    title: 'Edge Factory quote polish',
    summary: 'Renamed the lease quote to “Edge Factory” and added a unit-price line-item table.',
    changes: [
      { type: 'changed', text: 'The “Leasing cells” quote type is now called “Edge Factory.”' },
      { type: 'changed', text: 'Edge Factory quote (and PDF) now shows a line-item table with unit price, quantity, term, annual fee, and lease total — each cell split into a Subscription and an Installation & Training line.' },
    ],
  },
  {
    version: '1.13.0',
    date: '2026-10-09',
    title: 'Cell lease quotes',
    summary: 'A new quote type for leasing RoboCraftsman cells, alongside the parts quote.',
    changes: [
      { type: 'added', text: 'New Quote now asks the business model: “Selling parts” (the existing quote) or “Leasing cells” (a new cell-lease quote).' },
      { type: 'added', text: 'Cell-lease quotes have a single Cell Lease level: lease length (min 3 years), RoboCraftsman cells (add a robot type + quantity, mix sizes freely), and optional laser welding.' },
      { type: 'added', text: 'Lease pricing: each cell has a one-time setup + annual lease price; the annual robot price uses the total-cells volume tier (1-4, 5-8, 9-14, 15+). Leases of 5+ years get a 5% discount on every cell’s annual price (shown clearly on the quote and PDF). The quote shows the total contract price and the annual cost per year.' },
    ],
  },
  {
    version: '1.12.0',
    date: '2026-10-06',
    title: 'Updated improvement roadmap (2026/2027/2028)',
    summary: 'Projection years and improvement assumptions refreshed to the current targets.',
    changes: [
      { type: 'changed', text: 'Projection tiers are now 2026 / 2027 / 2028 (were 2026 / 2028 / 2030). Existing quotes with a retired year are moved into the new range automatically.' },
      { type: 'changed', text: 'New robot run-time targets by 2028: forming −70% (75→250 mm/s), cutting −50% (2× speed); scanning keeps its prior curve. 2027 is the linear midpoint.' },
      { type: 'changed', text: 'Trial-to-tolerance target: ~10 → under 4 trials on known materials by 2028 (−60%), with a midpoint at 2027.' },
      { type: 'changed', text: 'Labor-hour assumptions are unchanged in value — just remapped onto the new tier years.' },
    ],
  },
  {
    version: '1.11.0',
    date: '2026-09-23',
    title: 'Auto-save & clearer wording',
    summary: 'Edits save as you go; quotes update on demand; "projects" are now "quotes".',
    changes: [
      { type: 'added', text: 'Changes now save automatically — no more Save button on the quote or part editors. A small “Saving… / Saved” indicator shows the status.' },
      { type: 'changed', text: 'The quote itself stays frozen until you choose to update it: after editing inputs, the Quote tab shows an “Update quote” button (with a preview of the new total) instead of silently recomputing.' },
      { type: 'changed', text: 'Renamed “Projects” to “Quotes” throughout (the thing you create is a quote). “Project Code” and its “Project Name” keep their names.' },
      { type: 'fixed', text: 'Scrolling the mouse wheel over a number field no longer changes its value — it scrolls the page.' },
    ],
  },
  {
    version: '1.10.3',
    date: '2026-09-16',
    title: 'Download & copy project codes',
    summary: 'Export the code and Salesforce lists to CSV, and copy any code with one click.',
    changes: [
      { type: 'added', text: 'Project Code tab: a “Download CSV” button on both the Project Code List and the Salesforce List exports exactly what’s currently shown (respecting your filters and search).' },
      { type: 'added', text: 'Project Code List: a small copy button next to each code copies it to the clipboard in one click.' },
      { type: 'changed', text: 'Generate (customer work): the opportunity picker now only offers open opportunities — Closed Won / Closed Lost opps are hidden, since you wouldn’t start a new code for a closed deal.' },
    ],
  },
  {
    version: '1.10.2',
    date: '2026-09-16',
    title: 'Quote PDF numbers now reconcile',
    summary: 'Fixed the exported quote so the per-part chart and breakdowns add up to the total.',
    changes: [
      { type: 'fixed', text: 'Exported quote PDF: the “Price per Part” chart and Part Breakdown now show each part’s allocated first / duplicate assembly price, so 1 first + N duplicates adds up to the quoted total (previously these were grossed up standalone and could exceed the total).' },
      { type: 'fixed', text: 'Exported quote PDF: the “Price Breakdown by Category” table now uses the same margin blend as the quote and includes Materials, so the category rows sum to 100% of the total.' },
    ],
  },
  {
    version: '1.10.1',
    date: '2026-09-14',
    title: 'Meet Quoter',
    summary: 'The tool has a name and a logo.',
    changes: [
      { type: 'changed', text: 'The app is now called “Quoter,” with a new price-tag logo shown in the sidebar and browser tab.' },
    ],
  },
  {
    version: '1.10.0',
    date: '2026-09-10',
    title: 'Project Codes',
    summary: 'A project-code system for tagging quotes to customer or internal work.',
    changes: [
      { type: 'added', text: 'New “Project Code” tab (under Projects): generate a unique code for customer work — pick a Salesforce account + opportunity — or internal Machina work — pick a team. Codes are created manually, on demand: one per account + opportunity.' },
      { type: 'added', text: 'Project Code List with per-code status (Discovery / Completed / Closed Won / Closed Lost for customer; Internal / Completed for internal), field filters (account, opportunity, code, creator), an editable status/customer/project with full change history, and a reference Salesforce list showing which opportunities already have a code.' },
      { type: 'added', text: 'Quotes can be linked to a Project Code (optional): pick a code and the account + project name fill in automatically. The old “Project Name” field is now the “Quote Name”.' },
      { type: 'added', text: 'Per-quote status — Open / Closed Won / Not Used — shown as a pill on the home screen, with matching filters plus a field-based filter menu (quote name, code, account, creator).' },
      { type: 'changed', text: 'Codes are seeded once from the existing Salesforce/Databricks list, then maintained independently in the tool — new codes come only from here; the old list is no longer read.' },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-08-13',
    title: 'Quotes freeze — with price history',
    summary: 'Pricing updates no longer silently change existing quotes.',
    changes: [
      { type: 'added', text: 'Quotes are now frozen at the pricing in effect when they were saved — a rate/labor update no longer changes existing quotes.' },
      { type: 'added', text: 'A quote using older pricing shows a flag with the old-vs-current comparison and a “Refresh to current pricing” button.' },
      { type: 'added', text: 'New “App Update History” section (under Project Schedule): for the current inputs, what the quote would price at under each past app version — with version, date, total price, and change-vs-current.' },
      { type: 'added', text: 'New “User Change History” section: who changed the quote’s inputs and when.' },
      { type: 'added', text: 'Existing projects were given a reconstructed baseline priced at the pricing (rates + labor assumptions) that was live when each was last edited.' },
      { type: 'changed', text: 'Home cards flag projects that are on outdated pricing.' },
    ],
  },
  {
    version: '1.8.5',
    date: '2026-08-07',
    title: 'Robot rate update',
    changes: [
      { type: 'changed', text: 'Updated robot hourly rates: Small $10.79, Medium $13.69, Large $18.50.' },
    ],
  },
  {
    version: '1.8.3',
    date: '2026-08-07',
    title: 'Rate update & projection years',
    changes: [
      { type: 'changed', text: 'Updated robot hourly rates: Small $10.95, Medium $13.69, Large $18.24.' },
      { type: 'changed', text: 'Projection years are now 2026 / 2028 / 2030 (was 2026 / 2027 / 2028) — the same assumptions, spread further out. Existing projects were remapped automatically (2027→2028, 2028→2030); quote numbers are unchanged.' },
      { type: 'changed', text: 'Updated Formed Parts labor assumptions: 0.5 Tech hrs retained at the 2030 tier across all operations; Unistrut 2030 → 0.5 hrs; Purchaser/PM setup now taper by year (2 / 1 / 0.5).' },
      { type: 'changed', text: 'Updated Custom Auto labor assumptions: 0.5 Tech hrs at the 2030 tier (0.25 for duplicate scanning); Unistrut now tapers 6 / 2 / 0.5; Purchaser/PM setup taper 2 / 1 / 0.5.' },
    ],
  },
  {
    version: '1.8.2',
    date: '2026-08-05',
    title: 'Easier owner picking & sign-in speedup',
    changes: [
      { type: 'changed', text: 'Setting a project’s owner is now a dropdown of people who’ve used the app — or enter any email and the name is filled in automatically.' },
      { type: 'fixed', text: 'Fixed the app hanging on “Signing in…” — sign-in is fast again.' },
    ],
  },
  {
    version: '1.8.1',
    date: '2026-08-05',
    title: 'Owner editing, tab logo & brand polish',
    changes: [
      { type: 'added', text: 'Set a project’s owner and “who can see it” right from the project card’s ⋮ menu (admins).' },
      { type: 'added', text: 'The Machina logo now appears as the browser-tab icon.' },
      { type: 'fixed', text: 'Aligned the new Release Notes / profile / admin accents to the Machina brand orange.' },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-08-05',
    title: 'User accounts, authorship & admin',
    summary: 'The tool now knows who you are, tracks project authorship, and adds an admin area.',
    changes: [
      { type: 'added', text: 'Sign-in identity: a profile button (bottom-left) shows who you are and your permission level, and lets you log out.' },
      { type: 'added', text: 'Every project now has an author, shown on its home-screen card.' },
      { type: 'added', text: 'Admin mode (toggle in your profile) with an Admin area listing everyone who has used the app and when they were last active.' },
      { type: 'added', text: 'Admins can set each person’s project access and edit a project’s author and “who can see it” tag (everyone is “All” for now).' },
      { type: 'changed', text: '“What’s new” alerts are now per person — once you dismiss an update it stays dismissed for you across devices.' },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-08-05',
    title: 'Release notes & version history',
    summary: 'Introduced this update log so changes to the tool are visible in-app.',
    changes: [
      { type: 'added', text: 'New "Release Notes" tab tracking every version and what it included.' },
      { type: 'added', text: 'Backfilled the full update history from the tool’s first release.' },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-08-04',
    title: 'Updated robot rates',
    summary: 'New robot cell hourly costs and cleanup of the experimental robot type.',
    changes: [
      { type: 'changed', text: 'Robot hourly rates updated: Small (KR500, M900) $10.77, Medium (KR1500, M1000) $13.51, Large (M2000) $18.06.' },
      { type: 'removed', text: 'Retired the experimental KR1500 robot type — KR1500 now falls under Medium at the same rate. Existing parts set to KR1500 were moved to Medium automatically.' },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-07-31',
    title: 'KR1500 robot type (experimental)',
    summary: 'Added a fourth robot cell option for testing (later folded into Medium in 1.6.0).',
    changes: [
      { type: 'added', text: 'Added KR1500 as a selectable robot type, listed as "Testing Only" while its rate was being validated.' },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-05-14',
    title: 'Estimation Context: specialty materials',
    summary: 'Reference pricing to help estimate quotes for less common materials.',
    changes: [
      { type: 'added', text: 'Added previous specialty-material quotes to the Estimation Context tab.' },
      { type: 'added', text: 'Added 6061-O aluminum reference quotes.' },
      { type: 'changed', text: 'Updated the specialty-materials table columns for clarity.' },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-05-13',
    title: 'Custom robot cost & project management',
    changes: [
      { type: 'added', text: 'Added "Custom Cost — R&D" robot type with a per-part hourly rate override.' },
      { type: 'added', text: 'Added a project menu on the home page to duplicate or delete projects.' },
    ],
  },
  {
    version: '1.2.2',
    date: '2026-04-30',
    title: 'Breakdown fix',
    changes: [
      { type: 'fixed', text: 'Detailed breakdown was missing the RPE/ME lines for scan operations.' },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-04-29',
    title: 'Finalized labor constants',
    changes: [
      { type: 'changed', text: 'Updated labor constants to the final values from the source spreadsheet.' },
      { type: 'changed', text: 'Custom Auto labor tweaks (duplicate forming ME and duplicate cut RPE).' },
      { type: 'fixed', text: 'Fixed a parts-per-sheet material cost bug.' },
      { type: 'fixed', text: 'Labor and robot cost now zero out for any operation whose hours input is 0.' },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-04-28',
    title: 'Labor models & richer breakdowns',
    summary: 'Introduced the two labor models and reorganized the constants view.',
    changes: [
      { type: 'added', text: 'Added Formed Parts and Custom Auto labor-constant sets, selectable per project.' },
      { type: 'added', text: 'Expanded the per-part cost breakdown into line-item detail.' },
      { type: 'changed', text: 'Reorganized the Process Constants page.' },
      { type: 'changed', text: 'Rewrote the "How Quoting Works" Read Me with new sections.' },
      { type: 'fixed', text: 'Fixed duplicate-scan logic and reduced exported PDF size.' },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-04-23',
    title: 'Non-roboformed parts',
    changes: [
      { type: 'added', text: 'Added non-roboformed manufacturing methods with a first/duplicate cost split and a segmented method toggle.' },
      { type: 'added', text: 'Added a Non-Roboformed category to the cost breakdown.' },
    ],
  },
  {
    version: '1.0.0',
    date: '2026-04-21',
    title: 'Initial release',
    summary: 'First version of the quoting calculator.',
    changes: [
      { type: 'added', text: 'Core quoting engine: Project → Part → Procedure → Operation with a first-part (NRE) vs duplicate (production) cost split.' },
      { type: 'added', text: 'Category cost breakdown and PDF quote export with category pricing.' },
      { type: 'added', text: 'Cloud deployment so the tool is accessible to the team.' },
    ],
  },
]

export const CURRENT_VERSION = RELEASES[0].version

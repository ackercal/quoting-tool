export interface Project {
  id: number;
  name: string;
  quantity_of_assemblies: number;
  material_type: string | null;
  internal_margin: number;
  year_of_execution: number;
  assembly_pp_internal: number;
  assembly_pp_external: number;
  assembly_first_part_setup: number;
  setup_splitting_hrs: number;
  shipping_cost: number;
  osp_margin: number;
  labor_constants: string;
  internal_notes: string | null;
  is_active: number;
  quote_status: string;
  author_email: string | null;
  author_name: string | null;
  access_tag: string;
  project_code: string | null;
  serial?: string | null;
  machina_branch?: string | null;
  code_customer?: string | null;
  code_project_name?: string | null;
  parts_count?: number;
  lease_cell_count?: number;
  quoted_price?: number | null;
  pricing_stale?: boolean;
  business_model?: 'parts' | 'lease';
  lease_years?: number;
  lease_mode?: 'subscription' | 'purchase';
  support_me_units?: number;
  support_me_years?: number;
  support_rpe_units?: number;
  support_rpe_years?: number;
  support_mfg_units?: number;
  support_mfg_years?: number;
  mfg_install_units?: number;
  cell_install_price?: number | null;   // negotiated install total; null = list price
  lease_items?: LeaseItem[];
  lease_misc?: LeaseMisc[];
  created_at: string;
  updated_at: string;
  parts?: Part[];
}

export interface LeaseItem {
  id: number;
  project_id: number;
  kind: 'robot' | 'laser';
  robot_type: 'Small' | 'Medium' | 'Large' | null;
  quantity: number;
  sort_order: number;
}

export interface LeaseMisc {
  id: number;
  project_id: number;
  name: string;
  setup_price: number;
  annual_price: number;
  sort_order: number;
}

export interface LeaseLine {
  sku: string;
  label: string;
  description: string;
  unit_price: number;
  quantity: number;
  term: string;              // 'Annual' | 'One-time' | 'Year 1' | 'Years 1-N'
  years: number;             // years this line runs (0 for one-time)
  recurring: boolean;
  year1: number;
  total: number;             // N-year (commitment) total
}

export interface LeaseYear {
  year: number;
  setup: number;
  annual: number;
  total: number;
}

export interface Me {
  email: string;
  display_name: string;
  is_admin: boolean;
  access_scope: string;
  acknowledged_version: string | null;
}

export interface AppUser {
  email: string;
  display_name: string | null;
  is_admin: boolean;
  access_scope: string;
  acknowledged_version: string | null;
  first_seen: string;
  last_seen: string;
  access_count: number;
}

export interface Part {
  id: number;
  project_id: number;
  name: string;
  quantity_per_assembly: number;
  forming_time_hrs: number;
  scanning_time_hrs: number;
  cutting_time_hrs: number;
  est_pre_if_procedures: number;
  est_if_procedures: number;
  parts_per_sheet: number;
  cost_per_sheet: number;
  ht_cost_per_part: number;
  unistrut: number;
  robot_strength: string;
  pp_internal: number;
  pp_external: number;
  first_part_additional_setup: number;
  setup_skirt_path_plan_sim_hrs: number;
  shipping_cost_per_part: number;
  manufacturing_method: string;
  other_mfg_internal: number;
  other_mfg_cost: number;
  other_mfg_cost_dup: number;
  custom_robot_cost_per_hr: number | null;
  internal_notes: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface PartBreakdown {
  pre_if_trials: number;
  if_trials: number;
  rpe_setup: number;
  purchaser_setup: number;
  pm_setup: number;
  prep_shipping: number;
  unistrut: number;
  purchaser_overhead: number;
  pm_overhead: number;
  post_processing: number;
  shipping?: number;
  final_scan_cut_scan: number;
}

export interface DupBreakdown {
  duplicate_procedure: number;
  prep_shipping: number;
  unistrut: number;
  purchaser_overhead: number;
  pm_overhead: number;
  post_processing: number;
  shipping?: number;
}

export interface CategoryBreakdown {
  labor: number;
  robot: number;
  materials: number;
  heat_treat: number;
  shipping: number;
  non_roboformed: number;
}

export interface PartCostDetail {
  first_assembly: number;
  dup_assembly: number;
  first_part_cost: number;
  dup_part_cost: number;
  first_breakdown: PartBreakdown;
  dup_breakdown: DupBreakdown;
  first_category_breakdown: CategoryBreakdown;
  dup_category_breakdown: CategoryBreakdown;
  first_detailed_breakdown?: [string, number][];
  dup_detailed_breakdown?: [string, number][];
}

export interface YearPrice {
  quoted_price: number;
  total_cost: number;
  first_assembly_price: number;
  dup_assembly_price: number;
}

export interface Snapshot {
  id: number;
  project_id: number;
  created_at: string;
  created_by: string | null;
  label: string | null;
  pricing_version: string | null;
  pricing_summary: string | null;
  quoted_price: number | null;
  is_active: boolean;
  is_reconstructed: boolean;
}

export interface PriceHistoryRow {
  version: string;          // the release that introduced this pricing (e.g. "v1.8.5")
  effective: string | null; // when this pricing became live; null = earliest/original
  quoted_price: number;
  is_current: boolean;
}

export interface ProjectVersion {
  id: number;
  created_at: string;
  created_by: string | null;
  label: string | null;
}

export interface ProjectEdit {
  id: number;
  project_id: number;
  created_at: string;
  user_email: string | null;
  user_name: string | null;
  summary: string | null;
  scope?: string | null;      // null for project-level / action events; "Part: <name>" for part edits
  field?: string | null;      // field label for a field-level change
  old_value?: string | null;
  new_value?: string | null;
}

export interface QuoteResult {
  total_cost: number;
  quoted_price: number;
  first_assembly_cost: number;
  dup_assembly_cost: number;
  first_assembly_price: number;
  dup_assembly_price: number;
  num_dup_assemblies: number;
  rpe_splitting: number;
  proj_purchaser: number;
  proj_pm: number;
  margin: number;
  part_details: PartCostDetail[];
  year_prices: Record<number, YearPrice>;
  project_category_breakdown?: CategoryBreakdown;
  project: Project;
  parts: Part[];
  // snapshot / versioning metadata (added by the snapshot layer)
  snapshot?: Snapshot;
  stale?: boolean;
  inputs_stale?: boolean;
  // ── Edge Factory (lease) quote fields (present when business_model === 'lease') ──
  business_model?: 'parts' | 'lease';
  lease_mode?: 'subscription' | 'purchase';
  total_contract?: number;
  year1_total?: number;
  lease_years?: number;
  total_cells?: number;
  setup_total?: number;
  annual_total?: number;
  support_ok?: boolean;
  line_items?: LeaseLine[];
  year_schedule?: LeaseYear[];
  lease_items?: LeaseItem[];
  current_pricing_summary?: string;
  current_pricing_version?: string;
  current_preview?: {
    quoted_price: number;
    first_assembly_price: number;
    dup_assembly_price: number;
    year_prices: Record<number, YearPrice>;
  };
}

export interface Constant {
  key: string;
  value: number;
  description: string | null;
  category: string | null;
}

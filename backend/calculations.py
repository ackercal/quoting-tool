"""
Pricing calculations derived from quote_calc_final_labor_forecasts.xlsx (April 2026)
  Two vertical sets: Formed Parts, Custom Auto
  Per-operation robot improvement factors, trial reduction constants
"""
import math
import json
import hashlib
from dataclasses import dataclass, field
from typing import Optional

# ── Forecast: Hourly rates (same across years for now) ────────────────────────
HOURLY_RATES: dict[str, dict[int, float]] = {
    "RPE":       {2026: 90.64393939393939, 2027: 90.64393939393939, 2028: 90.64393939393939},
    "ME":        {2026: 90.64393939393939, 2027: 90.64393939393939, 2028: 90.64393939393939},
    "Tech":      {2026: 52.52168831168831, 2027: 52.52168831168831, 2028: 52.52168831168831},
    "Purchaser": {2026: 77.6948051948052,  2027: 77.6948051948052,  2028: 77.6948051948052},
    "PM":        {2026: 84.1693722943723,  2027: 84.1693722943723,  2028: 84.1693722943723},
    "Small":     {2026: 10.79, 2027: 10.79, 2028: 10.79},
    "Medium":    {2026: 13.69, 2027: 13.69, 2028: 13.69},
    "Large":     {2026: 18.50, 2027: 18.50, 2028: 18.50},
}

# ── Forecast: Robot improvement factors — per operation type ──────────────────
# Applied to the user's current robot time estimate.
# User enters 2026-baseline hours; future years multiply by this factor.
# Targets (end of 2027 → available 2028): forming 75→250 mm/s = −70% (0.30);
# cutting 2× = −50% (0.50); scanning keeps the prior curve (→0.50). 2027 is the
# linear midpoint between 2026 and the 2028 target.
ROBOT_IMPROVEMENT: dict[str, dict[int, float]] = {
    "forming":  {2026: 1.0, 2027: 0.65, 2028: 0.30},
    "scanning": {2026: 1.0, 2027: 0.75, 2028: 0.50},
    "cutting":  {2026: 1.0, 2027: 0.75, 2028: 0.50},
}

# Maps each operation key → robot improvement category
OP_ROBOT_CATEGORY: dict[str, str] = {
    "pre_if_forming": "forming",
    "if_forming":     "forming",
    "dup_forming":    "forming",
    "first_scan":     "scanning",
    "dup_scan":       "scanning",
    "first_cut":      "cutting",
    "dup_cut":        "cutting",
}

# ── Forecast: Trial reduction — multiplied against est procedures, rounded up ─
# Current avg ≈ 10 trials; target < 4 on known materials by start of 2028 = −60%
# (0.40). 2027 is the linear midpoint (0.70 ≈ 7 trials).
TRIAL_REDUCTION: dict[int, float] = {
    2026: 1.0,
    2027: 0.70,
    2028: 0.40,
}

# ── Forecast: Labor hours per operation — Formed Parts ────────────────────────
LABOR_HOURS_FORMED_PARTS: dict[str, dict[int, dict[str, float]]] = {
    "pre_if_forming": {
        2026: {"RPE": 2.0,  "ME": 1.0,  "Tech": 1.5},
        2027: {"RPE": 1.0,  "ME": 0.5,  "Tech": 1.0},
        2028: {"RPE": 0.5,  "ME": 0.0,  "Tech": 0.5},
    },
    "if_forming": {
        2026: {"RPE": 0.75, "ME": 0.5,  "Tech": 1.5},
        2027: {"RPE": 0.25, "ME": 0.0,  "Tech": 1.0},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_forming": {
        2026: {"RPE": 0.0,  "ME": 0.5,  "Tech": 1.5},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 1.0},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "first_scan": {
        2026: {"RPE": 0.75, "ME": 1.0,  "Tech": 1.0},
        2027: {"RPE": 0.75, "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_scan": {
        2026: {"RPE": 0.0,  "ME": 0.0,  "Tech": 1.0},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "first_cut": {
        2026: {"RPE": 3.0,  "ME": 2.5,  "Tech": 0.5},
        2027: {"RPE": 1.5,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_cut": {
        2026: {"RPE": 0.5,  "ME": 2.0,  "Tech": 0.5},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
}

# ── Forecast: Labor hours per operation — Custom Auto ─────────────────────────
LABOR_HOURS_CUSTOM_AUTO: dict[str, dict[int, dict[str, float]]] = {
    "pre_if_forming": {
        2026: {"RPE": 2.5,  "ME": 0.5,  "Tech": 0.75},
        2027: {"RPE": 1.25, "ME": 0.5,  "Tech": 0.5},
        2028: {"RPE": 0.75, "ME": 0.0,  "Tech": 0.5},
    },
    "if_forming": {
        2026: {"RPE": 1.0,  "ME": 0.5,  "Tech": 0.75},
        2027: {"RPE": 0.25, "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_forming": {
        2026: {"RPE": 0.0,  "ME": 0.25, "Tech": 0.75},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "first_scan": {
        2026: {"RPE": 0.0,  "ME": 0.25, "Tech": 0.5},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_scan": {
        2026: {"RPE": 0.0,  "ME": 0.25, "Tech": 0.5},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.25},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.25},
    },
    "first_cut": {
        2026: {"RPE": 2.0,  "ME": 2.0,  "Tech": 0.5},
        2027: {"RPE": 1.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
    "dup_cut": {
        2026: {"RPE": 0.5,  "ME": 2.0,  "Tech": 0.5},
        2027: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
        2028: {"RPE": 0.0,  "ME": 0.0,  "Tech": 0.5},
    },
}

LABOR_HOURS_SETS: dict[str, dict] = {
    "formed_parts": LABOR_HOURS_FORMED_PARTS,
    "custom_auto":  LABOR_HOURS_CUSTOM_AUTO,
}

# ── Part-level hours per set ──────────────────────────────────────────────────
PART_HOURS_FORMED_PARTS: dict[str, object] = {
    "palletize_tech":     {2026: 0.5,  2027: 0.5,  2028: 0.5},
    "unistrut_tech":      {2026: 6.0,  2027: 2.0,  2028: 0.5},
    "purchaser_setup":    {2026: 2.0,  2027: 1.0,  2028: 0.5},
    "pm_setup":           {2026: 2.0,  2027: 1.0,  2028: 0.5},
    "purchaser_overhead": 0.25,
    "pm_overhead":        0.25,
}
PART_HOURS_CUSTOM_AUTO: dict[str, object] = {
    "palletize_tech":     {2026: 0.5,  2027: 0.5,  2028: 0.5},
    "unistrut_tech":      {2026: 6.0,  2027: 2.0,  2028: 0.5},
    "purchaser_setup":    {2026: 2.0,  2027: 1.0,  2028: 0.5},
    "pm_setup":           {2026: 2.0,  2027: 1.0,  2028: 0.5},
    "purchaser_overhead": 0.25,
    "pm_overhead":        0.25,
}
PART_HOURS_SETS: dict[str, dict] = {
    "formed_parts": PART_HOURS_FORMED_PARTS,
    "custom_auto":  PART_HOURS_CUSTOM_AUTO,
}

# ── Project-level overhead hours (year-varying, applied once per project) ─────
PROJECT_HOURS: dict[str, dict[int, float]] = {
    "purchaser": {2026: 2.0, 2027: 1.0, 2028: 1.0},
    "pm":        {2026: 5.0, 2027: 3.0, 2028: 1.0},
}

# Keep alias for any legacy references
LABOR_HOURS = LABOR_HOURS_FORMED_PARTS

# ── Forecast: Extra tech hours (legacy aliases) ───────────────────────────────
UNISTRUT_TECH_HRS:   dict[int, float] = {2026: 6.0, 2027: 2.0, 2028: 1.0}
PALLETIZE_TECH_HRS:  dict[int, float] = {2026: 0.5, 2027: 0.5, 2028: 0.5}

# ── Part-level fixed overhead (legacy scalars) ────────────────────────────────
PURCHASER_SETUP_HRS    = 2.0
PM_SETUP_HRS           = 2.0
PURCHASER_OVERHEAD_HRS = 0.25
PM_OVERHEAD_HRS        = 0.25


# ── Helpers ───────────────────────────────────────────────────────────────────

def _rate(role: str, year: int) -> float:
    return HOURLY_RATES[role].get(year) or HOURLY_RATES[role][2026]

def _robot_rate(strength: str, year: int, custom_rate: Optional[float] = None) -> float:
    """Return hourly robot rate, using custom_rate if strength is 'Custom' and a rate is provided."""
    if strength == "Custom" and custom_rate is not None:
        return custom_rate
    return _rate(strength, year)

def _get_labor(op: str, year: int, constants_set: str = "formed_parts") -> dict[str, float]:
    table = LABOR_HOURS_SETS.get(constants_set, LABOR_HOURS_FORMED_PARTS)
    op_data = table.get(op, {})
    return op_data.get(year) or op_data.get(2026) or {"RPE": 0.0, "ME": 0.0, "Tech": 0.0}

def _ph_hours(ph: dict, key: str, year: int, default: float = 0.0) -> float:
    """Read a part-hour value that may be a flat scalar or a per-year dict."""
    v = ph.get(key, default)
    if isinstance(v, dict):
        got = v.get(year)
        return got if got is not None else v.get(2026, default)
    return v

def _robot_improvement(op: str, year: int) -> float:
    cat = OP_ROBOT_CATEGORY.get(op, "forming")
    return ROBOT_IMPROVEMENT[cat].get(year, 1.0)

def _role_costs(op: str, year: int, constants_set: str = "formed_parts") -> tuple[float, float, float]:
    """Returns (RPE_cost, ME_cost, Tech_cost) for the labor portion of an operation."""
    lh = _get_labor(op, year, constants_set)
    return (
        lh["RPE"]  * _rate("RPE",  year),
        lh["ME"]   * _rate("ME",   year),
        lh["Tech"] * _rate("Tech", year),
    )


# ── Operation cost ────────────────────────────────────────────────────────────
# robot_hrs = user's CURRENT (2026-baseline) estimate.
# Effective robot hrs = robot_hrs * improvement_factor[year]

def calc_operation_cost(op: str, robot_hrs: float, strength: str, year: int, constants_set: str = "formed_parts", custom_robot_rate: Optional[float] = None) -> float:
    if robot_hrs == 0:
        return 0.0
    hrs = _get_labor(op, year, constants_set)
    labor = (
        hrs["RPE"]  * _rate("RPE",  year)
        + hrs["ME"] * _rate("ME",   year)
        + hrs["Tech"]* _rate("Tech", year)
    )
    effective_robot_hrs = robot_hrs * _robot_improvement(op, year)
    robot_cost = effective_robot_hrs * _robot_rate(strength, year, custom_robot_rate)
    return labor + robot_cost


# ── Procedure cost ────────────────────────────────────────────────────────────

def calc_procedure_cost(
    proc_type: str,
    forming_hrs: float,
    scanning_hrs: float,
    cutting_hrs: float,
    cost_per_sheet: float,
    strength: str,
    year: int,
    constants_set: str = "formed_parts",
    custom_robot_rate: Optional[float] = None,
) -> float:
    op_map = {"pre_if": "pre_if_forming", "if_proc": "if_forming", "duplicate": "dup_forming"}
    forming_cost = calc_operation_cost(op_map[proc_type], forming_hrs, strength, year, constants_set, custom_robot_rate)
    scan_cost    = calc_operation_cost("dup_scan", scanning_hrs, strength, year, constants_set, custom_robot_rate)
    cut_cost     = calc_operation_cost("dup_cut",  cutting_hrs,  strength, year, constants_set, custom_robot_rate) if cutting_hrs > 0 else 0.0

    if proc_type in ("pre_if", "if_proc"):
        ops = forming_cost + scan_cost
    else:  # duplicate: form + scan [+ scan + cut] (second scan only when cutting > 0)
        ops = forming_cost + scan_cost + (scan_cost + cut_cost if cutting_hrs > 0 else 0.0)

    return cost_per_sheet + ops


# ── Part cost ─────────────────────────────────────────────────────────────────

@dataclass
class PartInputs:
    quantity_per_assembly: int
    forming_time_hrs: float       # current (2026-baseline) estimate
    scanning_time_hrs: float
    cutting_time_hrs: float
    est_pre_if_procedures: int
    est_if_procedures: int
    cost_per_sheet: float
    ht_cost_per_part: float
    unistrut: bool
    robot_strength: str
    pp_internal: float
    pp_external: float
    first_part_additional_setup: float
    setup_skirt_path_plan_sim_hrs: float
    parts_per_sheet: int = 1
    shipping_cost_per_part: float = 0
    manufacturing_method: str = "roboformed"
    other_mfg_internal: bool = True
    other_mfg_cost: float = 0
    other_mfg_cost_dup: float = 0
    labor_constants: str = "formed_parts"
    custom_robot_rate: Optional[float] = None


def _op_labor_robot(op: str, robot_hrs: float, strength: str, year: int, constants_set: str = "formed_parts", custom_robot_rate: Optional[float] = None) -> tuple[float, float]:
    """Returns (labor_cost, robot_cost) for a single operation. Returns (0, 0) if robot_hrs == 0."""
    if robot_hrs == 0:
        return 0.0, 0.0
    lh = _get_labor(op, year, constants_set)
    labor = lh["RPE"] * _rate("RPE", year) + lh["ME"] * _rate("ME", year) + lh["Tech"] * _rate("Tech", year)
    robot = robot_hrs * _robot_improvement(op, year) * _robot_rate(strength, year, custom_robot_rate)
    return labor, robot


def calc_first_part_cost(part: PartInputs, year: int) -> dict:
    s   = part.robot_strength
    cs  = part.labor_constants
    crr = part.custom_robot_rate

    # Apply trial reduction (round up to nearest whole number)
    trial_factor = TRIAL_REDUCTION.get(year, 1.0)
    n_pre = math.ceil(part.est_pre_if_procedures * trial_factor)
    n_if  = math.ceil(part.est_if_procedures     * trial_factor)

    mat_per_part = part.cost_per_sheet / part.parts_per_sheet
    pre_if_proc = calc_procedure_cost("pre_if",  part.forming_time_hrs, part.scanning_time_hrs,
                                      part.cutting_time_hrs, mat_per_part, s, year, cs, crr)
    if_proc     = calc_procedure_cost("if_proc", part.forming_time_hrs, part.scanning_time_hrs,
                                      part.cutting_time_hrs, mat_per_part, s, year, cs, crr)

    trials = pre_if_proc * n_pre + if_proc * n_if

    ph              = PART_HOURS_SETS.get(cs, PART_HOURS_FORMED_PARTS)
    rpe_setup       = part.setup_skirt_path_plan_sim_hrs * _rate("RPE", year)
    purchaser_setup = _ph_hours(ph, "purchaser_setup", year, 2.0) * _rate("Purchaser", year)
    pm_setup        = _ph_hours(ph, "pm_setup", year, 2.0)        * _rate("PM",        year)
    prep_shipping   = ph["palletize_tech"].get(year, 0.5)  * _rate("Tech", year)
    unistrut_cost   = (ph["unistrut_tech"].get(year, 6.0)  * _rate("Tech", year)) if part.unistrut else 0.0
    purchaser_ovhd  = ph["purchaser_overhead"]           * _rate("Purchaser", year)
    pm_ovhd         = ph["pm_overhead"]                  * _rate("PM",        year)

    pp_first = part.pp_internal + part.pp_external + part.first_part_additional_setup + part.ht_cost_per_part

    scan_op = calc_operation_cost("first_scan", part.scanning_time_hrs, s, year, cs, crr)
    cut_op  = calc_operation_cost("first_cut", part.cutting_time_hrs,  s, year, cs, crr) if part.cutting_time_hrs > 0 else 0.0

    total = (
        trials
        + rpe_setup + purchaser_setup + pm_setup
        + prep_shipping + unistrut_cost
        + purchaser_ovhd + pm_ovhd
        + pp_first
        + part.shipping_cost_per_part
        + scan_op + cut_op
    )

    # ── Category breakdown ───────────────────────────────────────────────────
    pif_f_l,  pif_f_r  = _op_labor_robot("pre_if_forming", part.forming_time_hrs,  s, year, cs, crr)
    pif_s_l,  pif_s_r  = _op_labor_robot("dup_scan",       part.scanning_time_hrs, s, year, cs, crr)
    if_f_l,   if_f_r   = _op_labor_robot("if_forming",     part.forming_time_hrs,  s, year, cs, crr)
    if_s_l,   if_s_r   = _op_labor_robot("dup_scan",       part.scanning_time_hrs, s, year, cs, crr)
    fs_l,     fs_r     = _op_labor_robot("first_scan",     part.scanning_time_hrs, s, year, cs, crr)
    fc_l,     fc_r     = _op_labor_robot("first_cut",      part.cutting_time_hrs,  s, year, cs, crr) if part.cutting_time_hrs > 0 else (0.0, 0.0)

    cat_labor = (
        (pif_f_l + pif_s_l) * n_pre
        + (if_f_l + if_s_l) * n_if
        + fs_l + fc_l
        + rpe_setup + purchaser_setup + pm_setup
        + prep_shipping + unistrut_cost + purchaser_ovhd + pm_ovhd
        + part.pp_internal + part.pp_external + part.first_part_additional_setup
    )
    cat_robot = (
        (pif_f_r + pif_s_r) * n_pre
        + (if_f_r + if_s_r) * n_if
        + fs_r + fc_r
    )

    # ── Detailed breakdown ───────────────────────────────────────────────────
    pif_rpe, pif_me, pif_tech  = _role_costs("pre_if_forming", year, cs) if part.forming_time_hrs  > 0 else (0.0, 0.0, 0.0)
    sc_rpe,  sc_me,  sc_tech   = _role_costs("dup_scan",       year, cs) if part.scanning_time_hrs > 0 else (0.0, 0.0, 0.0)
    if_rpe,  if_me,  if_tech   = _role_costs("if_forming",     year, cs) if part.forming_time_hrs  > 0 else (0.0, 0.0, 0.0)
    fs_rpe,  fs_me,  fs_tech   = _role_costs("first_scan",     year, cs) if part.scanning_time_hrs > 0 else (0.0, 0.0, 0.0)
    cut_rpe, cut_me, cut_tech  = _role_costs("first_cut",      year, cs) if part.cutting_time_hrs  > 0 else (0.0, 0.0, 0.0)

    mat_per_trial = mat_per_part  # already computed above

    detailed: list[tuple[str, float]] = []

    def _add(lbl: str, val: float) -> None:
        if val > 0:
            detailed.append((lbl, val))

    if n_pre > 0:
        _add("Robot — Pre-IF Forming",  pif_f_r  * n_pre)
        _add("RPE — Pre-IF Forming",    pif_rpe  * n_pre)
        _add("ME — Pre-IF Forming",     pif_me   * n_pre)
        _add("Tech — Pre-IF Forming",   pif_tech * n_pre)
        _add("Robot — Pre-IF Scanning", pif_s_r  * n_pre)
        _add("RPE — Pre-IF Scanning",   sc_rpe   * n_pre)
        _add("ME — Pre-IF Scanning",    sc_me    * n_pre)
        _add("Tech — Pre-IF Scanning",  sc_tech  * n_pre)
        _add("Sheet Material — Pre-IF", mat_per_trial * n_pre)

    if n_if > 0:
        _add("Robot — IF Forming",  if_f_r  * n_if)
        _add("RPE — IF Forming",    if_rpe  * n_if)
        _add("ME — IF Forming",     if_me   * n_if)
        _add("Tech — IF Forming",   if_tech * n_if)
        _add("Robot — IF Scanning", if_s_r  * n_if)
        _add("RPE — IF Scanning",   sc_rpe  * n_if)
        _add("ME — IF Scanning",    sc_me   * n_if)
        _add("Tech — IF Scanning",  sc_tech * n_if)
        _add("Sheet Material — IF", mat_per_trial * n_if)

    _add("Robot — Final Scan", fs_r)
    _add("RPE — Final Scan",   fs_rpe)
    _add("ME — Final Scan",    fs_me)
    _add("Tech — Final Scan",  fs_tech)
    if part.cutting_time_hrs > 0:
        _add("Robot — Final Cut", fc_r)
        _add("RPE — Final Cut",   cut_rpe)
        _add("ME — Final Cut",    cut_me)
        _add("Tech — Final Cut",  cut_tech)

    _add("RPE — Setup",       rpe_setup)
    _add("Purchaser — Setup", purchaser_setup)
    _add("PM — Setup",        pm_setup)

    _add("Tech — Prep for Shipping", prep_shipping)
    _add("Tech — Unistrut",          unistrut_cost)
    _add("Purchaser — Overhead",     purchaser_ovhd)
    _add("PM — Overhead",            pm_ovhd)

    _add("Heat Treatment",                     part.ht_cost_per_part)
    _add("Post Processing — Internal",         part.pp_internal)
    _add("Post Processing — First Part Setup", part.first_part_additional_setup)
    _add("Post Processing — External",         part.pp_external)
    _add("Shipping",                           part.shipping_cost_per_part)

    return {
        "total": total,
        "breakdown": {
            "pre_if_trials":       pre_if_proc * n_pre,
            "if_trials":           if_proc     * n_if,
            "rpe_setup":           rpe_setup,
            "purchaser_setup":     purchaser_setup,
            "pm_setup":            pm_setup,
            "prep_shipping":       prep_shipping,
            "unistrut":            unistrut_cost,
            "purchaser_overhead":  purchaser_ovhd,
            "pm_overhead":         pm_ovhd,
            "post_processing":     pp_first,
            "shipping":            part.shipping_cost_per_part,
            "final_scan_cut_scan": scan_op + cut_op,
        },
        "category_breakdown": {
            "labor":          cat_labor,
            "robot":          cat_robot,
            "materials":      mat_per_trial * (n_pre + n_if),
            "heat_treat":     part.ht_cost_per_part,
            "shipping":       part.shipping_cost_per_part,
            "non_roboformed": 0.0,
        },
        "detailed_breakdown": detailed,
    }


def calc_duplicate_part_cost(part: PartInputs, year: int) -> dict:
    s   = part.robot_strength
    cs  = part.labor_constants
    crr = part.custom_robot_rate
    mat_per_part = part.cost_per_sheet / part.parts_per_sheet
    dup_proc = calc_procedure_cost("duplicate", part.forming_time_hrs, part.scanning_time_hrs,
                                   part.cutting_time_hrs, mat_per_part, s, year, cs, crr)

    ph             = PART_HOURS_SETS.get(cs, PART_HOURS_FORMED_PARTS)
    prep_shipping  = ph["palletize_tech"].get(year, 0.5)  * _rate("Tech", year)
    unistrut_cost  = (ph["unistrut_tech"].get(year, 6.0)  * _rate("Tech", year)) if part.unistrut else 0.0
    purchaser_ovhd = ph["purchaser_overhead"]           * _rate("Purchaser", year)
    pm_ovhd        = ph["pm_overhead"]                  * _rate("PM",        year)
    pp_dup         = part.ht_cost_per_part + part.pp_internal + part.pp_external

    total = dup_proc + prep_shipping + unistrut_cost + purchaser_ovhd + pm_ovhd + pp_dup + part.shipping_cost_per_part

    # ── Category breakdown ───────────────────────────────────────────────────
    df_l, df_r = _op_labor_robot("dup_forming", part.forming_time_hrs,  s, year, cs, crr)
    ds_l, ds_r = _op_labor_robot("dup_scan",    part.scanning_time_hrs, s, year, cs, crr)
    dc_l, dc_r = _op_labor_robot("dup_cut",     part.cutting_time_hrs,  s, year, cs, crr) if part.cutting_time_hrs > 0 else (0.0, 0.0)

    # ── Detailed breakdown ───────────────────────────────────────────────────
    df_rpe, df_me, df_tech  = _role_costs("dup_forming", year, cs) if part.forming_time_hrs  > 0 else (0.0, 0.0, 0.0)
    sc_rpe,  sc_me,  sc_tech = _role_costs("dup_scan",  year, cs) if part.scanning_time_hrs > 0 else (0.0, 0.0, 0.0)
    dc_rpe, dc_me, dc_tech  = _role_costs("dup_cut",    year, cs) if part.cutting_time_hrs  > 0 else (0.0, 0.0, 0.0)
    mat_cost = mat_per_part  # already computed above

    detailed: list[tuple[str, float]] = []

    def _add(lbl: str, val: float) -> None:
        if val > 0:
            detailed.append((lbl, val))

    _add("Robot — Forming", df_r)
    _add("RPE — Forming",   df_rpe)
    _add("ME — Forming",    df_me)
    _add("Tech — Forming",  df_tech)
    _add("Robot — Scan",    ds_r)
    _add("RPE — Scan",      sc_rpe)
    _add("ME — Scan",       sc_me)
    _add("Tech — Scan",     sc_tech)
    if part.cutting_time_hrs > 0:
        _add("Robot — Pre-Cut Scan", ds_r)
        _add("Tech — Pre-Cut Scan",  sc_tech)
        _add("Robot — Cutting",      dc_r)
        _add("RPE — Cutting",        dc_rpe)
        _add("ME — Cutting",         dc_me)
        _add("Tech — Cutting",       dc_tech)
    _add("Sheet Material",  mat_cost)

    _add("Tech — Prep for Shipping", prep_shipping)
    _add("Tech — Unistrut",          unistrut_cost)
    _add("Purchaser — Overhead",     purchaser_ovhd)
    _add("PM — Overhead",            pm_ovhd)

    _add("Heat Treatment",             part.ht_cost_per_part)
    _add("Post Processing — Internal", part.pp_internal)
    _add("Post Processing — External", part.pp_external)
    _add("Shipping",                   part.shipping_cost_per_part)

    n_scans = 2 if part.cutting_time_hrs > 0 else 1
    return {
        "total": total,
        "breakdown": {
            "duplicate_procedure": dup_proc,
            "prep_shipping":       prep_shipping,
            "unistrut":            unistrut_cost,
            "purchaser_overhead":  purchaser_ovhd,
            "pm_overhead":         pm_ovhd,
            "post_processing":     pp_dup,
            "shipping":            part.shipping_cost_per_part,
        },
        "category_breakdown": {
            "labor":          df_l + ds_l * n_scans + dc_l + prep_shipping + unistrut_cost + purchaser_ovhd + pm_ovhd + part.pp_internal + part.pp_external,
            "robot":          df_r + ds_r * n_scans + dc_r,
            "materials":      mat_per_part,
            "heat_treat":     part.ht_cost_per_part,
            "shipping":       part.shipping_cost_per_part,
            "non_roboformed": 0.0,
        },
        "detailed_breakdown": detailed,
    }


def calc_part_assembly_costs(part: PartInputs, year: int) -> dict:
    if part.manufacturing_method != "roboformed":
        fc  = part.other_mfg_cost
        dc  = part.other_mfg_cost_dup
        qty = part.quantity_per_assembly
        def _cat(cost):
            return {"labor": 0.0, "robot": 0.0, "materials": 0.0, "heat_treat": 0.0, "shipping": 0.0, "non_roboformed": cost}
        return {
            "first_assembly":  fc + dc * (qty - 1),
            "dup_assembly":    dc * qty,
            "first_part_cost": fc,
            "dup_part_cost":   dc,
            "first_breakdown": {},
            "dup_breakdown":   {},
            "first_category_breakdown": _cat(fc),
            "dup_category_breakdown":   _cat(dc),
        }

    first = calc_first_part_cost(part, year)
    dup   = calc_duplicate_part_cost(part, year)
    return {
        "first_assembly":  first["total"] + dup["total"] * (part.quantity_per_assembly - 1),
        "dup_assembly":    dup["total"] * part.quantity_per_assembly,
        "first_part_cost": first["total"],
        "dup_part_cost":   dup["total"],
        "first_breakdown": first["breakdown"],
        "dup_breakdown":   dup["breakdown"],
        "first_category_breakdown":  first["category_breakdown"],
        "dup_category_breakdown":    dup["category_breakdown"],
        "first_detailed_breakdown":  first["detailed_breakdown"],
        "dup_detailed_breakdown":    dup["detailed_breakdown"],
    }


# ── Project quote ─────────────────────────────────────────────────────────────

@dataclass
class ProjectInputs:
    quantity_of_assemblies: int
    internal_margin: float
    year_of_execution: int
    assembly_pp_internal: float
    assembly_pp_external: float
    assembly_first_part_setup: float
    setup_splitting_hrs: float
    shipping_cost: float = 0
    osp_margin: float = 0.10


def calc_project_quote(project: ProjectInputs, parts: list[PartInputs]) -> dict:
    year = project.year_of_execution
    part_costs = [calc_part_assembly_costs(p, year) for p in parts]

    parts_first = sum(p["first_assembly"] for p in part_costs)
    parts_dup   = sum(p["dup_assembly"]   for p in part_costs)

    rpe_splitting     = project.setup_splitting_hrs * _rate("RPE", year)
    proj_purchaser    = PROJECT_HOURS["purchaser"].get(year, 1.0) * _rate("Purchaser", year)
    proj_pm           = PROJECT_HOURS["pm"].get(year, 1.0)        * _rate("PM",        year)

    # shipping_cost is PER ASSEMBLY — it applies to the first assembly and to each
    # duplicate, so it folds into both assembly totals (and the two reconcile to the total).
    first_assembly_total = (
        parts_first + rpe_splitting
        + proj_purchaser + proj_pm
        + project.assembly_first_part_setup
        + project.assembly_pp_external
        + project.assembly_pp_internal
        + project.shipping_cost
    )
    dup_assembly_total = (
        parts_dup
        + project.assembly_pp_external
        + project.assembly_pp_internal
        + project.shipping_cost
    )

    n_dup      = project.quantity_of_assemblies - 1
    total_cost = first_assembly_total + dup_assembly_total * n_dup
    margin     = project.internal_margin
    osp_m      = project.osp_margin

    # ── Project-level category breakdown ─────────────────────────────────────
    proj_cat: dict[str, float] = {"labor": 0.0, "robot": 0.0, "materials": 0.0, "heat_treat": 0.0, "shipping": 0.0, "non_roboformed": 0.0}
    for i, p in enumerate(parts):
        fc = part_costs[i]["first_category_breakdown"]
        dc = part_costs[i]["dup_category_breakdown"]
        qty = p.quantity_per_assembly
        for cat in proj_cat:
            proj_cat[cat] += fc[cat] + dc[cat] * (qty - 1) + dc[cat] * qty * n_dup
    proj_cat["labor"] += (
        rpe_splitting
        + proj_purchaser + proj_pm
        + project.assembly_first_part_setup
        + project.assembly_pp_internal * project.quantity_of_assemblies
        + project.assembly_pp_external * project.quantity_of_assemblies
    )
    proj_cat["shipping"] += project.shipping_cost * project.quantity_of_assemblies

    # ── OSP vs internal price split ───────────────────────────────────────────
    external_pp_total = (
        sum(p.pp_external * p.quantity_per_assembly for p in parts) * project.quantity_of_assemblies
        + project.assembly_pp_external * project.quantity_of_assemblies
    )
    ext_non_roboformed = sum(
        part_costs[i]["first_part_cost"] + part_costs[i]["dup_part_cost"] * (p.quantity_per_assembly - 1)
        + part_costs[i]["dup_part_cost"] * p.quantity_per_assembly * n_dup
        for i, p in enumerate(parts)
        if p.manufacturing_method != "roboformed" and not p.other_mfg_internal
    )
    osp_cost      = proj_cat["materials"] + proj_cat["heat_treat"] + proj_cat["shipping"] + external_pp_total + ext_non_roboformed
    internal_cost = total_cost - osp_cost
    quoted = (
        (internal_cost / (1.0 - margin) if margin < 1.0 else internal_cost)
        + (osp_cost / (1.0 - osp_m) if osp_m < 1.0 else osp_cost)
    )

    if total_cost > 0:
        first_assembly_price = quoted * first_assembly_total / total_cost
        dup_assembly_price   = quoted * dup_assembly_total   / total_cost
    else:
        first_assembly_price = dup_assembly_price = 0.0

    return {
        "total_cost":                 total_cost,
        "quoted_price":               quoted,
        "first_assembly_cost":        first_assembly_total,
        "dup_assembly_cost":          dup_assembly_total,
        "first_assembly_price":       first_assembly_price,
        "dup_assembly_price":         dup_assembly_price,
        "num_dup_assemblies":         n_dup,
        "rpe_splitting":              rpe_splitting,
        "proj_purchaser":             proj_purchaser,
        "proj_pm":                    proj_pm,
        "margin":                     margin,
        "osp_margin":                 osp_m,
        "part_details":               part_costs,
        "robot_improvement":          {cat: ROBOT_IMPROVEMENT[cat].get(year, 1.0) for cat in ROBOT_IMPROVEMENT},
        "project_category_breakdown": proj_cat,
    }


# ── Cell-lease pricing (Edge Factory) ─────────────────────────────────────────
# All values below are PRICES (not costs) — no margin is applied to a lease quote.
LEASE_MIN_YEARS          = 3     # minimum commitment length (whole years)
LEASE_LONGTERM_YEARS     = 5     # length at/above which the multi-year discount applies
LEASE_LONGTERM_DISCOUNT  = 0.05  # 5% off the recurring (annual) cell price for 5+ year terms

# Edge Factory pricing (Dec 2026 model). Two modes: 'subscription' (default) and 'purchase'.
# Cell-count brackets are GRADUATED (marginal, like tax brackets): each rate applies only to
# the cells that fall in that bracket. Brackets: 1-5, 6-10, 11-15, 16-20, 21-25, 26+.
LEASE_BRACKETS = [(1, 5), (6, 10), (11, 15), (16, 20), (21, 25), (26, 10**9)]

# Subscription — annual price per cell by model and bracket (price INCLUDES cell maintenance).
LEASE_SUB_CELL_ANNUAL: dict[str, list[int]] = {
    "Small":  [429000, 388000, 356000, 332000, 313000, 299000],
    "Medium": [452810, 411810, 379810, 355810, 336810, 322810],
    "Large":  [536143, 495143, 463143, 439143, 420143, 406143],
}

# Purchase — one-off price per cell by model (flat, not bracketed).
LEASE_BUY_CELL_PRICE: dict[str, int] = {
    "Small": 3140000, "Medium": 3710000, "Large": 5710000,
}
# Purchase — annual Cell Maintenance per cell by bracket (same for all cell sizes). Mandatory.
LEASE_MAINT_ANNUAL: list[int] = [179000, 138000, 106000, 82000, 63000, 49000]

LEASE_CELL_INSTALL  = 103000  # one-time Cell Installation & Training, per cell
LEASE_MFG_INSTALL   = 103000  # one-time Manufacturing (weld/fab/fit-up) Install & Training, per unit
LEASE_LASER_ANNUAL  = 27949   # annual Laser Welding subscription, per system (Model TBD)

# Dedicated Engineering Support — annual price per unit. At least 1 unit of ME or RPE is
# required in the first Service Year per site; everything else is optional.
LEASE_SUPPORT_ANNUAL: dict[str, int] = {"ME": 309000, "RPE": 309000, "MFG": 221000}
LEASE_SUPPORT_LABELS = {
    "ME":  "Manufacturing Engineering (ME) Support",
    "RPE": "Robotic Process Engineering (RPE) Support",
    "MFG": "Manufacturing (Welding, Fabrication & Fit-up) Support",
}
LEASE_SUPPORT_DESC = {
    "ME":  "(i) dedicated Machina engineer, located at the Customer Site or Machina's facility and "
           "(ii) access to Machina's internal engineering teams, reference projects, and ME playbooks "
           "for cell operation and overall factory process flow, including setting work instructions, "
           "cell health and ongoing maintenance.",
    "RPE": "(i) dedicated Machina engineer, located at the Customer Site or Machina's facility and "
           "(ii) access to Machina's internal engineering teams, reference projects, and RPE playbooks "
           "for creation of path plans, iteration, analysis, and optimization.",
    "MFG": "Dedicated Machina engineer and know-how for welding, fabrication and fit-up operations.",
}

ROBOT_TYPE_LABELS = {
    "Small":  "Small (KR500, M900)",
    "Medium": "Medium (KR1500, M1000)",
    "Large":  "Large (M2000)",
}


def _lease_bracket_index(position: int) -> int:
    """0-based cell-count bracket for the Nth cell (1-based position)."""
    for i, (lo, hi) in enumerate(LEASE_BRACKETS):
        if lo <= position <= hi:
            return i
    return len(LEASE_BRACKETS) - 1


def calc_lease_quote(project: dict, lease_items: list[dict], lease_misc: list[dict] | None = None) -> dict:
    """Compute an Edge Factory quote in 'subscription' (default) or 'purchase' mode.

    `lease_items` are rows with kind ('robot'|'laser'), robot_type (robots) and quantity.
    Engineering support (ME/RPE/MFG units+years), the manufacturing install count and the
    mode live on `project`. `lease_misc` are extra priced items (setup_price + annual_price).
    Cell-count pricing is GRADUATED across brackets; the 5% multi-year discount applies to the
    recurring (annual) cell-related lines for 5+ year terms. Columns: Year 1 and N-Year Total."""
    lease_misc = lease_misc or []
    years = max(int(project.get("lease_years") or LEASE_MIN_YEARS), LEASE_MIN_YEARS)
    mode = project.get("lease_mode") or "subscription"
    if mode not in ("subscription", "purchase"):
        mode = "subscription"
    discount = LEASE_LONGTERM_DISCOUNT if years >= LEASE_LONGTERM_YEARS else 0.0
    factor = 1.0 - discount

    robots = [it for it in lease_items if it.get("kind") == "robot" and int(it.get("quantity") or 0) > 0]
    lasers = [it for it in lease_items if it.get("kind") == "laser" and int(it.get("quantity") or 0) > 0]

    # Expand cells into an ordered per-cell model list (robots in item order) for graduated pricing.
    cell_models: list[str] = []
    for it in robots:
        cell_models += [it.get("robot_type") or "Small"] * int(it["quantity"])
    total_cells = len(cell_models)

    lines: list[dict] = []
    annual_by_year = [0.0] * years
    savings = [0.0]

    def push_onetime(sku, label, desc, unit, qty):
        amt = unit * qty
        if qty <= 0 or amt == 0:
            return
        lines.append({"sku": sku, "label": label, "description": desc, "unit_price": unit,
                      "quantity": qty, "term": "One-time", "years": 0, "recurring": False,
                      "year1": amt, "total": amt, "discounted": False})

    def push_annual(sku, label, desc, unit, qty, run_years, base_unit=None, term=None):
        if qty <= 0 or run_years <= 0 or unit <= 0:
            return
        run = min(int(run_years), years)
        amt = unit * qty
        if term is None:
            term = "Annual" if run >= years else ("Year 1" if run == 1 else f"Years 1-{run}")
        lines.append({"sku": sku, "label": label, "description": desc, "unit_price": unit,
                      "quantity": qty, "term": term, "years": run, "recurring": True,
                      "year1": amt, "total": amt * run,
                      "discounted": base_unit is not None and round(base_unit, 2) != round(unit, 2)})
        for y in range(run):
            annual_by_year[y] += amt
        if base_unit is not None:
            savings[0] += (base_unit - unit) * qty * run

    # 1) Cells — subscription (annual, graduated, incl. maintenance) or purchase (one-time flat).
    if mode == "subscription":
        per_model_annual: dict[str, float] = {}
        per_model_count: dict[str, int] = {}
        for pos, model in enumerate(cell_models, start=1):
            rate = LEASE_SUB_CELL_ANNUAL.get(model, LEASE_SUB_CELL_ANNUAL["Small"])[_lease_bracket_index(pos)]
            per_model_annual[model] = per_model_annual.get(model, 0.0) + rate
            per_model_count[model] = per_model_count.get(model, 0) + 1
        for model in ("Small", "Medium", "Large"):
            qty = per_model_count.get(model, 0)
            if qty:
                base_unit = per_model_annual[model] / qty
                push_annual("cell_subscription",
                            f"RoboCraftsman Cell Subscription — {ROBOT_TYPE_LABELS[model]}",
                            "Cell and Machina software to operate it; includes cell maintenance "
                            "(repairs, spare parts). Excludes shipping.",
                            base_unit * factor, qty, years, base_unit=base_unit)
    else:
        for model in ("Small", "Medium", "Large"):
            qty = cell_models.count(model)
            if qty:
                push_onetime("cell_purchase",
                             f"RoboCraftsman Cell Purchase — {ROBOT_TYPE_LABELS[model]}",
                             "Cell and associated Machina software to operate the cell. Excludes shipping.",
                             LEASE_BUY_CELL_PRICE[model], qty)

    # 2) Cell Installation & Training (one-time, per cell).
    push_onetime("cell_install", "RoboCraftsman Installation & Training",
                 "Installation of all cells and training of onsite staff.",
                 LEASE_CELL_INSTALL, total_cells)

    # 3) Cell Maintenance (purchase only — annual, graduated, mandatory).
    if mode == "purchase" and total_cells:
        maint_total = sum(LEASE_MAINT_ANNUAL[_lease_bracket_index(pos)] for pos in range(1, total_cells + 1))
        base_unit = maint_total / total_cells
        push_annual("cell_maintenance", "Cell Maintenance",
                    "Calibrations, repairs as needed and spare parts.",
                    base_unit * factor, total_cells, years, base_unit=base_unit)

    # 4) Laser Welding (annual, per system).
    laser_qty = sum(int(it["quantity"]) for it in lasers)
    if laser_qty:
        push_annual("laser", "Laser Welding Subscription",
                    "Laser welding system and associated software (Model TBD).",
                    LEASE_LASER_ANNUAL * factor, laser_qty, years, base_unit=LEASE_LASER_ANNUAL)

    # 5) Manufacturing (Weld/Fab/Fit-up) Installation & Training (optional, per unit).
    push_onetime("mfg_install", "Manufacturing Installation & Training",
                 "Training and installation to build full assemblies: laser & TIG welding, "
                 "fabrication (grind/polish), fit-up.",
                 LEASE_MFG_INSTALL, int(project.get("mfg_install_units") or 0))

    # 6) Dedicated Engineering Support (annual per unit; per-type years). RPE/ME first.
    for key in ("RPE", "ME", "MFG"):
        units = int(project.get(f"support_{key.lower()}_units") or 0)
        yrs = int(project.get(f"support_{key.lower()}_years") or 0)
        push_annual(f"support_{key.lower()}", LEASE_SUPPORT_LABELS[key], LEASE_SUPPORT_DESC[key],
                    LEASE_SUPPORT_ANNUAL[key], units, yrs)

    # 7) Additional misc priced items (no discount).
    for m in lease_misc:
        setup = float(m.get("setup_price") or 0)
        annual = float(m.get("annual_price") or 0)
        name = (m.get("name") or "Additional item").strip() or "Additional item"
        if setup:
            push_onetime("misc", name, "", setup, 1)
        if annual:
            push_annual("misc", name, "", annual, 1, years)

    one_time_total = sum(l["year1"] for l in lines if not l["recurring"])
    contract_total = sum(l["total"] for l in lines)
    year1_total = sum(l["year1"] for l in lines)
    annual_year1 = annual_by_year[0] if years else 0.0

    year_schedule = [
        {"year": y + 1,
         "setup":  one_time_total if y == 0 else 0.0,
         "annual": annual_by_year[y],
         "total":  (one_time_total if y == 0 else 0.0) + annual_by_year[y]}
        for y in range(years)
    ]

    # Year-1 support requirement: at least one unit of ME or RPE active in the first year.
    def _has(key):
        return int(project.get(f"support_{key}_units") or 0) >= 1 and int(project.get(f"support_{key}_years") or 0) >= 1
    support_ok = total_cells == 0 or _has("rpe") or _has("me")

    return {
        "business_model":      "lease",
        "lease_mode":          mode,
        "quoted_price":        contract_total,   # headline number (total contract)
        "total_contract":      contract_total,
        "year1_total":         year1_total,
        "lease_years":         years,
        "total_cells":         total_cells,
        "discount_applied":    discount > 0,
        "discount_pct":        discount,
        "setup_total":         one_time_total,
        "annual_total":        annual_year1,
        "annual_savings":      savings[0],
        "support_ok":          support_ok,
        "line_items":          lines,
        "year_schedule":       year_schedule,
    }


# ── Pricing version fingerprint ───────────────────────────────────────────────
# A content hash of every constant that affects a quote. It changes automatically
# whenever any rate / labor-hour / factor changes, so snapshots can detect when a
# quote was computed under a different pricing set than what's live now.

def _pricing_constants_blob() -> dict:
    return {
        "rates":             HOURLY_RATES,
        "robot_improvement": ROBOT_IMPROVEMENT,
        "trial_reduction":   TRIAL_REDUCTION,
        "labor":             LABOR_HOURS_SETS,
        "part_hours":         PART_HOURS_SETS,
        "project_hours":     PROJECT_HOURS,
        "lease": {
            "sub_cell_annual": LEASE_SUB_CELL_ANNUAL, "buy_cell_price": LEASE_BUY_CELL_PRICE,
            "maint_annual": LEASE_MAINT_ANNUAL, "brackets": LEASE_BRACKETS,
            "cell_install": LEASE_CELL_INSTALL, "mfg_install": LEASE_MFG_INSTALL,
            "laser_annual": LEASE_LASER_ANNUAL, "support_annual": LEASE_SUPPORT_ANNUAL,
            "longterm_years": LEASE_LONGTERM_YEARS, "longterm_discount": LEASE_LONGTERM_DISCOUNT,
        },
    }


def pricing_version() -> str:
    """Short stable hash of all pricing constants currently in effect."""
    blob = json.dumps(_pricing_constants_blob(), sort_keys=True, default=str)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:12]


def pricing_summary() -> str:
    """Human-readable one-liner of the headline pricing (for labels)."""
    r = HOURLY_RATES
    return (f"Robots S/M/L ${r['Small'][2026]:.2f}/${r['Medium'][2026]:.2f}/${r['Large'][2026]:.2f}; "
            f"tiers 2026/2027/2028")

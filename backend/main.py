from fastapi import FastAPI, HTTPException, Request, Depends, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from typing import Optional
import sqlite3
import base64
import json
import os
import hashlib
import threading
import dataclasses

from database import get_conn, init_db, ADMIN_EMAIL, ADMIN_NAME
import calculations as _calc
from pricing_history import PRICING_VERSIONS, version_as_of
import legacy_pricing as _legacy
from calculations import (
    calc_project_quote,
    ProjectInputs,
    PartInputs,
    HOURLY_RATES,
    LABOR_HOURS,
    LABOR_HOURS_SETS,
    PART_HOURS_SETS,
    PROJECT_HOURS,
    ROBOT_IMPROVEMENT,
    TRIAL_REDUCTION,
    UNISTRUT_TECH_HRS,
    PALLETIZE_TECH_HRS,
    pricing_version,
    pricing_summary,
    calc_lease_quote,
)

app = FastAPI(title="Quote Tool API")

import os as _os
_cors_origins = _os.environ.get("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    init_db()
    backfill_reconstructed_baselines()


# ── Identity (Azure Easy Auth / Entra sign-in) ────────────────────────────────
# In production, Azure Easy Auth injects the signed-in user via request headers.
# Locally there is no Easy Auth, so we fall back to a dev identity (env or a
# per-request override header) so the app is testable without sign-in.

def _identity_from_request(request: Request) -> tuple[str, Optional[str]]:
    email = request.headers.get("x-ms-client-principal-name")
    name: Optional[str] = None

    principal_b64 = request.headers.get("x-ms-client-principal")
    if principal_b64:
        try:
            data = json.loads(base64.b64decode(principal_b64).decode("utf-8"))
            claims = {c.get("typ"): c.get("val") for c in data.get("claims", [])}
            name = (claims.get("name")
                    or claims.get("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name"))
            if not email:
                email = (claims.get("preferred_username")
                         or claims.get("emails")
                         or claims.get("http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress"))
        except Exception:
            pass

    if not email:
        # Local/dev fallback. A name only ever pairs with its own email source so an
        # email override never inherits a different user's name (real Easy Auth sends both).
        if request.headers.get("x-dev-user-email"):
            email = request.headers.get("x-dev-user-email")
            name = request.headers.get("x-dev-user-name")
        elif os.environ.get("QUOTE_TOOL_DEV_USER_EMAIL"):
            email = os.environ.get("QUOTE_TOOL_DEV_USER_EMAIL")
            name = os.environ.get("QUOTE_TOOL_DEV_USER_NAME")

    if not email:
        return ("guest@unknown", name or "Guest")

    if not name:
        local = email.split("@")[0]
        name = " ".join(w.capitalize() for w in local.replace(".", " ").replace("_", " ").split())
    return (email.lower(), name)


def current_user(request: Request) -> dict:
    """Resolve the caller's identity — READ-ONLY, so it never blocks on a DB write.
    Recording the visit (insert new user / bump last_seen) happens off the request
    path via record_visit() in a background task."""
    email, name = _identity_from_request(request)
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
    finally:
        conn.close()
    if row is not None:
        u = dict(row)
        u["is_admin"] = bool(u["is_admin"])
        u["_name"] = name
        return u
    # Not yet recorded — return a default identity; record_visit() will create the row.
    return {
        "email": email, "display_name": name,
        "is_admin": email == ADMIN_EMAIL, "access_scope": "all",
        "acknowledged_version": None, "_name": name,
    }


def record_visit(email: str, name: str) -> None:
    """Best-effort: create the user on first visit, else bump last_seen. Runs in a
    background task so slow/locked Azure Files writes never delay the response."""
    try:
        conn = get_conn()
        try:
            conn.execute(
                """INSERT INTO users (email, display_name, is_admin, access_scope, access_count, last_seen)
                   VALUES (?,?,?,?,1,datetime('now'))
                   ON CONFLICT(email) DO UPDATE SET
                     last_seen=datetime('now'),
                     access_count=access_count+1,
                     display_name=COALESCE(excluded.display_name, users.display_name)""",
                (email, name, 1 if email == ADMIN_EMAIL else 0, "all"),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception as e:
        print(f"[record_visit] skipped for {email}: {e}")


def require_admin(user: dict = Depends(current_user)) -> dict:
    if not user.get("is_admin"):
        raise HTTPException(403, "Admin access required")
    return user


def _can_see(project_row, user: dict) -> bool:
    """Whether `user` may view a project given its access_tag and their access_scope."""
    if user.get("is_admin") or user.get("access_scope", "all") == "all":
        return True
    tag = (project_row["access_tag"] if "access_tag" in project_row.keys() else None) or "all"
    if tag == "all":
        return True
    allowed = {t.strip() for t in (user.get("access_scope") or "").split(",") if t.strip()}
    return tag in allowed


# ── Pydantic schemas ──────────────────────────────────────────────────────────

class ProjectCreate(BaseModel):
    name: str
    quantity_of_assemblies: int = Field(1, ge=1)
    material_type: Optional[str] = None
    internal_margin: float = Field(0.70, ge=0, lt=1)
    year_of_execution: int = Field(2026, ge=2026, le=2028)
    assembly_pp_internal: float = Field(0, ge=0)
    assembly_pp_external: float = Field(0, ge=0)
    assembly_first_part_setup: float = Field(0, ge=0)
    setup_splitting_hrs: float = Field(0, ge=0)
    shipping_cost: float = Field(0, ge=0)
    osp_margin: float = Field(0.10, ge=0, lt=1)
    labor_constants: str = "formed_parts"
    internal_notes: Optional[str] = None
    is_active: int = 1
    quote_status: str = "Open"  # 'Open' | 'Closed Won' | 'Not Used'
    # business model: 'parts' (sell parts) | 'lease' (Edge Factory)
    business_model: str = "parts"
    lease_years: int = Field(3, ge=3)
    # Edge Factory mode + dedicated engineering support (lease only)
    lease_mode: Optional[str] = None            # 'subscription' | 'purchase'
    support_me_units: Optional[int] = Field(None, ge=0)
    support_me_years: Optional[int] = Field(None, ge=0)
    support_rpe_units: Optional[int] = Field(None, ge=0)
    support_rpe_years: Optional[int] = Field(None, ge=0)
    support_mfg_units: Optional[int] = Field(None, ge=0)
    support_mfg_years: Optional[int] = Field(None, ge=0)
    mfg_install_units: Optional[int] = Field(None, ge=0)
    cell_install_price: Optional[float] = Field(None, ge=0)  # negotiated install total; None = list price
    # authorship & visibility (author is set from identity on create;
    # author/access_tag are editable by an admin on update)
    author_email: Optional[str] = None
    author_name: Optional[str] = None
    access_tag: str = "all"
    # linked project code (from the Project Code tab)
    project_code: Optional[str] = None
    # Machina branch this quote is for: 'Bellator' | 'Rebellis' | 'Labs'
    machina_branch: Optional[str] = None


class ProjectUpdate(ProjectCreate):
    pass


class LeaseItemCreate(BaseModel):
    kind: str = "robot"               # 'robot' | 'laser'
    robot_type: Optional[str] = None  # Small | Medium | Large (robot only)
    quantity: int = 1


class LeaseItemUpdate(LeaseItemCreate):
    pass


class LeaseMiscCreate(BaseModel):
    name: str = ""
    setup_price: float = 0
    annual_price: float = 0


class LeaseMiscUpdate(LeaseMiscCreate):
    pass


class AccessUpdate(BaseModel):
    access_scope: str


class AckVersion(BaseModel):
    version: str


class PartCreate(BaseModel):
    name: str = "New Part"
    quantity_per_assembly: int = Field(1, ge=1)
    forming_time_hrs: float = Field(0, ge=0)
    scanning_time_hrs: float = Field(0, ge=0)
    cutting_time_hrs: float = Field(0, ge=0)
    est_pre_if_procedures: int = Field(5, ge=0)
    est_if_procedures: int = Field(5, ge=0)
    parts_per_sheet: int = Field(1, ge=1)
    cost_per_sheet: float = Field(0, ge=0)
    ht_cost_per_part: float = Field(0, ge=0)
    unistrut: int = Field(0, ge=0)
    robot_strength: str = "Small"
    pp_internal: float = Field(0, ge=0)
    pp_external: float = Field(0, ge=0)
    first_part_additional_setup: float = Field(0, ge=0)
    setup_skirt_path_plan_sim_hrs: float = Field(4, ge=0)
    shipping_cost_per_part: float = Field(0, ge=0)
    manufacturing_method: str = "roboformed"
    other_mfg_internal: int = 1
    other_mfg_cost: float = 0
    other_mfg_cost_dup: float = 0
    custom_robot_cost_per_hr: Optional[float] = None
    internal_notes: Optional[str] = None
    sort_order: int = 0


class PartUpdate(PartCreate):
    pass


class ConstantUpdate(BaseModel):
    value: float


# ── Helper: row → dict ────────────────────────────────────────────────────────

def row_to_dict(row) -> dict:
    return dict(row) if row else None


# ── Projects ──────────────────────────────────────────────────────────────────

@app.get("/projects")
def list_projects(archived: int = 0, user: dict = Depends(current_user)):
    conn = get_conn()
    rows = conn.execute(
        "SELECT * FROM projects WHERE COALESCE(archived,0)=? ORDER BY updated_at DESC",
        (1 if archived else 0,),
    ).fetchall()

    # Map each linked project code -> (customer, project name) it supports.
    code_map = {
        r["code"]: (r["customer"], r["project_name"])
        for r in conn.execute("SELECT code, customer, project_name FROM project_codes").fetchall()
    }

    cur_ver = pricing_version()
    result = []
    for row in rows:
        if not _can_see(row, user):
            continue
        proj = row_to_dict(row)
        cc = code_map.get(proj.get("project_code"))
        proj["code_customer"] = cc[0] if cc else None
        proj["code_project_name"] = cc[1] if cc else None
        proj["parts_count"] = conn.execute(
            "SELECT COUNT(*) FROM parts WHERE project_id=?", (proj["id"],)
        ).fetchone()[0]
        # Deployed RoboCraftsman cells (robot kind only) — shown on Edge Factory cards.
        proj["lease_cell_count"] = conn.execute(
            "SELECT COALESCE(SUM(quantity),0) FROM lease_items WHERE project_id=? AND kind='robot'",
            (proj["id"],),
        ).fetchone()[0]

        # Frozen quote comes from the active snapshot; a project is "stale" when its
        # snapshot was computed under a different pricing version than what's live now.
        snap = conn.execute(
            "SELECT quoted_price, pricing_version FROM quote_snapshots WHERE project_id=? AND is_active=1",
            (proj["id"],),
        ).fetchone()
        if snap is not None:
            proj["quoted_price"] = snap["quoted_price"]
            proj["pricing_stale"] = snap["pricing_version"] != cur_ver
        else:
            # No snapshot yet — show a live preview (created for real when the quote is opened).
            proj["quoted_price"] = None
            proj["pricing_stale"] = False
            if proj["parts_count"] or proj.get("business_model") == "lease":
                try:
                    _, parts_data = _load_project_and_parts(conn, proj["id"])
                    proj["quoted_price"] = compute_quote_result(proj, parts_data)["quoted_price"]
                except Exception as e:
                    print(f"[list_projects] quote preview failed for project {proj['id']}: {e}")

        result.append(proj)

    conn.close()
    return result


@app.post("/projects", status_code=201)
def create_project(data: ProjectCreate, user: dict = Depends(current_user)):
    conn = get_conn()
    is_lease = data.business_model == "lease"
    lease_mode = data.lease_mode if data.lease_mode in ("subscription", "purchase") else "subscription"
    # New Edge Factory quotes default to 1 unit of RPE support for 1 year, satisfying the
    # year-1 support requirement (the user can change or move it to ME).
    def _sup(v, default):
        return int(v) if v is not None else (default if is_lease else 0)
    me_u  = _sup(data.support_me_units, 0);  me_y  = _sup(data.support_me_years, 0)
    rpe_u = _sup(data.support_rpe_units, 1); rpe_y = _sup(data.support_rpe_years, 1)
    mfg_u = _sup(data.support_mfg_units, 0); mfg_y = _sup(data.support_mfg_years, 0)
    mfg_install = int(data.mfg_install_units) if data.mfg_install_units is not None else 0
    c = conn.execute(
        """INSERT INTO projects
           (name,quantity_of_assemblies,material_type,internal_margin,
            year_of_execution,assembly_pp_internal,assembly_pp_external,
            assembly_first_part_setup,setup_splitting_hrs,shipping_cost,osp_margin,
            labor_constants,internal_notes,is_active,author_email,author_name,access_tag,project_code,quote_status,
            business_model,lease_years,machina_branch,lease_mode,
            support_me_units,support_me_years,support_rpe_units,support_rpe_years,
            support_mfg_units,support_mfg_years,mfg_install_units,cell_install_price)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (data.name, data.quantity_of_assemblies, data.material_type,
         data.internal_margin, data.year_of_execution, data.assembly_pp_internal,
         data.assembly_pp_external, data.assembly_first_part_setup,
         data.setup_splitting_hrs, data.shipping_cost, data.osp_margin,
         data.labor_constants, data.internal_notes,
         0 if data.quote_status == "Not Used" else 1,
         user["email"], user["display_name"], data.access_tag or "all", data.project_code,
         data.quote_status or "Open",
         data.business_model if data.business_model in ("parts", "lease") else "parts",
         max(int(data.lease_years or 3), 3), data.machina_branch, lease_mode,
         me_u, me_y, rpe_u, rpe_y, mfg_u, mfg_y, mfg_install, data.cell_install_price),
    )
    pid = c.lastrowid
    # Serial is derived from the id so it is unique and never collides.
    conn.execute("UPDATE projects SET serial=? WHERE id=?", (f"M-{pid:04d}", pid))
    conn.commit()
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    conn.close()
    _log_edit(pid, user, "Created project")
    return row_to_dict(row)


@app.get("/projects/{pid}")
def get_project(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    prow = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not prow:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(prow, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")
    project = row_to_dict(prow)
    parts = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM parts WHERE project_id=? ORDER BY sort_order, id", (pid,)
    ).fetchall()]
    lease_items = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM lease_items WHERE project_id=? ORDER BY sort_order, id", (pid,)
    ).fetchall()]
    lease_misc = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM lease_misc WHERE project_id=? ORDER BY sort_order, id", (pid,)
    ).fetchall()]
    conn.close()
    project["parts"] = parts
    project["lease_items"] = lease_items
    project["lease_misc"] = lease_misc
    return project


@app.put("/projects/{pid}")
def update_project(pid: int, data: ProjectUpdate, user: dict = Depends(current_user)):
    conn = get_conn()
    existing = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if existing is not None:
        _capture_version(conn, pid, user, "Edit")
    if not existing:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(existing, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")

    # Only an admin may reassign author or change who can see a project.
    if user.get("is_admin"):
        author_email = data.author_email if data.author_email is not None else existing["author_email"]
        author_name  = data.author_name  if data.author_name  is not None else existing["author_name"]
        access_tag   = data.access_tag   if data.access_tag             else existing["access_tag"]
    else:
        author_email = existing["author_email"]
        author_name  = existing["author_name"]
        access_tag   = existing["access_tag"]

    def _keep(v, col):
        return int(v) if v is not None else existing[col]
    lease_mode = data.lease_mode if data.lease_mode in ("subscription", "purchase") else existing["lease_mode"]
    conn.execute(
        """UPDATE projects SET
           name=?,quantity_of_assemblies=?,material_type=?,
           internal_margin=?,year_of_execution=?,assembly_pp_internal=?,
           assembly_pp_external=?,assembly_first_part_setup=?,
           setup_splitting_hrs=?,shipping_cost=?,osp_margin=?,
           labor_constants=?,internal_notes=?,is_active=?,
           author_email=?,author_name=?,access_tag=?,project_code=?,quote_status=?,
           business_model=?,lease_years=?,machina_branch=?,lease_mode=?,
           support_me_units=?,support_me_years=?,support_rpe_units=?,support_rpe_years=?,
           support_mfg_units=?,support_mfg_years=?,mfg_install_units=?,cell_install_price=?,
           updated_at=datetime('now')
           WHERE id=?""",
        (data.name, data.quantity_of_assemblies, data.material_type,
         data.internal_margin, data.year_of_execution, data.assembly_pp_internal,
         data.assembly_pp_external, data.assembly_first_part_setup,
         data.setup_splitting_hrs, data.shipping_cost, data.osp_margin,
         data.labor_constants, data.internal_notes,
         0 if data.quote_status == "Not Used" else 1,
         author_email, author_name, access_tag, data.project_code,
         data.quote_status or "Open",
         (data.business_model if data.business_model in ("parts", "lease") else existing["business_model"]),
         max(int(data.lease_years or 3), 3), data.machina_branch, lease_mode,
         _keep(data.support_me_units, "support_me_units"), _keep(data.support_me_years, "support_me_years"),
         _keep(data.support_rpe_units, "support_rpe_units"), _keep(data.support_rpe_years, "support_rpe_years"),
         _keep(data.support_mfg_units, "support_mfg_units"), _keep(data.support_mfg_years, "support_mfg_years"),
         _keep(data.mfg_install_units, "mfg_install_units"), data.cell_install_price, pid),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    conn.close()
    # Quote is a frozen snapshot: inputs save here, but the quote only regenerates when
    # the user clicks "Update quote" (get_quote flags it out of date via inputs_stale).
    changes = _diff_fields(existing, data, _PROJECT_FIELD_LABELS)
    if changes:
        _log_field_edits(pid, user, None, changes)
    else:
        _log_edit(pid, user, "Edited project settings")
    return row_to_dict(row)


@app.post("/projects/{pid}/archive", status_code=200)
def archive_project(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if row is None:
        conn.close(); raise HTTPException(404, "Project not found")
    if not _can_see(row, user):
        conn.close(); raise HTTPException(403, "Not allowed")
    conn.execute(
        "UPDATE projects SET archived=1, archived_at=datetime('now'), archived_by=?, updated_at=datetime('now') WHERE id=?",
        (user["email"], pid),
    )
    conn.commit(); conn.close()
    _log_edit(pid, user, "Archived quote")
    return {"ok": True}


@app.post("/projects/{pid}/unarchive", status_code=200)
def unarchive_project(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if row is None:
        conn.close(); raise HTTPException(404, "Project not found")
    if not _can_see(row, user):
        conn.close(); raise HTTPException(403, "Not allowed")
    conn.execute(
        "UPDATE projects SET archived=0, archived_at=NULL, archived_by=NULL, updated_at=datetime('now') WHERE id=?",
        (pid,),
    )
    conn.commit(); conn.close()
    _log_edit(pid, user, "Restored quote from archive")
    return {"ok": True}


# Permanent delete is admin-only and only reached from the Archive tab.
@app.delete("/projects/{pid}", status_code=204)
def delete_project(pid: int, user: dict = Depends(require_admin)):
    conn = get_conn()
    conn.execute("DELETE FROM projects WHERE id=?", (pid,))
    conn.commit()
    conn.close()


@app.post("/projects/{pid}/duplicate", status_code=201)
def duplicate_project(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    src = row_to_dict(conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone())
    if not src:
        raise HTTPException(404, "Project not found")
    parts = [row_to_dict(r) for r in conn.execute(
        "SELECT * FROM parts WHERE project_id=? ORDER BY sort_order, id", (pid,)
    ).fetchall()]

    c = conn.execute(
        """INSERT INTO projects
           (name,quantity_of_assemblies,material_type,internal_margin,
            year_of_execution,assembly_pp_internal,assembly_pp_external,
            assembly_first_part_setup,setup_splitting_hrs,shipping_cost,osp_margin,
            labor_constants,internal_notes,is_active,author_email,author_name,access_tag,
            machina_branch)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (f"Copy of {src['name']}", src['quantity_of_assemblies'], src['material_type'],
         src['internal_margin'], src['year_of_execution'],
         src['assembly_pp_internal'], src['assembly_pp_external'],
         src['assembly_first_part_setup'], src['setup_splitting_hrs'],
         src['shipping_cost'], src['osp_margin'], src['labor_constants'],
         src['internal_notes'], src['is_active'],
         user["email"], user["display_name"], src.get('access_tag', 'all') or 'all',
         src.get('machina_branch')),
    )
    new_pid = c.lastrowid
    conn.execute("UPDATE projects SET serial=? WHERE id=?", (f"M-{new_pid:04d}", new_pid))

    for pt in parts:
        conn.execute(
            """INSERT INTO parts
               (project_id,name,quantity_per_assembly,
                forming_time_hrs,scanning_time_hrs,cutting_time_hrs,
                est_pre_if_procedures,est_if_procedures,parts_per_sheet,
                cost_per_sheet,ht_cost_per_part,unistrut,robot_strength,
                pp_internal,pp_external,first_part_additional_setup,
                setup_skirt_path_plan_sim_hrs,shipping_cost_per_part,
                manufacturing_method,other_mfg_internal,other_mfg_cost,other_mfg_cost_dup,
                custom_robot_cost_per_hr,internal_notes,sort_order)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (new_pid, pt['name'], pt['quantity_per_assembly'],
             pt['forming_time_hrs'], pt['scanning_time_hrs'], pt['cutting_time_hrs'],
             pt['est_pre_if_procedures'], pt['est_if_procedures'],
             pt['parts_per_sheet'], pt['cost_per_sheet'], pt['ht_cost_per_part'],
             pt['unistrut'], pt['robot_strength'], pt['pp_internal'], pt['pp_external'],
             pt['first_part_additional_setup'], pt['setup_skirt_path_plan_sim_hrs'],
             pt['shipping_cost_per_part'], pt['manufacturing_method'], pt['other_mfg_internal'],
             pt['other_mfg_cost'], pt['other_mfg_cost_dup'], pt.get('custom_robot_cost_per_hr'),
             pt['internal_notes'], pt['sort_order']),
        )

    conn.commit()
    new_proj = row_to_dict(conn.execute("SELECT * FROM projects WHERE id=?", (new_pid,)).fetchone())
    conn.close()
    _log_edit(new_pid, user, f"Created as a copy of '{src['name']}'")
    return new_proj


# ── Parts ─────────────────────────────────────────────────────────────────────

@app.post("/projects/{pid}/parts", status_code=201)
def create_part(pid: int, data: PartCreate, user: dict = Depends(current_user)):
    conn = get_conn()
    project = conn.execute("SELECT id FROM projects WHERE id=?", (pid,)).fetchone()
    if not project:
        raise HTTPException(404, "Project not found")
    _capture_version(conn, pid, user, "Edit")
    c = conn.execute(
        """INSERT INTO parts
           (project_id,name,quantity_per_assembly,
            forming_time_hrs,scanning_time_hrs,cutting_time_hrs,
            est_pre_if_procedures,est_if_procedures,parts_per_sheet,
            cost_per_sheet,ht_cost_per_part,unistrut,robot_strength,
            pp_internal,pp_external,first_part_additional_setup,
            setup_skirt_path_plan_sim_hrs,shipping_cost_per_part,
            manufacturing_method,other_mfg_internal,other_mfg_cost,other_mfg_cost_dup,
            custom_robot_cost_per_hr,internal_notes,sort_order)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (pid, data.name, data.quantity_per_assembly,
         data.forming_time_hrs, data.scanning_time_hrs, data.cutting_time_hrs,
         data.est_pre_if_procedures, data.est_if_procedures,
         data.parts_per_sheet, data.cost_per_sheet, data.ht_cost_per_part,
         data.unistrut, data.robot_strength, data.pp_internal, data.pp_external,
         data.first_part_additional_setup, data.setup_skirt_path_plan_sim_hrs,
         data.shipping_cost_per_part, data.manufacturing_method, data.other_mfg_internal,
         data.other_mfg_cost, data.other_mfg_cost_dup, data.custom_robot_cost_per_hr,
         data.internal_notes, data.sort_order),
    )
    part_id = c.lastrowid
    conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    row = conn.execute("SELECT * FROM parts WHERE id=?", (part_id,)).fetchone()
    conn.close()
    _log_edit(pid, user, f"Added part '{data.name}'")
    return row_to_dict(row)


@app.put("/parts/{part_id}")
def update_part(part_id: int, data: PartUpdate, user: dict = Depends(current_user)):
    conn = get_conn()
    old_part = conn.execute("SELECT * FROM parts WHERE id=?", (part_id,)).fetchone()
    if old_part is not None:
        _capture_version(conn, old_part["project_id"], user, "Edit")
    conn.execute(
        """UPDATE parts SET
           name=?,quantity_per_assembly=?,
           forming_time_hrs=?,scanning_time_hrs=?,cutting_time_hrs=?,
           est_pre_if_procedures=?,est_if_procedures=?,parts_per_sheet=?,
           cost_per_sheet=?,ht_cost_per_part=?,unistrut=?,robot_strength=?,
           pp_internal=?,pp_external=?,first_part_additional_setup=?,
           setup_skirt_path_plan_sim_hrs=?,shipping_cost_per_part=?,
           manufacturing_method=?,other_mfg_internal=?,other_mfg_cost=?,other_mfg_cost_dup=?,
           custom_robot_cost_per_hr=?,internal_notes=?,sort_order=?,
           updated_at=datetime('now')
           WHERE id=?""",
        (data.name, data.quantity_per_assembly,
         data.forming_time_hrs, data.scanning_time_hrs, data.cutting_time_hrs,
         data.est_pre_if_procedures, data.est_if_procedures,
         data.parts_per_sheet, data.cost_per_sheet, data.ht_cost_per_part,
         data.unistrut, data.robot_strength, data.pp_internal, data.pp_external,
         data.first_part_additional_setup, data.setup_skirt_path_plan_sim_hrs,
         data.shipping_cost_per_part, data.manufacturing_method, data.other_mfg_internal,
         data.other_mfg_cost, data.other_mfg_cost_dup, data.custom_robot_cost_per_hr,
         data.internal_notes, data.sort_order, part_id),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM parts WHERE id=?", (part_id,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Part not found")
    # update project timestamp
    p = row_to_dict(row)
    conn2 = get_conn()
    conn2.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (p["project_id"],))
    conn2.commit()
    conn2.close()
    changes = _diff_fields(old_part, data, _PART_FIELD_LABELS) if old_part else []
    if changes:
        _log_field_edits(p["project_id"], user, f"Part: {p['name']}", changes)
    else:
        _log_edit(p["project_id"], user, f"Edited part '{p['name']}'")
    return p


@app.delete("/parts/{part_id}", status_code=204)
def delete_part(part_id: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT project_id FROM parts WHERE id=?", (part_id,)).fetchone()
    pid = row["project_id"] if row else None
    if row:
        _capture_version(conn, pid, user, "Edit")
        conn.execute("DELETE FROM parts WHERE id=?", (part_id,))
        conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    if pid is not None:
        _log_edit(pid, user, "Removed a part")


# ── Lease items (cell-lease projects) ─────────────────────────────────────────
@app.post("/projects/{pid}/lease-items", status_code=201)
def create_lease_item(pid: int, data: LeaseItemCreate, user: dict = Depends(current_user)):
    conn = get_conn()
    if not conn.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Project not found")
    _capture_version(conn, pid, user, "Edit")
    kind = data.kind if data.kind in ("robot", "laser") else "robot"
    robot_type = data.robot_type if kind == "robot" else None
    if kind == "robot" and robot_type not in ("Small", "Medium", "Large"):
        robot_type = "Small"
    nxt = conn.execute("SELECT COALESCE(MAX(sort_order),-1)+1 FROM lease_items WHERE project_id=?", (pid,)).fetchone()[0]
    c = conn.execute(
        "INSERT INTO lease_items (project_id,kind,robot_type,quantity,sort_order) VALUES (?,?,?,?,?)",
        (pid, kind, robot_type, max(int(data.quantity), 0), nxt),
    )
    item_id = c.lastrowid
    conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    row = conn.execute("SELECT * FROM lease_items WHERE id=?", (item_id,)).fetchone()
    conn.close()
    _log_edit(pid, user, f"Added lease item ({kind})")
    return row_to_dict(row)


@app.put("/lease-items/{item_id}")
def update_lease_item(item_id: int, data: LeaseItemUpdate, user: dict = Depends(current_user)):
    conn = get_conn()
    existing = conn.execute("SELECT * FROM lease_items WHERE id=?", (item_id,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(404, "Lease item not found")
    kind = data.kind if data.kind in ("robot", "laser") else existing["kind"]
    robot_type = data.robot_type if kind == "robot" else None
    if kind == "robot" and robot_type not in ("Small", "Medium", "Large"):
        robot_type = existing["robot_type"] if existing["robot_type"] in ("Small", "Medium", "Large") else "Small"
    pid = existing["project_id"]
    _capture_version(conn, pid, user, "Edit")
    conn.execute(
        "UPDATE lease_items SET kind=?,robot_type=?,quantity=? WHERE id=?",
        (kind, robot_type, max(int(data.quantity), 0), item_id),
    )
    conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    row = conn.execute("SELECT * FROM lease_items WHERE id=?", (item_id,)).fetchone()
    conn.close()
    _log_edit(pid, user, "Edited lease item")
    return row_to_dict(row)


@app.delete("/lease-items/{item_id}", status_code=204)
def delete_lease_item(item_id: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT project_id FROM lease_items WHERE id=?", (item_id,)).fetchone()
    pid = row["project_id"] if row else None
    if row:
        _capture_version(conn, pid, user, "Edit")
        conn.execute("DELETE FROM lease_items WHERE id=?", (item_id,))
        conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    if pid is not None:
        _log_edit(pid, user, "Removed lease item")


# ── Lease misc priced items ───────────────────────────────────────────────────
@app.post("/projects/{pid}/lease-misc", status_code=201)
def create_lease_misc(pid: int, data: LeaseMiscCreate, user: dict = Depends(current_user)):
    conn = get_conn()
    if not conn.execute("SELECT 1 FROM projects WHERE id=?", (pid,)).fetchone():
        conn.close()
        raise HTTPException(404, "Project not found")
    _capture_version(conn, pid, user, "Edit")
    nxt = conn.execute("SELECT COALESCE(MAX(sort_order),-1)+1 FROM lease_misc WHERE project_id=?", (pid,)).fetchone()[0]
    c = conn.execute(
        "INSERT INTO lease_misc (project_id,name,setup_price,annual_price,sort_order) VALUES (?,?,?,?,?)",
        (pid, (data.name or "").strip(), max(float(data.setup_price), 0), max(float(data.annual_price), 0), nxt),
    )
    mid = c.lastrowid
    conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    row = conn.execute("SELECT * FROM lease_misc WHERE id=?", (mid,)).fetchone()
    conn.close()
    _log_edit(pid, user, "Added misc price item")
    return row_to_dict(row)


@app.put("/lease-misc/{mid}")
def update_lease_misc(mid: int, data: LeaseMiscUpdate, user: dict = Depends(current_user)):
    conn = get_conn()
    existing = conn.execute("SELECT * FROM lease_misc WHERE id=?", (mid,)).fetchone()
    if not existing:
        conn.close()
        raise HTTPException(404, "Misc item not found")
    pid = existing["project_id"]
    _capture_version(conn, pid, user, "Edit")
    conn.execute(
        "UPDATE lease_misc SET name=?,setup_price=?,annual_price=? WHERE id=?",
        ((data.name or "").strip(), max(float(data.setup_price), 0), max(float(data.annual_price), 0), mid),
    )
    conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    row = conn.execute("SELECT * FROM lease_misc WHERE id=?", (mid,)).fetchone()
    conn.close()
    _log_edit(pid, user, "Edited misc price item")
    return row_to_dict(row)


@app.delete("/lease-misc/{mid}", status_code=204)
def delete_lease_misc(mid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT project_id FROM lease_misc WHERE id=?", (mid,)).fetchone()
    pid = row["project_id"] if row else None
    if row:
        _capture_version(conn, pid, user, "Edit")
        conn.execute("DELETE FROM lease_misc WHERE id=?", (mid,))
        conn.execute("UPDATE projects SET updated_at=datetime('now') WHERE id=?", (pid,))
    conn.commit()
    conn.close()
    if pid is not None:
        _log_edit(pid, user, "Removed misc price item")


# ── Quote calculation & snapshots ─────────────────────────────────────────────

def _build_quote_inputs(p: dict, parts_data: list[dict]):
    proj_inputs = ProjectInputs(
        quantity_of_assemblies=p["quantity_of_assemblies"],
        internal_margin=p["internal_margin"],
        year_of_execution=p["year_of_execution"],
        assembly_pp_internal=p["assembly_pp_internal"],
        assembly_pp_external=p["assembly_pp_external"],
        assembly_first_part_setup=p["assembly_first_part_setup"],
        setup_splitting_hrs=p["setup_splitting_hrs"],
        shipping_cost=p.get("shipping_cost", 0),
        osp_margin=p.get("osp_margin", 0.10),
    )
    lc = p.get("labor_constants", "formed_parts") or "formed_parts"
    part_inputs = [PartInputs(
        quantity_per_assembly=pt["quantity_per_assembly"],
        forming_time_hrs=pt["forming_time_hrs"],
        scanning_time_hrs=pt["scanning_time_hrs"],
        cutting_time_hrs=pt["cutting_time_hrs"],
        est_pre_if_procedures=pt["est_pre_if_procedures"],
        est_if_procedures=pt["est_if_procedures"],
        cost_per_sheet=pt["cost_per_sheet"],
        ht_cost_per_part=pt["ht_cost_per_part"],
        unistrut=bool(pt["unistrut"]),
        robot_strength=pt["robot_strength"],
        pp_internal=pt["pp_internal"],
        pp_external=pt["pp_external"],
        first_part_additional_setup=pt["first_part_additional_setup"],
        setup_skirt_path_plan_sim_hrs=pt["setup_skirt_path_plan_sim_hrs"],
        parts_per_sheet=pt.get("parts_per_sheet", 1) or 1,
        shipping_cost_per_part=pt.get("shipping_cost_per_part", 0),
        manufacturing_method=pt.get("manufacturing_method", "roboformed"),
        other_mfg_internal=bool(pt.get("other_mfg_internal", 1)),
        other_mfg_cost=pt.get("other_mfg_cost", 0),
        other_mfg_cost_dup=pt.get("other_mfg_cost_dup", 0),
        labor_constants=lc,
        custom_robot_rate=pt.get("custom_robot_cost_per_hr"),
    ) for pt in parts_data]
    return proj_inputs, part_inputs


def _load_lease_items(pid: int) -> list[dict]:
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM lease_items WHERE project_id=? ORDER BY sort_order, id", (pid,)
        ).fetchall()
        return [row_to_dict(r) for r in rows]
    finally:
        conn.close()


def _load_lease_misc(pid: int) -> list[dict]:
    conn = get_conn()
    try:
        rows = conn.execute(
            "SELECT * FROM lease_misc WHERE project_id=? ORDER BY sort_order, id", (pid,)
        ).fetchall()
        return [row_to_dict(r) for r in rows]
    finally:
        conn.close()


def compute_quote_result(p: dict, parts_data: list[dict]) -> dict:
    """Compute the full quote result live from the current pricing constants."""
    if (p.get("business_model") or "parts") == "lease":
        lease_items = _load_lease_items(p["id"])
        lease_misc = _load_lease_misc(p["id"])
        result = calc_lease_quote(p, lease_items, lease_misc)
        result["project"] = p
        result["parts"] = []
        result["lease_items"] = lease_items
        result["lease_misc"] = lease_misc
        return result
    proj_inputs, part_inputs = _build_quote_inputs(p, parts_data)
    result = calc_project_quote(proj_inputs, part_inputs)
    year_prices = {}
    for yr in [2026, 2027, 2028]:
        yr_inputs, _ = _build_quote_inputs({**p, "year_of_execution": yr}, parts_data)
        yr_result = calc_project_quote(yr_inputs, part_inputs)
        year_prices[yr] = {
            "quoted_price":         yr_result["quoted_price"],
            "total_cost":           yr_result["total_cost"],
            "first_assembly_price": yr_result["first_assembly_price"],
            "dup_assembly_price":   yr_result["dup_assembly_price"],
        }
    result["year_prices"] = year_prices
    result["project"] = p
    result["parts"] = parts_data
    return result


def _inputs_fingerprint(p: dict, parts_data: list[dict], lease_items: Optional[list[dict]] = None, lease_misc: Optional[list[dict]] = None) -> str:
    """Stable hash of the quote-affecting inputs. Used to detect when a project's saved
    inputs have diverged from its active (frozen) quote snapshot. For lease projects,
    pass the snapshot's stored lease_items when hashing the frozen side."""
    if (p.get("business_model") or "parts") == "lease":
        items = lease_items if lease_items is not None else _load_lease_items(p["id"])
        misc = lease_misc if lease_misc is not None else _load_lease_misc(p["id"])
        blob = {
            "business_model": "lease",
            "lease_years": int(p.get("lease_years") or 3),
            "lease_mode": p.get("lease_mode") or "subscription",
            "cell_install_price": p.get("cell_install_price"),
            "support": {k: int(p.get(k) or 0) for k in (
                "support_me_units", "support_me_years", "support_rpe_units", "support_rpe_years",
                "support_mfg_units", "support_mfg_years", "mfg_install_units")},
            "items": sorted(
                [{"kind": it.get("kind"), "robot_type": it.get("robot_type"), "quantity": int(it.get("quantity") or 0)}
                 for it in items],
                key=lambda x: (x["kind"], x["robot_type"] or "", x["quantity"]),
            ),
            "misc": sorted(
                [{"name": m.get("name") or "", "setup": float(m.get("setup_price") or 0), "annual": float(m.get("annual_price") or 0)}
                 for m in misc],
                key=lambda x: (x["name"], x["setup"], x["annual"]),
            ),
        }
        return hashlib.sha256(json.dumps(blob, sort_keys=True, default=str).encode("utf-8")).hexdigest()[:16]
    proj_inputs, part_inputs = _build_quote_inputs(p, parts_data)
    # Only pricing-affecting inputs belong here. Identity/display fields (quote name,
    # material_type, billing code, part names) are excluded so renaming or relabelling
    # a quote does not falsely flag it "out of date".
    blob = {
        "project": dataclasses.asdict(proj_inputs),
        "parts": [dataclasses.asdict(pi) for pi in part_inputs],
    }
    return hashlib.sha256(json.dumps(blob, sort_keys=True, default=str).encode("utf-8")).hexdigest()[:16]


def _load_project_and_parts(conn, pid: int):
    proj_row = conn.execute("SELECT * FROM projects WHERE id=?", (pid,)).fetchone()
    if not proj_row:
        return None, None
    parts_rows = conn.execute(
        "SELECT * FROM parts WHERE project_id=? ORDER BY sort_order, id", (pid,)
    ).fetchall()
    return row_to_dict(proj_row), [row_to_dict(r) for r in parts_rows]


def _snapshot_meta(row) -> dict:
    d = dict(row)
    d.pop("result_json", None)
    d.pop("inputs_json", None)
    d["is_active"] = bool(d["is_active"])
    d["is_reconstructed"] = bool(d.get("is_reconstructed", 0))
    return d


def _create_snapshot(conn, pid: int, result: dict, inputs: dict, *, label: str,
                     make_active: bool, created_by: Optional[str] = None,
                     reconstructed: bool = False) -> int:
    if make_active:
        conn.execute("UPDATE quote_snapshots SET is_active=0 WHERE project_id=?", (pid,))
    cur = conn.execute(
        """INSERT INTO quote_snapshots
           (project_id, created_by, label, pricing_version, pricing_summary,
            quoted_price, result_json, inputs_json, is_active, is_reconstructed)
           VALUES (?,?,?,?,?,?,?,?,?,?)""",
        (pid, created_by, label, pricing_version(), pricing_summary(),
         result.get("quoted_price"), json.dumps(result), json.dumps(inputs),
         1 if make_active else 0, 1 if reconstructed else 0),
    )
    return cur.lastrowid


def _recompute_active_snapshot(pid: int, label: str, created_by: Optional[str] = None) -> None:
    """Recompute the quote at CURRENT pricing and store it as the active snapshot.
    If the current active snapshot was on a *different* pricing version (e.g. a
    customer-facing quote frozen under old pricing), it's archived to history first
    so it isn't lost; same-pricing edits just update in place (no history spam)."""
    conn = get_conn()
    try:
        p, parts_data = _load_project_and_parts(conn, pid)
        if not p:
            return
        active = conn.execute(
            "SELECT * FROM quote_snapshots WHERE project_id=? AND is_active=1", (pid,)
        ).fetchone()
        result = compute_quote_result(p, parts_data)
        inputs = {"project": p, "parts": parts_data}
        if active is not None and active["pricing_version"] == pricing_version():
            conn.execute(
                """UPDATE quote_snapshots SET result_json=?, inputs_json=?, quoted_price=?,
                   pricing_summary=?, created_at=datetime('now'), label=? WHERE id=?""",
                (json.dumps(result), json.dumps(inputs), result.get("quoted_price"),
                 pricing_summary(), label, active["id"]),
            )
        else:
            _create_snapshot(conn, pid, result, inputs, label=label,
                             make_active=True, created_by=created_by)
        conn.commit()
    finally:
        conn.close()


def _log_edit(pid: int, user: dict, summary: str) -> None:
    """Record an input-change audit entry (who + when). Best-effort."""
    try:
        conn = get_conn()
        conn.execute(
            "INSERT INTO project_edits (project_id, user_email, user_name, summary) VALUES (?,?,?,?)",
            (pid, user.get("email"), user.get("display_name") or user.get("_name"), summary),
        )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"[log_edit] project {pid} failed: {e}")


# Human labels for the input fields we track in the per-quote change history.
_PROJECT_FIELD_LABELS = {
    "name": "Quote name", "quantity_of_assemblies": "Assemblies", "material_type": "Material",
    "internal_margin": "Internal margin", "year_of_execution": "Year of execution",
    "assembly_pp_internal": "Assembly post-processing (internal)", "assembly_pp_external": "Assembly post-processing (external)",
    "assembly_first_part_setup": "First-assembly setup", "setup_splitting_hrs": "Setup splitting (hrs)",
    "shipping_cost": "Shipping cost", "osp_margin": "OSP margin", "labor_constants": "Labor model",
    "machina_branch": "Machina Vertical", "project_code": "Billing Code", "quote_status": "Status",
    "lease_years": "Commitment length", "lease_mode": "Edge Factory model",
    "support_me_units": "ME support units", "support_me_years": "ME support years",
    "support_rpe_units": "RPE support units", "support_rpe_years": "RPE support years",
    "support_mfg_units": "Mfg support units", "support_mfg_years": "Mfg support years",
    "mfg_install_units": "Manufacturing install units", "cell_install_price": "Cell install price",
}
_PART_FIELD_LABELS = {
    "name": "Part name", "quantity_per_assembly": "Qty per assembly",
    "forming_time_hrs": "Forming time (hrs)", "scanning_time_hrs": "Scanning time (hrs)", "cutting_time_hrs": "Cutting time (hrs)",
    "est_pre_if_procedures": "Pre-IF trials", "est_if_procedures": "IF trials",
    "parts_per_sheet": "Parts per sheet", "cost_per_sheet": "Cost per sheet", "ht_cost_per_part": "Heat-treat cost",
    "unistrut": "Unistrut", "robot_strength": "Robot size", "pp_internal": "Post-processing (internal)", "pp_external": "Post-processing (external)",
    "first_part_additional_setup": "First-part extra setup", "setup_skirt_path_plan_sim_hrs": "Skirt / path-plan / sim (hrs)",
    "shipping_cost_per_part": "Shipping per part", "manufacturing_method": "Manufacturing method",
    "other_mfg_cost": "Other mfg cost", "other_mfg_cost_dup": "Other mfg cost (duplicate)",
}


def _fmt_val(v) -> str:
    if v is None:
        return "—"
    if isinstance(v, float):
        return f"{v:g}"
    return str(v)


def _diff_fields(old_row, data, labels: dict):
    """Return [(label, old_str, new_str)] for tracked fields whose value changed.
    A new value of None means 'not provided' and is skipped (no change logged)."""
    changes = []
    old_keys = set(old_row.keys()) if hasattr(old_row, "keys") else set()
    for f, label in labels.items():
        if not hasattr(data, f):
            continue
        new = getattr(data, f)
        if new is None:
            continue
        old = old_row[f] if f in old_keys else None
        # Compare numerically where possible so 3 vs 3.0 isn't a change.
        try:
            same = float(old) == float(new)
        except (TypeError, ValueError):
            same = (old or "") == (new or "") if isinstance(new, str) else old == new
        if not same:
            changes.append((label, _fmt_val(old), _fmt_val(new)))
    return changes


def _log_field_edits(pid: int, user: dict, scope: Optional[str], changes) -> None:
    """Record field-level before/after rows (best-effort)."""
    if not changes:
        return
    try:
        conn = get_conn()
        for label, old, new in changes:
            conn.execute(
                "INSERT INTO project_edits (project_id, user_email, user_name, scope, field, old_value, new_value) VALUES (?,?,?,?,?,?,?)",
                (pid, user.get("email"), user.get("display_name") or user.get("_name"), scope, label, old, new),
            )
        conn.commit()
        conn.close()
    except Exception as e:
        print(f"[log_field_edits] project {pid} failed: {e}")


# ── Restorable input versions (Google-Docs-style rollback) ────────────────────
# The project / part / lease columns whose values make up a quote's inputs.
_PROJECT_INPUT_COLS = [
    "name", "quantity_of_assemblies", "material_type", "internal_margin", "year_of_execution",
    "assembly_pp_internal", "assembly_pp_external", "assembly_first_part_setup", "setup_splitting_hrs",
    "shipping_cost", "osp_margin", "labor_constants", "internal_notes", "quote_status", "project_code",
    "machina_branch", "business_model", "lease_years", "lease_mode",
    "support_me_units", "support_me_years", "support_rpe_units", "support_rpe_years",
    "support_mfg_units", "support_mfg_years", "mfg_install_units", "cell_install_price",
]
_PART_COLS = [
    "name", "quantity_per_assembly", "forming_time_hrs", "scanning_time_hrs", "cutting_time_hrs",
    "est_pre_if_procedures", "est_if_procedures", "parts_per_sheet", "cost_per_sheet", "ht_cost_per_part",
    "unistrut", "robot_strength", "pp_internal", "pp_external", "first_part_additional_setup",
    "setup_skirt_path_plan_sim_hrs", "shipping_cost_per_part", "manufacturing_method",
    "other_mfg_internal", "other_mfg_cost", "other_mfg_cost_dup", "custom_robot_cost_per_hr",
    "internal_notes", "sort_order",
]
_LEASE_ITEM_COLS = ["kind", "robot_type", "quantity", "sort_order"]
_LEASE_MISC_COLS = ["name", "setup_price", "annual_price", "sort_order"]


def _insert_from(conn, table: str, cols: list, data: dict, extra: Optional[dict] = None):
    allc = (list(extra.keys()) if extra else []) + cols
    vals = (list(extra.values()) if extra else []) + [data.get(c) for c in cols]
    conn.execute(f"INSERT INTO {table} ({','.join(allc)}) VALUES ({','.join('?' for _ in allc)})", vals)


def _capture_version(conn, pid: int, user: dict, label: str, min_gap_seconds: int = 180) -> None:
    """Snapshot the current project+parts+lease input state as a restorable version.
    Throttled: skips if the newest version is younger than min_gap_seconds, unless the
    label begins with '!' (forced). Uses the caller's connection (same transaction)."""
    try:
        force = label.startswith("!")
        lbl = label[1:] if force else label
        if not force:
            last = conn.execute(
                "SELECT created_at FROM project_versions WHERE project_id=? ORDER BY id DESC LIMIT 1", (pid,)
            ).fetchone()
            if last is not None:
                age = conn.execute(
                    "SELECT (strftime('%s','now') - strftime('%s', ?)) AS a", (last["created_at"],)
                ).fetchone()
                if age is not None and age["a"] is not None and age["a"] < min_gap_seconds:
                    return
        p, parts = _load_project_and_parts(conn, pid)
        if not p:
            return
        li = [dict(r) for r in conn.execute("SELECT * FROM lease_items WHERE project_id=?", (pid,)).fetchall()]
        lm = [dict(r) for r in conn.execute("SELECT * FROM lease_misc WHERE project_id=?", (pid,)).fetchall()]
        conn.execute(
            "INSERT INTO project_versions (project_id, created_by, label, inputs) VALUES (?,?,?,?)",
            (pid, user.get("email"), lbl, json.dumps({"project": p, "parts": parts, "lease_items": li, "lease_misc": lm})),
        )
    except Exception as e:
        print(f"[capture_version] project {pid} failed: {e}")


# Serializes the historical-pricing global patch below. FastAPI runs sync routes in a
# threadpool, so without this two concurrent price-history calls could read each other's
# patched constants and return wrong numbers. Held from patch until restore() releases it.
_PRICING_LOCK = threading.Lock()


def _apply_pricing(rates: dict, labor_era: str):
    """Temporarily patch the calc module's pricing constants (rates + labor/part tables) to a
    historical set. Returns a restore() callable that MUST be called (it releases the lock).
    Robot-improvement / trial / project-hours and the labor roles were unchanged across
    versions, so only rates + labor/part tables are swapped."""
    _PRICING_LOCK.acquire()
    try:
        saved = {n: getattr(_calc, n) for n in (
            "HOURLY_RATES", "LABOR_HOURS_FORMED_PARTS", "LABOR_HOURS_CUSTOM_AUTO",
            "PART_HOURS_FORMED_PARTS", "PART_HOURS_CUSTOM_AUTO", "LABOR_HOURS_SETS", "PART_HOURS_SETS")}

        patched_rates = dict(saved["HOURLY_RATES"])
        for k in ("Small", "Medium", "Large"):
            patched_rates[k] = {2026: rates[k], 2027: rates[k], 2028: rates[k]}
        _calc.HOURLY_RATES = patched_rates

        if labor_era == "legacy":
            _calc.LABOR_HOURS_FORMED_PARTS = _legacy.OLD_LABOR_FORMED_PARTS
            _calc.LABOR_HOURS_CUSTOM_AUTO  = _legacy.OLD_LABOR_CUSTOM_AUTO
            _calc.PART_HOURS_FORMED_PARTS  = _legacy.OLD_PART_HOURS_FORMED
            _calc.PART_HOURS_CUSTOM_AUTO   = _legacy.OLD_PART_HOURS_CUSTOM
            _calc.LABOR_HOURS_SETS = {"formed_parts": _legacy.OLD_LABOR_FORMED_PARTS, "custom_auto": _legacy.OLD_LABOR_CUSTOM_AUTO}
            _calc.PART_HOURS_SETS  = {"formed_parts": _legacy.OLD_PART_HOURS_FORMED, "custom_auto": _legacy.OLD_PART_HOURS_CUSTOM}
    except Exception:
        _PRICING_LOCK.release()
        raise

    def restore():
        try:
            for n, v in saved.items():
                setattr(_calc, n, v)
        finally:
            _PRICING_LOCK.release()
    return restore


@app.get("/projects/{pid}/price-history")
def price_history(pid: int, user: dict = Depends(current_user)):
    """For the project's CURRENT inputs, what the quote would price at under each past pricing
    version (full pricing: rates + labor assumptions) — showing how updates moved this quote."""
    conn = get_conn()
    p, parts_data = _load_project_and_parts(conn, pid)
    conn.close()
    if not p:
        raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        raise HTTPException(403, "You don't have access to this project")

    live_ver = PRICING_VERSIONS[0][0]
    out = []
    for version, eff, rates, era in PRICING_VERSIONS:
        restore = _apply_pricing(rates, era)
        try:
            res = compute_quote_result(p, parts_data)
        finally:
            restore()
        out.append({
            "version":              version,
            "effective":            eff,
            "quoted_price":         res["quoted_price"],
            "is_current":           version == live_ver,
        })
    return out


@app.get("/projects/{pid}/edits")
def list_edits(pid: int, user: dict = Depends(current_user)):
    """Audit log of who changed this project's inputs and when (not app/pricing updates)."""
    conn = get_conn()
    p, _ = _load_project_and_parts(conn, pid)
    if not p:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")
    rows = conn.execute(
        "SELECT * FROM project_edits WHERE project_id=? ORDER BY created_at DESC, id DESC LIMIT 200", (pid,)
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.get("/projects/{pid}/versions")
def list_versions(pid: int, user: dict = Depends(current_user)):
    """Restorable input versions for a quote (newest first)."""
    conn = get_conn()
    p, _ = _load_project_and_parts(conn, pid)
    if not p:
        conn.close(); raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close(); raise HTTPException(403, "You don't have access to this project")
    rows = conn.execute(
        "SELECT id, created_at, created_by, label FROM project_versions WHERE project_id=? ORDER BY id DESC LIMIT 100",
        (pid,),
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/projects/{pid}/versions/{vid}/restore")
def restore_version(pid: int, vid: int, user: dict = Depends(current_user)):
    """Roll the quote's inputs (project + parts + lease items/misc) back to a saved
    version. The current state is captured first so the restore itself is undoable."""
    conn = get_conn()
    p, _ = _load_project_and_parts(conn, pid)
    if not p:
        conn.close(); raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close(); raise HTTPException(403, "You don't have access to this project")
    v = conn.execute("SELECT * FROM project_versions WHERE id=? AND project_id=?", (vid, pid)).fetchone()
    if not v:
        conn.close(); raise HTTPException(404, "Version not found")
    data = json.loads(v["inputs"])
    proj = data.get("project") or {}
    parts = data.get("parts") or []
    litems = data.get("lease_items") or []
    lmisc = data.get("lease_misc") or []
    _capture_version(conn, pid, user, "!Before restore")
    sets = ", ".join(f"{c}=?" for c in _PROJECT_INPUT_COLS)
    conn.execute(
        f"UPDATE projects SET {sets}, updated_at=datetime('now') WHERE id=?",
        [proj.get(c) for c in _PROJECT_INPUT_COLS] + [pid],
    )
    conn.execute("DELETE FROM parts WHERE project_id=?", (pid,))
    for pt in parts:
        _insert_from(conn, "parts", _PART_COLS, pt, extra={"project_id": pid})
    conn.execute("DELETE FROM lease_items WHERE project_id=?", (pid,))
    for it in litems:
        _insert_from(conn, "lease_items", _LEASE_ITEM_COLS, it, extra={"project_id": pid})
    conn.execute("DELETE FROM lease_misc WHERE project_id=?", (pid,))
    for m in lmisc:
        _insert_from(conn, "lease_misc", _LEASE_MISC_COLS, m, extra={"project_id": pid})
    conn.commit()
    conn.close()
    _log_edit(pid, user, f"Restored inputs to the version from {v['created_at']} UTC")
    return {"ok": True}


def backfill_reconstructed_baselines() -> None:
    """One-time: give every existing project a reconstructed baseline priced at the FULL pricing
    (rates + labor assumptions) that was live when it was last edited. Runs once (user_version>=3);
    only creates/replaces auto-reconstructed baselines — never touches a user-created/refreshed one."""
    conn = get_conn()
    try:
        ver = conn.execute("PRAGMA user_version").fetchone()[0]
        if ver >= 3:
            return
        proj_ids = [r[0] for r in conn.execute("SELECT id FROM projects").fetchall()]
        for pid in proj_ids:
            active = conn.execute(
                "SELECT is_reconstructed FROM quote_snapshots WHERE project_id=? AND is_active=1", (pid,)
            ).fetchone()
            if active is not None and not active["is_reconstructed"]:
                continue  # a real (edited/refreshed) baseline exists — leave it alone
            p, parts_data = _load_project_and_parts(conn, pid)
            if not p:
                continue
            version, _eff, rates, era = version_as_of(p.get("updated_at"))
            restore = _apply_pricing(rates, era)
            try:
                result = compute_quote_result(p, parts_data)
                conn.execute("DELETE FROM quote_snapshots WHERE project_id=? AND is_reconstructed=1", (pid,))
                _create_snapshot(conn, pid, result, {"project": p, "parts": parts_data},
                                 label=f"Reconstructed baseline (pricing {version})",
                                 make_active=True, reconstructed=True)
            except Exception as e:
                print(f"[backfill] project {pid} failed: {e}")
            finally:
                restore()
        conn.execute("PRAGMA user_version = 3")
        conn.commit()
    finally:
        conn.close()


@app.get("/projects/{pid}/quote")
def get_quote(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    p, parts_data = _load_project_and_parts(conn, pid)
    if not p:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")

    active = conn.execute(
        "SELECT * FROM quote_snapshots WHERE project_id=? AND is_active=1", (pid,)
    ).fetchone()
    if active is None:
        # First time this project's quote is viewed — establish the baseline snapshot.
        result = compute_quote_result(p, parts_data)
        _create_snapshot(conn, pid, result, {"project": p, "parts": parts_data},
                         label="Initial quote", make_active=True, created_by=user["email"])
        conn.commit()
        active = conn.execute(
            "SELECT * FROM quote_snapshots WHERE project_id=? AND is_active=1", (pid,)
        ).fetchone()

    frozen = json.loads(active["result_json"])
    cur_ver = pricing_version()
    stale = active["pricing_version"] != cur_ver

    # Inputs are auto-saved as the user edits, but the quote is a frozen snapshot — so
    # detect when the saved inputs no longer match the snapshot the quote was built from.
    frozen_proj = frozen.get("project")
    frozen_parts = frozen.get("parts")
    inputs_stale = False
    if frozen_proj is not None and frozen_parts is not None:
        try:
            inputs_stale = _inputs_fingerprint(p, parts_data) != _inputs_fingerprint(frozen_proj, frozen_parts, frozen.get("lease_items") or [], frozen.get("lease_misc") or [])
        except Exception:
            inputs_stale = False

    # When out of date (pricing and/or inputs), also compute what the quote would be now
    # (for the "was X, now Y" comparison), without saving it.
    if stale or inputs_stale:
        preview = compute_quote_result(p, parts_data)
        if (p.get("business_model") or "parts") == "lease":
            frozen["current_preview"] = {
                "quoted_price":   preview["quoted_price"],
                "total_contract": preview.get("total_contract"),
                "annual_total":   preview.get("annual_total"),
                "setup_total":    preview.get("setup_total"),
            }
        else:
            frozen["current_preview"] = {
                "quoted_price":         preview["quoted_price"],
                "first_assembly_price": preview["first_assembly_price"],
                "dup_assembly_price":   preview["dup_assembly_price"],
                "year_prices":          preview["year_prices"],
            }
    # Client / project name from the linked billing code (for the proposal letterhead).
    code_customer = code_project_name = None
    if p.get("project_code"):
        crow = conn.execute(
            "SELECT customer, project_name FROM project_codes WHERE code=?", (p["project_code"],)
        ).fetchone()
        if crow:
            code_customer = crow["customer"]
            code_project_name = crow["project_name"]
    conn.close()

    # Serial, Machina branch and the linked customer are identity, not frozen pricing — always
    # surface the live values so they show on quotes whose snapshot predates these fields.
    if isinstance(frozen.get("project"), dict):
        frozen["project"]["serial"] = p.get("serial")
        frozen["project"]["machina_branch"] = p.get("machina_branch")
        frozen["project"]["code_customer"] = code_customer
        frozen["project"]["code_project_name"] = code_project_name

    frozen["snapshot"] = _snapshot_meta(active)
    frozen["stale"] = stale
    frozen["inputs_stale"] = inputs_stale
    frozen["current_pricing_version"] = cur_ver
    frozen["current_pricing_summary"] = pricing_summary()
    return frozen


@app.post("/projects/{pid}/quote/refresh")
def refresh_quote(pid: int, user: dict = Depends(current_user)):
    """Adopt current pricing: recompute, archive the prior active snapshot to history,
    and make the new one active."""
    conn = get_conn()
    p, parts_data = _load_project_and_parts(conn, pid)
    if not p:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")
    result = compute_quote_result(p, parts_data)
    sid = _create_snapshot(conn, pid, result, {"project": p, "parts": parts_data},
                           label="Refreshed to current pricing", make_active=True,
                           created_by=user["email"])
    _capture_version(conn, pid, user, "!Updated quote")
    conn.commit()
    conn.close()
    _log_edit(pid, user, "Updated quote (adopted current pricing)")
    return {"ok": True, "snapshot_id": sid, "quoted_price": result.get("quoted_price")}


@app.get("/projects/{pid}/snapshots")
def list_snapshots(pid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    p, _ = _load_project_and_parts(conn, pid)
    if not p:
        conn.close()
        raise HTTPException(404, "Project not found")
    if not _can_see(p, user):
        conn.close()
        raise HTTPException(403, "You don't have access to this project")
    rows = conn.execute(
        "SELECT * FROM quote_snapshots WHERE project_id=? ORDER BY is_active DESC, created_at DESC, id DESC",
        (pid,),
    ).fetchall()
    conn.close()
    return [_snapshot_meta(r) for r in rows]


@app.get("/snapshots/{sid}")
def get_snapshot(sid: int, user: dict = Depends(current_user)):
    conn = get_conn()
    row = conn.execute("SELECT * FROM quote_snapshots WHERE id=?", (sid,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "Snapshot not found")
    p, _ = _load_project_and_parts(conn, row["project_id"])
    conn.close()
    if p and not _can_see(p, user):
        raise HTTPException(403, "You don't have access to this project")
    result = json.loads(row["result_json"])
    result["snapshot"] = _snapshot_meta(row)
    result["stale"] = row["pricing_version"] != pricing_version()
    return result


# ── Constants (admin) ─────────────────────────────────────────────────────────

@app.get("/constants")
def list_constants():
    conn = get_conn()
    rows = conn.execute("SELECT * FROM constants ORDER BY category, key").fetchall()
    conn.close()
    return [row_to_dict(r) for r in rows]


@app.get("/constants/labor-sets")
def get_labor_sets():
    """Returns labor hour constant sets, part hour sets, project hours, robot improvement, and trial reduction."""
    return {
        "labor_sets":        LABOR_HOURS_SETS,
        "part_sets":         PART_HOURS_SETS,
        "project_hours":     PROJECT_HOURS,
        "robot_improvement": ROBOT_IMPROVEMENT,
        "trial_reduction":   TRIAL_REDUCTION,
    }


@app.get("/salesforce/options")
async def salesforce_options(refresh: bool = False):
    """Salesforce Account + Opportunity lists (from Databricks), cached ~hourly.

    Temporary feed for the Project Code tab. Returns {accounts, opportunities,
    fetched_at, stale}. Never fails the whole request when a refresh errors —
    falls back to the last cached lists (marked stale)."""
    from fastapi.concurrency import run_in_threadpool
    import salesforce_source as _sf
    try:
        data = await run_in_threadpool(_sf.get_options, refresh)
    except _sf.SalesforceUnavailable as e:
        raise HTTPException(503, str(e))
    conn = get_conn()
    try:
        # Keep linked codes' names in sync with Salesforce. The link is the stable
        # SF id (sf_account_id / sf_opp_id); the stored customer/project_name mirror
        # the current SF account/opportunity names and refresh when they change.
        acc_name = {a["id"]: a["name"] for a in (data.get("accounts") or [])}
        opp_name = {o["id"]: o["name"] for o in (data.get("opportunities") or [])}
        try:
            linked = conn.execute(
                "SELECT id, sf_account_id, sf_opp_id, customer, project_name FROM project_codes "
                "WHERE sf_account_id IS NOT NULL OR sf_opp_id IS NOT NULL"
            ).fetchall()
            changed = 0
            for r in linked:
                sets, params = [], []
                new_c = acc_name.get(r["sf_account_id"]) if r["sf_account_id"] else None
                new_p = opp_name.get(r["sf_opp_id"]) if r["sf_opp_id"] else None
                if new_c and new_c != r["customer"]:
                    sets.append("customer=?"); params.append(new_c)
                if new_p and new_p != r["project_name"]:
                    sets.append("project_name=?"); params.append(new_p)
                if sets:
                    params.append(r["id"])
                    conn.execute(f"UPDATE project_codes SET {', '.join(sets)} WHERE id=?", params)
                    changed += 1
            if changed:
                conn.commit()
        except Exception as e:  # noqa: BLE001 — reconciliation must never break the endpoint
            print(f"[salesforce_options] name reconcile skipped: {e}")

        # Map each SF opportunity that already has a project code -> that code.
        code_by_opp = {
            r["sf_opp_id"]: r["code"]
            for r in conn.execute("SELECT sf_opp_id, code FROM project_codes WHERE sf_opp_id IS NOT NULL").fetchall()
        }
    finally:
        conn.close()
    return {**data, "sf_instance_url": os.environ.get("SALESFORCE_INSTANCE_URL"), "code_by_opp": code_by_opp}


# ── Project codes ─────────────────────────────────────────────────────────────

import code_gen as _codegen

PROJECT_CODE_STATUSES = ["Discovery", "Internal", "Completed", "Closed Won", "Closed Lost"]
# "Open" = active/not-done: won deals, discovery, and internal work.
OPEN_STATUSES = ("Discovery", "Closed Won", "Internal")


def _seed_status(is_closed: bool, is_won: bool) -> str:
    if is_closed:
        return "Closed Won" if is_won else "Closed Lost"
    return "Discovery"


def _all_codes(conn) -> set:
    return {r[0] for r in conn.execute("SELECT code FROM project_codes").fetchall()}


def _compute_prefix(work_type: str, team: Optional[str], customer: Optional[str]) -> str:
    if work_type == "internal":
        return _codegen.internal_prefix(team or "Other")
    return _codegen.customer_prefix(customer or "")


class CodePreviewRequest(BaseModel):
    work_type: str
    team: Optional[str] = None
    customer: Optional[str] = None


class CodeCreateRequest(BaseModel):
    work_type: str
    team: Optional[str] = None
    customer: Optional[str] = None
    project_name: Optional[str] = None
    sf_account_id: Optional[str] = None
    sf_opp_id: Optional[str] = None


class CodeEditRequest(BaseModel):
    status: Optional[str] = None
    customer: Optional[str] = None
    project_name: Optional[str] = None


@app.post("/project-codes/preview")
def preview_project_code(body: CodePreviewRequest):
    """Compute the next code for a selection without saving it."""
    prefix = _compute_prefix(body.work_type, body.team, body.customer)
    conn = get_conn()
    try:
        existing = _all_codes(conn)
    finally:
        conn.close()
    return {"code": _codegen.next_code(prefix, existing), "prefix": prefix}


@app.get("/project-codes")
def list_project_codes(status: Optional[str] = None, q: Optional[str] = None, show_all: bool = False, open: bool = False):
    conn = get_conn()
    try:
        seeded = conn.execute("SELECT COUNT(*) FROM project_codes").fetchone()[0] > 0
        clauses, params = [], []
        if status:
            clauses.append("status = ?")
            params.append(status)
        elif open:
            # "Open" = Closed Won + Discovery + Internal.
            clauses.append(f"status IN ({','.join('?' * len(OPEN_STATUSES))})")
            params += list(OPEN_STATUSES)
        # No status/open (or show_all) → return every code.
        if q:
            like = f"%{q}%"
            clauses.append("(code LIKE ? OR customer LIKE ? OR project_name LIKE ?)")
            params += [like, like, like]
        sql = "SELECT * FROM project_codes"
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY status_updated_at DESC, id DESC"
        rows = [row_to_dict(r) for r in conn.execute(sql, params).fetchall()]
    finally:
        conn.close()
    return {"codes": rows, "seeded": seeded, "statuses": PROJECT_CODE_STATUSES}


@app.post("/project-codes")
def create_project_code(body: CodeCreateRequest, user: dict = Depends(current_user)):
    if body.work_type not in ("customer", "internal"):
        raise HTTPException(400, "work_type must be 'customer' or 'internal'")
    prefix = _compute_prefix(body.work_type, body.team, body.customer)
    name = user.get("_name") or user["display_name"]
    # Internal work has no customer — the "customer" is the internal team,
    # labelled "Machina <Team>" so it reads clearly as internal.
    customer = (f"Machina {body.team}" if body.team else "Machina") if body.work_type == "internal" else body.customer
    # Internal work starts as "Internal"; customer work starts in "Discovery".
    initial_status = "Internal" if body.work_type == "internal" else "Discovery"
    conn = get_conn()
    try:
        # One project code per Salesforce account+opportunity: if this opportunity
        # already has a code, return it instead of minting a new one.
        if body.sf_opp_id:
            dup = conn.execute("SELECT * FROM project_codes WHERE sf_opp_id=? LIMIT 1", (body.sf_opp_id,)).fetchone()
            if dup:
                return {**row_to_dict(dup), "existing": True}
        code = _codegen.next_code(prefix, _all_codes(conn))
        cur = conn.execute(
            """INSERT INTO project_codes
               (code, work_type, team, customer, project_name, status, sf_account_id, sf_opp_id,
                source, created_by, created_by_name)
               VALUES (?,?,?,?,?, ?, ?,?, 'generated', ?,?)""",
            (code, body.work_type, body.team, customer, body.project_name, initial_status,
             body.sf_account_id, body.sf_opp_id, user["email"], name),
        )
        code_id = cur.lastrowid
        conn.execute(
            """INSERT INTO project_code_status_events (code_id, field, old_value, new_value, changed_by, changed_by_name)
               VALUES (?, 'status', NULL, ?, ?, ?)""",
            (code_id, initial_status, user["email"], name),
        )
        conn.commit()
        row = row_to_dict(conn.execute("SELECT * FROM project_codes WHERE id=?", (code_id,)).fetchone())
    finally:
        conn.close()
    return {**row, "existing": False}


@app.patch("/project-codes/{code_id}")
def edit_project_code(code_id: int, body: CodeEditRequest, user: dict = Depends(current_user)):
    """Edit a code's status / customer / project name. Each changed field is
    recorded in the history. The code itself is never changed."""
    name = user.get("_name") or user["display_name"]
    conn = get_conn()
    try:
        row = conn.execute("SELECT * FROM project_codes WHERE id=?", (code_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Project code not found")

        # (field, column, old, new) for each actual change. Columns are a fixed
        # whitelist — `code` is never among them.
        changes: list[tuple[str, str, object, object]] = []
        if body.status is not None and body.status != row["status"]:
            if body.status not in PROJECT_CODE_STATUSES:
                raise HTTPException(400, f"status must be one of {PROJECT_CODE_STATUSES}")
            changes.append(("status", "status", row["status"], body.status))
        # Names sourced from Salesforce (linked account / opportunity) are read-only.
        if body.customer is not None and not row["sf_account_id"]:
            new_c = body.customer.strip() or None
            if (new_c or None) != (row["customer"] or None):
                changes.append(("customer", "customer", row["customer"], new_c))
        if body.project_name is not None and not row["sf_opp_id"]:
            new_p = body.project_name.strip() or None
            if (new_p or None) != (row["project_name"] or None):
                changes.append(("project_name", "project_name", row["project_name"], new_p))

        for field, col, old, new in changes:
            conn.execute(f"UPDATE project_codes SET {col}=? WHERE id=?", (new, code_id))
            conn.execute(
                """INSERT INTO project_code_status_events (code_id, field, old_value, new_value, changed_by, changed_by_name)
                   VALUES (?,?,?,?,?,?)""",
                (code_id, field, old, new, user["email"], name),
            )
        if any(f == "status" for f, _, _, _ in changes):
            conn.execute("UPDATE project_codes SET status_updated_at=datetime('now') WHERE id=?", (code_id,))
        if changes:
            conn.commit()
        updated = row_to_dict(conn.execute("SELECT * FROM project_codes WHERE id=?", (code_id,)).fetchone())
    finally:
        conn.close()
    return updated


@app.get("/project-codes/{code_id}/history")
def project_code_history(code_id: int):
    conn = get_conn()
    try:
        rows = [row_to_dict(r) for r in conn.execute(
            "SELECT * FROM project_code_status_events WHERE code_id=? ORDER BY changed_at ASC, id ASC",
            (code_id,),
        ).fetchall()]
    finally:
        conn.close()
    return rows


@app.post("/project-codes/seed")
async def seed_project_codes(user: dict = Depends(require_admin)):
    """STRICTLY ONE-TIME initial import of existing project codes from Databricks,
    as a uniqueness baseline. Runs only when the list is empty — once seeded, the
    tool's list diverges and never re-pulls from the old Databricks list; new codes
    come only from generation in this tool."""
    from fastapi.concurrency import run_in_threadpool
    import salesforce_source as _sf
    # Divergence guard: never re-pull once the list has any codes.
    conn0 = get_conn()
    try:
        already = conn0.execute("SELECT COUNT(*) FROM project_codes").fetchone()[0]
    finally:
        conn0.close()
    if already:
        return {"inserted": 0, "total": already, "skipped": "already seeded — the list is now independent of the old Databricks list"}
    try:
        seed = await run_in_threadpool(_sf.fetch_seed_rows)
    except _sf.SalesforceUnavailable as e:
        raise HTTPException(503, str(e))
    inserted = 0
    conn = get_conn()
    try:
        existing = _all_codes(conn)
        for s in seed:
            code = s.get("code")
            if not code or code in existing:
                continue
            conn.execute(
                """INSERT INTO project_codes
                   (code, work_type, team, customer, project_name, status, sf_account_id, sf_opp_id,
                    source, created_at, status_updated_at, sf_account_index, sf_opp_index)
                   VALUES (?, 'customer', NULL, ?, ?, ?, ?, ?, 'seed',
                           COALESCE(?, datetime('now')), datetime('now'), ?, ?)""",
                (code, s.get("customer"), s.get("project_name"),
                 _seed_status(s.get("is_closed"), s.get("is_won")),
                 s.get("sf_account_id"), s.get("sf_opp_id"), s.get("created_date"),
                 s.get("sf_account_index"), s.get("sf_opp_index")),
            )
            existing.add(code)
            inserted += 1
        conn.commit()
        total = conn.execute("SELECT COUNT(*) FROM project_codes").fetchone()[0]
    finally:
        conn.close()
    return {"inserted": inserted, "total": total}


@app.put("/constants/{key}")
def update_constant(key: str, data: ConstantUpdate, user: dict = Depends(require_admin)):
    conn = get_conn()
    conn.execute("UPDATE constants SET value=? WHERE key=?", (data.value, key))
    conn.commit()
    row = conn.execute("SELECT * FROM constants WHERE key=?", (key,)).fetchone()
    conn.close()
    if not row:
        raise HTTPException(404, "Constant not found")
    return row_to_dict(row)


# ── Identity & users ──────────────────────────────────────────────────────────

@app.get("/me")
def get_me(background: BackgroundTasks, user: dict = Depends(current_user)):
    """Current signed-in user: identity, permission level, and last acknowledged version.
    Returns immediately; the visit is recorded after the response is sent."""
    background.add_task(record_visit, user["email"], user.get("_name") or user["display_name"])
    return {
        "email":                user["email"],
        "display_name":         user["display_name"],
        "is_admin":             user["is_admin"],
        "access_scope":         user["access_scope"],
        "acknowledged_version": user["acknowledged_version"],
    }


@app.post("/me/acknowledge-version")
def acknowledge_version(data: AckVersion, user: dict = Depends(current_user)):
    """Record that this user has seen a given release-notes version."""
    conn = get_conn()
    conn.execute(
        """INSERT INTO users (email, display_name, is_admin, access_scope, acknowledged_version, access_count)
           VALUES (?,?,?,?,?,0)
           ON CONFLICT(email) DO UPDATE SET acknowledged_version=excluded.acknowledged_version""",
        (user["email"], user.get("_name") or user["display_name"],
         1 if user["is_admin"] else 0, user.get("access_scope", "all"), data.version),
    )
    conn.commit()
    conn.close()
    return {"ok": True, "acknowledged_version": data.version}


@app.get("/admin/users")
def list_users(user: dict = Depends(require_admin)):
    """Admin: everyone who has accessed the app, when they were last seen, and their access scope."""
    conn = get_conn()
    rows = conn.execute("SELECT * FROM users ORDER BY last_seen DESC").fetchall()
    conn.close()
    out = []
    for r in rows:
        d = dict(r)
        d["is_admin"] = bool(d["is_admin"])
        out.append(d)
    return out


@app.put("/admin/users/{email}")
def update_user_access(email: str, data: AccessUpdate, user: dict = Depends(require_admin)):
    """Admin: set which projects a user can see ('all' or a comma-separated list of tags)."""
    conn = get_conn()
    row = conn.execute("SELECT email FROM users WHERE email=?", (email.lower(),)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "User not found")
    conn.execute("UPDATE users SET access_scope=? WHERE email=?", (data.access_scope, email.lower()))
    conn.commit()
    updated = conn.execute("SELECT * FROM users WHERE email=?", (email.lower(),)).fetchone()
    conn.close()
    d = dict(updated)
    d["is_admin"] = bool(d["is_admin"])
    return d


@app.get("/admin/access-tags")
def list_access_tags(user: dict = Depends(require_admin)):
    """Admin: distinct access tags currently in use across projects (for building visibility menus)."""
    conn = get_conn()
    rows = conn.execute("SELECT DISTINCT access_tag FROM projects WHERE access_tag IS NOT NULL").fetchall()
    conn.close()
    return sorted({(r["access_tag"] or "all") for r in rows} | {"all"})

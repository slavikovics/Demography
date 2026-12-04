"""Fast batch structural demography helpers for map/table completeness.

Provides two capabilities used by PopulationRepository._fetch_enriched_rows():
1. Historical working-age estimation (2010-2019) from the 17 five-year cohorts
   already stored in SQLite, using Belarus's statutory retirement ages by year.
2. Forecast structural projections (2026-2035) for `urban_share`,
   `over_working_share`, and `dependency_ratio`:
   - age structure via 5-year cohort-component survival/fertility calibration
     consistent with `cohort_projection.py`;
   - urbanization via a damped recent linear trend clamped to [0, 100].

Results are cached per (db_path, mtime_ns, size) so subsequent /map/summary/
calls complete in <1 ms.
"""

from __future__ import annotations

import os
import sqlite3
from typing import Dict, Iterable, List, Tuple

from repositories.territory_repository import COUNTRY_ID, MERGED_REGIONAL_CITY_IDS

ALL_AGE = "By all age"
ALL_AREA = "By all types"
URBAN_AREA = "Urban area"
RURAL_AREA = "Rural area"

COHORT_GROUPS = (
    "0 to 4 years of age",
    "5 to 9 years of age",
    "10 to 14 years of age",
    "15 to 19 years of age",
    "20 to 24 years of age",
    "25 to 29 years of age",
    "30 to 34 years of age",
    "35 to 39 years of age",
    "40 to 44 years of age",
    "45 to 49 years of age",
    "50 to 54 years of age",
    "55 to 59 years of age",
    "60 to 64 years of age",
    "65 to 69 years of age",
    "70 to 74 years of age",
    "75 to 79 years of age",
    "80 and over",
)

FERTILE_INDICES = range(3, 10)  # 15-19 through 45-49
DEFAULT_MALE_BIRTH_SHARE = 0.514
DEFAULT_CWR = 0.165

DEFAULT_SURVIVAL_MALE = [
    0.996, 0.998, 0.997, 0.994, 0.990, 0.986, 0.980, 0.972,
    0.960, 0.942, 0.915, 0.875, 0.820, 0.745, 0.640, 0.500, 0.380,
]
DEFAULT_SURVIVAL_FEMALE = [
    0.997, 0.999, 0.998, 0.997, 0.996, 0.995, 0.992, 0.989,
    0.984, 0.976, 0.964, 0.946, 0.918, 0.870, 0.790, 0.650, 0.480,
]

_CACHE: Dict[Tuple[str, int, int], dict] = {}


def _file_signature(db_path: str) -> Tuple[str, int, int]:
    try:
        st = os.stat(db_path)
        return (db_path, st.st_mtime_ns, st.st_size)
    except OSError:
        return (db_path, 0, 0)


def _retirement_cohort_fraction(year: int) -> Tuple[float, float]:
    """Return (male_60_64_over_frac, female_55_59_over_frac) for Belarus law.

    Belarus statutory retirement age:
      <=2016: 60M / 55F -> 100% of 60-64M and 100% of 55-59F
      2017..2022: +0.5 yr/yr -> step down by 0.1 per year (0.5 / 5.0)
      >=2022: 63M / 58F -> 40% of 60-64M (ages 63-64) and 40% of 55-59F (58-59)
    """
    if year <= 2016:
        return (1.0, 1.0)
    if year >= 2022:
        return (0.4, 0.4)
    frac = round(max(0.4, 1.0 - (year - 2016) * 0.1), 4)
    return (frac, frac)


def working_groups_from_cohort_arrays(
    males: List[float],
    females: List[float],
    year: int,
) -> Tuple[float, float, float]:
    """Estimate (under_working, working_age, over_working) from 17-cohort arrays."""
    total = sum(males) + sum(females)
    if total <= 0:
        return (0.0, 0.0, 0.0)

    under = sum(males[i] + females[i] for i in (0, 1, 2)) + 0.2 * (males[3] + females[3])
    m_frac, f_frac = _retirement_cohort_fraction(year)
    over_m = m_frac * males[12] + sum(males[i] for i in range(13, 17))
    over_f = f_frac * females[11] + sum(females[i] for i in range(12, 17))
    over = over_m + over_f
    working = max(0.0, total - under - over)
    return (under, working, over)


def _load_cohorts_for_year(
    conn: sqlite3.Connection,
    year: int,
    territory_ids: Iterable[int] | None = None,
) -> Dict[int, Tuple[List[float], List[float]]]:
    cohort_ph = ",".join("?" for _ in COHORT_GROUPS)
    params: List = [year, ALL_AREA, *COHORT_GROUPS]
    tid_clause = ""
    if territory_ids is not None:
        tids = [int(t) for t in territory_ids]
        if not tids:
            return {}
        tid_ph = ",".join("?" for _ in tids)
        tid_clause = f" AND territory_id IN ({tid_ph})"
        params.extend(tids)

    rows = conn.execute(
        f"""
        SELECT territory_id, gender, age_group, people
        FROM population
        WHERE year = ?
          AND model = 'historical'
          AND type_of_area = ?
          AND gender IN ('Males', 'Females')
          AND age_group IN ({cohort_ph})
          {tid_clause}
        """,
        params,
    ).fetchall()

    cohort_idx = {g: i for i, g in enumerate(COHORT_GROUPS)}
    by_tid: Dict[int, Tuple[List[float], List[float]]] = {}
    for tid, gender, ag, ppl in rows:
        idx = cohort_idx.get(ag)
        if idx is None or ppl is None:
            continue
        pair = by_tid.get(tid)
        if pair is None:
            pair = ([0.0] * len(COHORT_GROUPS), [0.0] * len(COHORT_GROUPS))
            by_tid[tid] = pair
        if gender == "Males":
            pair[0][idx] = float(ppl)
        else:
            pair[1][idx] = float(ppl)
    return by_tid


def estimate_historical_working_groups(
    conn: sqlite3.Connection,
    year: int,
    territory_ids: Iterable[int],
    level: str = "district",
) -> Dict[int, Tuple[int, int, int]]:
    """Compute (under, working, over) from 5-year cohorts for territories lacking summary rows."""
    tids = [int(t) for t in territory_ids]
    if not tids:
        return {}

    if level == "region":
        excluded = tuple(MERGED_REGIONAL_CITY_IDS)
        excl_ph = ",".join("?" for _ in excluded)
        t_rows = conn.execute(
            f"SELECT id, parent_id FROM territories WHERE id NOT IN ({excl_ph}) AND id != ?",
            [*excluded, COUNTRY_ID],
        ).fetchall()
        members_by_region: Dict[int, List[int]] = {}
        needed: List[int] = list(tids)
        for tid, pid in t_rows:
            if pid in tids:
                members_by_region.setdefault(pid, []).append(tid)
                needed.append(tid)
        by_tid = _load_cohorts_for_year(conn, year, set(needed))
        out: Dict[int, Tuple[int, int, int]] = {}
        for rid in tids:
            pair = by_tid.get(rid)
            if pair and sum(pair[0]) + sum(pair[1]) > 0:
                m_arr, f_arr = pair
            else:
                m_arr = [0.0] * len(COHORT_GROUPS)
                f_arr = [0.0] * len(COHORT_GROUPS)
                for mid in members_by_region.get(rid, []):
                    mp = by_tid.get(mid)
                    if mp:
                        for i in range(len(COHORT_GROUPS)):
                            m_arr[i] += mp[0][i]
                            f_arr[i] += mp[1][i]
            if sum(m_arr) + sum(f_arr) > 0:
                u, w, o = working_groups_from_cohort_arrays(m_arr, f_arr, year)
                out[rid] = (int(round(u)), int(round(w)), int(round(o)))
        return out

    by_tid = _load_cohorts_for_year(conn, year, tids)
    out = {}
    for tid, (m_arr, f_arr) in by_tid.items():
        if sum(m_arr) + sum(f_arr) <= 0:
            continue
        u, w, o = working_groups_from_cohort_arrays(m_arr, f_arr, year)
        out[tid] = (int(round(u)), int(round(w)), int(round(o)))
    return out


def _calibrate_rates(
    prev_m: List[float],
    prev_f: List[float],
    base_m: List[float],
    base_f: List[float],
) -> Tuple[List[float], List[float], float, float]:
    n = len(COHORT_GROUPS)
    if sum(prev_m) <= 0 or sum(base_m) <= 0:
        return (
            list(DEFAULT_SURVIVAL_MALE),
            list(DEFAULT_SURVIVAL_FEMALE),
            DEFAULT_CWR,
            DEFAULT_MALE_BIRTH_SHARE,
        )

    surv_m = list(DEFAULT_SURVIVAL_MALE)
    surv_f = list(DEFAULT_SURVIVAL_FEMALE)
    for i in range(n - 2):
        if prev_m[i] > 0:
            surv_m[i] = max(0.35, min(1.01, base_m[i + 1] / prev_m[i]))
        if prev_f[i] > 0:
            surv_f[i] = max(0.40, min(1.01, base_f[i + 1] / prev_f[i]))

    open_prev_m = prev_m[n - 2] + prev_m[n - 1]
    if open_prev_m > 0:
        r = max(0.25, min(0.85, base_m[n - 1] / open_prev_m))
        surv_m[n - 2] = surv_m[n - 1] = r
    open_prev_f = prev_f[n - 2] + prev_f[n - 1]
    if open_prev_f > 0:
        r = max(0.30, min(0.90, base_f[n - 1] / open_prev_f))
        surv_f[n - 2] = surv_f[n - 1] = r

    women_avg = 0.5 * (
        sum(prev_f[i] for i in FERTILE_INDICES) + sum(base_f[i] for i in FERTILE_INDICES)
    )
    children_0_4 = base_m[0] + base_f[0]
    cwr = max(0.05, min(0.5, children_0_4 / women_avg)) if women_avg > 0 else DEFAULT_CWR
    male_share = (
        max(0.48, min(0.54, base_m[0] / children_0_4))
        if children_0_4 > 0
        else DEFAULT_MALE_BIRTH_SHARE
    )
    return surv_m, surv_f, cwr, male_share


def _advance_five_years(
    males: List[float],
    females: List[float],
    surv_m: List[float],
    surv_f: List[float],
    cwr: float,
    male_birth_share: float,
) -> Tuple[List[float], List[float]]:
    n = len(COHORT_GROUPS)
    next_m = [0.0] * n
    next_f = [0.0] * n

    for i in range(n - 2):
        next_m[i + 1] = max(0.0, males[i] * surv_m[i])
        next_f[i + 1] = max(0.0, females[i] * surv_f[i])

    next_m[n - 1] = max(0.0, males[n - 2] * surv_m[n - 2] + males[n - 1] * surv_m[n - 1])
    next_f[n - 1] = max(0.0, females[n - 2] * surv_f[n - 2] + females[n - 1] * surv_f[n - 1])

    women_start = sum(females[i] for i in FERTILE_INDICES)
    women_end = sum(next_f[i] for i in FERTILE_INDICES)
    births = max(0.0, 0.5 * (women_start + women_end) * cwr)
    next_m[0] = births * male_birth_share
    next_f[0] = births * (1.0 - male_birth_share)
    return next_m, next_f


def _project_urban_series(pts: List[Tuple[int, float]]) -> Dict[int, float]:
    pts.sort()
    last_yr, last_val = pts[-1]
    if last_val <= 0.05 or last_val >= 99.95 or len(pts) < 2:
        slope = 0.0
    else:
        first_yr, first_val = pts[0]
        span = max(1, last_yr - first_yr)
        slope = max(-1.5, min(1.5, (last_val - first_val) / span))
    out: Dict[int, float] = {}
    cur = last_val
    for step in range(1, 16):
        yr = last_yr + step
        cur = max(0.0, min(100.0, cur + slope * (0.88 ** (step - 1))))
        out[yr] = round(cur, 2)
    return out


def _build_structural_forecast_cache(db_path: str) -> dict:
    """Precompute 2026-2035 structural forecasts for all districts & regions."""
    conn = sqlite3.connect(db_path, timeout=30.0)
    try:
        max_hist_row = conn.execute(
            "SELECT MAX(year) FROM population WHERE model = 'historical' AND age_group = ? AND type_of_area = ?",
            (ALL_AGE, ALL_AREA),
        ).fetchone()
        base_year = int(max_hist_row[0]) if max_hist_row and max_hist_row[0] else 2025

        excluded = tuple(MERGED_REGIONAL_CITY_IDS)
        excl_ph = ",".join("?" for _ in excluded)
        parent_rows = conn.execute(
            f"SELECT id, parent_id FROM territories WHERE id NOT IN ({excl_ph}) AND id != ?",
            [*excluded, COUNTRY_ID],
        ).fetchall()
        oblast_members: Dict[int, List[int]] = {}
        for tid, pid in parent_rows:
            if pid and pid != COUNTRY_ID:
                oblast_members.setdefault(pid, []).append(tid)

        # 1. Urbanization trends (recent 6 years -> base_year)
        urban_rows = conn.execute(
            """
            SELECT territory_id, year, type_of_area, people
            FROM population
            WHERE model = 'historical'
              AND gender = 'Total'
              AND age_group = ?
              AND type_of_area IN (?, ?, ?)
              AND year >= ?
            ORDER BY territory_id, year
            """,
            (ALL_AGE, ALL_AREA, URBAN_AREA, RURAL_AREA, base_year - 6),
        ).fetchall()

        area_map: Dict[Tuple[int, int], Dict[str, float]] = {}
        for tid, yr, area, ppl in urban_rows:
            if ppl is None:
                continue
            area_map.setdefault((tid, yr), {})[area] = float(ppl)

        # Aggregate oblast urban/total from districts when not stored directly
        years_seen = sorted({yr for _, yr in area_map})
        for ob_id, members in oblast_members.items():
            for yr in years_seen:
                if (ob_id, yr) in area_map:
                    continue
                tot_sum = 0.0
                urb_sum = 0.0
                has_area = False
                for mid in members:
                    b = area_map.get((mid, yr))
                    if not b:
                        continue
                    t_val = b.get(ALL_AREA, 0.0)
                    tot_sum += t_val
                    if URBAN_AREA in b:
                        urb_sum += b[URBAN_AREA]
                        has_area = True
                    elif RURAL_AREA in b:
                        has_area = True
                if tot_sum > 0 and has_area:
                    area_map[(ob_id, yr)] = {ALL_AREA: tot_sum, URBAN_AREA: urb_sum}

        urban_hist_by_tid: Dict[int, List[Tuple[int, float]]] = {}
        for (tid, yr), bucket in sorted(area_map.items()):
            tot = bucket.get(ALL_AREA, 0.0)
            if tot <= 0:
                continue
            if URBAN_AREA in bucket:
                share = max(0.0, min(100.0, (bucket[URBAN_AREA] / tot) * 100.0))
            elif RURAL_AREA in bucket:
                share = 0.0
            else:
                continue
            urban_hist_by_tid.setdefault(tid, []).append((yr, share))

        urban_forecast: Dict[Tuple[int, int], float] = {}
        for tid, pts in urban_hist_by_tid.items():
            for yr, val in _project_urban_series(pts).items():
                urban_forecast[(tid, yr)] = val

        # 2. Age-structure cohort projection for all territories with base_year cohorts
        age_forecast: Dict[Tuple[int, int], Tuple[float, float]] = {}
        cohorts_by_tid = _load_cohorts_for_year(conn, base_year)
        if cohorts_by_tid:
            nat_prev = _load_cohorts_for_year(conn, base_year - 5, [COUNTRY_ID]).get(COUNTRY_ID)
            nat_base = cohorts_by_tid.get(COUNTRY_ID)
            surv_m, surv_f, cwr, male_birth_share = _calibrate_rates(
                nat_prev[0] if nat_prev else [],
                nat_prev[1] if nat_prev else [],
                nat_base[0] if nat_base else [],
                nat_base[1] if nat_base else [],
            )

            for ob_id, members in oblast_members.items():
                if ob_id not in cohorts_by_tid:
                    agg_m = [0.0] * len(COHORT_GROUPS)
                    agg_f = [0.0] * len(COHORT_GROUPS)
                    for m_tid in members:
                        pair = cohorts_by_tid.get(m_tid)
                        if pair:
                            for i in range(len(COHORT_GROUPS)):
                                agg_m[i] += pair[0][i]
                                agg_f[i] += pair[1][i]
                    if sum(agg_m) + sum(agg_f) > 0:
                        cohorts_by_tid[ob_id] = (agg_m, agg_f)

            for tid, (m0, f0) in cohorts_by_tid.items():
                if sum(m0) + sum(f0) <= 0:
                    continue
                snapshots: List[Tuple[int, float, float]] = []
                cur_m, cur_f = m0, f0
                for step in range(4):
                    yr = base_year + step * 5
                    if step > 0:
                        cur_m, cur_f = _advance_five_years(
                            cur_m, cur_f, surv_m, surv_f, cwr, male_birth_share
                        )
                    tot = sum(cur_m) + sum(cur_f)
                    if tot <= 0:
                        continue
                    u, w, o = working_groups_from_cohort_arrays(cur_m, cur_f, yr)
                    over_share = (o / tot) * 100.0
                    dep_ratio = ((u + o) / w) * 100.0 if w > 0 else 0.0
                    snapshots.append((yr, over_share, dep_ratio))

                for i in range(len(snapshots) - 1):
                    y0, ov0, dep0 = snapshots[i]
                    y1, ov1, dep1 = snapshots[i + 1]
                    for yr in range(y0 + 1, y1 + 1):
                        frac = (yr - y0) / (y1 - y0)
                        age_forecast[(tid, yr)] = (
                            round(ov0 + (ov1 - ov0) * frac, 2),
                            round(dep0 + (dep1 - dep0) * frac, 1),
                        )

        return {
            "base_year": base_year,
            "urban": urban_forecast,
            "age": age_forecast,
        }
    finally:
        conn.close()


def get_structural_forecasts(db_path: str) -> dict:
    sig = _file_signature(db_path)
    cached = _CACHE.get(sig)
    if cached is not None:
        return cached
    if len(_CACHE) > 8:
        _CACHE.clear()
    data = _build_structural_forecast_cache(db_path)
    _CACHE[sig] = data
    return data

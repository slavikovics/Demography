"""Cohort-component demographic projection engine with interactive scenario parameters.

Uses observed 5-year age-sex cohorts (2020 -> 2025) from Belstat together with
observed net migration (when available in `indicators`) to project population
and age-sex pyramids in 5-year steps (2025 -> 2030 -> 2035) with annual
interpolation.
"""

from typing import Dict, List, Optional, Tuple

from data_storage.database import DemographyDatabase
from repositories.population_repository import ALL_AREA, FIVE_YEAR_COHORTS
from repositories.territory_repository import COUNTRY_ID, MERGED_REGIONAL_CITY_IDS, MINSK_CITY_ID

NET_MIGRATION_CODE = "10101300003"
MALE_BIRTH_SHARE = 0.514
REPRODUCTIVE_INDICES = range(3, 10)  # 15-19 through 45-49

# Typical age weights for distributing net migration across 17 five-year cohorts
MIGRATION_AGE_WEIGHTS = [
    0.05,  # 0-4
    0.04,  # 5-9
    0.03,  # 10-14
    0.11,  # 15-19
    0.19,  # 20-24
    0.18,  # 25-29
    0.14,  # 30-34
    0.10,  # 35-39
    0.06,  # 40-44
    0.04,  # 45-49
    0.03,  # 50-54
    0.02,  # 55-59
    0.01,  # 60-64
    0.00,  # 65-69
    0.00,  # 70-74
    0.00,  # 75-79
    0.00,  # 80+
]

# Default baseline 5-year survival probabilities by sex if national 5-year transition unavailable
DEFAULT_SURVIVAL_MALE = [
    0.996, 0.998, 0.997, 0.994, 0.990, 0.986, 0.980, 0.972,
    0.960, 0.942, 0.915, 0.875, 0.820, 0.745, 0.640, 0.500, 0.380,
]
DEFAULT_SURVIVAL_FEMALE = [
    0.997, 0.999, 0.998, 0.997, 0.996, 0.995, 0.992, 0.989,
    0.984, 0.976, 0.964, 0.946, 0.918, 0.870, 0.790, 0.650, 0.480,
]


def _extract_cohort_vectors(demo_data: dict) -> Optional[Tuple[List[float], List[float]]]:
    pyramid = demo_data.get("age_pyramid") or []
    by_name = {c["age_group"]: c for c in pyramid}
    males, females = [], []
    for cohort_name, _ in FIVE_YEAR_COHORTS:
        entry = by_name.get(cohort_name)
        if entry is None:
            return None
        males.append(float(entry["males"]))
        females.append(float(entry["females"]))
    return males, females


def _calibrate_survival_ratios(
    db: DemographyDatabase, base_year: int
) -> Tuple[List[float], List[float]]:
    """Estimate baseline 5-year survival probabilities from national 2020->2025 cohorts."""
    prev_year = base_year - 5
    d_prev = db.get_territory_demographics(COUNTRY_ID, prev_year, ALL_AREA)
    d_curr = db.get_territory_demographics(COUNTRY_ID, base_year, ALL_AREA)
    if d_prev["effective_year"] != prev_year or d_curr["effective_year"] != base_year:
        return list(DEFAULT_SURVIVAL_MALE), list(DEFAULT_SURVIVAL_FEMALE)

    v_prev = _extract_cohort_vectors(d_prev)
    v_curr = _extract_cohort_vectors(d_curr)
    if not v_prev or not v_curr:
        return list(DEFAULT_SURVIVAL_MALE), list(DEFAULT_SURVIVAL_FEMALE)

    m_prev, f_prev = v_prev
    m_curr, f_curr = v_curr

    def _ratios(prev_vec: List[float], curr_vec: List[float], defaults: List[float]) -> List[float]:
        out = []
        for idx in range(16):
            if prev_vec[idx] > 100:
                raw = curr_vec[idx + 1] / prev_vec[idx]
                # Cap survival ratio to plausible biological bounds (removes migration noise)
                lo = max(0.30, defaults[idx] - 0.12)
                hi = min(0.999, defaults[idx] + 0.04)
                out.append(max(lo, min(hi, raw)))
            else:
                out.append(defaults[idx])
        # Open-ended 80+ retention ratio
        prev_open = prev_vec[15] * out[15]
        if prev_vec[16] > 100:
            raw_open = max(0.0, curr_vec[16] - prev_open) / prev_vec[16]
            out.append(max(0.25, min(0.75, raw_open)))
        else:
            out.append(defaults[16])
        return out

    return (
        _ratios(m_prev, m_curr, DEFAULT_SURVIVAL_MALE),
        _ratios(f_prev, f_curr, DEFAULT_SURVIVAL_FEMALE),
    )


def _recent_annual_net_migration(db: DemographyDatabase, territory_id: int) -> float:
    """Average recent annual net migration from `indicators` (or 0 if unavailable)."""
    try:
        with db.get_connection() as conn:
            cursor = conn.cursor()
            has_ind = cursor.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='indicators'"
            ).fetchone()
            if not has_ind:
                return 0.0

            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()
            is_oblast = (
                t_row is not None
                and t_row[0] == COUNTRY_ID
                and territory_id != MINSK_CITY_ID
            )

            if not is_oblast:
                rows = cursor.execute(
                    """
                    SELECT value
                    FROM indicators
                    WHERE territory_id = ?
                      AND indicator_code = ?
                      AND model = 'historical'
                    ORDER BY year DESC
                    LIMIT 3
                    """,
                    (territory_id, NET_MIGRATION_CODE),
                ).fetchall()
                vals = [float(r[0]) for r in rows]
            else:
                excluded = tuple(MERGED_REGIONAL_CITY_IDS)
                placeholders = ",".join("?" for _ in excluded)
                rows = cursor.execute(
                    f"""
                    SELECT SUM(i.value)
                    FROM indicators i
                    JOIN territories t ON i.territory_id = t.id
                    WHERE t.parent_id = ?
                      AND i.indicator_code = ?
                      AND i.model = 'historical'
                      AND i.territory_id NOT IN ({placeholders})
                    GROUP BY i.year
                    ORDER BY i.year DESC
                    LIMIT 3
                    """,
                    (territory_id, NET_MIGRATION_CODE, *excluded),
                ).fetchall()
                vals = [float(r[0]) for r in rows]

            return sum(vals) / len(vals) if vals else 0.0
    except Exception:
        return 0.0


def _summarize_cohorts(males: List[float], females: List[float]) -> dict:
    total_m = sum(males)
    total_f = sum(females)
    total = total_m + total_f
    # Approximate Belarusian working-age boundaries on 5-year cohorts:
    # Under working age: 0-14 (indices 0..2)
    # Working age: 15-59 for females / 15-64 for males (approx: M 15-64 indices 3..12, F 15-59 indices 3..11)
    under_w = sum(males[:3]) + sum(females[:3])
    work_w = sum(males[3:13]) + sum(females[3:12])
    over_w = sum(males[13:]) + sum(females[12:])
    return {
        "people": int(round(total)),
        "males": int(round(total_m)),
        "females": int(round(total_f)),
        "under_working_pct": round((under_w / total) * 100.0, 2) if total > 0 else None,
        "working_age_pct": round((work_w / total) * 100.0, 2) if total > 0 else None,
        "over_working_pct": round((over_w / total) * 100.0, 2) if total > 0 else None,
        "dependency_ratio": round(((under_w + over_w) / work_w) * 100.0, 1) if work_w > 0 else None,
    }


def _vectors_to_pyramid(males: List[float], females: List[float]) -> List[dict]:
    out = []
    for idx, (cohort_name, label) in enumerate(FIVE_YEAR_COHORTS):
        m = max(0, int(round(males[idx])))
        f = max(0, int(round(females[idx])))
        out.append(
            {
                "age_group": cohort_name,
                "label": label,
                "males": m,
                "females": f,
                "total": m + f,
            }
        )
    return out


def _project_step(
    males: List[float],
    females: List[float],
    surv_m: List[float],
    surv_f: List[float],
    cwr: float,
    annual_net_mig: float,
    fertility_factor: float,
    mortality_factor: float,
    migration_factor: float,
) -> Tuple[List[float], List[float]]:
    adj_sm = [max(0.15, min(0.999, 1.0 - (1.0 - s) * mortality_factor)) for s in surv_m]
    adj_sf = [max(0.15, min(0.999, 1.0 - (1.0 - s) * mortality_factor)) for s in surv_f]

    next_m = [0.0] * 17
    next_f = [0.0] * 17

    # Age cohorts 0..14 -> 1..15
    for idx in range(15):
        next_m[idx + 1] = males[idx] * adj_sm[idx]
        next_f[idx + 1] = females[idx] * adj_sf[idx]

    # Open-ended 80+ cohort
    next_m[16] = males[15] * adj_sm[15] + males[16] * adj_sm[16]
    next_f[16] = females[15] * adj_sf[15] + females[16] * adj_sf[16]

    # Apply 5-year net migration distributed across age-sex cohorts
    five_year_mig = annual_net_mig * 5.0 * migration_factor
    for idx in range(17):
        delta = five_year_mig * MIGRATION_AGE_WEIGHTS[idx]
        next_m[idx] = max(0.0, next_m[idx] + delta * 0.48)
        next_f[idx] = max(0.0, next_f[idx] + delta * 0.52)

    # Newborns (0-4 cohort) from average reproductive-age women at t and t+5
    reprod_start = sum(females[i] for i in REPRODUCTIVE_INDICES)
    reprod_end = sum(next_f[i] for i in REPRODUCTIVE_INDICES)
    avg_reprod = 0.5 * (reprod_start + reprod_end)
    births_0_4 = max(0.0, avg_reprod * cwr * fertility_factor)
    next_m[0] = births_0_4 * MALE_BIRTH_SHARE
    next_f[0] = births_0_4 * (1.0 - MALE_BIRTH_SHARE)

    return next_m, next_f


def run_cohort_projection(
    db: DemographyDatabase,
    territory_id: int,
    horizon_years: int = 10,
    fertility_factor: float = 1.0,
    mortality_factor: float = 1.0,
    migration_factor: float = 1.0,
) -> dict:
    """Compute a 5-year stepped cohort-component projection with annual interpolation."""
    horizon_years = max(5, min(int(horizon_years), 20))
    fertility_factor = max(0.5, min(float(fertility_factor), 2.0))
    mortality_factor = max(0.5, min(float(mortality_factor), 2.0))
    migration_factor = max(-1.0, min(float(migration_factor), 3.0))

    max_hist = db.get_max_historical_year()
    base_demo = db.get_territory_demographics(territory_id, max_hist, ALL_AREA)
    base_year = int(base_demo["effective_year"])
    base_vecs = _extract_cohort_vectors(base_demo)
    if base_vecs is None:
        raise ValueError(
            f"Complete 17-cohort age pyramid is required for territory {territory_id} (year {base_year})."
        )

    males, females = base_vecs
    surv_m, surv_f = _calibrate_survival_ratios(db, base_year)

    reprod_base = sum(females[i] for i in REPRODUCTIVE_INDICES)
    base_0_4 = males[0] + females[0]
    cwr = max(0.08, min(0.60, base_0_4 / reprod_base)) if reprod_base > 0 else 0.20

    annual_net_mig = _recent_annual_net_migration(db, territory_id)

    steps = (horizon_years + 4) // 5
    checkpoints: List[Tuple[int, List[float], List[float]]] = [(base_year, males, females)]
    cur_m, cur_f = males, females
    for step_idx in range(1, steps + 1):
        cur_m, cur_f = _project_step(
            cur_m,
            cur_f,
            surv_m,
            surv_f,
            cwr,
            annual_net_mig,
            fertility_factor,
            mortality_factor,
            migration_factor,
        )
        checkpoints.append((base_year + step_idx * 5, cur_m, cur_f))

    # Build annual interpolated series up to base_year + horizon_years
    annual_series: List[dict] = []
    target_end = base_year + horizon_years
    for idx in range(len(checkpoints) - 1):
        y0, m0, f0 = checkpoints[idx]
        y1, m1, f1 = checkpoints[idx + 1]
        start_offset = 0 if idx == 0 else 1
        for offset in range(start_offset, 6):
            yr = y0 + offset
            if yr > target_end:
                break
            frac = offset / 5.0
            interp_m = [m0[i] + (m1[i] - m0[i]) * frac for i in range(17)]
            interp_f = [f0[i] + (f1[i] - f0[i]) * frac for i in range(17)]
            summary = _summarize_cohorts(interp_m, interp_f)
            annual_series.append({"year": yr, **summary})

    pyramids: Dict[str, List[dict]] = {
        str(yr): _vectors_to_pyramid(m_vec, f_vec)
        for yr, m_vec, f_vec in checkpoints
        if yr <= target_end
    }

    return {
        "territory_id": territory_id,
        "base_year": base_year,
        "end_year": target_end,
        "scenario": {
            "fertility_factor": round(fertility_factor, 2),
            "mortality_factor": round(mortality_factor, 2),
            "migration_factor": round(migration_factor, 2),
            "baseline_annual_net_migration": round(annual_net_mig, 1),
            "baseline_child_woman_ratio": round(cwr, 4),
        },
        "annual_series": annual_series,
        "pyramids": pyramids,
    }

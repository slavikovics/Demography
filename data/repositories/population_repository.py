import logging
import sqlite3
from typing import Dict, List, Optional, Tuple

from forecasts.structural_forecast import (
    estimate_historical_working_groups,
    get_structural_forecasts,
    working_groups_from_cohort_arrays,
)
from repositories.territory_repository import (
    COUNTRY_ID,
    MERGED_REGIONAL_CITY_IDS,
    MINSK_CITY_ID,
)

logger = logging.getLogger(__name__)

DEFAULT_MAX_HISTORICAL_YEAR = 2024
ALL_AGE = "By all age"
ALL_AREA = "By all types"
URBAN_AREA = "Urban area"
RURAL_AREA = "Rural area"

UNDER_WORKING = "under working age"
WORKING_AGE = "working age"
OVER_WORKING = "over working age"

ALLOWED_AREA_TYPES = frozenset({ALL_AREA, URBAN_AREA, RURAL_AREA})

FIVE_YEAR_COHORTS: List[Tuple[str, str]] = [
    ("0 to 4 years of age", "0–4"),
    ("5 to 9 years of age", "5–9"),
    ("10 to 14 years of age", "10–14"),
    ("15 to 19 years of age", "15–19"),
    ("20 to 24 years of age", "20–24"),
    ("25 to 29 years of age", "25–29"),
    ("30 to 34 years of age", "30–34"),
    ("35 to 39 years of age", "35–39"),
    ("40 to 44 years of age", "40–44"),
    ("45 to 49 years of age", "45–49"),
    ("50 to 54 years of age", "50–54"),
    ("55 to 59 years of age", "55–59"),
    ("60 to 64 years of age", "60–64"),
    ("65 to 69 years of age", "65–69"),
    ("70 to 74 years of age", "70–74"),
    ("75 to 79 years of age", "75–79"),
    ("80 and over", "80+"),
]

ALLOWED_SORT_COLUMNS = {
    "id": "territory_id",
    "territory_id": "territory_id",
    "name_ru": "name_ru",
    "name_en": "name_en",
    "people": "people",
    "males": "males",
    "females": "females",
    "female_share": "female_share",
    "growth": "growth",
    "growth_pct": "growth_pct",
    "urban_people": "urban_people",
    "rural_people": "rural_people",
    "urban_share": "urban_share",
    "under_working": "under_working",
    "working_age": "working_age",
    "over_working": "over_working",
    "over_working_share": "over_working_share",
    "dependency_ratio": "dependency_ratio",
}
ALLOWED_DIRECTIONS = frozenset({"ASC", "DESC"})
ALLOWED_LEVELS = frozenset({"district", "region", "all"})


class PopulationRepository:
    def __init__(self, db_path: str):
        self.db_path = db_path

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.execute("PRAGMA busy_timeout = 30000")
        return conn

    def _has_confidence_columns(self, cursor: sqlite3.Cursor) -> bool:
        cols = {row[1] for row in cursor.execute("PRAGMA table_info(population)").fetchall()}
        return "people_lower" in cols and "people_upper" in cols

    def _has_metrics_table(self, cursor: sqlite3.Cursor) -> bool:
        row = cursor.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='model_metrics'"
        ).fetchone()
        return row is not None

    def get_max_historical_year(self) -> int:
        with self._connect() as conn:
            cursor = conn.cursor()
            row = cursor.execute(
                """
                SELECT MAX(year)
                FROM population
                WHERE model = 'historical'
                  AND age_group = ?
                  AND type_of_area = ?
                """,
                (ALL_AGE, ALL_AREA),
            ).fetchone()
            if row and row[0] is not None:
                return int(row[0])
            return DEFAULT_MAX_HISTORICAL_YEAR

    def _resolve_model_for_year(self, year: int, model: Optional[str]) -> Optional[str]:
        max_hist = self.get_max_historical_year()
        if year <= max_hist:
            return "historical"
        return model or "prophet"

    def insert_population_records(self, population_data) -> int:
        if not isinstance(population_data, list):
            population_data = [population_data]
        if not population_data:
            return 0

        with self._connect() as conn:
            cursor = conn.cursor()
            has_ci = self._has_confidence_columns(cursor)
            rows = []
            for record in population_data:
                if isinstance(record, tuple):
                    tup = record
                else:
                    tup = record.to_tuple(include_bounds=has_ci)
                if has_ci and len(tup) == 7:
                    tup = (*tup, None, None)
                elif not has_ci and len(tup) == 9:
                    tup = tup[:7]
                rows.append(tup)

            if has_ci:
                cursor.executemany(
                    """
                    INSERT OR REPLACE INTO population (
                        territory_id, gender, people, year, age_group,
                        type_of_area, model, people_lower, people_upper
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
            else:
                cursor.executemany(
                    """
                    INSERT OR REPLACE INTO population (
                        territory_id, gender, people, year, age_group, type_of_area, model
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows,
                )
            conn.commit()
            inserted = len(rows)

        logger.info("Upserted %d population records", inserted)
        return inserted

    def get_population_by_territory_and_year(
        self, territory_id: int, year: int, model: Optional[str] = None
    ) -> List[Tuple]:
        with self._connect() as conn:
            cursor = conn.cursor()
            has_ci = self._has_confidence_columns(cursor)
            cols = (
                "id, territory_id, gender, people, year, age_group, type_of_area, model, people_lower, people_upper"
                if has_ci
                else "id, territory_id, gender, people, year, age_group, type_of_area, model"
            )

            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()

            if model:
                cursor.execute(
                    f"""
                    SELECT {cols}
                    FROM population
                    WHERE territory_id = ?
                      AND year = ?
                      AND model = ?
                      AND age_group = ?
                      AND type_of_area = ?
                    """,
                    (territory_id, year, model, ALL_AGE, ALL_AREA),
                )
            else:
                cursor.execute(
                    f"""
                    SELECT {cols}
                    FROM population
                    WHERE territory_id = ?
                      AND year = ?
                      AND age_group = ?
                      AND type_of_area = ?
                    """,
                    (territory_id, year, ALL_AGE, ALL_AREA),
                )
            results = cursor.fetchall()

            if not results and t_row and t_row[0] == COUNTRY_ID and territory_id != MINSK_CITY_ID:
                excluded = tuple(MERGED_REGIONAL_CITY_IDS)
                placeholders = ",".join("?" for _ in excluded)
                params: List = [territory_id, year, ALL_AGE, ALL_AREA]
                model_clause = ""
                if model:
                    model_clause = " AND p.model = ?"
                    params.append(model)
                params.extend(excluded)

                ci_select = (
                    ", SUM(p.people_lower) AS people_lower, SUM(p.people_upper) AS people_upper"
                    if has_ci
                    else ""
                )
                cursor.execute(
                    f"""
                    SELECT
                        0 AS id,
                        ? AS territory_id,
                        p.gender,
                        SUM(p.people) AS people,
                        p.year,
                        p.age_group,
                        p.type_of_area,
                        p.model
                        {ci_select}
                    FROM population p
                    JOIN territories t ON p.territory_id = t.id
                    WHERE t.parent_id = ?
                      AND p.year = ?
                      AND p.age_group = ?
                      AND p.type_of_area = ?
                      {model_clause}
                      AND p.territory_id NOT IN ({placeholders})
                    GROUP BY p.gender, p.year, p.age_group, p.type_of_area, p.model
                    """,
                    [territory_id, *params],
                )
                results = cursor.fetchall()

            return results

    def get_population_timeseries(
        self,
        territory_id: int,
        gender: Optional[str] = None,
        model: Optional[str] = None,
    ) -> List[dict]:
        with self._connect() as conn:
            cursor = conn.cursor()
            has_ci = self._has_confidence_columns(cursor)
            ci_select = (
                ", people_lower, people_upper"
                if has_ci
                else ", NULL AS people_lower, NULL AS people_upper"
            )

            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()
            is_oblast = (
                t_row is not None
                and t_row[0] == COUNTRY_ID
                and territory_id != MINSK_CITY_ID
            )

            direct_count = cursor.execute(
                """
                SELECT COUNT(1)
                FROM population
                WHERE territory_id = ? AND age_group = ? AND type_of_area = ?
                """,
                (territory_id, ALL_AGE, ALL_AREA),
            ).fetchone()[0]

            params: List = []
            filters: List[str] = []

            if direct_count > 0 or not is_oblast:
                filters.extend(["territory_id = ?", "age_group = ?", "type_of_area = ?"])
                params.extend([territory_id, ALL_AGE, ALL_AREA])
                if gender:
                    filters.append("gender = ?")
                    params.append(gender)
                if model:
                    filters.append("(model = 'historical' OR model = ?)")
                    params.append(model)

                where_sql = " AND ".join(filters)
                rows = cursor.execute(
                    f"""
                    SELECT year, gender, model, people {ci_select}
                    FROM population
                    WHERE {where_sql}
                    ORDER BY year ASC, model ASC, gender ASC
                    """,
                    params,
                ).fetchall()
            else:
                excluded = tuple(MERGED_REGIONAL_CITY_IDS)
                placeholders = ",".join("?" for _ in excluded)
                filters.extend(
                    [
                        "t.parent_id = ?",
                        "p.age_group = ?",
                        "p.type_of_area = ?",
                        f"p.territory_id NOT IN ({placeholders})",
                    ]
                )
                params.extend([territory_id, ALL_AGE, ALL_AREA, *excluded])
                if gender:
                    filters.append("p.gender = ?")
                    params.append(gender)
                if model:
                    filters.append("(p.model = 'historical' OR p.model = ?)")
                    params.append(model)
                where_sql = " AND ".join(filters)
                ci_agg = (
                    ", SUM(p.people_lower) AS people_lower, SUM(p.people_upper) AS people_upper"
                    if has_ci
                    else ", NULL AS people_lower, NULL AS people_upper"
                )
                rows = cursor.execute(
                    f"""
                    SELECT p.year, p.gender, p.model, SUM(p.people) AS people {ci_agg}
                    FROM population p
                    JOIN territories t ON p.territory_id = t.id
                    WHERE {where_sql}
                    GROUP BY p.year, p.gender, p.model
                    ORDER BY p.year ASC, p.model ASC, p.gender ASC
                    """,
                    params,
                ).fetchall()

        return [
            {
                "year": row[0],
                "gender": row[1],
                "model": row[2],
                "people": row[3],
                "people_lower": row[4],
                "people_upper": row[5],
            }
            for row in rows
        ]

    def get_urban_rural_timeseries(self, territory_id: int) -> List[dict]:
        with self._connect() as conn:
            cursor = conn.cursor()
            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()
            is_oblast = (
                t_row is not None
                and t_row[0] == COUNTRY_ID
                and territory_id != MINSK_CITY_ID
            )
            direct_count = cursor.execute(
                """
                SELECT COUNT(1)
                FROM population
                WHERE territory_id = ?
                  AND model = 'historical'
                  AND age_group = ?
                  AND type_of_area IN (?, ?)
                """,
                (territory_id, ALL_AGE, URBAN_AREA, RURAL_AREA),
            ).fetchone()[0]

            if direct_count > 0 or not is_oblast:
                rows = cursor.execute(
                    """
                    SELECT
                        year,
                        MAX(CASE WHEN type_of_area = ? THEN people END) AS total_pop,
                        MAX(CASE WHEN type_of_area = ? THEN people END) AS urban_pop,
                        MAX(CASE WHEN type_of_area = ? THEN people END) AS rural_pop
                    FROM population
                    WHERE territory_id = ?
                      AND model = 'historical'
                      AND gender = 'Total'
                      AND age_group = ?
                    GROUP BY year
                    HAVING urban_pop IS NOT NULL OR rural_pop IS NOT NULL
                    ORDER BY year ASC
                    """,
                    (ALL_AREA, URBAN_AREA, RURAL_AREA, territory_id, ALL_AGE),
                ).fetchall()
            else:
                excluded = tuple(MERGED_REGIONAL_CITY_IDS)
                placeholders = ",".join("?" for _ in excluded)
                rows = cursor.execute(
                    f"""
                    SELECT
                        p.year,
                        SUM(CASE WHEN p.type_of_area = ? THEN p.people ELSE 0 END) AS total_pop,
                        SUM(CASE WHEN p.type_of_area = ? THEN p.people ELSE 0 END) AS urban_pop,
                        SUM(CASE WHEN p.type_of_area = ? THEN p.people ELSE 0 END) AS rural_pop
                    FROM population p
                    JOIN territories t ON p.territory_id = t.id
                    WHERE t.parent_id = ?
                      AND p.model = 'historical'
                      AND p.gender = 'Total'
                      AND p.age_group = ?
                      AND p.territory_id NOT IN ({placeholders})
                    GROUP BY p.year
                    HAVING urban_pop > 0 OR rural_pop > 0
                    ORDER BY p.year ASC
                    """,
                    (ALL_AREA, URBAN_AREA, RURAL_AREA, territory_id, ALL_AGE, *excluded),
                ).fetchall()

        result = []
        for year, total_pop, urban_pop, rural_pop in rows:
            urban = int(urban_pop or 0)
            rural = int(rural_pop or 0)
            total = int(total_pop or (urban + rural))
            urban_share = round((urban / total) * 100.0, 2) if total > 0 else None
            result.append(
                {
                    "year": int(year),
                    "total": total,
                    "urban": urban,
                    "rural": rural,
                    "urban_share": urban_share,
                }
            )
        return result

    def get_territory_demographics(
        self, territory_id: int, year: int, area_type: str = ALL_AREA
    ) -> dict:
        if area_type not in ALLOWED_AREA_TYPES:
            raise ValueError(f"Invalid area_type: {area_type}")

        with self._connect() as conn:
            cursor = conn.cursor()
            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()
            is_oblast = (
                t_row is not None
                and t_row[0] == COUNTRY_ID
                and territory_id != MINSK_CITY_ID
            )

            direct_age_count = cursor.execute(
                """
                SELECT COUNT(1)
                FROM population
                WHERE territory_id = ?
                  AND model = 'historical'
                  AND age_group != ?
                """,
                (territory_id, ALL_AGE),
            ).fetchone()[0]
            use_oblast_agg = is_oblast and direct_age_count == 0

            excluded = tuple(MERGED_REGIONAL_CITY_IDS)
            placeholders = ",".join("?" for _ in excluded)

            # Determine available years with age breakdown
            if not use_oblast_agg:
                avail_years = [
                    int(r[0])
                    for r in cursor.execute(
                        """
                        SELECT DISTINCT year
                        FROM population
                        WHERE territory_id = ?
                          AND model = 'historical'
                          AND age_group != ?
                        ORDER BY year ASC
                        """,
                        (territory_id, ALL_AGE),
                    ).fetchall()
                ]
            else:
                avail_years = [
                    int(r[0])
                    for r in cursor.execute(
                        f"""
                        SELECT DISTINCT p.year
                        FROM population p
                        JOIN territories t ON p.territory_id = t.id
                        WHERE t.parent_id = ?
                          AND p.model = 'historical'
                          AND p.age_group != ?
                          AND p.territory_id NOT IN ({placeholders})
                        ORDER BY p.year ASC
                        """,
                        (territory_id, ALL_AGE, *excluded),
                    ).fetchall()
                ]

            effective_year = year
            if avail_years and year not in avail_years:
                earlier = [y for y in avail_years if y <= year]
                effective_year = earlier[-1] if earlier else avail_years[-1]

            # Fetch available area types for this territory & effective_year
            if not use_oblast_agg:
                avail_areas = [
                    r[0]
                    for r in cursor.execute(
                        """
                        SELECT DISTINCT type_of_area
                        FROM population
                        WHERE territory_id = ?
                          AND year = ?
                          AND model = 'historical'
                          AND type_of_area IS NOT NULL
                        """,
                        (territory_id, effective_year),
                    ).fetchall()
                ]
            else:
                avail_areas = [
                    r[0]
                    for r in cursor.execute(
                        f"""
                        SELECT DISTINCT p.type_of_area
                        FROM population p
                        JOIN territories t ON p.territory_id = t.id
                        WHERE t.parent_id = ?
                          AND p.year = ?
                          AND p.model = 'historical'
                          AND p.type_of_area IS NOT NULL
                          AND p.territory_id NOT IN ({placeholders})
                        """,
                        (territory_id, effective_year, *excluded),
                    ).fetchall()
                ]

            # Fetch age_group x gender breakdown for effective_year and area_type
            if not use_oblast_agg:
                age_rows = cursor.execute(
                    """
                    SELECT age_group, gender, people
                    FROM population
                    WHERE territory_id = ?
                      AND year = ?
                      AND model = 'historical'
                      AND type_of_area = ?
                    """,
                    (territory_id, effective_year, area_type),
                ).fetchall()
                ur_rows = cursor.execute(
                    """
                    SELECT type_of_area, people
                    FROM population
                    WHERE territory_id = ?
                      AND year = ?
                      AND model = 'historical'
                      AND gender = 'Total'
                      AND age_group = ?
                    """,
                    (territory_id, effective_year, ALL_AGE),
                ).fetchall()
            else:
                age_rows = cursor.execute(
                    f"""
                    SELECT p.age_group, p.gender, SUM(p.people)
                    FROM population p
                    JOIN territories t ON p.territory_id = t.id
                    WHERE t.parent_id = ?
                      AND p.year = ?
                      AND p.model = 'historical'
                      AND p.type_of_area = ?
                      AND p.territory_id NOT IN ({placeholders})
                    GROUP BY p.age_group, p.gender
                    """,
                    (territory_id, effective_year, area_type, *excluded),
                ).fetchall()
                ur_rows = cursor.execute(
                    f"""
                    SELECT p.type_of_area, SUM(p.people)
                    FROM population p
                    JOIN territories t ON p.territory_id = t.id
                    WHERE t.parent_id = ?
                      AND p.year = ?
                      AND p.model = 'historical'
                      AND p.gender = 'Total'
                      AND p.age_group = ?
                      AND p.territory_id NOT IN ({placeholders})
                    GROUP BY p.type_of_area
                    """,
                    (territory_id, effective_year, ALL_AGE, *excluded),
                ).fetchall()

        age_map: Dict[Tuple[str, str], int] = {
            (ag, gen): int(ppl) for ag, gen, ppl in age_rows
        }

        pyramid = []
        for cohort_name, short_label in FIVE_YEAR_COHORTS:
            males = age_map.get((cohort_name, "Males"))
            females = age_map.get((cohort_name, "Females"))
            total = age_map.get((cohort_name, "Total"))
            if males is None and females is None and total is None:
                continue
            m_val = int(males or 0)
            f_val = int(females or 0)
            t_val = int(total if total is not None else (m_val + f_val))
            pyramid.append(
                {
                    "age_group": cohort_name,
                    "label": short_label,
                    "males": m_val,
                    "females": f_val,
                    "total": t_val,
                }
            )

        under_w = age_map.get((UNDER_WORKING, "Total"))
        work_w = age_map.get((WORKING_AGE, "Total"))
        over_w = age_map.get((OVER_WORKING, "Total"))
        working_groups = None
        if under_w is not None or work_w is not None or over_w is not None:
            u_val = int(under_w or 0)
            w_val = int(work_w or 0)
            o_val = int(over_w or 0)
        elif len(pyramid) == len(FIVE_YEAR_COHORTS):
            u_f, w_f, o_f = working_groups_from_cohort_arrays(
                [c["males"] for c in pyramid],
                [c["females"] for c in pyramid],
                effective_year,
            )
            u_val, w_val, o_val = int(round(u_f)), int(round(w_f)), int(round(o_f))
        else:
            u_val = w_val = o_val = None

        if u_val is not None:
            denom = u_val + w_val + o_val
            working_groups = {
                "under_working": u_val,
                "working_age": w_val,
                "over_working": o_val,
                "under_working_pct": round((u_val / denom) * 100.0, 2) if denom > 0 else None,
                "working_age_pct": round((w_val / denom) * 100.0, 2) if denom > 0 else None,
                "over_working_pct": round((o_val / denom) * 100.0, 2) if denom > 0 else None,
                "dependency_ratio": (
                    round(((u_val + o_val) / w_val) * 100.0, 1) if w_val > 0 else None
                ),
            }

        ur_map = {area: int(ppl) for area, ppl in ur_rows}
        urban_rural = None
        if URBAN_AREA in ur_map or RURAL_AREA in ur_map:
            urban_val = ur_map.get(URBAN_AREA, 0)
            rural_val = ur_map.get(RURAL_AREA, 0)
            total_val = ur_map.get(ALL_AREA, urban_val + rural_val)
            urban_rural = {
                "total": total_val,
                "urban": urban_val,
                "rural": rural_val,
                "urban_share": round((urban_val / total_val) * 100.0, 2) if total_val > 0 else None,
                "rural_share": round((rural_val / total_val) * 100.0, 2) if total_val > 0 else None,
            }

        return {
            "territory_id": territory_id,
            "requested_year": year,
            "effective_year": effective_year,
            "area_type": area_type,
            "available_area_types": [
                a for a in (ALL_AREA, URBAN_AREA, RURAL_AREA) if a in avail_areas
            ],
            "available_years": avail_years,
            "age_pyramid": pyramid,
            "working_groups": working_groups,
            "urban_rural": urban_rural,
        }

    def get_all_available_territory_ids(self) -> List[int]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT DISTINCT territory_id
                FROM population
                WHERE age_group = ? AND type_of_area = ?
                """,
                (ALL_AGE, ALL_AREA),
            )
            return [row[0] for row in cursor.fetchall()]

    def get_available_models_for_territory(self, territory_id: int) -> List[str]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT DISTINCT model
                FROM population
                WHERE territory_id = ?
                  AND model IS NOT NULL
                  AND age_group = ?
                  AND type_of_area = ?
                ORDER BY model
                """,
                (territory_id, ALL_AGE, ALL_AREA),
            )
            return [row[0] for row in cursor.fetchall()]

    def get_metadata(self) -> dict:
        with self._connect() as conn:
            cursor = conn.cursor()
            hist_row = cursor.execute(
                """
                SELECT MIN(year), MAX(year)
                FROM population
                WHERE model = 'historical'
                  AND age_group = ?
                  AND type_of_area = ?
                """,
                (ALL_AGE, ALL_AREA),
            ).fetchone()
            all_row = cursor.execute(
                """
                SELECT MIN(year), MAX(year)
                FROM population
                WHERE age_group = ? AND type_of_area = ?
                """,
                (ALL_AGE, ALL_AREA),
            ).fetchone()
            models = [
                row[0]
                for row in cursor.execute(
                    """
                    SELECT DISTINCT model
                    FROM population
                    WHERE model IS NOT NULL
                      AND model != 'historical'
                      AND age_group = ?
                      AND type_of_area = ?
                    ORDER BY model
                    """,
                    (ALL_AGE, ALL_AREA),
                ).fetchall()
            ]
            has_age = (
                cursor.execute(
                    "SELECT 1 FROM population WHERE age_group != ? LIMIT 1",
                    (ALL_AGE,),
                ).fetchone()
                is not None
            )
            has_ur = (
                cursor.execute(
                    "SELECT 1 FROM population WHERE type_of_area IN (?, ?) LIMIT 1",
                    (URBAN_AREA, RURAL_AREA),
                ).fetchone()
                is not None
            )
            regions = [
                {
                    "id": row[0],
                    "name_ru": row[1],
                    "name_en": row[2],
                }
                for row in cursor.execute(
                    """
                    SELECT id, name_ru, name_en
                    FROM territories
                    WHERE parent_id = ?
                    ORDER BY id
                    """,
                    (COUNTRY_ID,),
                ).fetchall()
            ]
            metrics = self.get_model_metrics()

        min_year = int(all_row[0]) if all_row and all_row[0] is not None else 2010
        max_year = int(all_row[1]) if all_row and all_row[1] is not None else 2034
        max_hist_year = (
            int(hist_row[1])
            if hist_row and hist_row[1] is not None
            else DEFAULT_MAX_HISTORICAL_YEAR
        )
        all_years = list(range(min_year, max_year + 1)) if max_year >= min_year else []
        derived_available_years = {
            "population": all_years,
            "growth_pct": [y for y in all_years if y > min_year],
            "urban_share": all_years if has_ur else [],
            "over_working_share": all_years if has_age else [],
            "dependency_ratio": all_years if has_age else [],
        }

        return {
            "min_year": min_year,
            "max_historical_year": max_hist_year,
            "max_year": max_year,
            "forecast_models": models,
            "country_id": COUNTRY_ID,
            "regions": regions,
            "model_metrics": metrics,
            "has_age_data": has_age,
            "has_urban_rural_data": has_ur,
            "derived_available_years": derived_available_years,
        }

    def get_population_table_fields(self) -> List[str]:
        return [
            "id",
            "name_ru",
            "name_en",
            "people",
            "males",
            "females",
            "female_share",
            "growth",
            "growth_pct",
            "urban_people",
            "rural_people",
            "urban_share",
            "under_working",
            "working_age",
            "over_working",
            "over_working_share",
            "dependency_ratio",
        ]

    def _district_exclusion_clause(self, alias: str = "t") -> Tuple[str, List]:
        excluded = (COUNTRY_ID, *sorted(MERGED_REGIONAL_CITY_IDS))
        placeholders = ",".join("?" for _ in excluded)
        clause = f"{alias}.id NOT IN ({placeholders})"
        return clause, list(excluded)

    def _fetch_enriched_rows(
        self,
        year: int,
        model: str,
        level: str = "district",
        parent_id: Optional[int] = None,
        search: Optional[str] = None,
        territory_id: Optional[int] = None,
    ) -> List[dict]:
        if level not in ALLOWED_LEVELS:
            raise ValueError(f"Invalid level: {level}")

        resolved_model = self._resolve_model_for_year(year, model)
        prev_year = year - 1
        prev_model = self._resolve_model_for_year(prev_year, model)

        with self._connect() as conn:
            cursor = conn.cursor()

            if level == "region":
                excl_sql, excl_params = self._district_exclusion_clause("d")
                query = f"""
                    WITH region_cur AS (
                        SELECT
                            reg.id AS territory_id,
                            reg.name_ru,
                            reg.name_en,
                            reg.parent_id,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people ELSE 0 END) AS people,
                            SUM(CASE WHEN p.gender = 'Males' AND p.age_group = ? AND p.type_of_area = ? THEN p.people ELSE 0 END) AS males,
                            SUM(CASE WHEN p.gender = 'Females' AND p.age_group = ? AND p.type_of_area = ? THEN p.people ELSE 0 END) AS females,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS urban_people,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS rural_people,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS under_working,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS working_age,
                            SUM(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS over_working
                        FROM territories reg
                        JOIN territories d ON (
                            (reg.id = ? AND d.id = ?)
                            OR (reg.id != ? AND d.parent_id = reg.id)
                        )
                        JOIN population p ON p.territory_id = d.id
                        WHERE reg.parent_id = ?
                          AND p.year = ?
                          AND p.model = ?
                          AND {excl_sql}
                        GROUP BY reg.id, reg.name_ru, reg.name_en, reg.parent_id
                        HAVING people > 0
                    ),
                    region_prev AS (
                        SELECT
                            reg.id AS territory_id,
                            SUM(CASE WHEN p.gender = 'Total' THEN p.people ELSE 0 END) AS prev_people
                        FROM territories reg
                        JOIN territories d ON (
                            (reg.id = ? AND d.id = ?)
                            OR (reg.id != ? AND d.parent_id = reg.id)
                        )
                        JOIN population p ON p.territory_id = d.id
                        WHERE reg.parent_id = ?
                          AND p.year = ?
                          AND p.model = ?
                          AND p.age_group = ?
                          AND p.type_of_area = ?
                          AND {excl_sql}
                        GROUP BY reg.id
                    )
                    SELECT
                        c.territory_id,
                        c.name_ru,
                        c.name_en,
                        c.parent_id,
                        c.people,
                        c.males,
                        c.females,
                        p.prev_people,
                        c.urban_people,
                        c.rural_people,
                        c.under_working,
                        c.working_age,
                        c.over_working
                    FROM region_cur c
                    LEFT JOIN region_prev p ON c.territory_id = p.territory_id
                """
                params = [
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, URBAN_AREA,
                    ALL_AGE, RURAL_AREA,
                    UNDER_WORKING, ALL_AREA,
                    WORKING_AGE, ALL_AREA,
                    OVER_WORKING, ALL_AREA,
                    MINSK_CITY_ID, MINSK_CITY_ID, MINSK_CITY_ID,
                    COUNTRY_ID, year, resolved_model,
                    *excl_params,
                    MINSK_CITY_ID, MINSK_CITY_ID, MINSK_CITY_ID,
                    COUNTRY_ID, prev_year, prev_model, ALL_AGE, ALL_AREA,
                    *excl_params,
                ]
                raw_rows = cursor.execute(query, params).fetchall()
            else:
                filters = ["p.year = ?", "p.model = ?"]
                params: List = [
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, ALL_AREA,
                    ALL_AGE, URBAN_AREA,
                    ALL_AGE, RURAL_AREA,
                    UNDER_WORKING, ALL_AREA,
                    WORKING_AGE, ALL_AREA,
                    OVER_WORKING, ALL_AREA,
                    year,
                    resolved_model,
                ]

                if territory_id is not None:
                    filters.append("p.territory_id = ?")
                    params.append(territory_id)

                if level == "district":
                    excl_sql, excl_params = self._district_exclusion_clause("t")
                    filters.append(excl_sql)
                    params.extend(excl_params)

                if parent_id is not None:
                    if parent_id == MINSK_CITY_ID:
                        filters.append("t.id = ?")
                    else:
                        filters.append("t.parent_id = ?")
                    params.append(parent_id)

                where_sql = " AND ".join(filters)
                query = f"""
                    WITH cur AS (
                        SELECT
                            t.id AS territory_id,
                            t.name_ru,
                            t.name_en,
                            t.parent_id,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS people,
                            MAX(CASE WHEN p.gender = 'Males' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS males,
                            MAX(CASE WHEN p.gender = 'Females' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS females,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS urban_people,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS rural_people,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS under_working,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS working_age,
                            MAX(CASE WHEN p.gender = 'Total' AND p.age_group = ? AND p.type_of_area = ? THEN p.people END) AS over_working
                        FROM population p
                        JOIN territories t ON p.territory_id = t.id
                        WHERE {where_sql}
                        GROUP BY t.id, t.name_ru, t.name_en, t.parent_id
                        HAVING people IS NOT NULL
                    ),
                    prev AS (
                        SELECT
                            territory_id,
                            people AS prev_people
                        FROM population
                        WHERE year = ?
                          AND model = ?
                          AND gender = 'Total'
                          AND age_group = ?
                          AND type_of_area = ?
                    )
                    SELECT
                        c.territory_id,
                        c.name_ru,
                        c.name_en,
                        c.parent_id,
                        c.people,
                        c.males,
                        c.females,
                        pr.prev_people,
                        c.urban_people,
                        c.rural_people,
                        c.under_working,
                        c.working_age,
                        c.over_working
                    FROM cur c
                    LEFT JOIN prev pr ON c.territory_id = pr.territory_id
                """
                params.extend([prev_year, prev_model, ALL_AGE, ALL_AREA])
                raw_rows = cursor.execute(query, params).fetchall()

            estimated_working: Dict[int, Tuple[int, int, int]] = {}
            if resolved_model == "historical":
                missing_working_ids = [
                    row[0] for row in raw_rows if row[11] is None and row[4]
                ]
                if missing_working_ids:
                    estimated_working = estimate_historical_working_groups(
                        conn, year, missing_working_ids, level=level
                    )

        structural_forecasts = (
            get_structural_forecasts(self.db_path)
            if resolved_model != "historical"
            else None
        )

        search_lower = search.strip().lower() if search else None
        enriched = []
        for row in raw_rows:
            (
                tid,
                name_ru,
                name_en,
                pid,
                people,
                males,
                females,
                prev_people,
                urban_people,
                rural_people,
                under_working,
                working_age,
                over_working,
            ) = row

            if search_lower:
                ru_match = search_lower in (name_ru or "").lower()
                en_match = search_lower in (name_en or "").lower()
                id_match = search_lower in str(tid)
                if not (ru_match or en_match or id_match):
                    continue

            people_val = int(people or 0)
            males_val = int(males or 0)
            females_val = int(females or 0)
            female_share = (
                round((females_val / people_val) * 100.0, 2) if people_val > 0 else None
            )
            growth = int(people_val - prev_people) if prev_people is not None else None
            growth_pct = (
                round(((people_val - prev_people) / prev_people) * 100.0, 2)
                if prev_people and prev_people > 0
                else None
            )

            urban_val = int(urban_people) if urban_people is not None else None
            rural_val = int(rural_people) if rural_people is not None else None
            if urban_val is not None and rural_val is None and people_val > 0 and urban_val == people_val:
                rural_val = 0
            urban_share = (
                round((urban_val / people_val) * 100.0, 2)
                if urban_val is not None and people_val > 0
                else (0.0 if rural_val is not None and people_val > 0 else None)
            )

            u_work = int(under_working) if under_working is not None else None
            w_age = int(working_age) if working_age is not None else None
            o_work = int(over_working) if over_working is not None else None
            if w_age is None and tid in estimated_working:
                u_work, w_age, o_work = estimated_working[tid]

            over_working_share = (
                round((o_work / people_val) * 100.0, 2)
                if o_work is not None and people_val > 0
                else None
            )
            dependency_ratio = (
                round((((u_work or 0) + (o_work or 0)) / w_age) * 100.0, 1)
                if w_age and w_age > 0 and (u_work is not None or o_work is not None)
                else None
            )

            if structural_forecasts is not None:
                if urban_share is None:
                    urban_share = structural_forecasts["urban"].get((tid, year))
                if over_working_share is None or dependency_ratio is None:
                    age_pair = structural_forecasts["age"].get((tid, year))
                    if age_pair is not None:
                        if over_working_share is None:
                            over_working_share = age_pair[0]
                        if dependency_ratio is None:
                            dependency_ratio = age_pair[1]

            enriched.append(
                {
                    "id": tid,
                    "territory_id": tid,
                    "name_ru": (name_ru or "").replace('"', ""),
                    "name_en": (name_en or "").replace('"', ""),
                    "parent_id": pid,
                    "people": people_val,
                    "males": males_val,
                    "females": females_val,
                    "female_share": female_share,
                    "growth": growth,
                    "growth_pct": growth_pct,
                    "urban_people": urban_val,
                    "rural_people": rural_val,
                    "urban_share": urban_share,
                    "under_working": u_work,
                    "working_age": w_age,
                    "over_working": o_work,
                    "over_working_share": over_working_share,
                    "dependency_ratio": dependency_ratio,
                }
            )
        return enriched

    def get_population_table(
        self,
        year: int,
        model: str,
        sort_by: Optional[str] = "people",
        sorting_direction: Optional[str] = "desc",
        level: str = "district",
        parent_id: Optional[int] = None,
        search: Optional[str] = None,
    ) -> List[dict]:
        effective_sort = sort_by or "people"
        effective_dir = (sorting_direction or "asc").upper()

        if effective_sort not in ALLOWED_SORT_COLUMNS:
            raise ValueError(f"Invalid sort column: {effective_sort}")
        if effective_dir not in ALLOWED_DIRECTIONS:
            raise ValueError(f"Invalid sort direction: {effective_dir}")

        sort_key = ALLOWED_SORT_COLUMNS[effective_sort]
        rows = self._fetch_enriched_rows(
            year=year,
            model=model,
            level=level,
            parent_id=parent_id,
            search=search,
        )

        reverse = effective_dir == "DESC"

        def _sort_value(item: dict):
            val = item.get(sort_key)
            if isinstance(val, str):
                return val.lower()
            return val if val is not None else 0

        non_null = [r for r in rows if r.get(sort_key) is not None]
        nulls = [r for r in rows if r.get(sort_key) is None]
        non_null.sort(key=_sort_value, reverse=reverse)
        return non_null + nulls

    def get_derived_series(self, territory_id: int, indicator: str) -> List[dict]:
        cutoff = self.get_max_historical_year()
        points = []
        for point in self.get_population_timeseries(territory_id, gender="Total"):
            year, model = point["year"], point["model"]
            if (year <= cutoff) != (model == "historical"):
                continue
            rows = self._fetch_enriched_rows(year, model, level="all", territory_id=territory_id)
            if rows and rows[0][indicator] is not None:
                points.append({"year": year, "model": model, "value": rows[0][indicator]})
        return points

    def get_map_summary(self, year: int, model: str, level: str = "district") -> List[dict]:
        return self._fetch_enriched_rows(year=year, model=model, level=level)

    def get_interesting_data(
        self, year: int, model: str, level: str = "district"
    ) -> Dict[str, Optional[dict]]:
        rows = self._fetch_enriched_rows(year=year, model=model, level=level)
        if not rows:
            return {
                "min_population": None,
                "max_population": None,
                "lowest_growth": None,
                "highest_growth": None,
                "lowest_growth_pct": None,
                "highest_growth_pct": None,
            }

        min_pop = min(rows, key=lambda r: r["people"])
        max_pop = max(rows, key=lambda r: r["people"])

        with_growth = [r for r in rows if r["growth"] is not None]
        low_growth = min(with_growth, key=lambda r: r["growth"]) if with_growth else None
        high_growth = max(with_growth, key=lambda r: r["growth"]) if with_growth else None

        with_growth_pct = [r for r in rows if r["growth_pct"] is not None]
        low_growth_pct = (
            min(with_growth_pct, key=lambda r: r["growth_pct"]) if with_growth_pct else None
        )
        high_growth_pct = (
            max(with_growth_pct, key=lambda r: r["growth_pct"]) if with_growth_pct else None
        )

        def _pack(row: Optional[dict], value_key: str) -> Optional[dict]:
            if row is None:
                return None
            return {
                "id": row["id"],
                "name_ru": row["name_ru"],
                "name_en": row["name_en"],
                "value": row[value_key],
                "people": row["people"],
                "growth": row["growth"],
                "growth_pct": row["growth_pct"],
            }

        return {
            "min_population": _pack(min_pop, "people"),
            "max_population": _pack(max_pop, "people"),
            "lowest_growth": _pack(low_growth, "growth"),
            "highest_growth": _pack(high_growth, "growth"),
            "lowest_growth_pct": _pack(low_growth_pct, "growth_pct"),
            "highest_growth_pct": _pack(high_growth_pct, "growth_pct"),
        }

    def save_model_metrics(self, metrics_rows: List[dict]):
        if not metrics_rows:
            return
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.executemany(
                """
                INSERT OR REPLACE INTO model_metrics (
                    model, mae, mape, rmse, evaluated_years, sample_count
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        m["model"],
                        m["mae"],
                        m["mape"],
                        m["rmse"],
                        m["evaluated_years"],
                        m["sample_count"],
                    )
                    for m in metrics_rows
                ],
            )
            conn.commit()

    def get_model_metrics(self) -> List[dict]:
        with self._connect() as conn:
            cursor = conn.cursor()
            if not self._has_metrics_table(cursor):
                return []
            rows = cursor.execute(
                """
                SELECT model, mae, mape, rmse, evaluated_years, sample_count
                FROM model_metrics
                ORDER BY mape ASC
                """
            ).fetchall()
            return [
                {
                    "model": row[0],
                    "mae": row[1],
                    "mape": row[2],
                    "rmse": row[3],
                    "evaluated_years": row[4],
                    "sample_count": row[5],
                }
                for row in rows
            ]

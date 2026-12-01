import logging
import sqlite3
from typing import Dict, List, Optional, Tuple

from repositories.territory_repository import (
    COUNTRY_ID,
    MERGED_REGIONAL_CITY_IDS,
    MINSK_CITY_ID,
)

logger = logging.getLogger(__name__)

DEFAULT_MAX_HISTORICAL_YEAR = 2024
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
                "SELECT MAX(year) FROM population WHERE model = 'historical'"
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

            # Check if requested territory is a region (oblast) that must be aggregated from districts
            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()

            if model:
                cursor.execute(
                    f"""
                    SELECT {cols}
                    FROM population
                    WHERE territory_id = ? AND year = ? AND model = ?
                    """,
                    (territory_id, year, model),
                )
            else:
                cursor.execute(
                    f"""
                    SELECT {cols}
                    FROM population
                    WHERE territory_id = ? AND year = ?
                    """,
                    (territory_id, year),
                )
            results = cursor.fetchall()

            # Aggregate oblast dynamically from its districts (excluding already-merged cities)
            if not results and t_row and t_row[0] == COUNTRY_ID and territory_id != MINSK_CITY_ID:
                excluded = tuple(MERGED_REGIONAL_CITY_IDS)
                placeholders = ",".join("?" for _ in excluded)
                params: List = [territory_id, year]
                model_clause = ""
                if model:
                    model_clause = " AND p.model = ?"
                    params.append(model)
                params.extend(excluded)

                if has_ci:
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
                            p.model,
                            SUM(p.people_lower) AS people_lower,
                            SUM(p.people_upper) AS people_upper
                        FROM population p
                        JOIN territories t ON p.territory_id = t.id
                        WHERE t.parent_id = ?
                          AND p.year = ?
                          {model_clause}
                          AND p.territory_id NOT IN ({placeholders})
                        GROUP BY p.gender, p.year, p.age_group, p.type_of_area, p.model
                        """,
                        [territory_id, *params],
                    )
                else:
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
                        FROM population p
                        JOIN territories t ON p.territory_id = t.id
                        WHERE t.parent_id = ?
                          AND p.year = ?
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
                ", people_lower, people_upper" if has_ci else ", NULL AS people_lower, NULL AS people_upper"
            )

            t_row = cursor.execute(
                "SELECT parent_id FROM territories WHERE id = ?", (territory_id,)
            ).fetchone()
            is_oblast = (
                t_row is not None
                and t_row[0] == COUNTRY_ID
                and territory_id != MINSK_CITY_ID
            )

            # Check if direct rows exist
            direct_count = cursor.execute(
                "SELECT COUNT(1) FROM population WHERE territory_id = ?",
                (territory_id,),
            ).fetchone()[0]

            params: List = []
            filters: List[str] = []

            if direct_count > 0 or not is_oblast:
                filters.append("territory_id = ?")
                params.append(territory_id)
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
                params.append(territory_id)
                filters.append("t.parent_id = ?")
                filters.append(f"p.territory_id NOT IN ({placeholders})")
                params.extend(excluded)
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

    def get_all_available_territory_ids(self) -> List[int]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT DISTINCT territory_id FROM population")
            return [row[0] for row in cursor.fetchall()]

    def get_available_models_for_territory(self, territory_id: int) -> List[str]:
        with self._connect() as conn:
            cursor = conn.cursor()
            cursor.execute(
                """
                SELECT DISTINCT model
                FROM population
                WHERE territory_id = ? AND model IS NOT NULL
                ORDER BY model
                """,
                (territory_id,),
            )
            return [row[0] for row in cursor.fetchall()]

    def get_metadata(self) -> dict:
        with self._connect() as conn:
            cursor = conn.cursor()
            hist_row = cursor.execute(
                "SELECT MIN(year), MAX(year) FROM population WHERE model = 'historical'"
            ).fetchone()
            all_row = cursor.execute(
                "SELECT MIN(year), MAX(year) FROM population"
            ).fetchone()
            models = [
                row[0]
                for row in cursor.execute(
                    "SELECT DISTINCT model FROM population WHERE model IS NOT NULL AND model != 'historical' ORDER BY model"
                ).fetchall()
            ]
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
        return {
            "min_year": min_year,
            "max_historical_year": max_hist_year,
            "max_year": max_year,
            "forecast_models": models,
            "country_id": COUNTRY_ID,
            "regions": regions,
            "model_metrics": metrics,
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
                # Regions (6 oblasts aggregated from their districts) + Minsk city
                query = f"""
                    WITH region_cur AS (
                        SELECT
                            reg.id AS territory_id,
                            reg.name_ru,
                            reg.name_en,
                            reg.parent_id,
                            SUM(CASE WHEN p.gender = 'Total' THEN p.people ELSE 0 END) AS people,
                            SUM(CASE WHEN p.gender = 'Males' THEN p.people ELSE 0 END) AS males,
                            SUM(CASE WHEN p.gender = 'Females' THEN p.people ELSE 0 END) AS females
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
                        p.prev_people
                    FROM region_cur c
                    LEFT JOIN region_prev p ON c.territory_id = p.territory_id
                """
                params = [
                    MINSK_CITY_ID,
                    MINSK_CITY_ID,
                    MINSK_CITY_ID,
                    COUNTRY_ID,
                    year,
                    resolved_model,
                    *excl_params,
                    MINSK_CITY_ID,
                    MINSK_CITY_ID,
                    MINSK_CITY_ID,
                    COUNTRY_ID,
                    prev_year,
                    prev_model,
                    *excl_params,
                ]
                raw_rows = cursor.execute(query, params).fetchall()
            else:
                filters = ["p.year = ?", "p.model = ?"]
                params: List = [year, resolved_model]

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
                            MAX(CASE WHEN p.gender = 'Total' THEN p.people END) AS people,
                            MAX(CASE WHEN p.gender = 'Males' THEN p.people END) AS males,
                            MAX(CASE WHEN p.gender = 'Females' THEN p.people END) AS females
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
                        WHERE year = ? AND model = ? AND gender = 'Total'
                    )
                    SELECT
                        c.territory_id,
                        c.name_ru,
                        c.name_en,
                        c.parent_id,
                        c.people,
                        c.males,
                        c.females,
                        pr.prev_people
                    FROM cur c
                    LEFT JOIN prev pr ON c.territory_id = pr.territory_id
                """
                params.extend([prev_year, prev_model])
                raw_rows = cursor.execute(query, params).fetchall()

        search_lower = search.strip().lower() if search else None
        enriched = []
        for row in raw_rows:
            tid, name_ru, name_en, pid, people, males, females, prev_people = row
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
            growth = (
                int(people_val - prev_people) if prev_people is not None else None
            )
            growth_pct = (
                round(((people_val - prev_people) / prev_people) * 100.0, 2)
                if prev_people and prev_people > 0
                else None
            )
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
                return (val is None, val.lower())
            return (val is None, val if val is not None else 0)

        # Keep None values at the bottom regardless of sort direction
        non_null = [r for r in rows if r.get(sort_key) is not None]
        nulls = [r for r in rows if r.get(sort_key) is None]
        non_null.sort(key=_sort_value, reverse=reverse)
        return non_null + nulls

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

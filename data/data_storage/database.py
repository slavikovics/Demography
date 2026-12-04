import csv
import logging
import os
import sqlite3
from pathlib import Path
from typing import Optional

from repositories.indicator_repository import IndicatorRepository
from repositories.population_repository import PopulationRepository
from repositories.territory_repository import TerritoryRepository

logger = logging.getLogger(__name__)

DEFAULT_DB_PATH = Path(__file__).resolve().parent.parent / "demography.db"
ALLOWED_EXPORT_TABLES = frozenset({"territories", "population", "indicators"})


def resolve_db_path(db_path: Optional[str] = None) -> str:
    if db_path is not None:
        return str(db_path)
    env_path = os.environ.get("DEMOGRAPHY_DB_PATH") or os.environ.get("DEMOGRAPHY_DB")
    if env_path:
        return env_path
    return str(DEFAULT_DB_PATH)


class DemographyDatabase:
    def __init__(self, db_path: Optional[str] = None):
        self.db_path = resolve_db_path(db_path)
        self.territory_repo = TerritoryRepository(self.db_path)
        self.population_repo = PopulationRepository(self.db_path)
        self.indicator_repo = IndicatorRepository(self.db_path)
        self.init_database()

    def get_connection(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path, timeout=30.0)
        conn.execute("PRAGMA busy_timeout = 30000")
        return conn

    def init_database(self):
        try:
            with self.get_connection() as conn:
                cursor = conn.cursor()
                cursor.execute("PRAGMA journal_mode = WAL")
                cursor.execute(
                    """
                    CREATE TABLE IF NOT EXISTS territories (
                        id INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        name_ru TEXT,
                        name_en TEXT,
                        parent_id INTEGER
                    )
                    """
                )

                cursor.execute(
                    """
                    CREATE TABLE IF NOT EXISTS population (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        territory_id INTEGER NOT NULL,
                        gender TEXT NOT NULL,
                        people INTEGER NOT NULL,
                        year INTEGER NOT NULL,
                        age_group TEXT,
                        type_of_area TEXT,
                        model TEXT DEFAULT 'historical',
                        people_lower INTEGER,
                        people_upper INTEGER,
                        UNIQUE(territory_id, gender, year, age_group, type_of_area, model)
                    )
                    """
                )

                cursor.execute(
                    """
                    CREATE TABLE IF NOT EXISTS indicators (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        territory_id INTEGER NOT NULL,
                        indicator_code TEXT NOT NULL,
                        year INTEGER NOT NULL,
                        value REAL NOT NULL,
                        unit TEXT,
                        model TEXT NOT NULL DEFAULT 'historical',
                        UNIQUE(territory_id, indicator_code, year, model)
                    )
                    """
                )

                cursor.execute(
                    """
                    CREATE TABLE IF NOT EXISTS model_metrics (
                        model TEXT PRIMARY KEY,
                        mae REAL,
                        mape REAL,
                        rmse REAL,
                        evaluated_years TEXT,
                        sample_count INTEGER
                    )
                    """
                )

                # Migrate existing databases safely if confidence columns are missing
                existing_cols = {
                    row[1]
                    for row in cursor.execute("PRAGMA table_info(population)").fetchall()
                }
                if "people_lower" not in existing_cols:
                    cursor.execute("ALTER TABLE population ADD COLUMN people_lower INTEGER")
                if "people_upper" not in existing_cols:
                    cursor.execute("ALTER TABLE population ADD COLUMN people_upper INTEGER")

                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_indicators_code_year ON indicators(indicator_code, year)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_indicators_territory ON indicators(territory_id)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_territory ON population(territory_id)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_year ON population(year)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_gender ON population(gender)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_model ON population(model)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_slice ON population(year, model, age_group, type_of_area, gender)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_population_model_age_area_year "
                    "ON population(model, age_group, type_of_area, year)"
                )
                cursor.execute(
                    "CREATE INDEX IF NOT EXISTS idx_territories_parent ON territories(parent_id)"
                )
                conn.commit()
        except sqlite3.OperationalError as exc:
            if "readonly" in str(exc).lower():
                logger.warning(
                    "Database %s is read-only; skipping schema initialization.",
                    self.db_path,
                )
            else:
                raise

    # Territories
    def insert_territories(self, territories_data):
        return self.territory_repo.insert_territories(territories_data)

    def get_territory(self, territory_id: int):
        return self.territory_repo.get_territory(territory_id)

    def get_all_territories(self):
        return self.territory_repo.get_all_territories()

    def get_territories_with_level(self):
        return self.territory_repo.get_territories_with_level()

    def territory_exists(self, territory_id: int) -> bool:
        return self.territory_repo.territory_exists(territory_id)

    def delete_territory(self, territory_id: int):
        return self.territory_repo.delete_territory(territory_id)

    # Population
    def insert_population_records(self, population_data):
        return self.population_repo.insert_population_records(population_data)

    def get_population_by_territory_and_year(
        self, territory_id: int, year: int, model: Optional[str] = None
    ):
        return self.population_repo.get_population_by_territory_and_year(
            territory_id, year, model
        )

    def get_population_timeseries(
        self,
        territory_id: int,
        gender: Optional[str] = None,
        model: Optional[str] = None,
    ):
        return self.population_repo.get_population_timeseries(
            territory_id, gender=gender, model=model
        )

    def get_all_available_territory_ids_for_population_forecast(self):
        return self.population_repo.get_all_available_territory_ids()

    def get_available_models(self, territory_id: int):
        return self.population_repo.get_available_models_for_territory(territory_id)

    def get_metadata(self):
        return self.population_repo.get_metadata()

    def get_max_historical_year(self) -> int:
        return self.population_repo.get_max_historical_year()

    def get_population_table(
        self,
        year: int,
        model: str,
        sort_by: Optional[str] = "people",
        sorting_direction: str = "desc",
        level: str = "district",
        parent_id: Optional[int] = None,
        search: Optional[str] = None,
    ):
        return self.population_repo.get_population_table(
            year=year,
            model=model,
            sort_by=sort_by,
            sorting_direction=sorting_direction,
            level=level,
            parent_id=parent_id,
            search=search,
        )

    def get_population_table_fields(self):
        return self.population_repo.get_population_table_fields()

    def get_interesting_data(self, year: int, model: str, level: str = "district"):
        return self.population_repo.get_interesting_data(year, model, level=level)

    def get_map_summary(self, year: int, model: str, level: str = "district"):
        return self.population_repo.get_map_summary(year, model, level=level)

    def get_territory_demographics(
        self, territory_id: int, year: int, area_type: str = "By all types"
    ):
        return self.population_repo.get_territory_demographics(
            territory_id=territory_id, year=year, area_type=area_type
        )

    def get_urban_rural_timeseries(self, territory_id: int):
        return self.population_repo.get_urban_rural_timeseries(territory_id=territory_id)

    def save_model_metrics(self, metrics_rows):
        return self.population_repo.save_model_metrics(metrics_rows)

    def get_model_metrics(self):
        return self.population_repo.get_model_metrics()

    # Additional Belstat indicators
    def insert_indicator_records(self, records):
        return self.indicator_repo.insert_indicator_records(records)

    def count_indicator_records(self) -> int:
        return self.indicator_repo.count()

    def get_indicator_by_year(
        self, indicator_code: str, year: int, model: str = "historical"
    ):
        return self.indicator_repo.get_by_year(indicator_code, year, model)

    def get_indicator_series(
        self, indicator_code: str, territory_id: int, model: str = "historical"
    ):
        return self.indicator_repo.get_series(indicator_code, territory_id, model)

    def get_indicator_years(self, indicator_code: str, model: str = "historical"):
        return self.indicator_repo.get_available_years(indicator_code, model)

    def get_indicator_all_years(self, indicator_code: str):
        return self.indicator_repo.get_all_available_years(indicator_code)

    def get_indicator_table(
        self,
        indicator_code: str,
        year: int,
        model: str = "historical",
        sort_by: str = "name_ru",
        sorting_direction: str = "asc",
    ):
        return self.indicator_repo.get_table(
            indicator_code, year, model, sort_by, sorting_direction
        )

    def get_indicator_territory_ids(self, indicator_code: str):
        return self.indicator_repo.get_territory_ids(indicator_code)

    def count_indicator_forecasts(self) -> int:
        return self.indicator_repo.count_forecasts()

    def export_to_csv(self, table_name: str, csv_path: str):
        if table_name not in ALLOWED_EXPORT_TABLES:
            raise ValueError(f"Unsupported table name for export: {table_name}")

        with self.get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute(f"SELECT * FROM {table_name}")
            rows = cursor.fetchall()
            headers = [description[0] for description in cursor.description]

        with open(csv_path, "w", newline="", encoding="utf-8") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerow(headers)
            writer.writerows(rows)

#!/usr/bin/env python3
"""
Import downloaded Belstat full breakdowns from data/belstat_full/ into a fresh
SQLite database, atomically replace data/demography.db, and rebuild forecasts
(preserving any models whose libraries are installed).

Usage:
    python3 scripts/import_belstat_full.py
    python3 scripts/import_belstat_full.py --models linear exponential prophet
    python3 scripts/import_belstat_full.py --skip-forecasts
"""

import argparse
import json
import logging
import os
import re
import sys
from pathlib import Path
from typing import List, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"
sys.path.insert(0, str(DATA_DIR))

from belstat_parser.dataflow import Dataflow
from belstat_parser.dataset import Dataset
from belstat_parser.parser import process_regional_cities
from data_storage.database import DemographyDatabase
from forecasts.population_forecast import build_population_forecasts_for_all_districts
from models.population_record import PopulationRecord
from models.territory import Territory

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

FULL_DIR = DATA_DIR / "belstat_full"
TARGET_DB = DATA_DIR / "demography.db"


def detect_available_models(requested: Optional[List[str]] = None) -> List[str]:
    candidates = requested or ["linear", "exponential", "prophet"]
    available = []
    for mdl in candidates:
        if mdl == "linear":
            available.append(mdl)
        elif mdl == "exponential":
            try:
                import statsmodels  # noqa: F401

                available.append(mdl)
            except ImportError:
                logger.warning("statsmodels not installed; skipping 'exponential' model.")
        elif mdl == "prophet":
            try:
                import prophet  # noqa: F401

                available.append(mdl)
            except ImportError:
                logger.warning("prophet not installed; skipping 'prophet' model.")
    return available


def import_full_dataset(
    source_dir: Path = FULL_DIR,
    target_db: Path = TARGET_DB,
    skip_forecasts: bool = False,
    models: Optional[List[str]] = None,
):
    scheme_path = source_dir / "population_scheme.json"
    if not scheme_path.exists():
        raise FileNotFoundError(
            f"Missing {scheme_path}. Run 'python3 scripts/fetch_belstat_full.py' first."
        )

    logger.info("Loading datastructure from %s", scheme_path)
    ds_json = json.loads(scheme_path.read_text(encoding="utf-8"))
    dataflow = Dataflow.build_dataflow(ds_json["data"])

    territory_concept = dataflow.get_concept_by_id("razrez_594")
    territories = [Territory.from_code(c) for c in territory_concept.codes]

    year_files = sorted(source_dir.glob("population_full_*.json"))
    if not year_files:
        raise FileNotFoundError(f"No population_full_*.json files found in {source_dir}")

    all_years = sorted(
        {
            int(match.group(1))
            for f in year_files
            if (match := re.match(r"population_full_(\d{4})", f.name))
        }
    )
    logger.info("Found %d data files covering years %s", len(year_files), all_years)

    all_records: List[PopulationRecord] = []
    for file_path in year_files:
        match = re.match(r"population_full_(\d{4})", file_path.name)
        if not match:
            continue
        yr = int(match.group(1))
        raw = json.loads(file_path.read_text(encoding="utf-8"))
        dataset = Dataset(raw, dataflow)
        Dataset.add_year_observation_scheme_to_dataset(dataset, yr, all_years)
        file_records = [PopulationRecord.from_observation(obs) for obs in dataset.observations]
        logger.info("Parsed %d records from %s", len(file_records), file_path.name)
        all_records.extend(file_records)

    logger.info("Merging regional-subordination cities into surrounding districts...")
    process_regional_cities(all_records)

    tmp_db = target_db.with_suffix(".db.tmp")
    if tmp_db.exists():
        tmp_db.unlink()

    logger.info("Writing %d territories and %d records to %s", len(territories), len(all_records), tmp_db)
    db = DemographyDatabase(db_path=str(tmp_db))
    db.insert_territories(territories)
    db.insert_population_records(all_records)

    # Preserve existing Belstat indicators (births, deaths, migration, etc.) if already loaded
    if target_db.exists():
        import sqlite3

        try:
            with sqlite3.connect(f"file:{target_db}?mode=ro", uri=True) as old_conn:
                has_ind = old_conn.execute(
                    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='indicators'"
                ).fetchone()
                if has_ind:
                    ind_rows = old_conn.execute(
                        "SELECT territory_id, indicator_code, year, value, unit, model FROM indicators"
                    ).fetchall()
                    if ind_rows:
                        with db.get_connection() as new_conn:
                            new_conn.executemany(
                                """
                                INSERT OR REPLACE INTO indicators (
                                    territory_id, indicator_code, year, value, unit, model
                                )
                                VALUES (?, ?, ?, ?, ?, ?)
                                """,
                                ind_rows,
                            )
                            new_conn.commit()
                        logger.info("Preserved %d existing indicator records.", len(ind_rows))
        except sqlite3.Error as exc:
            logger.warning("Could not copy existing indicators from %s: %s", target_db, exc)

    # Flush WAL into main tmp_db before atomic replace so no stale sidecars remain
    with db.get_connection() as conn:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        conn.execute("PRAGMA journal_mode = DELETE")

    # Atomic replace (works even if existing demography.db is owned by root inside writable data/)
    os.replace(tmp_db, target_db)
    # Remove any stale WAL/SHM sidecar files from previous DB or tmp_db
    for base in (target_db, tmp_db):
        for suffix in ("-wal", "-shm"):
            sidecar = Path(str(base) + suffix)
            if sidecar.exists():
                try:
                    sidecar.unlink()
                except OSError:
                    pass
    logger.info("Replaced %s successfully.", target_db)

    if not skip_forecasts:
        selected_models = detect_available_models(models)
        if selected_models:
            os.environ["DEMOGRAPHY_DB_PATH"] = str(target_db)
            logger.info("Building reconciled forecasts for models: %s", selected_models)
            build_population_forecasts_for_all_districts(
                model_types=selected_models,
                years_to_forecast=10,
                start_year=min(all_years),
            )
        else:
            logger.warning("No forecasting models available to run.")


def parse_args():
    parser = argparse.ArgumentParser(description="Import Belstat full dataset into demography.db")
    parser.add_argument("--source-dir", type=Path, default=FULL_DIR)
    parser.add_argument("--target-db", type=Path, default=TARGET_DB)
    parser.add_argument("--skip-forecasts", action="store_true")
    parser.add_argument("--models", nargs="+", default=None)
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    import_full_dataset(
        source_dir=args.source_dir,
        target_db=args.target_db,
        skip_forecasts=args.skip_forecasts,
        models=args.models,
    )

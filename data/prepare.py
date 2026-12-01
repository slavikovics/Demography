import argparse
import logging
import sqlite3
from pathlib import Path

from api.main import main as start_api
from data_storage.database import resolve_db_path
from data_storage.main import load_indicators, main as load_data
from forecasts.indicator_forecast import build_indicator_forecasts
from forecasts.population_forecast import build_population_forecasts_for_all_districts

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


def run():
    logger.info("Starting API server")
    start_api()


def _count(db_path: str, query: str) -> int:
    try:
        with sqlite3.connect(db_path, timeout=10.0) as conn:
            return conn.execute(query).fetchone()[0]
    except sqlite3.Error:
        return 0


def has_historical_data(db_path: str) -> bool:
    return _count(db_path, "SELECT COUNT(*) FROM population WHERE model = 'historical'") > 0


def has_forecasts(db_path: str) -> bool:
    return _count(db_path, "SELECT COUNT(*) FROM population WHERE model != 'historical'") > 0


def has_indicators(db_path: str) -> bool:
    return _count(db_path, "SELECT COUNT(*) FROM indicators WHERE model = 'historical'") > 0


def has_indicator_forecasts(db_path: str) -> bool:
    return _count(db_path, "SELECT COUNT(*) FROM indicators WHERE model != 'historical'") > 0


def prepare_and_run(force: bool = False, skip_api: bool = False, years=None):
    db_path = resolve_db_path()

    if force or not has_historical_data(db_path):
        logger.info("Loading and parsing population data from Belstat...")
        load_data(years=years, db_path=db_path)
    else:
        logger.info("Historical population data already in %s; skipping load.", db_path)

    if force or not has_indicators(db_path):
        logger.info("Loading additional indicators from Belstat...")
        load_indicators(db_path=db_path)
    else:
        logger.info("Additional indicators already in %s; skipping load.", db_path)

    if force or not has_forecasts(db_path):
        logger.info("Creating population forecasts...")
        build_population_forecasts_for_all_districts()
    else:
        logger.info("Population forecasts already in %s; skipping.", db_path)

    if force or not has_indicator_forecasts(db_path):
        logger.info("Creating indicator forecasts...")
        build_indicator_forecasts(db_path)
    else:
        logger.info("Indicator forecasts already in %s; skipping.", db_path)

    if not skip_api:
        run()


def parse_args():
    parser = argparse.ArgumentParser(
        description="Prepare Belstat demography database, build forecasts, and start the API."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-download/re-parse data and rebuild forecasts even if data already exists.",
    )
    parser.add_argument(
        "--skip-api",
        action="store_true",
        help="Stop after preparing data and forecasts without launching Uvicorn.",
    )
    parser.add_argument(
        "--years",
        type=int,
        nargs="+",
        default=None,
        help="Optional explicit list of years to fetch/update from Belstat.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    prepare_and_run(force=args.force, skip_api=args.skip_api, years=args.years)

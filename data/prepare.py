import argparse
import logging
from pathlib import Path

from api.main import main as start_api
from data_storage.database import resolve_db_path
from data_storage.main import main as load_data
from forecasts.population_forecast import build_population_forecasts_for_all_districts

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


def run():
    logger.info("Starting API server")
    start_api()


def prepare_and_run(force: bool = False, skip_api: bool = False, years=None):
    db_file = Path(resolve_db_path())

    if db_file.exists() and not force:
        logger.info(
            "Database %s already exists. Skipping Belstat download and forecasting (pass --force to rebuild).",
            db_file,
        )
    else:
        logger.info("Loading and parsing data from Belstat...")
        load_data(years=years)

        logger.info("Creating forecasts (this may take several minutes)...")
        build_population_forecasts_for_all_districts()

    if not skip_api:
        run()


def parse_args():
    parser = argparse.ArgumentParser(
        description="Prepare Belstat demography database, build forecasts, and start the API."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Re-download/re-parse data and rebuild forecasts even if demography.db exists.",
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
        help="Optional explicit list of years to fetch/update from Belstat (e.g. --years 2025 2026).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    prepare_and_run(force=args.force, skip_api=args.skip_api, years=args.years)

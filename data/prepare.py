import argparse
import logging
import os
import sqlite3
from typing import List, Optional

from api.main import main as start_api
from data_storage.database import resolve_db_path
from data_storage.main import load_indicators, main as load_data
from forecasts.indicator_forecast import build_indicator_forecasts
from forecasts.population_forecast import build_population_forecasts_for_all_districts

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


def _env_flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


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


def prepare_and_run(
    force: bool = False,
    skip_api: bool = False,
    skip_download: bool = False,
    skip_forecasts: bool = False,
    fetch_population: bool = False,
    fetch_indicators: bool = False,
    full_breakdowns: bool = False,
    rebuild_forecasts: bool = False,
    models: Optional[List[str]] = None,
    years: Optional[List[int]] = None,
):
    db_path = resolve_db_path()
    explicit_fetch = fetch_population or fetch_indicators or force

    if skip_download:
        logger.info("SKIP_BELSTAT / --skip-download enabled: skipping all Belstat downloads.")
    else:
        need_population = force or fetch_population or not has_historical_data(db_path)
        if need_population:
            logger.info(
                "Loading population data from Belstat (full_breakdowns=%s, years=%s)...",
                full_breakdowns,
                years or "2010-2025",
            )
            try:
                load_data(
                    years=years,
                    db_path=db_path,
                    full_breakdowns=full_breakdowns,
                    force_download=force,
                )
            except Exception as exc:
                if explicit_fetch:
                    raise
                logger.warning(
                    "Belstat population download failed (%s). "
                    "If VPN is enabled, disable VPN and run: "
                    "docker compose --profile sync run --rm belstat-sync",
                    exc,
                )
        else:
            logger.info("Historical population data already in %s; skipping load.", db_path)

        need_indicators = force or fetch_indicators or not has_indicators(db_path)
        if need_indicators:
            logger.info("Loading additional indicators from Belstat...")
            try:
                load_indicators(db_path=db_path)
            except Exception as exc:
                if explicit_fetch:
                    raise
                logger.warning(
                    "Belstat indicators download failed (%s). "
                    "Starting API with existing database; run "
                    "'docker compose run --rm backend python -m prepare --fetch-indicators --skip-api' "
                    "without VPN to load them later.",
                    exc,
                )
        else:
            logger.info("Additional indicators already in %s; skipping load.", db_path)

    if skip_forecasts:
        logger.info("SKIP_FORECASTS / --skip-forecasts enabled: skipping forecast generation.")
    else:
        need_pop_forecasts = (
            force or rebuild_forecasts or fetch_population or not has_forecasts(db_path)
        )
        if need_pop_forecasts and has_historical_data(db_path):
            logger.info("Creating population forecasts (models=%s)...", models or "all")
            build_population_forecasts_for_all_districts(model_types=models)
        else:
            logger.info("Population forecasts already in %s; skipping.", db_path)

        need_ind_forecasts = (
            force
            or rebuild_forecasts
            or fetch_indicators
            or not has_indicator_forecasts(db_path)
        )
        if need_ind_forecasts and has_indicators(db_path):
            logger.info("Creating indicator forecasts...")
            build_indicator_forecasts(db_path)
        else:
            logger.info("Indicator forecasts skipped (already present or no indicators loaded).")

    if not skip_api:
        run()


def parse_args():
    parser = argparse.ArgumentParser(
        description="Prepare Belstat demography database, build forecasts, and start the API."
    )
    parser.add_argument(
        "--fetch-all",
        action="store_true",
        default=_env_flag("BELSTAT_FETCH"),
        help="Fetch population (with full age & urban/rural breakdowns) and all extra indicators from Belstat.",
    )
    parser.add_argument(
        "--fetch-population",
        action="store_true",
        default=_env_flag("BELSTAT_FETCH_POPULATION"),
        help="Fetch/update population data from Belstat.",
    )
    parser.add_argument(
        "--full-breakdowns",
        action="store_true",
        default=_env_flag("BELSTAT_FULL_BREAKDOWNS"),
        help="Fetch all 21 age groups and Urban/Rural breakdowns for population.",
    )
    parser.add_argument(
        "--fetch-indicators",
        action="store_true",
        default=_env_flag("BELSTAT_FETCH_INDICATORS"),
        help="Fetch/update additional indicators (births, deaths, marriages, divorces, migration, density).",
    )
    parser.add_argument(
        "--rebuild-forecasts",
        action="store_true",
        default=_env_flag("REBUILD_FORECASTS"),
        help="Rebuild population and indicator forecasts.",
    )
    parser.add_argument(
        "--models",
        nargs="+",
        default=None,
        choices=["prophet", "linear", "exponential"],
        help="Optional subset of forecast models to build.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        default=_env_flag("BELSTAT_FORCE"),
        help="Ignore cached Belstat JSON files and force re-download & rebuild.",
    )
    parser.add_argument(
        "--skip-download",
        action="store_true",
        default=_env_flag("SKIP_BELSTAT"),
        help="Do not contact Belstat API (use existing demography.db only; safe with VPN enabled).",
    )
    parser.add_argument(
        "--skip-forecasts",
        action="store_true",
        default=_env_flag("SKIP_FORECASTS"),
        help="Skip building forecasts.",
    )
    parser.add_argument(
        "--skip-api",
        action="store_true",
        default=_env_flag("SKIP_API"),
        help="Exit after preparing data and forecasts without starting Uvicorn.",
    )
    parser.add_argument(
        "--years",
        type=int,
        nargs="+",
        default=None,
        help="Optional explicit list of years to fetch/update from Belstat (e.g. --years 2025).",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    prepare_and_run(
        force=args.force,
        skip_api=args.skip_api,
        skip_download=args.skip_download,
        skip_forecasts=args.skip_forecasts,
        fetch_population=args.fetch_population or args.fetch_all,
        fetch_indicators=args.fetch_indicators or args.fetch_all,
        full_breakdowns=args.full_breakdowns or args.fetch_all,
        rebuild_forecasts=args.rebuild_forecasts,
        models=args.models,
        years=args.years,
    )

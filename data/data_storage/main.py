from typing import Optional

from belstat_parser.indicators import get_indicator_records
from belstat_parser.parser import get_populations, get_territories
from data_storage.database import DemographyDatabase


def main(
    years=None,
    db_path: Optional[str] = None,
    full_breakdowns: bool = False,
    force_download: bool = False,
):
    database = DemographyDatabase(db_path=db_path)
    territories = get_territories(force_download=force_download)
    populations = get_populations(
        years=years,
        full_breakdowns=full_breakdowns,
        force_download=force_download,
    )

    database.insert_territories(territories)
    database.insert_population_records(populations)


def load_indicators(db_path: Optional[str] = None):
    """Загрузка дополнительных показателей (рождаемость, смертность, миграция,
    браки/разводы, плотность). Население и прогнозы не затрагивает."""
    database = DemographyDatabase(db_path=db_path)
    records = get_indicator_records()
    database.insert_indicator_records(records)


if __name__ == "__main__":
    main()

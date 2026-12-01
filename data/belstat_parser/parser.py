import logging
from typing import Dict, List, Optional, Tuple

from belstat_parser.population import get_datastructures, get_population
from models.population_record import PopulationRecord
from models.territory import Territory

logger = logging.getLogger(__name__)

# Mapping of regional-subordination cities to their surrounding districts
# (city_id, district_id)
REGIONAL_CITY_TO_DISTRICT_PAIRS: List[Tuple[int, int]] = [
    (919093, 919075),  # г. Барановичи -> Барановичский
    (919092, 919077),  # г. Брест -> Брестский
    (919094, 919088),  # г. Пинск -> Пинский
    (919118, 919099),  # г. Витебск -> Витебский
    (919119, 919108),  # г. Новополоцк -> Полоцкий
    (919145, 919126),  # г. Гомель -> Гомельский
    (919165, 919150),  # г. Гродно -> Гродненский
    (919200, 919193),  # г. Жодино -> Смолевичский
    (919225, 919203),  # г. Бобруйск -> Бобруйский
    (919224, 919215),  # г. Могилев -> Могилевский
]


def get_territories() -> List[Territory]:
    dataflow = get_datastructures()
    territory_concept = dataflow.get_concept_by_id("razrez_594")
    if territory_concept is None or not territory_concept.codes:
        raise ValueError("Territory concept 'razrez_594' not found in Belstat dataflow")

    return [Territory.from_code(code) for code in territory_concept.codes]


def _build_record_index(
    population_records: List[PopulationRecord],
) -> Dict[tuple, PopulationRecord]:
    return {
        (
            r.territory_id,
            r.year,
            r.gender,
            r.age_group,
            r.type_of_area,
        ): r
        for r in population_records
    }


def insert_regional_city_to_district(
    population_records: List[PopulationRecord],
    city_id: int,
    district_id: int,
    record_index: Optional[Dict[tuple, PopulationRecord]] = None,
):
    index = record_index if record_index is not None else _build_record_index(population_records)
    district_records = [r for r in population_records if r.territory_id == district_id]

    for district_record in district_records:
        key = (
            city_id,
            district_record.year,
            district_record.gender,
            district_record.age_group,
            district_record.type_of_area,
        )
        city_record = index.get(key)
        if city_record is None:
            if district_record.type_of_area != "Rural area":
                logger.warning(
                    "Missing city record %s for district %s (year=%s, gender=%s, age=%s, area=%s)",
                    city_id,
                    district_id,
                    district_record.year,
                    district_record.gender,
                    district_record.age_group,
                    district_record.type_of_area,
                )
            continue

        district_record.people += city_record.people


def process_regional_cities(population_records: List[PopulationRecord]):
    record_index = _build_record_index(population_records)
    for city_id, district_id in REGIONAL_CITY_TO_DISTRICT_PAIRS:
        insert_regional_city_to_district(
            population_records, city_id, district_id, record_index=record_index
        )


def get_populations(years=None) -> List[PopulationRecord]:
    dataflow = get_datastructures()
    dataset = get_population(dataflow, years=years)
    population_records = [
        PopulationRecord.from_observation(observation)
        for observation in dataset.observations
    ]
    process_regional_cities(population_records)
    return population_records

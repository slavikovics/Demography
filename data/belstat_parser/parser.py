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

WORKING_AGE_GROUPS = ("under working age", "working age", "over working age")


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


def fill_missing_working_age_records(
    population_records: List[PopulationRecord],
    record_index: Optional[Dict[tuple, PopulationRecord]] = None,
) -> int:
    """
    Belstat occasionally omits one of the three exhaustive working-age groups
    (under/working/over) for specific territories. Since the three groups sum
    exactly to 'By all age', recover any single missing group cleanly.
    """
    index = record_index if record_index is not None else _build_record_index(population_records)
    totals = [r for r in population_records if r.age_group == "By all age"]
    added = 0

    for total_rec in totals:
        present = {}
        missing_groups = []
        for grp in WORKING_AGE_GROUPS:
            key = (
                total_rec.territory_id,
                total_rec.year,
                total_rec.gender,
                grp,
                total_rec.type_of_area,
            )
            rec = index.get(key)
            if rec is not None:
                present[grp] = rec.people
            else:
                missing_groups.append((grp, key))

        if len(missing_groups) == 1 and len(present) == 2:
            grp_name, key = missing_groups[0]
            inferred = total_rec.people - sum(present.values())
            if inferred >= 0:
                new_rec = PopulationRecord(
                    territory_id=total_rec.territory_id,
                    gender=total_rec.gender,
                    people=inferred,
                    year=total_rec.year,
                    age_group=grp_name,
                    type_of_area=total_rec.type_of_area,
                    model=total_rec.model,
                )
                population_records.append(new_rec)
                index[key] = new_rec
                added += 1

    if added:
        logger.info("Recovered %d single-missing working-age records from exact totals", added)
    return added


def insert_regional_city_to_district(
    population_records: List[PopulationRecord],
    city_id: int,
    district_id: int,
    record_index: Optional[Dict[tuple, PopulationRecord]] = None,
):
    """
    Add every record belonging to a regional-subordination city into its
    surrounding district. If the district lacks a corresponding slice (e.g.
    purely rural Mogilev/Bobruysk districts have no 'Urban area' row of their
    own), create the district row directly from the city record.
    """
    index = record_index if record_index is not None else _build_record_index(population_records)
    city_records = [r for r in population_records if r.territory_id == city_id]

    for city_record in city_records:
        key = (
            district_id,
            city_record.year,
            city_record.gender,
            city_record.age_group,
            city_record.type_of_area,
        )
        district_record = index.get(key)
        if district_record is not None:
            district_record.people += city_record.people
        else:
            created = PopulationRecord(
                territory_id=district_id,
                gender=city_record.gender,
                people=city_record.people,
                year=city_record.year,
                age_group=city_record.age_group,
                type_of_area=city_record.type_of_area,
                model=city_record.model,
            )
            population_records.append(created)
            index[key] = created


def process_regional_cities(population_records: List[PopulationRecord]):
    record_index = _build_record_index(population_records)
    # First recover any missing working-age cell on raw Belstat territories
    fill_missing_working_age_records(population_records, record_index=record_index)
    # Then merge regional cities into surrounding districts (including urban-only slices)
    for city_id, district_id in REGIONAL_CITY_TO_DISTRICT_PAIRS:
        insert_regional_city_to_district(
            population_records, city_id, district_id, record_index=record_index
        )
    # Run once more after merges in case a merged district still had one missing cell
    fill_missing_working_age_records(population_records, record_index=record_index)


def get_populations(years=None) -> List[PopulationRecord]:
    dataflow = get_datastructures()
    dataset = get_population(dataflow, years=years)
    population_records = [
        PopulationRecord.from_observation(observation)
        for observation in dataset.observations
    ]
    process_regional_cities(population_records)
    return population_records

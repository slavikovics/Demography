import json
import logging
import time
from typing import List, Optional

import requests

from belstat_parser.dataflow import Dataflow
from belstat_parser.dataset import Dataset
from belstat_parser.file_utils import build_years, exists, load_file, save_file
from belstat_parser.region_utils import extract_district_codes_only

logger = logging.getLogger(__name__)

BELSTAT_DATASTRUCTURE_URL = (
    "https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/datastructure/SDMX-JSON/10101100004"
)
BELSTAT_VALUES_URL = (
    "https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/values/SDMX-JSON/10101100004"
)

DEFAULT_POPULATION_YEARS = build_years(2010, 2025)

# All 21 populated age codes on Belstat indicator 10101100004
POPULATED_AGE_CODES = [
    "518105",  # By all age
    "518106",  # 0-4
    "518107",  # 5-9
    "518108",  # 10-14
    "518229",  # 15-19
    "518230",  # 20-24
    "518231",  # 25-29
    "518232",  # 30-34
    "518233",  # 35-39
    "518234",  # 40-44
    "518235",  # 45-49
    "518236",  # 50-54
    "518237",  # 55-59
    "518238",  # 60-64
    "518239",  # 65-69
    "518240",  # 70-74
    "518241",  # 75-79
    "518242",  # 80+
    "984726",  # under working age
    "984727",  # working age
    "984728",  # over working age
]

# All 3 populated area types on Belstat indicator 10101100004
POPULATED_AREA_CODES = [
    "507552",  # By all types
    "517602",  # Urban area
    "517608",  # Rural area
]


def _request_with_retry(method: str, url: str, retries: int = 3, timeout: int = 90, **kwargs):
    last_exc = None
    for attempt in range(1, retries + 1):
        try:
            resp = requests.request(method, url, timeout=timeout, **kwargs)
            resp.raise_for_status()
            return resp
        except requests.RequestException as exc:
            last_exc = exc
            if attempt < retries:
                backoff = 2 ** (attempt - 1)
                logger.warning(
                    "Request to %s failed (attempt %d/%d): %s. Retrying in %ds...",
                    url,
                    attempt,
                    retries,
                    exc,
                    backoff,
                )
                time.sleep(backoff)
    raise RuntimeError(f"Failed request to {url} after {retries} attempts") from last_exc


def download_population_datastructures():
    resp = _request_with_retry("GET", BELSTAT_DATASTRUCTURE_URL, timeout=45)
    save_file(resp.text, "population_scheme.json")


def parse_datastructures() -> Dataflow:
    content = load_file("population_scheme.json")
    deserialized = json.loads(content)
    return Dataflow.build_dataflow(deserialized["data"])


def download_population_dataset(
    dataflow: Dataflow,
    years: Optional[List[int]] = None,
    age_group_codes: Optional[List[str]] = None,
    area_type_codes: Optional[List[str]] = None,
    full_breakdowns: bool = False,
    force_download: bool = False,
) -> Dataset:
    target_years = years if years is not None else list(DEFAULT_POPULATION_YEARS)

    if full_breakdowns:
        ages = age_group_codes if age_group_codes is not None else list(POPULATED_AGE_CODES)
        areas = area_type_codes if area_type_codes is not None else list(POPULATED_AREA_CODES)
        cache_prefix = "population_full"
    else:
        ages = age_group_codes if age_group_codes is not None else ["518105"]
        areas = area_type_codes if area_type_codes is not None else ["507552"]
        cache_prefix = "population_data"

    body_scheme = {
        "years": [],
        "periodicities": [],
        "units": ["210"],
        "dimensionOrder": [
            "razrez_594",
            "priznak_536",
            "priznak_391",
            "priznak_451",
        ],
        "dimensionParams": {
            "razrez_594": extract_district_codes_only(dataflow),
            "priznak_536": ages,
            "priznak_451": areas,
        },
        "simbolsAfterComma": "null",
    }

    dataset = None
    for year in target_years:
        cache_name = f"{cache_prefix}_{year}.json"
        if exists(cache_name) and not force_download:
            text = load_file(cache_name)
        else:
            body_scheme["years"] = [year]
            resp = _request_with_retry(
                "POST", BELSTAT_VALUES_URL, json=body_scheme, timeout=120
            )
            text = resp.text
            save_file(text, cache_name)

        new_dataset = Dataset(json.loads(text), dataflow)
        Dataset.add_year_observation_scheme_to_dataset(new_dataset, year, target_years)

        if dataset is None:
            dataset = new_dataset
        else:
            dataset.extend(new_dataset)

    return dataset


def get_population(
    dataflow: Dataflow,
    years: Optional[List[int]] = None,
    full_breakdowns: bool = False,
    force_download: bool = False,
) -> Dataset:
    return download_population_dataset(
        dataflow,
        years=years,
        full_breakdowns=full_breakdowns,
        force_download=force_download,
    )


def get_datastructures(force_download: bool = False) -> Dataflow:
    if force_download or not exists("population_scheme.json"):
        download_population_datastructures()
    return parse_datastructures()


def main():
    dataflow = get_datastructures()
    return get_population(dataflow)


if __name__ == "__main__":
    main()

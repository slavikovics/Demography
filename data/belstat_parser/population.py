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


def _request_with_retry(method: str, url: str, retries: int = 3, timeout: int = 60, **kwargs):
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
    resp = _request_with_retry("GET", BELSTAT_DATASTRUCTURE_URL, timeout=30)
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
) -> Dataset:
    target_years = years if years is not None else build_years(2010, 2024)

    dimension_params = {
        "razrez_594": extract_district_codes_only(dataflow),
        "priznak_536": age_group_codes if age_group_codes is not None else ["518105"],
        "priznak_451": area_type_codes if area_type_codes is not None else ["507552"],
    }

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
        "dimensionParams": dimension_params,
        "simbolsAfterComma": "null",
    }

    dataset = None
    for year in target_years:
        cache_name = f"population_data_{year}.json"
        if exists(cache_name):
            text = load_file(cache_name)
        else:
            body_scheme["years"] = [year]
            resp = _request_with_retry("POST", BELSTAT_VALUES_URL, json=body_scheme, timeout=60)
            text = resp.text
            save_file(text, cache_name)

        new_dataset = Dataset(json.loads(text), dataflow)
        Dataset.add_year_observation_scheme_to_dataset(new_dataset, year, target_years)

        if dataset is None:
            dataset = new_dataset
        else:
            dataset.extend(new_dataset)

    return dataset


def get_population(dataflow: Dataflow, years: Optional[List[int]] = None) -> Dataset:
    return download_population_dataset(dataflow, years=years)


def get_datastructures() -> Dataflow:
    if not exists("population_scheme.json"):
        download_population_datastructures()
    return parse_datastructures()


def main():
    dataflow = get_datastructures()
    return get_population(dataflow)


if __name__ == "__main__":
    main()

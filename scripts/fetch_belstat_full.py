#!/usr/bin/env python3
"""
Download full populated Belstat SDMX-JSON dataset (indicator 10101100004)
for years 2010..2025 across all territories, 21 populated age groups,
and 3 populated area types (All, Urban, Rural).

Run without VPN:
    python3 scripts/fetch_belstat_full.py

Optionally import into SQLite and rebuild forecasts right after download:
    python3 scripts/fetch_belstat_full.py --import-db
"""

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional

import requests

INDICATOR_ID = "10101100004"
DS_URL = f"https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/datastructure/SDMX-JSON/{INDICATOR_ID}"
VAL_URL = f"https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/values/SDMX-JSON/{INDICATOR_ID}"

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "data" / "belstat_full"

# All 21 populated age codes verified via probe_belstat.py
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

# All 3 populated area type codes verified via probe_belstat.py
POPULATED_AREA_CODES = [
    "507552",  # By all types
    "517602",  # Urban area
    "517608",  # Rural area
]


def request_json(method: str, url: str, payload: Optional[dict] = None, timeout: int = 90) -> dict:
    last_err = None
    for attempt in range(1, 5):
        try:
            resp = requests.request(method, url, json=payload, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as exc:
            last_err = exc
            if attempt < 4:
                wait = attempt * 3
                print(f"  [retry {attempt}/4] {exc} -> waiting {wait}s...")
                time.sleep(wait)
    raise RuntimeError(f"Request failed ({method} {url}): {last_err}") from last_err


def extract_district_codes(datastructure: dict) -> List[str]:
    codelists = {cl["id"]: cl["codes"] for cl in datastructure["data"]["codelists"]}
    codes = codelists.get("CL_razrez_594", [])
    by_id = {c["id"]: c for c in codes}
    districts = []
    for c in codes:
        pid = c.get("parent")
        parent = by_id.get(pid) if pid else None
        parent_en = (parent.get("names", {}).get("en") or "").lower() if parent else ""
        if (parent is not None and "region" in parent_en) or c["id"] in ("919071", "699961"):
            districts.append(c["id"])
    return districts


def fetch_year(year: int, territory_codes: List[str], area_codes: List[str]) -> dict:
    body = {
        "years": [year],
        "periodicities": [],
        "units": ["210"],
        "dimensionOrder": [
            "razrez_594",
            "priznak_536",
            "priznak_391",
            "priznak_451",
        ],
        "dimensionParams": {
            "razrez_594": territory_codes,
            "priznak_536": POPULATED_AGE_CODES,
            "priznak_451": area_codes,
        },
        "simbolsAfterComma": "null",
    }
    return request_json("POST", VAL_URL, payload=body, timeout=120)


def count_observations(raw: dict) -> int:
    datasets = raw.get("dataSets") or []
    return len(datasets[0].get("observations", {})) if datasets else 0


def download_all(start_year: int = 2010, end_year: int = 2025, force: bool = False):
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    scheme_path = OUT_DIR / "population_scheme.json"

    if scheme_path.exists() and not force:
        print(f"Using cached datastructure: {scheme_path}")
        ds = json.loads(scheme_path.read_text(encoding="utf-8"))
    else:
        print(f"Downloading datastructure {INDICATOR_ID}...")
        ds = request_json("GET", DS_URL, timeout=60)
        scheme_path.write_text(json.dumps(ds, ensure_ascii=False), encoding="utf-8")

    territory_codes = extract_district_codes(ds)
    print(
        f"Downloading years {start_year}..{end_year} "
        f"({len(territory_codes)} territories x {len(POPULATED_AGE_CODES)} ages x {len(POPULATED_AREA_CODES)} area types)..."
    )

    manifest: Dict[str, int] = {}
    for year in range(start_year, end_year + 1):
        out_path = OUT_DIR / f"population_full_{year}.json"
        if out_path.exists() and not force:
            cnt = count_observations(json.loads(out_path.read_text(encoding="utf-8")))
            manifest[str(year)] = cnt
            print(f"  [{year}] cached ({cnt} observations)")
            continue

        t0 = time.time()
        try:
            raw = fetch_year(year, territory_codes, POPULATED_AREA_CODES)
            cnt = count_observations(raw)
            out_path.write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")
            manifest[str(year)] = cnt
            print(f"  [{year}] downloaded {cnt} observations in {time.time() - t0:.1f}s")
        except Exception as exc:
            print(f"  [{year}] combined request failed ({exc}); trying split by area type...")
            for area_code in POPULATED_AREA_CODES:
                part_path = OUT_DIR / f"population_full_{year}_{area_code}.json"
                raw_part = fetch_year(year, territory_codes, [area_code])
                cnt_part = count_observations(raw_part)
                part_path.write_text(json.dumps(raw_part, ensure_ascii=False), encoding="utf-8")
                manifest[f"{year}_{area_code}"] = cnt_part
                print(f"    [{year}/{area_code}] downloaded {cnt_part} observations")

    (OUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"\nAll files saved to {OUT_DIR}")


def parse_args():
    parser = argparse.ArgumentParser(description="Download full Belstat population breakdowns.")
    parser.add_argument("--start-year", type=int, default=2010)
    parser.add_argument("--end-year", type=int, default=2025)
    parser.add_argument("--force", action="store_true", help="Re-download existing cached files.")
    parser.add_argument(
        "--import-db",
        action="store_true",
        help="Immediately import downloaded data into data/demography.db and rebuild forecasts.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    try:
        download_all(start_year=args.start_year, end_year=args.end_year, force=args.force)
        if args.import_db:
            sys.path.insert(0, str(REPO_ROOT / "scripts"))
            from import_belstat_full import import_full_dataset

            import_full_dataset()
    except KeyboardInterrupt:
        sys.exit(130)

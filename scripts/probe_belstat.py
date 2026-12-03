#!/usr/bin/env python3
"""
Probe Belstat SDMX-JSON API (indicator 10101100004 - Population) to inspect:
  1. Fresh datastructure (codes, age groups, area types, territories)
  2. Which recent years (2023..2026) are populated
  3. Which dimensions (age groups, urban/rural area types, gender) are populated
     at country, oblast, district, Minsk city, and Minsk city-district levels.

Run without VPN:
    python3 scripts/probe_belstat.py

Outputs are saved to: data/belstat_probe/
  - probe_report.md   (human-readable summary)
  - probe_report.json (structured summary)
  - population_scheme.json (fresh datastructure)
  - raw JSON responses for populated probes and any new years (2025+)
"""

import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import requests

INDICATOR_ID = "10101100004"
DS_URL = f"https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/datastructure/SDMX-JSON/{INDICATOR_ID}"
VAL_URL = f"https://dataportal.belstat.gov.by/osids-public-api/sdmx-api/indicator/values/SDMX-JSON/{INDICATOR_ID}"

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "data" / "belstat_probe"

# Representative territories across administrative levels
SAMPLE_TERRITORIES = {
    "country_belarus": ("699961", "Республика Беларусь (страна)"),
    "oblast_minsk": ("919072", "Минская область (область)"),
    "oblast_gomel": ("919069", "Гомельская область (область)"),
    "minsk_city": ("919071", "г. Минск"),
    "district_zhlobin": ("919130", "Жлобинский район (район)"),
    "district_minsk": ("919187", "Минский район (район)"),
    "city_gomel": ("919145", "г. Гомель (город обл. подч.)"),
    "minsk_district_zavod": ("919167", "Заводской р-н г. Минска"),
}

ALL_AGES_CODE = "518105"
ALL_AREAS_CODE = "507552"
URBAN_RURAL_CODES = ["517602", "517608"]  # городская / сельская местность

# Standard 5-year age cohorts (children of 518105)
FIVE_YEAR_AGE_CODES = [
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
]


def request_json(method: str, url: str, payload: Optional[dict] = None, timeout: int = 45) -> dict:
    last_err = None
    for attempt in range(1, 4):
        try:
            resp = requests.request(method, url, json=payload, timeout=timeout)
            resp.raise_for_status()
            return resp.json()
        except requests.RequestException as exc:
            last_err = exc
            if attempt < 3:
                wait = attempt * 2
                print(f"  [retry {attempt}/3] {exc} -> waiting {wait}s...")
                time.sleep(wait)
    raise RuntimeError(f"Request failed ({method} {url}): {last_err}") from last_err


def query_values(years: List[int], dimension_params: Dict[str, List[str]]) -> dict:
    body = {
        "years": years,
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
    return request_json("POST", VAL_URL, payload=body, timeout=60)


def summarize_sdmx_response(raw: dict) -> dict:
    datasets = raw.get("dataSets") or []
    observations = datasets[0].get("observations", {}) if datasets else {}
    dims = raw.get("structure", {}).get("dimensions", {}).get("observation", [])

    dim_summary = {}
    used_indices: Dict[int, set] = {i: set() for i in range(len(dims))}
    non_null_count = 0

    for key, val_arr in observations.items():
        val = val_arr[0] if isinstance(val_arr, list) and val_arr else None
        if val is not None:
            non_null_count += 1
        parts = key.split(":")
        for i, p in enumerate(parts):
            if i < len(dims) and p.isdigit():
                used_indices[i].add(int(p))

    for i, d in enumerate(dims):
        vals = d.get("values", [])
        populated = [
            {"id": vals[idx].get("id"), "name": vals[idx].get("name")}
            for idx in sorted(used_indices[i])
            if idx < len(vals)
        ]
        dim_summary[d.get("id", f"dim_{i}")] = {
            "name": d.get("name"),
            "returned_values_count": len(vals),
            "populated_values_count": len(populated),
            "populated_values": populated,
        }

    return {
        "total_observations": len(observations),
        "non_null_observations": non_null_count,
        "dimensions": dim_summary,
    }


def extract_all_district_codes(datastructure: dict) -> List[str]:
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


def extract_all_codes(datastructure: dict, concept_id: str) -> List[str]:
    codelists = {cl["id"]: cl["codes"] for cl in datastructure["data"]["codelists"]}
    return [c["id"] for c in codelists.get(f"CL_{concept_id}", [])]


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    report: Dict[str, Any] = {
        "indicator_id": INDICATOR_ID,
        "years_availability": {},
        "dimension_probes": {},
        "new_years_downloaded": [],
    }

    print(f"1/5 Downloading fresh datastructure for indicator {INDICATOR_ID}...")
    ds = request_json("GET", DS_URL, timeout=45)
    (OUT_DIR / "population_scheme.json").write_text(
        json.dumps(ds, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    codelists = {cl["id"]: cl["codes"] for cl in ds["data"]["codelists"]}
    report["concepts"] = {
        c["id"]: {
            "ru": c.get("names", {}).get("ru"),
            "en": c.get("names", {}).get("en"),
            "codes_count": len(codelists.get(f"CL_{c['id']}", [])),
        }
        for c in ds["data"]["conceptSchemes"][0]["concepts"]
    }
    print("   Concepts:", {k: v["codes_count"] for k, v in report["concepts"].items()})

    all_area_codes = extract_all_codes(ds, "priznak_451")
    all_age_codes = extract_all_codes(ds, "priznak_536")
    all_district_codes = extract_all_district_codes(ds)

    print("2/5 Checking available years (2010..2026) on country & sample district...")
    available_years = []
    for yr in range(2010, 2027):
        try:
            raw = query_values(
                years=[yr],
                dimension_params={
                    "razrez_594": ["699961", "919072", "919130"],
                    "priznak_536": [ALL_AGES_CODE],
                    "priznak_451": [ALL_AREAS_CODE],
                },
            )
            summary = summarize_sdmx_response(raw)
            cnt = summary["non_null_observations"]
            report["years_availability"][str(yr)] = cnt
            if cnt > 0:
                available_years.append(yr)
            print(f"   Year {yr}: {cnt} observations")
        except Exception as exc:
            report["years_availability"][str(yr)] = f"ERROR: {exc}"
            print(f"   Year {yr}: ERROR ({exc})")

    probe_year = max(available_years) if available_years else 2024
    print(f"   -> Latest populated year detected: {probe_year}")
    report["latest_populated_year"] = probe_year

    print(f"3/5 Probing area types (priznak_451, all {len(all_area_codes)} codes) for year {probe_year}...")
    area_probes = {}
    for key, (tid, label) in SAMPLE_TERRITORIES.items():
        try:
            raw = query_values(
                years=[probe_year],
                dimension_params={
                    "razrez_594": [tid],
                    "priznak_536": [ALL_AGES_CODE],
                    "priznak_451": all_area_codes,
                },
            )
            summary = summarize_sdmx_response(raw)
            area_vals = summary["dimensions"].get("priznak_451", {}).get("populated_values", [])
            gender_vals = summary["dimensions"].get("priznak_391", {}).get("populated_values", [])
            area_probes[key] = {
                "territory_id": tid,
                "label": label,
                "non_null_observations": summary["non_null_observations"],
                "populated_areas": area_vals,
                "populated_genders": gender_vals,
            }
            print(f"   {label}: {summary['non_null_observations']} obs, areas={len(area_vals)}")
        except Exception as exc:
            area_probes[key] = {"territory_id": tid, "label": label, "error": str(exc)}
            print(f"   {label}: ERROR ({exc})")
    report["dimension_probes"]["area_types_by_level"] = area_probes

    print(f"4/5 Probing age groups (priznak_536, all {len(all_age_codes)} codes) for year {probe_year}...")
    age_probes = {}
    for key, (tid, label) in SAMPLE_TERRITORIES.items():
        try:
            raw = query_values(
                years=[probe_year],
                dimension_params={
                    "razrez_594": [tid],
                    "priznak_536": all_age_codes,
                    "priznak_451": [ALL_AREAS_CODE],
                },
            )
            summary = summarize_sdmx_response(raw)
            age_vals = summary["dimensions"].get("priznak_536", {}).get("populated_values", [])
            gender_vals = summary["dimensions"].get("priznak_391", {}).get("populated_values", [])
            age_probes[key] = {
                "territory_id": tid,
                "label": label,
                "non_null_observations": summary["non_null_observations"],
                "populated_ages_count": len(age_vals),
                "populated_ages": age_vals,
                "populated_genders": gender_vals,
            }
            (OUT_DIR / f"probe_ages_{key}_{probe_year}.json").write_text(
                json.dumps(raw, ensure_ascii=False), encoding="utf-8"
            )
            print(f"   {label}: {summary['non_null_observations']} obs, ages={len(age_vals)}")
        except Exception as exc:
            age_probes[key] = {"territory_id": tid, "label": label, "error": str(exc)}
            print(f"   {label}: ERROR ({exc})")
    report["dimension_probes"]["age_groups_by_level"] = age_probes

    print(f"   Probing cross-tab (5-year ages x urban/rural) for country/oblast/district ({probe_year})...")
    cross_probes = {}
    for key in ("country_belarus", "oblast_minsk", "district_zhlobin"):
        tid, label = SAMPLE_TERRITORIES[key]
        try:
            raw = query_values(
                years=[probe_year],
                dimension_params={
                    "razrez_594": [tid],
                    "priznak_536": FIVE_YEAR_AGE_CODES,
                    "priznak_451": URBAN_RURAL_CODES,
                },
            )
            summary = summarize_sdmx_response(raw)
            cross_probes[key] = {
                "territory_id": tid,
                "label": label,
                "non_null_observations": summary["non_null_observations"],
                "ages_count": summary["dimensions"].get("priznak_536", {}).get("populated_values_count", 0),
                "areas": summary["dimensions"].get("priznak_451", {}).get("populated_values", []),
            }
            print(
                f"   Cross {label}: {summary['non_null_observations']} obs "
                f"(ages={cross_probes[key]['ages_count']}, areas={len(cross_probes[key]['areas'])})"
            )
        except Exception as exc:
            cross_probes[key] = {"territory_id": tid, "label": label, "error": str(exc)}
    report["dimension_probes"]["age_x_urban_rural"] = cross_probes

    print("5/5 Checking all-districts coverage for urban/rural and downloading any new years (2025+)...")
    try:
        raw_ur = query_values(
            years=[probe_year],
            dimension_params={
                "razrez_594": all_district_codes,
                "priznak_536": [ALL_AGES_CODE],
                "priznak_451": [ALL_AREAS_CODE, *URBAN_RURAL_CODES],
            },
        )
        ur_summary = summarize_sdmx_response(raw_ur)
        report["dimension_probes"]["all_districts_urban_rural"] = {
            "year": probe_year,
            "requested_territories": len(all_district_codes),
            "non_null_observations": ur_summary["non_null_observations"],
            "populated_territories": ur_summary["dimensions"].get("razrez_594", {}).get("populated_values_count", 0),
            "populated_areas": ur_summary["dimensions"].get("priznak_451", {}).get("populated_values", []),
        }
        (OUT_DIR / f"all_districts_urban_rural_{probe_year}.json").write_text(
            json.dumps(raw_ur, ensure_ascii=False), encoding="utf-8"
        )
        print(
            f"   All districts urban/rural ({probe_year}): "
            f"{ur_summary['non_null_observations']} obs across "
            f"{report['dimension_probes']['all_districts_urban_rural']['populated_territories']} territories"
        )
    except Exception as exc:
        report["dimension_probes"]["all_districts_urban_rural"] = {"error": str(exc)}

    for yr in available_years:
        if yr >= 2025:
            try:
                raw_new = query_values(
                    years=[yr],
                    dimension_params={
                        "razrez_594": all_district_codes,
                        "priznak_536": [ALL_AGES_CODE],
                        "priznak_451": [ALL_AREAS_CODE],
                    },
                )
                out_file = OUT_DIR / f"population_data_{yr}.json"
                out_file.write_text(json.dumps(raw_new, ensure_ascii=False), encoding="utf-8")
                report["new_years_downloaded"].append(
                    {
                        "year": yr,
                        "file": str(out_file.relative_to(REPO_ROOT)),
                        "observations": summarize_sdmx_response(raw_new)["non_null_observations"],
                    }
                )
                print(f"   Saved new year data: {out_file.name}")
            except Exception as exc:
                print(f"   Failed to download full year {yr}: {exc}")

    # Write JSON report
    report_json_path = OUT_DIR / "probe_report.json"
    report_json_path.write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Write Markdown summary report
    md_lines = [
        f"# Belstat API Probe Report (`{INDICATOR_ID}`)",
        "",
        f"- **Latest populated year:** `{probe_year}`",
        f"- **Populated years (2010–2026):** `{available_years}`",
        "",
        "## 1. Тип местности (`priznak_451`) по уровням территорий",
        "",
        "| Уровень / Территория | Наблюдений | Заполненные типы местности |",
        "| :--- | :---: | :--- |",
    ]
    for item in area_probes.values():
        if "error" in item:
            md_lines.append(f"| {item['label']} | ERROR | `{item['error']}` |")
        else:
            areas_str = ", ".join(a["name"] for a in item["populated_areas"]) or "—"
            md_lines.append(
                f"| {item['label']} | {item['non_null_observations']} | {areas_str} |"
            )

    md_lines.extend(
        [
            "",
            "## 2. Возрастной состав (`priznak_536`) по уровням территорий",
            "",
            "| Уровень / Территория | Наблюдений | Заполнено возрастных кодов | Примеры |",
            "| :--- | :---: | :---: | :--- |",
        ]
    )
    for item in age_probes.values():
        if "error" in item:
            md_lines.append(f"| {item['label']} | ERROR | — | `{item['error']}` |")
        else:
            samples = ", ".join(a["name"] for a in item["populated_ages"][:6]) or "—"
            md_lines.append(
                f"| {item['label']} | {item['non_null_observations']} | {item['populated_ages_count']} | {samples} |"
            )

    md_lines.extend(
        [
            "",
            "## 3. Пересечение: 5-летние возраста × Город/Село",
            "",
            "| Уровень / Территория | Наблюдений | Возрастов | Типы местности |",
            "| :--- | :---: | :---: | :--- |",
        ]
    )
    for item in cross_probes.values():
        if "error" in item:
            md_lines.append(f"| {item['label']} | ERROR | — | `{item['error']}` |")
        else:
            areas_str = ", ".join(a["name"] for a in item["areas"]) or "—"
            md_lines.append(
                f"| {item['label']} | {item['non_null_observations']} | {item['ages_count']} | {areas_str} |"
            )

    if report["new_years_downloaded"]:
        md_lines.extend(["", "## 4. Загружены новые годы (2025+)", ""])
        for ny in report["new_years_downloaded"]:
            md_lines.append(
                f"- `{ny['year']}`: `{ny['observations']}` наблюдений -> `{ny['file']}`"
            )

    report_md_path = OUT_DIR / "probe_report.md"
    report_md_path.write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    print("\nDone!")
    print(f"Summary report: {report_md_path}")
    print(f"Full JSON:      {report_json_path}")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)

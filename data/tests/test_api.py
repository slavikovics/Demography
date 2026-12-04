import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from data_storage.database import DemographyDatabase
from models.population_record import PopulationRecord
from models.territory import Territory


@pytest.fixture
def test_db(tmp_path):
    db_file = tmp_path / "test_demography.db"
    db = DemographyDatabase(db_path=str(db_file))
    db.insert_territories(
        [
            Territory(
                id=699961,
                name="Republic of Belarus",
                name_ru="Республика Беларусь",
                name_en="Republic of Belarus",
                parent_id=None,
            ),
            Territory(
                id=919071,
                name="Minsk city",
                name_ru="г. Минск",
                name_en="Minsk city",
                parent_id=699961,
            ),
            Territory(
                id=919069,
                name="Gomel region",
                name_ru="Гомельская область",
                name_en="Gomel region",
                parent_id=699961,
            ),
            Territory(
                id=919126,
                name="Gomel district",
                name_ru="Гомельский",
                name_en="Gomel district",
                parent_id=919069,
            ),
            Territory(
                id=919145,
                name="Gomel city",
                name_ru="г. Гомель",
                name_en="Gomel, city of",
                parent_id=919069,
            ),
            Territory(
                id=919130,
                name="Zhlobin district",
                name_ru="Жлобинский",
                name_en="Zhlobin district",
                parent_id=919069,
            ),
        ]
    )

    records = []
    # Historical years 2022-2024
    for yr, delta in [(2022, 0), (2023, -500), (2024, -900)]:
        # Country
        records.extend(
            [
                PopulationRecord(territory_id=699961, gender="Males", people=4200000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=699961, gender="Females", people=4900000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=699961, gender="Total", people=9100000 + 2 * delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
            ]
        )
        # Minsk city (growing)
        records.extend(
            [
                PopulationRecord(territory_id=919071, gender="Males", people=900000 - delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919071, gender="Females", people=1090000 - delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919071, gender="Total", people=1990000 - 2 * delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
            ]
        )
        # Gomel district (already includes Gomel city)
        records.extend(
            [
                PopulationRecord(territory_id=919126, gender="Males", people=260000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919126, gender="Females", people=310000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919126, gender="Total", people=570000 + 2 * delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
            ]
        )
        # Gomel city (merged city that must NOT be double-counted in district/region totals)
        records.extend(
            [
                PopulationRecord(territory_id=919145, gender="Males", people=225000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919145, gender="Females", people=275000 + delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919145, gender="Total", people=500000 + 2 * delta, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
            ]
        )
        # Zhlobin district
        records.extend(
            [
                PopulationRecord(territory_id=919130, gender="Males", people=46000 + delta // 5, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919130, gender="Females", people=54000 + delta // 5, year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919130, gender="Total", people=100000 + 2 * (delta // 5), year=yr, age_group="By all age", type_of_area="By all types", model="historical"),
            ]
        )

    # Forecast year 2025
    records.extend(
        [
            PopulationRecord(territory_id=919130, gender="Total", people=99200, year=2025, age_group="By all age", type_of_area="By all types", model="prophet", people_lower=98000, people_upper=100400),
            PopulationRecord(territory_id=919130, gender="Males", people=45600, year=2025, age_group="By all age", type_of_area="By all types", model="prophet", people_lower=45000, people_upper=46200),
            PopulationRecord(territory_id=919130, gender="Females", people=53600, year=2025, age_group="By all age", type_of_area="By all types", model="prophet", people_lower=53000, people_upper=54200),
        ]
    )
    db.insert_population_records(records)
    return db


@pytest.fixture
def client(test_db):
    return TestClient(create_app(db_instance=test_db))


def test_metadata_endpoint(client):
    resp = client.get("/metadata/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["min_year"] == 2022
    assert body["max_historical_year"] == 2024
    assert body["max_year"] == 2025
    assert body["forecast_models"] == ["prophet"]
    assert body["country_id"] == 699961
    assert len(body["regions"]) == 2


def test_population_404_not_swallowed_as_500(client):
    resp = client.get("/population/?territory_id=123456&year=2024")
    assert resp.status_code == 404


def test_sql_injection_rejected_and_parameterized(client):
    resp = client.get("/population_table/?year=2025&model=prophet'%20OR%20'1'='1")
    assert resp.status_code == 200
    assert resp.json() == []

    bad_sort = client.get("/population_table/?year=2024&sort_by=people;DROP%20TABLE%20population")
    assert bad_sort.status_code == 400


def test_district_table_excludes_country_and_merged_cities(client):
    resp = client.get("/population_table/?year=2024&level=district")
    assert resp.status_code == 200
    rows = resp.json()
    ids = {row["id"] for row in rows}
    # Minsk city + Gomel district + Zhlobin district; NO country (699961), NO merged Gomel city (919145)
    assert ids == {919071, 919126, 919130}


def test_region_aggregation_does_not_double_count_merged_city(client):
    resp = client.get("/population_table/?year=2024&level=region")
    assert resp.status_code == 200
    by_id = {row["id"]: row for row in resp.json()}
    assert set(by_id.keys()) == {919071, 919069}
    # Gomel region = Gomel district (568200) + Zhlobin district (99640) = 667840 (NOT +500k Gomel city)
    assert by_id[919069]["people"] == (570000 - 1800) + (100000 - 360)


def test_interesting_data_handles_first_year_without_prev(client):
    resp = client.get("/population_table/interesting_data?year=2022&model=historical")
    assert resp.status_code == 200
    body = resp.json()
    assert body["max_population"]["id"] == 919071
    assert body["min_population"]["id"] == 919130
    assert body["lowest_growth"] is None
    assert body["highest_growth"] is None


def test_timeseries_and_confidence_intervals(client):
    resp = client.get("/population/timeseries/?territory_id=919130&gender=Total")
    assert resp.status_code == 200
    pts = resp.json()
    assert len(pts) == 4
    forecast_pt = [p for p in pts if p["year"] == 2025][0]
    assert forecast_pt["people_lower"] == 98000
    assert forecast_pt["people_upper"] == 100400


def test_csv_export_and_search(client):
    resp = client.get("/population_table/export?year=2024&search=Zhlobin")
    assert resp.status_code == 200
    assert "text/csv" in resp.headers["content-type"]
    lines = resp.text.strip().splitlines()
    assert len(lines) == 2
    assert "Zhlobin district" in lines[1]


def test_export_to_csv_whitelists_table_names(test_db, tmp_path):
    with pytest.raises(ValueError):
        test_db.export_to_csv("territories; DROP TABLE population", str(tmp_path / "out.csv"))


def test_demographics_pyramid_working_groups_and_urban_rural(test_db):
    # Populate age cohorts, working-age groups, and urban/rural for Zhlobin (919130) in 2024
    extra = [
        PopulationRecord(territory_id=919130, gender="Total", people=72000, year=2024, age_group="By all age", type_of_area="Urban area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=27640, year=2024, age_group="By all age", type_of_area="Rural area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=18000, year=2024, age_group="under working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=58000, year=2024, age_group="working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=23640, year=2024, age_group="over working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Males", people=2400, year=2024, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Females", people=2300, year=2024, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=4700, year=2024, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Males", people=1200, year=2024, age_group="80 and over", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Females", people=3100, year=2024, age_group="80 and over", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=4300, year=2024, age_group="80 and over", type_of_area="By all types", model="historical"),
    ]
    test_db.insert_population_records(extra)
    client = TestClient(create_app(db_instance=test_db))

    meta = client.get("/metadata/").json()
    assert meta["has_age_data"] is True
    assert meta["has_urban_rural_data"] is True

    # Demographics for 2024 and forecast-year fallback (2030 -> 2024)
    r = client.get("/population/demographics/?territory_id=919130&year=2030")
    assert r.status_code == 200
    body = r.json()
    assert body["effective_year"] == 2024
    assert len(body["age_pyramid"]) == 2
    assert body["age_pyramid"][0]["label"] == "0–4"
    assert body["age_pyramid"][1]["label"] == "80+"
    assert body["working_groups"]["dependency_ratio"] == round(((18000 + 23640) / 58000) * 100.0, 1)
    assert body["urban_rural"]["urban"] == 72000
    assert body["urban_rural"]["rural"] == 27640

    # Urban/rural timeseries
    ur = client.get("/population/urban_rural_timeseries/?territory_id=919130")
    assert ur.status_code == 200
    assert len(ur.json()) == 1
    assert ur.json()[0]["year"] == 2024

    # Map summary must NOT double-count age/urban rows into total population, and must expose shares
    summary = client.get("/map/summary/?year=2024&level=district").json()
    zhlobin = [row for row in summary if row["id"] == 919130][0]
    assert zhlobin["people"] == 99640
    assert zhlobin["urban_people"] == 72000
    assert zhlobin["urban_share"] == round((72000 / 99640) * 100.0, 2)
    assert zhlobin["dependency_ratio"] == round(((18000 + 23640) / 58000) * 100.0, 1)


def test_indicator_by_year_prefers_historical_over_stray_forecast(test_db):
    from models.indicator_record import IndicatorRecord

    test_db.insert_indicator_records(
        [
            IndicatorRecord(919071, "10101300002", 2025, 78862.0, "человек", "historical"),
            IndicatorRecord(919130, "10101300002", 2025, 1966.0, "человек", "historical"),
            IndicatorRecord(919126, "10101300002", 2025, 4892.0, "человек", "prophet"),
        ]
    )
    client = TestClient(create_app(db_instance=test_db))

    resp = client.get("/indicators/10101300002/?year=2025&model=prophet")
    assert resp.status_code == 200
    by_tid = {r["territory_id"]: r for r in resp.json()}
    assert set(by_tid.keys()) == {919071, 919130, 919126}
    assert by_tid[919071]["model"] == "historical"
    assert by_tid[919130]["model"] == "historical"
    assert by_tid[919126]["model"] == "prophet"

    inds = client.get("/indicators/").json()["indicators"]
    emigrants = [i for i in inds if i["code"] == "10101300002"][0]
    assert 2025 in emigrants["available_years"]


def test_map_summary_estimates_2010_2019_working_age_and_projects_forecasts(test_db):
    from repositories.population_repository import FIVE_YEAR_COHORTS

    records = []
    # 2022 historical with 5-year cohorts only (no explicit working-age rows) + 2024 cohorts & urban
    for yr in (2022, 2024):
        records.append(
            PopulationRecord(territory_id=919130, gender="Total", people=72000, year=yr, age_group="By all age", type_of_area="Urban area", model="historical")
        )
        records.append(
            PopulationRecord(territory_id=919130, gender="Total", people=27640, year=yr, age_group="By all age", type_of_area="Rural area", model="historical")
        )
        for cohort_name, _ in FIVE_YEAR_COHORTS:
            records.append(
                PopulationRecord(territory_id=919130, gender="Males", people=2800, year=yr, age_group=cohort_name, type_of_area="By all types", model="historical")
            )
            records.append(
                PopulationRecord(territory_id=919130, gender="Females", people=3000, year=yr, age_group=cohort_name, type_of_area="By all types", model="historical")
            )
    test_db.insert_population_records(records)
    client = TestClient(create_app(db_instance=test_db))

    # Historical year without explicit working-age rows must still compute over_working_share & dependency_ratio
    hist_summary = client.get("/map/summary/?year=2022&level=district").json()
    zhlobin_2022 = [r for r in hist_summary if r["id"] == 919130][0]
    assert zhlobin_2022["over_working_share"] is not None
    assert zhlobin_2022["dependency_ratio"] is not None

    # Forecast year (2025 prophet in fixture) must expose projected urban_share, over_working_share, dependency_ratio
    fc_summary = client.get("/map/summary/?year=2025&model=prophet&level=district").json()
    zhlobin_2025 = [r for r in fc_summary if r["id"] == 919130][0]
    assert zhlobin_2025["urban_share"] is not None
    assert zhlobin_2025["over_working_share"] is not None
    assert zhlobin_2025["dependency_ratio"] is not None

    meta = client.get("/metadata/").json()
    assert 2025 in meta["derived_available_years"]["urban_share"]
    assert 2025 in meta["derived_available_years"]["over_working_share"]




@pytest.mark.parametrize("indicator", ["growth_pct", "urban_share", "over_working_share", "dependency_ratio"])
def test_derived_series_matches_snapshot(client, indicator):
    response = client.get(
        "/population/derived_series/", params={"territory_id": 919130, "indicator": indicator}
    )
    assert response.status_code == 200
    points = response.json()
    if indicator == "growth_pct":
        assert {point["model"] for point in points} == {"historical", "prophet"}
    for point in points:
        snapshot = client.get("/map/summary/", params={
            "level": "all", "year": point["year"], "model": point["model"],
        }).json()
        row = next(row for row in snapshot if row["id"] == 919130)
        assert point["value"] == row[indicator]

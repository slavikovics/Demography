"""Self-contained fixture tests for MCP server tools (runnable in CI without demography.db)."""
import sqlite3

import pytest

from data_storage.database import DemographyDatabase
from mcp_server import store, tools
from mcp_server.store import ToolInputError
from models.population_record import PopulationRecord
from models.territory import Territory


@pytest.fixture
def mcp_fixture_db(tmp_path, monkeypatch):
    db_file = tmp_path / "mcp_test.db"
    db = DemographyDatabase(db_path=str(db_file))
    db.insert_territories(
        [
            Territory(id=699961, name="Republic of Belarus", name_ru="Республика Беларусь", name_en="Republic of Belarus", parent_id=None),
            Territory(id=919071, name="Minsk city", name_ru="г. Минск", name_en="Minsk city", parent_id=699961),
            Territory(id=919069, name="Gomel region", name_ru="Гомельская область", name_en="Gomel region", parent_id=699961),
            Territory(id=919130, name="Zhlobin district", name_ru="Жлобинский", name_en="Zhlobin district", parent_id=919069),
            Territory(id=919132, name="Korma district", name_ru="Кормянский", name_en="Korma district", parent_id=919069),
        ]
    )

    records = [
        # Republic 2024-2025
        PopulationRecord(territory_id=699961, gender="Total", people=9132629, year=2024, age_group="By all age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=699961, gender="Total", people=9082680, year=2025, age_group="By all age", type_of_area="By all types", model="historical"),
        # Minsk 2025
        PopulationRecord(territory_id=919071, gender="Total", people=1995911, year=2025, age_group="By all age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919071, gender="Total", people=1995911, year=2025, age_group="By all age", type_of_area="Urban area", model="historical"),
        # Zhlobin 2024-2025 (high urbanization, younger)
        PopulationRecord(territory_id=919130, gender="Total", people=97589, year=2024, age_group="By all age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=77500, year=2024, age_group="By all age", type_of_area="Urban area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=20089, year=2024, age_group="By all age", type_of_area="Rural area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=96597, year=2025, age_group="By all age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=76892, year=2025, age_group="By all age", type_of_area="Urban area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=19705, year=2025, age_group="By all age", type_of_area="Rural area", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=19814, year=2025, age_group="under working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=56594, year=2025, age_group="working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=20189, year=2025, age_group="over working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Males", people=2400, year=2025, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Females", people=2235, year=2025, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919130, gender="Total", people=4635, year=2025, age_group="0 to 4 years of age", type_of_area="By all types", model="historical"),
        # Korma 2025 (more rural, higher aging)
        PopulationRecord(territory_id=919132, gender="Total", people=12000, year=2025, age_group="By all age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919132, gender="Total", people=7000, year=2025, age_group="By all age", type_of_area="Urban area", model="historical"),
        PopulationRecord(territory_id=919132, gender="Total", people=5000, year=2025, age_group="By all age", type_of_area="Rural area", model="historical"),
        PopulationRecord(territory_id=919132, gender="Total", people=2000, year=2025, age_group="under working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919132, gender="Total", people=6000, year=2025, age_group="working age", type_of_area="By all types", model="historical"),
        PopulationRecord(territory_id=919132, gender="Total", people=4000, year=2025, age_group="over working age", type_of_area="By all types", model="historical"),
    ]
    db.insert_population_records(records)

    # Checkpoint WAL so read-only URI connection sees all committed rows
    conn = sqlite3.connect(str(db_file))
    try:
        conn.execute("PRAGMA wal_checkpoint(TRUNCATE)")
    finally:
        conn.close()

    monkeypatch.setenv("DEMOGRAPHY_DB", str(db_file))
    store._cache.clear()
    yield db_file
    store._cache.clear()


def test_mcp_get_age_structure_district_and_oblast(mcp_fixture_db):
    res = tools.get_age_structure(919130, year=2025)
    assert res["year"] == 2025
    assert res["working_groups"]["dependency_ratio"] == 70.7
    assert len(res["age_pyramid"]) == 1
    assert res["age_pyramid"][0]["label"] == "0–4"

    # Oblast dynamic aggregation
    obl = tools.get_age_structure(919069, year=2025)
    assert obl["working_groups"]["working_age"] == 56594 + 6000


def test_mcp_get_urban_rural_series(mcp_fixture_db):
    res = tools.get_urban_rural(919130, year_from=2024, year_to=2025)
    assert len(res["points"]) == 2
    assert res["summary"]["first_year"] == 2024
    assert res["summary"]["last_year"] == 2025
    assert res["points"][-1]["urban_share"] == 79.6


def test_mcp_rank_demographics(mcp_fixture_db):
    by_urban = tools.rank_demographics("urban_share", year=2025, top_n=5, order="desc")
    assert [r["id"] for r in by_urban["rows"]] == [919130, 919132]

    by_dep = tools.rank_demographics("dependency_ratio", year=2025, top_n=5, order="desc")
    assert by_dep["rows"][0]["id"] == 919132
    assert by_dep["rows"][0]["value"] == 100.0


def test_mcp_rank_demographics_invalid_metric(mcp_fixture_db):
    with pytest.raises(ToolInputError):
        tools.rank_demographics("unknown_metric", year=2025)


def test_mcp_get_series_ignores_urban_rural_subrows(mcp_fixture_db):
    res = tools.get_series("population", [919130], 2025, 2025)
    assert res["series"][0]["points"]["2025"] == 96597


def test_mcp_connect_reads_wal_db_in_readonly_directory(tmp_path, monkeypatch):
    import os

    ro_dir = tmp_path / "ro_wal"
    ro_dir.mkdir()
    db_file = ro_dir / "demography.db"

    conn = sqlite3.connect(str(db_file))
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("CREATE TABLE t (x INTEGER)")
    conn.execute("INSERT INTO t VALUES (7)")
    conn.commit()
    conn.close()

    monkeypatch.setenv("DEMOGRAPHY_DB", str(db_file))
    os.chmod(db_file, 0o444)
    os.chmod(ro_dir, 0o555)
    try:
        ro_conn = store.connect()
        try:
            assert ro_conn.execute("SELECT x FROM t").fetchone() == (7,)
        finally:
            ro_conn.close()
    finally:
        os.chmod(ro_dir, 0o755)
        os.chmod(db_file, 0o644)

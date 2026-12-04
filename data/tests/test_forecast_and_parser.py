from belstat_parser.parser import (
    fill_missing_working_age_records,
    insert_regional_city_to_district,
)
from data_storage.database import DemographyDatabase
from forecasts.cohort_projection import run_cohort_projection
from forecasts.population_forecast import (
    evaluate_models_backtest,
    predict_series,
    reconcile_gender_records,
)
from models.population_record import PopulationRecord
from repositories.population_repository import FIVE_YEAR_COHORTS


def test_insert_regional_city_handles_missing_city_gracefully():
    records = [
        PopulationRecord(
            territory_id=919075,
            gender="Total",
            people=30000,
            year=2024,
            age_group="By all age",
            type_of_area="By all types",
        )
    ]
    # Should not raise AttributeError when city_id 919093 is missing
    insert_regional_city_to_district(records, city_id=919093, district_id=919075)
    assert records[0].people == 30000


def test_insert_regional_city_adds_city_population():
    records = [
        PopulationRecord(
            territory_id=919075,
            gender="Total",
            people=30000,
            year=2024,
            age_group="By all age",
            type_of_area="By all types",
        ),
        PopulationRecord(
            territory_id=919093,
            gender="Total",
            people=170000,
            year=2024,
            age_group="By all age",
            type_of_area="By all types",
        ),
    ]
    insert_regional_city_to_district(records, city_id=919093, district_id=919075)
    assert records[0].people == 200000


def test_insert_regional_city_creates_missing_urban_slice_on_rural_district():
    records = [
        PopulationRecord(
            territory_id=919215,
            gender="Total",
            people=38961,
            year=2025,
            age_group="By all age",
            type_of_area="Rural area",
        ),
        PopulationRecord(
            territory_id=919224,
            gender="Total",
            people=352893,
            year=2025,
            age_group="By all age",
            type_of_area="Urban area",
        ),
    ]
    insert_regional_city_to_district(records, city_id=919224, district_id=919215)
    urban = [
        r for r in records if r.territory_id == 919215 and r.type_of_area == "Urban area"
    ]
    assert len(urban) == 1
    assert urban[0].people == 352893


def test_fill_missing_working_age_recovers_exact_third_group():
    records = [
        PopulationRecord(territory_id=919126, gender="Total", people=568840, year=2025, age_group="By all age", type_of_area="By all types"),
        PopulationRecord(territory_id=919126, gender="Total", people=91658, year=2025, age_group="under working age", type_of_area="By all types"),
        PopulationRecord(territory_id=919126, gender="Total", people=339576, year=2025, age_group="working age", type_of_area="By all types"),
    ]
    added = fill_missing_working_age_records(records)
    assert added == 1
    over = [r for r in records if r.age_group == "over working age"]
    assert len(over) == 1
    assert over[0].people == 568840 - 91658 - 339576


def test_linear_forecast_clamps_non_negative_and_reconciles_total():
    # Steeply declining male and female series that would go negative if unclamped
    males_series = [(2018 + i, max(100, 1000 - i * 250)) for i in range(6)]
    females_series = [(2018 + i, 1200 - i * 100) for i in range(6)]

    males_df = predict_series(males_series, model_type="linear", years_to_forecast=5, last_year=2023)
    females_df = predict_series(females_series, model_type="linear", years_to_forecast=5, last_year=2023)
    assert (males_df["yhat"] >= 0).all()
    assert (males_df["yhat_lower"] >= 0).all()

    records = reconcile_gender_records(
        territory_id=919130,
        model_type="linear",
        males_df=males_df,
        females_df=females_df,
    )
    by_year = {}
    for rec in records:
        by_year.setdefault(rec.year, {})[rec.gender] = rec

    for yr, group in by_year.items():
        assert group["Total"].people == group["Males"].people + group["Females"].people
        assert group["Total"].people_lower <= group["Total"].people <= group["Total"].people_upper


def test_backtest_evaluates_and_saves_metrics(tmp_path):
    db = DemographyDatabase(db_path=str(tmp_path / "bt.db"))
    rows = [
        PopulationRecord(
            territory_id=919130,
            gender="Total",
            people=100000 - (yr - 2010) * 500,
            year=yr,
            age_group="By all age",
            type_of_area="By all types",
            model="historical",
        )
        for yr in range(2010, 2025)
    ]
    db.insert_population_records(rows)

    metrics = evaluate_models_backtest(db, model_types=["linear"], holdout_years=4, start_year=2010)
    assert len(metrics) == 1
    assert metrics[0]["model"] == "linear"
    assert metrics[0]["mae"] < 1.0
    assert db.get_model_metrics()[0]["evaluated_years"] == "2021-2024"


def test_cohort_projection_responds_to_fertility_and_mortality_scenarios(tmp_path):
    db = DemographyDatabase(db_path=str(tmp_path / "cohort.db"))
    rows = [
        PopulationRecord(territory_id=919130, gender="Total", people=170000, year=2025, age_group="By all age", type_of_area="By all types", model="historical"),
    ]
    for cohort_name, _ in FIVE_YEAR_COHORTS:
        rows.extend(
            [
                PopulationRecord(territory_id=919130, gender="Males", people=5000, year=2025, age_group=cohort_name, type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919130, gender="Females", people=5000, year=2025, age_group=cohort_name, type_of_area="By all types", model="historical"),
                PopulationRecord(territory_id=919130, gender="Total", people=10000, year=2025, age_group=cohort_name, type_of_area="By all types", model="historical"),
            ]
        )
    db.insert_population_records(rows)

    base = run_cohort_projection(db, 919130, horizon_years=10, fertility_factor=1.0, mortality_factor=1.0, migration_factor=0.0)
    high_fert = run_cohort_projection(db, 919130, horizon_years=10, fertility_factor=1.3, mortality_factor=1.0, migration_factor=0.0)
    high_mort = run_cohort_projection(db, 919130, horizon_years=10, fertility_factor=1.0, mortality_factor=1.3, migration_factor=0.0)

    assert base["base_year"] == 2025
    assert base["end_year"] == 2035
    assert len(base["annual_series"]) == 11
    assert set(base["pyramids"].keys()) == {"2025", "2030", "2035"}
    assert len(base["pyramids"]["2035"]) == 17
    # Higher fertility strictly increases 2035 population; higher mortality strictly decreases it
    assert high_fert["annual_series"][-1]["people"] > base["annual_series"][-1]["people"]
    assert high_mort["annual_series"][-1]["people"] < base["annual_series"][-1]["people"]


def test_recover_missing_migration_records_restores_emigrants():
    from belstat_parser.indicators import recover_missing_migration_records
    from models.indicator_record import IndicatorRecord

    records = [
        IndicatorRecord(919225, "10101300001", 2025, 5155.0, "человек", "historical"),
        IndicatorRecord(919225, "10101300003", 2025, -90.0, "человек", "historical"),
    ]
    recovered = recover_missing_migration_records(records)
    assert recovered == 1
    emi = [r for r in records if r.indicator_code == "10101300002"]
    assert len(emi) == 1
    assert emi[0].value == 5245.0


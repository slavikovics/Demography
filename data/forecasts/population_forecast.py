import concurrent.futures
import logging
import math
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from data_storage.database import DemographyDatabase
from models.population_record import PopulationRecord

logger = logging.getLogger(__name__)

DEFAULT_MODEL_TYPES = ("prophet", "linear", "exponential")
Z_SCORE_80 = 1.2816  # 80% prediction interval to match Prophet default interval_width=0.8


def _get_historical_series(
    db: DemographyDatabase,
    territory_id: int,
    gender: str = "Total",
    start_year: Optional[int] = None,
    end_year: Optional[int] = None,
) -> List[Tuple[int, int]]:
    rows = db.get_population_timeseries(
        territory_id=territory_id,
        gender=gender,
        model="historical",
    )
    series = []
    for row in rows:
        if row["model"] != "historical":
            continue
        yr = int(row["year"])
        if start_year is not None and yr < start_year:
            continue
        if end_year is not None and yr > end_year:
            continue
        series.append((yr, int(row["people"])))
    series.sort(key=lambda item: item[0])
    return series


def _predict_prophet(
    series: List[Tuple[int, int]], years_to_forecast: int, last_year: int
) -> Optional[pd.DataFrame]:
    if len(series) < 3:
        return None
    from prophet import Prophet

    df = pd.DataFrame(
        {"ds": pd.to_datetime([f"{y}-01-01" for y, _ in series]), "y": [v for _, v in series]}
    )
    model = Prophet(
        yearly_seasonality=False,
        weekly_seasonality=False,
        daily_seasonality=False,
        changepoint_prior_scale=0.05,
    )
    model.fit(df)

    future_years = [last_year + i for i in range(1, years_to_forecast + 1)]
    future = pd.DataFrame({"ds": pd.to_datetime([f"{y}-01-01" for y in future_years])})
    forecast = model.predict(future)

    return pd.DataFrame(
        {
            "year": future_years,
            "yhat": np.maximum(0.0, forecast["yhat"].values),
            "yhat_lower": np.maximum(0.0, forecast["yhat_lower"].values),
            "yhat_upper": np.maximum(0.0, forecast["yhat_upper"].values),
        }
    )


def _predict_linear(
    series: List[Tuple[int, int]], years_to_forecast: int, last_year: int
) -> Optional[pd.DataFrame]:
    if len(series) < 2:
        return None

    years = np.array([y for y, _ in series], dtype=float)
    values = np.array([v for _, v in series], dtype=float)

    # Ordinary least squares without requiring external sklearn if unavailable
    slope, intercept = np.polyfit(years, values, 1)
    fitted = slope * years + intercept
    residuals = values - fitted
    dof = max(1, len(years) - 2)
    residual_std = float(np.sqrt(np.sum(residuals**2) / dof))
    x_mean = float(np.mean(years))
    sxx = float(np.sum((years - x_mean) ** 2)) or 1.0

    future_years = np.array([last_year + i for i in range(1, years_to_forecast + 1)], dtype=float)
    yhat = slope * future_years + intercept
    se = residual_std * np.sqrt(1.0 + 1.0 / len(years) + ((future_years - x_mean) ** 2) / sxx)
    margin = Z_SCORE_80 * se

    return pd.DataFrame(
        {
            "year": [int(y) for y in future_years],
            "yhat": np.maximum(0.0, yhat),
            "yhat_lower": np.maximum(0.0, yhat - margin),
            "yhat_upper": np.maximum(0.0, yhat + margin),
        }
    )


def _predict_exponential(
    series: List[Tuple[int, int]], years_to_forecast: int, last_year: int
) -> Optional[pd.DataFrame]:
    if len(series) < 3:
        return None
    from statsmodels.tsa.holtwinters import ExponentialSmoothing

    values = np.array([v for _, v in series], dtype=float)
    try:
        model = ExponentialSmoothing(
            values,
            trend="add",
            damped_trend=True,
            seasonal=None,
            initialization_method="estimated",
        )
        model_fit = model.fit()
        yhat = np.asarray(model_fit.forecast(steps=years_to_forecast), dtype=float)
        resid_std = float(np.std(model_fit.resid, ddof=1)) if len(values) > 2 else 0.0
    except Exception as exc:
        logger.warning("Exponential smoothing failed (%s); falling back to mean.", exc)
        yhat = np.full(years_to_forecast, float(np.mean(values)), dtype=float)
        resid_std = float(np.std(values, ddof=1)) if len(values) > 1 else 0.0

    steps = np.arange(1, years_to_forecast + 1, dtype=float)
    margin = Z_SCORE_80 * resid_std * np.sqrt(steps)
    future_years = [last_year + i for i in range(1, years_to_forecast + 1)]

    return pd.DataFrame(
        {
            "year": future_years,
            "yhat": np.maximum(0.0, yhat),
            "yhat_lower": np.maximum(0.0, yhat - margin),
            "yhat_upper": np.maximum(0.0, yhat + margin),
        }
    )


def predict_series(
    series: List[Tuple[int, int]],
    model_type: str,
    years_to_forecast: int = 10,
    last_year: Optional[int] = None,
) -> Optional[pd.DataFrame]:
    if not series:
        return None
    end_yr = last_year if last_year is not None else series[-1][0]
    if model_type == "prophet":
        return _predict_prophet(series, years_to_forecast, end_yr)
    if model_type == "linear":
        return _predict_linear(series, years_to_forecast, end_yr)
    if model_type == "exponential":
        return _predict_exponential(series, years_to_forecast, end_yr)
    raise ValueError(f"Unknown model type: {model_type}")


def create_population_forecast(
    db: DemographyDatabase,
    territory_id: int,
    gender: str = "Total",
    model_type: str = "prophet",
    years_to_forecast: int = 10,
    start_year: Optional[int] = 2010,
    end_year: Optional[int] = None,
) -> Optional[pd.DataFrame]:
    effective_end = end_year if end_year is not None else db.get_max_historical_year()
    series = _get_historical_series(
        db,
        territory_id=territory_id,
        gender=gender,
        start_year=start_year,
        end_year=effective_end,
    )
    return predict_series(
        series,
        model_type=model_type,
        years_to_forecast=years_to_forecast,
        last_year=effective_end,
    )


def forecast_to_population_records(
    territory_id: int,
    gender: str,
    forecast_df: pd.DataFrame,
    model_type: str,
    age_group: str = "By all age",
    type_of_area: str = "By all types",
) -> List[PopulationRecord]:
    records = []
    for _, row in forecast_df.iterrows():
        year_val = int(row["year"]) if "year" in row else int(str(row["ds"])[:4])
        people = max(0, int(round(float(row["yhat"]))))
        lower = (
            max(0, int(round(float(row["yhat_lower"]))))
            if "yhat_lower" in row and not pd.isna(row["yhat_lower"])
            else people
        )
        upper = (
            max(people, int(round(float(row["yhat_upper"]))))
            if "yhat_upper" in row and not pd.isna(row["yhat_upper"])
            else people
        )
        records.append(
            PopulationRecord(
                territory_id=territory_id,
                gender=gender,
                people=people,
                year=year_val,
                age_group=age_group,
                type_of_area=type_of_area,
                model=model_type,
                people_lower=min(lower, people),
                people_upper=max(upper, people),
            )
        )
    return records


def reconcile_gender_records(
    territory_id: int,
    model_type: str,
    males_df: Optional[pd.DataFrame],
    females_df: Optional[pd.DataFrame],
    fallback_total_df: Optional[pd.DataFrame] = None,
) -> List[PopulationRecord]:
    """Build consistent Males, Females, and Total (= Males + Females) forecast records."""
    records: List[PopulationRecord] = []

    if males_df is not None and females_df is not None:
        male_records = forecast_to_population_records(
            territory_id, "Males", males_df, model_type
        )
        female_records = forecast_to_population_records(
            territory_id, "Females", females_df, model_type
        )
        female_by_year = {r.year: r for r in female_records}
        total_records: List[PopulationRecord] = []

        for m_rec in male_records:
            f_rec = female_by_year.get(m_rec.year)
            if f_rec is None:
                continue
            total_people = m_rec.people + f_rec.people
            total_lower = (m_rec.people_lower or m_rec.people) + (
                f_rec.people_lower or f_rec.people
            )
            total_upper = (m_rec.people_upper or m_rec.people) + (
                f_rec.people_upper or f_rec.people
            )
            total_records.append(
                PopulationRecord(
                    territory_id=territory_id,
                    gender="Total",
                    people=total_people,
                    year=m_rec.year,
                    age_group=m_rec.age_group,
                    type_of_area=m_rec.type_of_area,
                    model=model_type,
                    people_lower=total_lower,
                    people_upper=total_upper,
                )
            )
        records.extend(male_records)
        records.extend(female_records)
        records.extend(total_records)
    elif fallback_total_df is not None:
        records.extend(
            forecast_to_population_records(
                territory_id, "Total", fallback_total_df, model_type
            )
        )

    return records


def _compute_territory_model_forecast(
    db_path: str,
    territory_id: int,
    model_type: str,
    years_to_forecast: int,
    start_year: int,
    end_year: int,
) -> List[PopulationRecord]:
    # Read-only DB handle per worker thread; actual DB writes happen on the main thread
    db = DemographyDatabase(db_path=db_path)
    males_series = _get_historical_series(
        db, territory_id, gender="Males", start_year=start_year, end_year=end_year
    )
    females_series = _get_historical_series(
        db, territory_id, gender="Females", start_year=start_year, end_year=end_year
    )
    males_df = predict_series(males_series, model_type, years_to_forecast, end_year)
    females_df = predict_series(females_series, model_type, years_to_forecast, end_year)

    fallback_total_df = None
    if males_df is None or females_df is None:
        total_series = _get_historical_series(
            db, territory_id, gender="Total", start_year=start_year, end_year=end_year
        )
        fallback_total_df = predict_series(total_series, model_type, years_to_forecast, end_year)

    return reconcile_gender_records(
        territory_id=territory_id,
        model_type=model_type,
        males_df=males_df,
        females_df=females_df,
        fallback_total_df=fallback_total_df,
    )


def evaluate_models_backtest(
    db: DemographyDatabase,
    model_types: Optional[List[str]] = None,
    holdout_years: int = 4,
    start_year: int = 2010,
) -> List[dict]:
    """Backtest forecasting models on the last `holdout_years` of historical data."""
    models = list(model_types or DEFAULT_MODEL_TYPES)
    max_hist = db.get_max_historical_year()
    train_end = max_hist - holdout_years
    if train_end <= start_year + 2:
        return []

    territories = db.get_all_available_territory_ids_for_population_forecast()
    eval_label = f"{train_end + 1}-{max_hist}"
    metrics_output: List[dict] = []

    for model_type in models:
        abs_errors: List[float] = []
        sq_errors: List[float] = []
        pct_errors: List[float] = []

        for tid in territories:
            full_series = _get_historical_series(
                db, tid, gender="Total", start_year=start_year, end_year=max_hist
            )
            train_series = [(y, v) for y, v in full_series if y <= train_end]
            test_map = {y: v for y, v in full_series if y > train_end}
            if len(train_series) < 3 or not test_map:
                continue

            try:
                pred_df = predict_series(
                    train_series,
                    model_type=model_type,
                    years_to_forecast=holdout_years,
                    last_year=train_end,
                )
            except Exception as exc:
                logger.debug("Backtest failed for %s/%s: %s", model_type, tid, exc)
                continue

            if pred_df is None:
                continue

            for _, row in pred_df.iterrows():
                yr = int(row["year"])
                actual = test_map.get(yr)
                if actual is None or actual <= 0:
                    continue
                pred = float(row["yhat"])
                err = abs(pred - actual)
                abs_errors.append(err)
                sq_errors.append((pred - actual) ** 2)
                pct_errors.append((err / actual) * 100.0)

        if abs_errors:
            metrics_output.append(
                {
                    "model": model_type,
                    "mae": round(float(np.mean(abs_errors)), 2),
                    "mape": round(float(np.mean(pct_errors)), 3),
                    "rmse": round(float(math.sqrt(np.mean(sq_errors))), 2),
                    "evaluated_years": eval_label,
                    "sample_count": len(abs_errors),
                }
            )

    if metrics_output:
        db.save_model_metrics(metrics_output)
    return metrics_output


def build_population_forecasts_for_all_districts(
    model_types: Optional[List[str]] = None,
    years_to_forecast: int = 10,
    start_year: int = 2010,
    max_workers: int = 6,
    run_backtest: bool = True,
):
    models = list(model_types or DEFAULT_MODEL_TYPES)
    db = DemographyDatabase()
    end_year = db.get_max_historical_year()
    districts = db.get_all_available_territory_ids_for_population_forecast()

    tasks = [(district, model_type) for model_type in models for district in districts]
    logger.info(
        "Running %d territory forecast tasks (%d-%d -> +%d years)...",
        len(tasks),
        start_year,
        end_year,
        years_to_forecast,
    )

    all_records: List[PopulationRecord] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        future_to_task = {
            executor.submit(
                _compute_territory_model_forecast,
                db.db_path,
                district,
                model_type,
                years_to_forecast,
                start_year,
                end_year,
            ): (district, model_type)
            for district, model_type in tasks
        }

        for future in concurrent.futures.as_completed(future_to_task):
            district, model_type = future_to_task[future]
            try:
                records = future.result()
                all_records.extend(records)
            except Exception as exc:
                logger.error(
                    "[%s] Failed to forecast territory %s: %s", model_type, district, exc
                )

    if all_records:
        db.insert_population_records(all_records)
        logger.info("Saved %d reconciled forecast records.", len(all_records))

    if run_backtest:
        metrics = evaluate_models_backtest(db, model_types=models, start_year=start_year)
        logger.info("Backtest metrics saved: %s", metrics)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    build_population_forecasts_for_all_districts()

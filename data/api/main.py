import csv
import io
import logging
import os
from typing import Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from data_storage.database import DemographyDatabase
from forecasts.cohort_projection import run_cohort_projection
from indicator_catalog import INDICATORS
from models.indicator_record import IndicatorRecord
from models.population_record import PopulationRecord
from models.table_record import TableRecord
from models.territory import Territory

try:
    from api.chat import lifespan as chat_lifespan, router as chat_router
except ImportError:
    chat_lifespan = None
    chat_router = None

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)


class TimeSeriesPoint(BaseModel):
    year: int
    gender: str
    model: str
    people: int
    people_lower: Optional[int] = None
    people_upper: Optional[int] = None


class UrbanRuralPoint(BaseModel):
    year: int
    total: int
    urban: int
    rural: int
    urban_share: Optional[float] = None


class AgeCohort(BaseModel):
    age_group: str
    label: str
    males: int
    females: int
    total: int


class WorkingGroupsSummary(BaseModel):
    under_working: int
    working_age: int
    over_working: int
    under_working_pct: Optional[float] = None
    working_age_pct: Optional[float] = None
    over_working_pct: Optional[float] = None
    dependency_ratio: Optional[float] = None


class UrbanRuralSummary(BaseModel):
    total: int
    urban: int
    rural: int
    urban_share: Optional[float] = None
    rural_share: Optional[float] = None


class DemographicsResponse(BaseModel):
    territory_id: int
    requested_year: int
    effective_year: int
    area_type: str
    available_area_types: List[str]
    available_years: List[int]
    age_pyramid: List[AgeCohort]
    working_groups: Optional[WorkingGroupsSummary] = None
    urban_rural: Optional[UrbanRuralSummary] = None


class CohortScenarioMeta(BaseModel):
    fertility_factor: float
    mortality_factor: float
    migration_factor: float
    baseline_annual_net_migration: float
    baseline_child_woman_ratio: float


class CohortAnnualPoint(BaseModel):
    year: int
    people: int
    males: int
    females: int
    under_working_pct: Optional[float] = None
    working_age_pct: Optional[float] = None
    over_working_pct: Optional[float] = None
    dependency_ratio: Optional[float] = None


class CohortProjectionResponse(BaseModel):
    territory_id: int
    base_year: int
    end_year: int
    scenario: CohortScenarioMeta
    annual_series: List[CohortAnnualPoint]
    pyramids: dict


class RegionSummary(BaseModel):
    id: int
    name_ru: Optional[str] = None
    name_en: Optional[str] = None


class ModelMetric(BaseModel):
    model: str
    mae: Optional[float] = None
    mape: Optional[float] = None
    rmse: Optional[float] = None
    evaluated_years: Optional[str] = None
    sample_count: Optional[int] = None


class MetadataResponse(BaseModel):
    min_year: int
    max_historical_year: int
    max_year: int
    forecast_models: List[str]
    country_id: int
    regions: List[RegionSummary]
    model_metrics: List[ModelMetric]
    has_age_data: bool = False
    has_urban_rural_data: bool = False
    derived_available_years: Dict[str, List[int]] = Field(default_factory=dict)


class TerritoriesResponse(BaseModel):
    territories: List[Territory]
    count: int


class InterestingItem(BaseModel):
    id: int
    name_ru: str
    name_en: str
    value: Optional[float] = None
    people: int
    growth: Optional[int] = None
    growth_pct: Optional[float] = None


class InterestingDataResponse(BaseModel):
    min_population: Optional[InterestingItem] = None
    max_population: Optional[InterestingItem] = None
    lowest_growth: Optional[InterestingItem] = None
    highest_growth: Optional[InterestingItem] = None
    lowest_growth_pct: Optional[InterestingItem] = None
    highest_growth_pct: Optional[InterestingItem] = None


def create_app(
    db_instance: Optional[DemographyDatabase] = None,
    enable_chat: Optional[bool] = None,
) -> FastAPI:
    use_chat = (chat_router is not None) if enable_chat is None else (enable_chat and chat_router is not None)

    application = FastAPI(
        title="Demography API",
        description="API for accessing Belarusian population data, indicators, age/urban breakdowns, forecasts, and chat",
        version="2.2.0",
        lifespan=chat_lifespan if use_chat else None,
    )

    raw_origins = os.environ.get("CORS_ORIGINS", "*").strip()
    if raw_origins == "*":
        allow_origins = ["*"]
        allow_credentials = False
    else:
        allow_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]
        allow_credentials = True

    application.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=allow_credentials,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    db = db_instance or DemographyDatabase()
    application.state.db = db

    if use_chat and chat_router is not None:
        application.include_router(chat_router)

    def _resolve_model(year: int, model: Optional[str]) -> Optional[str]:
        max_hist = db.get_max_historical_year()
        if year <= max_hist:
            return "historical"
        return model

    @application.get("/")
    async def root():
        return {"message": "Demography API is running", "version": "2.2.0"}

    @application.get("/metadata/", response_model=MetadataResponse)
    async def get_metadata():
        try:
            return db.get_metadata()
        except Exception as exc:
            logger.exception("Failed to load metadata")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/", response_model=List[PopulationRecord])
    async def get_population_records(
        territory_id: int = Query(..., description="Territory ID"),
        year: int = Query(..., description="Year to query"),
        model: Optional[str] = Query(
            None,
            description="Forecast model: 'historical', 'prophet', 'linear', 'exponential'",
        ),
    ):
        effective_model = _resolve_model(year, model)
        try:
            population_data = db.get_population_by_territory_and_year(
                territory_id, year, effective_model
            )
            if not population_data:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"No population data found for territory {territory_id} in year {year}"
                        + (f" with model {effective_model}" if effective_model else "")
                    ),
                )
            return [PopulationRecord.from_tuple(record) for record in population_data]
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Failed to fetch population records")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/timeseries/", response_model=List[TimeSeriesPoint])
    async def get_population_timeseries(
        territory_id: int = Query(..., description="Territory ID"),
        gender: Optional[str] = Query(
            "Total", description="Gender filter: 'Total', 'Males', 'Females', or empty for all"
        ),
        model: Optional[str] = Query(
            None, description="Optional forecast model filter; omit to return all models"
        ),
    ):
        try:
            gender_filter = gender if gender else None
            points = db.get_population_timeseries(
                territory_id=territory_id,
                gender=gender_filter,
                model=model,
            )
            if not points:
                raise HTTPException(
                    status_code=404,
                    detail=f"No timeseries data found for territory {territory_id}",
                )
            return points
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Failed to fetch timeseries for territory %s", territory_id)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/demographics/", response_model=DemographicsResponse)
    async def get_territory_demographics(
        territory_id: int = Query(..., description="Territory ID"),
        year: int = Query(..., description="Year to inspect"),
        area_type: str = Query(
            "By all types",
            description="Area type: 'By all types', 'Urban area', 'Rural area'",
        ),
    ):
        try:
            return db.get_territory_demographics(
                territory_id=territory_id, year=year, area_type=area_type
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to fetch demographics for territory %s", territory_id)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get(
        "/population/urban_rural_timeseries/", response_model=List[UrbanRuralPoint]
    )
    async def get_urban_rural_timeseries(
        territory_id: int = Query(..., description="Territory ID"),
    ):
        try:
            return db.get_urban_rural_timeseries(territory_id=territory_id)
        except Exception as exc:
            logger.exception(
                "Failed to fetch urban/rural timeseries for territory %s", territory_id
            )
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get(
        "/population/cohort_projection/", response_model=CohortProjectionResponse
    )
    async def get_cohort_projection(
        territory_id: int = Query(..., description="Territory ID"),
        horizon: int = Query(10, ge=5, le=20, description="Projection horizon in years (5..20)"),
        fertility_factor: float = Query(1.0, ge=0.5, le=2.0, description="Fertility multiplier"),
        mortality_factor: float = Query(1.0, ge=0.5, le=2.0, description="Mortality multiplier"),
        migration_factor: float = Query(1.0, ge=-1.0, le=3.0, description="Net migration multiplier"),
    ):
        try:
            return run_cohort_projection(
                db=db,
                territory_id=territory_id,
                horizon_years=horizon,
                fertility_factor=fertility_factor,
                mortality_factor=mortality_factor,
                migration_factor=migration_factor,
            )
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to run cohort projection for territory %s", territory_id)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/models/")
    async def get_available_models(
        territory_id: int = Query(..., description="Territory ID"),
    ):
        try:
            models = db.get_available_models(territory_id)
            return {"territory_id": territory_id, "available_models": models}
        except Exception as exc:
            logger.exception("Failed to fetch models for territory %s", territory_id)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/territories/", response_model=TerritoriesResponse)
    async def get_available_territories():
        try:
            territories = [Territory(**item) for item in db.get_territories_with_level()]
            return {"territories": territories, "count": len(territories)}
        except Exception as exc:
            logger.exception("Failed to fetch territories")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population/derived_series/")
    def get_derived_series(
        territory_id: int,
        indicator: Literal["growth_pct", "urban_share", "over_working_share", "dependency_ratio"],
    ):
        return db.population_repo.get_derived_series(territory_id, indicator)

    @application.get("/map/summary/", response_model=List[TableRecord])
    async def get_map_summary(
        year: int = Query(..., description="Year to query"),
        model: Optional[str] = Query("prophet", description="Forecast model"),
        level: str = Query("district", description="Aggregation level: 'district' or 'region'"),
    ):
        effective_model = _resolve_model(year, model) or "historical"
        try:
            rows = db.get_map_summary(year=year, model=effective_model, level=level)
            return [TableRecord(**row) for row in rows]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to fetch map summary")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population_table/", response_model=List[TableRecord])
    async def get_population_table(
        year: int = Query(...),
        model: Optional[str] = Query("historical"),
        sort_by: Optional[str] = Query("people", description="Sort by field"),
        sorting_direction: Optional[str] = Query(
            "desc", description="Sorting direction: 'asc' or 'desc'"
        ),
        level: str = Query("district", description="Level: 'district', 'region', or 'all'"),
        parent_id: Optional[int] = Query(None, description="Filter by parent region ID"),
        search: Optional[str] = Query(None, description="Search by territory name or ID"),
    ):
        effective_model = _resolve_model(year, model) or "historical"
        try:
            rows = db.get_population_table(
                year=year,
                model=effective_model,
                sort_by=sort_by,
                sorting_direction=sorting_direction or "asc",
                level=level,
                parent_id=parent_id,
                search=search,
            )
            return [TableRecord(**row) for row in rows]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to fetch population table")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population_table/fields")
    async def get_population_table_fields():
        try:
            return {"fields": db.get_population_table_fields()}
        except Exception as exc:
            logger.exception("Failed to fetch population table fields")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population_table/interesting_data", response_model=InterestingDataResponse)
    async def get_interesting_data(
        year: int = Query(...),
        model: Optional[str] = Query("historical"),
        level: str = Query("district", description="Level: 'district', 'region', or 'all'"),
    ):
        effective_model = _resolve_model(year, model) or "historical"
        try:
            return db.get_interesting_data(year=year, model=effective_model, level=level)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to fetch interesting data")
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/population_table/export")
    async def export_population_table_csv(
        year: int = Query(...),
        model: Optional[str] = Query("historical"),
        sort_by: Optional[str] = Query("people"),
        sorting_direction: Optional[str] = Query("desc"),
        level: str = Query("district"),
        parent_id: Optional[int] = Query(None),
        search: Optional[str] = Query(None),
    ):
        effective_model = _resolve_model(year, model) or "historical"
        try:
            rows = db.get_population_table(
                year=year,
                model=effective_model,
                sort_by=sort_by,
                sorting_direction=sorting_direction or "desc",
                level=level,
                parent_id=parent_id,
                search=search,
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        output = io.StringIO()
        fieldnames = [
            "id",
            "name_ru",
            "name_en",
            "people",
            "males",
            "females",
            "female_share",
            "growth",
            "growth_pct",
            "urban_people",
            "rural_people",
            "urban_share",
            "under_working",
            "working_age",
            "over_working",
            "over_working_share",
            "dependency_ratio",
        ]
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k) for k in fieldnames})

        filename = f"demography_{level}_{year}_{effective_model}.csv"
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # Additional Belstat indicators (births, deaths, migration, marriages, divorces, density)
    @application.get("/indicators/")
    async def get_indicators():
        return {
            "indicators": [
                {
                    "code": code,
                    "key": key,
                    "name_ru": name_ru,
                    "name_en": name_en,
                    "available_years": db.get_indicator_all_years(code),
                }
                for code, (key, name_ru, name_en) in INDICATORS.items()
            ]
        }

    @application.get("/indicators/{indicator_code}/")
    async def get_indicator_by_year(
        indicator_code: str,
        year: int = Query(..., description="Year to query"),
        model: str = Query(
            "historical", description="'historical', 'prophet', 'linear' or 'exponential'"
        ),
    ):
        if indicator_code not in INDICATORS:
            raise HTTPException(status_code=404, detail=f"Unknown indicator {indicator_code}")
        try:
            hist_rows = db.get_indicator_by_year(indicator_code, year, "historical")
            if model == "historical":
                rows = hist_rows
            elif hist_rows:
                by_tid = {row[0]: row for row in hist_rows}
                for row in db.get_indicator_by_year(indicator_code, year, model):
                    by_tid.setdefault(row[0], row)
                rows = [by_tid[tid] for tid in sorted(by_tid)]
            else:
                rows = db.get_indicator_by_year(indicator_code, year, model)
            if not rows:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"No data for indicator {indicator_code} in year {year}. "
                        f"Historical years: {db.get_indicator_years(indicator_code)}"
                    ),
                )
            return [IndicatorRecord.from_row(row).to_dict() for row in rows]
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Failed to fetch indicator %s", indicator_code)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/indicators/{indicator_code}/table/")
    async def get_indicator_table(
        indicator_code: str,
        year: int = Query(..., description="Year to query"),
        model: str = Query(
            "historical", description="'historical', 'prophet', 'linear' or 'exponential'"
        ),
        sort_by: str = Query("name_ru", description="'id', 'name_ru', 'name_en' or 'value'"),
        sorting_direction: str = Query("asc", description="'asc' or 'desc'"),
    ):
        if indicator_code not in INDICATORS:
            raise HTTPException(status_code=404, detail=f"Unknown indicator {indicator_code}")
        try:
            hist_rows = db.get_indicator_table(
                indicator_code, year, "historical", sort_by, sorting_direction
            )
            if model == "historical":
                rows = hist_rows
            elif hist_rows:
                by_tid = {row[0]: row for row in hist_rows}
                for row in db.get_indicator_table(
                    indicator_code, year, model, sort_by, sorting_direction
                ):
                    by_tid.setdefault(row[0], row)
                key_idx = {"id": 0, "name_ru": 1, "name_en": 2, "value": 3}[sort_by]
                reverse = (sorting_direction or "asc").lower() == "desc"
                rows = sorted(
                    by_tid.values(),
                    key=lambda r: (r[key_idx] is None, r[key_idx]),
                    reverse=reverse,
                )
            else:
                rows = db.get_indicator_table(
                    indicator_code, year, model, sort_by, sorting_direction
                )
            if not rows:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"No data for indicator {indicator_code} in year {year}. "
                        f"Historical years: {db.get_indicator_years(indicator_code)}"
                    ),
                )
            return [
                {
                    "id": r[0],
                    "name_ru": (r[1] or "").replace('"', ""),
                    "name_en": (r[2] or "").replace('"', ""),
                    "value": r[3],
                    "unit": r[4],
                }
                for r in rows
            ]
        except HTTPException:
            raise
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            logger.exception("Failed to fetch indicator table %s", indicator_code)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    @application.get("/indicators/{indicator_code}/series/")
    async def get_indicator_series(
        indicator_code: str,
        territory_id: int = Query(..., description="Territory ID"),
        model: str = Query(
            "historical", description="'historical', 'prophet', 'linear' or 'exponential'"
        ),
    ):
        if indicator_code not in INDICATORS:
            raise HTTPException(status_code=404, detail=f"Unknown indicator {indicator_code}")
        try:
            rows = db.get_indicator_series(indicator_code, territory_id, model)
            if not rows:
                raise HTTPException(
                    status_code=404,
                    detail=f"No data for indicator {indicator_code} and territory {territory_id}",
                )
            return [IndicatorRecord.from_row(row).to_dict() for row in rows]
        except HTTPException:
            raise
        except Exception as exc:
            logger.exception("Failed to fetch indicator series %s", indicator_code)
            raise HTTPException(status_code=500, detail="Internal server error") from exc

    return application


app = create_app()


def main():
    import uvicorn

    host = os.environ.get("API_HOST", "0.0.0.0")
    port = int(os.environ.get("API_PORT", "5000"))
    uvicorn.run(app, host=host, port=port)


if __name__ == "__main__":
    main()

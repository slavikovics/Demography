export const apiUrl =
  import.meta.env.VITE_API_URL ||
  import.meta.env.REACT_APP_API_URL ||
  'http://localhost:5000';

// Режим «Население» и производные структурные метрики (из /map/summary/ и /population_table/)
export const POPULATION = 'population';
export const DERIVED_POPULATION_METRICS = [
  { code: POPULATION, field: 'people', unitRu: 'чел.', unitEn: 'ppl', signed: false, decimals: 0 },
  { code: 'growth_pct', field: 'growth_pct', unitRu: '%', unitEn: '%', signed: true, decimals: 2 },
  { code: 'urban_share', field: 'urban_share', unitRu: '%', unitEn: '%', signed: false, decimals: 1 },
  { code: 'over_working_share', field: 'over_working_share', unitRu: '%', unitEn: '%', signed: false, decimals: 1 },
  { code: 'dependency_ratio', field: 'dependency_ratio', unitRu: 'на 100 труд.', unitEn: 'per 100', signed: false, decimals: 1 },
];

export const DERIVED_METRIC_MAP = Object.fromEntries(
  DERIVED_POPULATION_METRICS.map((m) => [m.code, m])
);

export const isDerivedMetric = (code) => Boolean(DERIVED_METRIC_MAP[code]);

export const MIN_YEAR = 2010;
export const MAX_YEAR = 2035;

// Последний год с опубликованными данными: дальше значения — прогноз выбранной модели
export const LAST_HISTORICAL_POPULATION_YEAR = 2025;
export const LAST_HISTORICAL_INDICATOR_YEAR = 2025;

export const BELARUS_ID = 699961;
export const MINSK_ID = 919071;

export const MODELS = ['prophet', 'linear', 'exponential'];

export const lastHistoricalYear = (indicatorCode) =>
  isDerivedMetric(indicatorCode) ? LAST_HISTORICAL_POPULATION_YEAR : LAST_HISTORICAL_INDICATOR_YEAR;

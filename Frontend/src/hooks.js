import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiUrl, isDerivedMetric } from './config';

// Состояние, которое помнит выбор пользователя между сессиями (если localStorage доступен)
export function usePersistentState(key, initialValue, overrideValue) {
  const [value, setValue] = useState(() => {
    if (overrideValue !== undefined) return overrideValue;
    try {
      const stored = window.localStorage.getItem(key);
      return stored !== null ? JSON.parse(stored) : initialValue;
    } catch (e) {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      // хранилище недоступно — состояние просто не сохраняется
    }
  }, [key, value]);

  return [value, setValue];
}

// Загрузка JSON с отменой устаревших запросов. 404 — это «нет данных», а не ошибка.
export function useFetchJson(url, delayMs = 0) {
  const [state, setState] = useState({ data: null, error: null, status: null, request: null });
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ url, delayMs }), [url, delayMs, attempt]);

  useEffect(() => {
    const { url, delayMs } = request;
    if (!url) {
      setState({ data: null, error: null, status: null, request });
      return undefined;
    }

    const controller = new AbortController();

    const load = async () => {
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (controller.signal.aborted) return;

        if (response.ok) {
          const data = await response.json();
          if (controller.signal.aborted) return;
          setState({ data, error: null, status: response.status, request });
        } else {
          const error = response.status === 404 ? null : new Error(`HTTP ${response.status}`);
          setState({ data: null, error, status: response.status, request });
        }
      } catch (error) {
        if (controller.signal.aborted || error.name === 'AbortError') return;
        setState({ data: null, error, status: null, request });
      }
    };

    let timer;
    if (delayMs > 0) {
      timer = setTimeout(load, delayMs);
    } else {
      load();
    }

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const settled = Boolean(url) && state.request === request;
  return {
    data: url ? state.data : null,
    loading: Boolean(url) && !settled,
    error: settled ? state.error : null,
    status: settled ? state.status : null,
    noData: settled && state.status === 404,
    reload,
  };
}

export function useYearlyFetchJson(url) {
  return useFetchJson(url, 150);
}

export function useIndicators() {
  const { data } = useFetchJson(`${apiUrl}/indicators/`);
  return useMemo(() => data?.indicators || [], [data]);
}

// Значения показателя по всем территориям за год: { values: {id: value}, unit, noData, loading, error }
export function useIndicatorValues(indicatorCode, year, model) {
  const active = indicatorCode && !isDerivedMetric(indicatorCode);
  const url = active ? `${apiUrl}/indicators/${indicatorCode}/?year=${year}&model=${model}` : null;
  const { data, loading, error, noData, reload } = useYearlyFetchJson(url);

  const values = useMemo(() => {
    const result = {};
    (data || []).forEach((row) => { result[row.territory_id] = row.value; });
    return result;
  }, [data]);

  return { values, unit: data?.[0]?.unit || '', noData, loading, error, reload };
}

// Сводка по всем районам/областям для населения и производных метрик (урбанизация, старение, нагрузка, прирост)
export function useMapSummary(enabled, year, model, level = 'district') {
  const url = enabled ? `${apiUrl}/map/summary/?year=${year}&model=${model}&level=${level}` : null;
  const { data, loading, error, noData, reload } = useYearlyFetchJson(url);
  return { rows: data || [], loading, error, noData, reload };
}

export function usePopulation(territoryId, year, model) {
  const url = territoryId ? `${apiUrl}/population/?territory_id=${territoryId}&year=${year}&model=${model}` : null;
  const { data, loading, error, noData } = useYearlyFetchJson(url);
  return { records: data || [], loading, error, noData };
}

// Ряд показателя для района: исторические значения и прогноз выбранной модели
export function useIndicatorSeries(indicatorCode, territoryId, model) {
  const active = indicatorCode && !isDerivedMetric(indicatorCode) && territoryId;
  const base = `${apiUrl}/indicators/${indicatorCode}/series/?territory_id=${territoryId}`;
  const history = useFetchJson(active ? `${base}&model=historical` : null);
  const forecast = useFetchJson(active ? `${base}&model=${model}` : null);

  return {
    history: history.data || [],
    forecast: forecast.data || [],
    loading: history.loading || forecast.loading,
  };
}

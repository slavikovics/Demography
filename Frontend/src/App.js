import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import Header from './Header';
import BelarusDistrictMap from './Map';
import BelarusDistrictTable from './BelarusDistrictTable';
import TerritoryPage from './pages/TerritoryPage';
import ComparePage from './pages/ComparePage';
import {
  CompareBar,
  MAX_COMPARE,
  buildDistrictNameMap,
} from './ComparePanel';
import YearSlider from './YearSlider';
import { useChat } from './useChat';
import belarusGeoJson from './belarus-districts.json';
import { LANGUAGES, createT } from './i18n';
import {
  apiUrl,
  isDerivedMetric,
  MAX_YEAR,
  MIN_YEAR,
  MODELS,
  POPULATION,
  lastHistoricalYear,
} from './config';
import { useFetchJson, useIndicators, usePersistentState } from './hooks';
import { buildRoutePath, parseRoute } from './utils/router';
import { buildUrlSearch, parseUrlState } from './utils/urlState';

// страница чата подгружается при первом открытии: markdown-библиотеки не нужны карте и таблице
const ChatPage = lazy(() => import('./Chat'));

// Сохранённое значение могло устареть (например, после обновления списка моделей)
const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

function App() {
  const initialRoute = useMemo(
    () => parseRoute(window.location.pathname, window.location.search),
    []
  );
  const initialUrl = useMemo(() => parseUrlState(window.location.search), []);

  const [storedLanguage, setLanguage] = usePersistentState('demography.language', 'russian', initialUrl.language);
  const [storedModel, setModel] = usePersistentState('demography.model', 'prophet', initialUrl.model);
  const [storedIndicator, setIndicator] = usePersistentState('demography.indicator', POPULATION, initialUrl.indicator);
  const [route, setRoute] = useState(initialRoute);
  const [year, setYear] = useState(() => initialUrl.year ?? 2025);
  const [selectedRegionId, setSelectedRegionId] = useState(() => initialUrl.region ?? null);
  const [compareIds, setCompareIds] = useState(() => initialUrl.compare ?? []);
  const lastPrimaryViewRef = useRef(initialRoute.view === 'table' ? 'table' : 'map');

  const indicators = useIndicators();
  const metadata = useFetchJson(`${apiUrl}/metadata/`);
  const minYear = metadata.data?.min_year ?? MIN_YEAR;
  const maxYear = metadata.data?.max_year ?? MAX_YEAR;
  const availableModels = metadata.data?.forecast_models?.length
    ? metadata.data.forecast_models
    : MODELS;
  const modelMetrics = metadata.data?.model_metrics || [];
  const regions = metadata.data?.regions || [];

  const language = pick(storedLanguage, LANGUAGES.map((item) => item.value), 'russian');
  const model = pick(storedModel, availableModels, availableModels[0] || 'prophet');
  const view = route.view;

  useEffect(() => {
    if (view === 'map' || view === 'table') {
      lastPrimaryViewRef.current = view;
    }
  }, [view]);

  useEffect(() => {
    if (metadata.data?.max_historical_year) {
      setYear((prev) => Math.min(maxYear, Math.max(minYear, prev)));
    }
  }, [metadata.data, minYear, maxYear]);

  // пока список показателей не загружен, сохранённый выбор принимается как есть
  const indicator = indicators.length === 0 || isDerivedMetric(storedIndicator)
    || indicators.some((item) => item.code === storedIndicator)
    ? storedIndicator
    : POPULATION;

  const availableYears = useMemo(() => {
    if (isDerivedMetric(indicator)) {
      const list = metadata.data?.derived_available_years?.[indicator];
      return Array.isArray(list) && list.length > 0 ? list : null;
    }
    const found = indicators.find((item) => item.code === indicator);
    return Array.isArray(found?.available_years) && found.available_years.length > 0
      ? found.available_years
      : null;
  }, [indicator, indicators, metadata.data]);

  const t = useMemo(() => createT(language), [language]);

  // состояние чата живёт здесь: ответ продолжает приходить, даже если переключиться на другую вкладку
  const chat = useChat({ language, t });

  useEffect(() => {
    document.documentElement.lang = language === 'english' ? 'en' : 'ru';
    document.title = t('app.title');
  }, [language, t]);

  const navigate = useCallback((nextRoute, { replace = false, regionOverride } = {}) => {
    const nextRegion = regionOverride !== undefined ? regionOverride : selectedRegionId;
    if (regionOverride !== undefined) {
      setSelectedRegionId(regionOverride);
    }
    setRoute(nextRoute);

    const path = buildRoutePath(nextRoute);
    const search = buildUrlSearch({
      view: nextRoute.view,
      indicator,
      year,
      model,
      region: nextRegion,
      compare: compareIds,
      language,
    });
    const nextUrl = `${path}${search}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      if (replace) window.history.replaceState(null, '', nextUrl);
      else window.history.pushState(null, '', nextUrl);
    }
  }, [indicator, year, model, selectedRegionId, compareIds, language]);

  // Синхронизация параметров (год, показатель, модель, район, сравнение, язык) с URL через replaceState
  useEffect(() => {
    const path = buildRoutePath(route);
    const search = buildUrlSearch({
      view: route.view,
      indicator,
      year,
      model,
      region: selectedRegionId,
      compare: compareIds,
      language,
    });
    const nextUrl = `${path}${search}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(null, '', nextUrl);
    }
  }, [route, indicator, year, model, selectedRegionId, compareIds, language]);

  useEffect(() => {
    const onPopState = () => {
      const nextRoute = parseRoute(window.location.pathname, window.location.search);
      const parsed = parseUrlState(window.location.search);
      setRoute(nextRoute);
      if (parsed.indicator) setIndicator(parsed.indicator);
      if (parsed.year !== undefined) setYear(parsed.year);
      if (parsed.model) setModel(parsed.model);
      setSelectedRegionId(parsed.region ?? null);
      if (parsed.compare) setCompareIds(parsed.compare);
      if (parsed.language) setLanguage(parsed.language);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setIndicator, setModel, setLanguage]);

  // что показывается в выбранном году: данные Белстата или прогноз модели
  const lastYear = isDerivedMetric(indicator) && metadata.data?.max_historical_year
    ? metadata.data.max_historical_year
    : lastHistoricalYear(indicator);
  const isForecast = year > lastYear;
  const source = useMemo(() => ({
    isForecast,
    label: isForecast ? t('source.forecast') : t('source.historical'),
  }), [isForecast, t]);

  const districtNameById = useMemo(
    () => buildDistrictNameMap(belarusGeoJson, language),
    [language]
  );

  const toggleCompare = useCallback((territoryId) => {
    setCompareIds((prev) => {
      if (prev.includes(territoryId)) {
        return prev.filter((id) => id !== territoryId);
      }
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, territoryId];
    });
  }, []);

  const addCompare = useCallback((territoryId) => {
    setCompareIds((prev) => {
      if (prev.includes(territoryId) || prev.length >= MAX_COMPARE) return prev;
      return [...prev, territoryId];
    });
  }, []);

  const clearCompare = useCallback(() => {
    setCompareIds([]);
  }, []);

  const handleTabChange = useCallback((nextTab) => {
    navigate({ view: nextTab });
  }, [navigate]);

  const handleSelectTerritoryFromTable = useCallback((territoryId) => {
    navigate({ view: 'map' }, { regionOverride: territoryId });
  }, [navigate]);

  const handleOpenTerritory = useCallback((territoryId, section = 'overview') => {
    navigate({ view: 'territory', territoryId, section });
  }, [navigate]);

  const handleOpenCompare = useCallback(() => {
    navigate({ view: 'compare' });
  }, [navigate]);

  const handleBackToMap = useCallback((regionId) => {
    navigate({ view: 'map' }, { regionOverride: regionId ?? selectedRegionId });
  }, [navigate, selectedRegionId]);

  const handleBackFromCompare = useCallback(() => {
    navigate({ view: lastPrimaryViewRef.current || 'map' });
  }, [navigate]);

  const handleIndicatorChange = (nextIndicator) => {
    setIndicator(nextIndicator);
    if (view === 'territory' && route.section !== 'overview') {
      setRoute({ ...route, section: 'overview' });
    }
  };

  const showYearSlider = view === 'map' || view === 'table';

  return (
    <div className="app">
      <Header
        t={t}
        language={language}
        onLanguageChange={setLanguage}
        model={model}
        onModelChange={setModel}
        availableModels={availableModels}
        modelMetrics={modelMetrics}
        tab={view}
        onTabChange={handleTabChange}
        indicators={indicators}
        indicator={indicator}
        onIndicatorChange={handleIndicatorChange}
      />

      <main className="app-main">
        {view === 'map' && (
          <BelarusDistrictMap
            t={t}
            geoJson={belarusGeoJson}
            year={year}
            onYearChange={setYear}
            availableYears={availableYears}
            maxHistoricalYear={lastYear}
            model={model}
            availableModels={availableModels}
            modelMetrics={modelMetrics}
            language={language}
            indicators={indicators}
            indicator={indicator}
            source={source}
            selectedRegionId={selectedRegionId}
            onSelectRegion={setSelectedRegionId}
            compareIds={compareIds}
            compareFull={compareIds.length >= MAX_COMPARE}
            onToggleCompare={toggleCompare}
            onOpenTerritory={handleOpenTerritory}
          />
        )}
        {view === 'table' && (
          <BelarusDistrictTable
            t={t}
            language={language}
            year={year}
            model={model}
            indicators={indicators}
            indicator={indicator}
            regions={regions}
            onSelectTerritory={handleSelectTerritoryFromTable}
            compareIds={compareIds}
            compareFull={compareIds.length >= MAX_COMPARE}
            onToggleCompare={toggleCompare}
          />
        )}
        {view === 'territory' && (
          <TerritoryPage
            t={t}
            language={language}
            territoryId={route.territoryId}
            section={route.section}
            onSectionChange={(section) =>
              navigate({ view: 'territory', territoryId: route.territoryId, section }, { replace: true })
            }
            year={year}
            onYearChange={setYear}
            minYear={minYear}
            maxYear={maxYear}
            maxHistoricalYear={metadata.data?.max_historical_year ?? lastHistoricalYear(POPULATION)}
            indicatorHistoricalYear={lastYear}
            model={model}
            availableModels={availableModels}
            modelMetrics={modelMetrics}
            indicators={indicators}
            indicator={indicator}
            geoJson={belarusGeoJson}
            regions={regions}
            districtNameById={districtNameById}
            isCompared={compareIds.includes(route.territoryId)}
            compareFull={compareIds.length >= MAX_COMPARE}
            onToggleCompare={toggleCompare}
            onBackToMap={handleBackToMap}
          />
        )}
        {view === 'compare' && (
          <ComparePage
            t={t}
            language={language}
            compareIds={compareIds}
            nameById={districtNameById}
            year={year}
            onYearChange={setYear}
            minYear={minYear}
            maxYear={maxYear}
            maxHistoricalYear={lastYear}
            model={model}
            modelMetrics={modelMetrics}
            indicators={indicators}
            indicator={indicator}
            onAdd={addCompare}
            onRemove={toggleCompare}
            onClear={clearCompare}
            onOpenTerritory={handleOpenTerritory}
            onBack={handleBackFromCompare}
          />
        )}
        {view === 'chat' && (
          <Suspense fallback={<div className="page-loading" role="status">{t('common.loading')}</div>}>
            <ChatPage
              t={t}
              language={language}
              indicators={indicators}
              chat={chat}
              districtNameById={districtNameById}
              onSelectTerritory={handleSelectTerritoryFromTable}
            />
          </Suspense>
        )}
      </main>

      {showYearSlider && (
        <footer className="app-footer">
          {compareIds.length > 0 && (
            <CompareBar
              t={t}
              compareIds={compareIds}
              nameById={districtNameById}
              onRemove={toggleCompare}
              onClear={clearCompare}
              onOpen={handleOpenCompare}
            />
          )}
          <YearSlider
            t={t}
            year={year}
            onYearChange={setYear}
            availableYears={availableYears}
            lastHistoricalYear={lastYear}
            minYear={minYear}
            maxYear={maxYear}
            sourceLabel={source.label}
          />
        </footer>
      )}
    </div>
  );
}

export default App;

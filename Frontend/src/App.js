import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import './App.css';
import Header from './Header';
import BelarusDistrictMap from './Map';
import BelarusDistrictTable from './BelarusDistrictTable';
import {
  CompareBar,
  CompareModal,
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
import { buildUrlSearch, parseUrlState } from './utils/urlState';

// страница чата подгружается при первом открытии: markdown-библиотеки не нужны карте и таблице
const ChatPage = lazy(() => import('./Chat'));

const TABS = ['map', 'table', 'chat'];

// Сохранённое значение могло устареть (например, после обновления списка моделей)
const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

function App() {
  const initialUrl = useMemo(() => parseUrlState(window.location.search), []);

  const [storedLanguage, setLanguage] = usePersistentState('demography.language', 'russian', initialUrl.language);
  const [storedModel, setModel] = usePersistentState('demography.model', 'prophet', initialUrl.model);
  const [storedIndicator, setIndicator] = usePersistentState('demography.indicator', POPULATION, initialUrl.indicator);
  const [storedTab, setTab] = usePersistentState('demography.tab', 'map', initialUrl.tab);
  const [year, setYear] = useState(() => initialUrl.year ?? 2025);
  const [selectedRegionId, setSelectedRegionId] = useState(() => initialUrl.region ?? null);
  const [compareIds, setCompareIds] = useState(() => initialUrl.compare ?? []);
  const [compareOpen, setCompareOpen] = useState(false);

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
  const tab = pick(storedTab, TABS, 'map');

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

  // Синхронизация текущего состояния с адресной строкой для шаринга ссылок
  useEffect(() => {
    const nextSearch = buildUrlSearch({
      tab,
      indicator,
      year,
      model,
      region: selectedRegionId,
      compare: compareIds,
      language,
    });
    if (nextSearch !== window.location.search) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [tab, indicator, year, model, selectedRegionId, compareIds, language]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parseUrlState(window.location.search);
      if (parsed.tab) setTab(parsed.tab);
      if (parsed.indicator) setIndicator(parsed.indicator);
      if (parsed.year !== undefined) setYear(parsed.year);
      if (parsed.model) setModel(parsed.model);
      setSelectedRegionId(parsed.region ?? null);
      if (parsed.compare) setCompareIds(parsed.compare);
      if (parsed.language) setLanguage(parsed.language);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setTab, setIndicator, setModel, setLanguage]);

  // что показывается в выбранном году: данные Белстата или прогноз модели
  const lastYear = isDerivedMetric(indicator) && metadata.data?.max_historical_year
    ? metadata.data.max_historical_year
    : lastHistoricalYear(indicator);
  const isForecast = year > lastYear;
  const source = {
    isForecast,
    label: isForecast ? t('source.forecast') : t('source.historical'),
  };

  const districtNameById = useMemo(
    () => buildDistrictNameMap(belarusGeoJson, language),
    [language]
  );

  const toggleCompare = (territoryId) => {
    setCompareIds((prev) => {
      if (prev.includes(territoryId)) {
        const next = prev.filter((id) => id !== territoryId);
        if (next.length < 2) setCompareOpen(false);
        return next;
      }
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, territoryId];
    });
  };

  const clearCompare = () => {
    setCompareIds([]);
    setCompareOpen(false);
  };

  const handleSelectTerritoryFromTable = (territoryId) => {
    setSelectedRegionId(territoryId);
    setTab('map');
  };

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
        tab={tab}
        onTabChange={setTab}
        indicators={indicators}
        indicator={indicator}
        onIndicatorChange={setIndicator}
      />

      <main className="app-main">
        {tab === 'map' && (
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
          />
        )}
        {tab === 'table' && (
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
        {tab === 'chat' && (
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

      {tab !== 'chat' && !compareOpen && (
        <CompareBar
          t={t}
          compareIds={compareIds}
          nameById={districtNameById}
          onRemove={toggleCompare}
          onClear={clearCompare}
          onOpen={() => setCompareOpen(true)}
        />
      )}

      <CompareModal
        t={t}
        language={language}
        isOpen={compareOpen}
        compareIds={compareIds}
        nameById={districtNameById}
        year={year}
        maxHistoricalYear={lastYear}
        model={model}
        onRemove={toggleCompare}
        onClose={() => setCompareOpen(false)}
      />

      {tab !== 'chat' && (
        <footer className="app-footer">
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

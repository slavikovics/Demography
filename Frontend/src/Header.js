import { useMemo } from 'react';
import Select from './Select';
import { LANGUAGES } from './i18n';
import { MODELS, POPULATION } from './config';
import { buildIndicatorOptions } from './indicators';
import './Header.css';

function ExternalIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M4.5 2.5h5v5M9.5 2.5l-6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function Header({
  t, language, onLanguageChange, model, onModelChange, availableModels = MODELS,
  modelMetrics = [],
  tab, onTabChange, indicators, indicator, onIndicatorChange,
}) {
  const indicatorOptions = useMemo(
    () => buildIndicatorOptions(indicators, language, t),
    [indicators, language, t]
  );

  const showPopulationMetrics = tab !== 'territory' || indicator === POPULATION;
  const modelOptions = useMemo(() => {
    const byModel = new Map(modelMetrics.map((m) => [m.model, m]));
    let bestModel = null;
    let bestMape = Infinity;
    modelMetrics.forEach((m) => {
      if (typeof m.mape === 'number' && m.mape < bestMape) {
        bestMape = m.mape;
        bestModel = m.model;
      }
    });
    return availableModels.map((value) => {
      const m = byModel.get(value);
      const hasMape = showPopulationMetrics && typeof m?.mape === 'number';
      return {
        value,
        label: t(`model.${value}`),
        meta: hasMape ? `MAPE ${m.mape.toFixed(2)}%` : undefined,
        highlight: showPopulationMetrics && value === bestModel,
      };
    });
  }, [availableModels, modelMetrics, showPopulationMetrics, t]);
  const languageOptions = LANGUAGES.map(({ value, label }) => ({ value, label }));

  const tabs = [
    { value: 'map', label: t('nav.map') },
    { value: 'table', label: t('nav.table') },
    { value: 'chat', label: t('nav.chat') },
  ];

  const showDataControls = tab !== 'chat';

  return (
    <header className="app-header">
      <div className="brand">
        <div className="brand__text">
          <h1 className="brand__title">
            <a href="/" className="brand__link" onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onTabChange('map');
            }}>{t('app.title')}</a>
          </h1>
          <p className="brand__subtitle">{t('app.subtitle')}</p>
        </div>
      </div>

      <div className={`header-controls${showDataControls ? '' : ' header-controls--compact'}`}>
        {showDataControls && (
          <Select
            className="header-controls__indicator"
            label={t('controls.indicator')}
            value={indicator}
            options={indicatorOptions}
            onChange={onIndicatorChange}
          />
        )}
        {showDataControls && (
          <Select
            className="header-controls__model"
            label={t('controls.model')}
            value={model}
            options={modelOptions}
            onChange={onModelChange}
          />
        )}
        <Select
          className="header-controls__language"
          label={t('controls.language')}
          value={language}
          options={languageOptions}
          onChange={onLanguageChange}
          menuAlign="right"
        />
      </div>

      <nav className="header-nav" aria-label={t('nav.views')}>
        <div className="segmented" role="tablist" aria-label={t('nav.views')}>
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={`segmented__item${tab === item.value ? ' segmented__item--active' : ''}`}
              onClick={() => onTabChange(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="header-links">
          <a className="header-link" href="https://github.com/slavikovics/Demography" target="_blank" rel="noopener noreferrer">
            {t('links.github')} <ExternalIcon />
          </a>
          <a className="header-link" href="https://dataportal.belstat.gov.by/osids/home-page" target="_blank" rel="noopener noreferrer">
            {t('links.belstat')} <ExternalIcon />
          </a>
        </div>
      </nav>
    </header>
  );
}

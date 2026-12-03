import { useEffect, useMemo, useRef, useState } from 'react';
import Select from './Select';
import { LANGUAGES } from './i18n';
import { MODELS } from './config';
import { buildIndicatorOptions } from './indicators';
import './Header.css';

function BrandMark() {
  return (
    <svg className="brand__mark" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="brand-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4299e1" />
          <stop offset="1" stopColor="#38b2ac" />
        </linearGradient>
      </defs>
      <rect width="34" height="34" rx="9" fill="url(#brand-gradient)" />
      <rect x="7" y="17" width="4.5" height="10" rx="1.4" fill="#fff" opacity="0.9" />
      <rect x="14.75" y="11" width="4.5" height="16" rx="1.4" fill="#fff" />
      <rect x="22.5" y="6" width="4.5" height="21" rx="1.4" fill="#fff" opacity="0.9" />
    </svg>
  );
}

function ExternalIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M4.5 2.5h5v5M9.5 2.5l-6.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ShareIcon({ copied }) {
  if (copied) {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M3.2 8.5l3.2 3.2 6.4-7.2" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="M6.7 9.3a3.2 3.2 0 0 0 4.5 0l1.8-1.8a3.2 3.2 0 0 0-4.5-4.5l-1 1" fill="none"
            stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M9.3 6.7a3.2 3.2 0 0 0-4.5 0L3 8.5A3.2 3.2 0 0 0 7.5 13l1-1" fill="none"
            stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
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
      const hasMape = typeof m?.mape === 'number';
      return {
        value,
        label: t(`model.${value}`),
        meta: hasMape ? `MAPE ${m.mape.toFixed(2)}%` : undefined,
        highlight: value === bestModel,
      };
    });
  }, [availableModels, modelMetrics, t]);
  const languageOptions = LANGUAGES.map(({ value, label }) => ({ value, label }));

  const tabs = [
    { value: 'map', label: t('nav.map') },
    { value: 'table', label: t('nav.table') },
    { value: 'chat', label: t('nav.chat') },
  ];

  // на странице чата показатель и модель не нужны — остаётся только язык
  const chatMode = tab === 'chat';

  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef(null);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const handleCopyLink = async () => {
    const url = window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const input = document.createElement('input');
        input.value = url;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
      }
      setCopiedLink(true);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <header className="app-header">
      <div className="brand">
        <BrandMark />
        <div className="brand__text">
          <h1 className="brand__title">{t('app.title')}</h1>
          <p className="brand__subtitle">{t('app.subtitle')}</p>
        </div>
      </div>

      <div className={`header-controls${chatMode ? ' header-controls--compact' : ''}`}>
        {!chatMode && (
          <>
            <Select
              className="header-controls__indicator"
              label={t('controls.indicator')}
              value={indicator}
              options={indicatorOptions}
              onChange={onIndicatorChange}
            />
            <Select
              className="header-controls__model"
              label={t('controls.model')}
              value={model}
              options={modelOptions}
              onChange={onModelChange}
            />
          </>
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

        <button
          type="button"
          className={`header-share-btn${copiedLink ? ' is-copied' : ''}`}
          onClick={handleCopyLink}
          title={copiedLink ? t('controls.linkCopied') : t('controls.copyLink')}
          aria-label={copiedLink ? t('controls.linkCopied') : t('controls.copyLink')}
        >
          <ShareIcon copied={copiedLink} />
          <span className="header-share-btn__text">
            {copiedLink ? t('controls.linkCopied') : t('controls.copyLink')}
          </span>
        </button>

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

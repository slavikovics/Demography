/**
 * Pure helpers for reading and serializing application view state from/to URL query parameters.
 * Supported params:
 *   ?tab=map|table|chat
 *   &indicator=population|growth_pct|...|10101200002
 *   &year=2025
 *   &model=exponential
 *   &region=919130
 *   &compare=919071,919130
 *   &lang=ru|en
 */

const VALID_TABS = new Set(['map', 'table', 'chat']);
const MAX_COMPARE_IDS = 4;

function parsePositiveInt(raw) {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (!/^\d+$/.test(raw.trim())) return undefined;
  const num = Number(raw.trim());
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

export function parseUrlState(search = '') {
  const params = new URLSearchParams(search);
  const result = {};

  const tab = params.get('tab')?.trim().toLowerCase();
  if (tab && VALID_TABS.has(tab)) {
    result.tab = tab;
  }

  const indicator = params.get('indicator')?.trim();
  if (indicator) {
    result.indicator = indicator;
  }

  const year = parsePositiveInt(params.get('year'));
  if (year !== undefined && year >= 1990 && year <= 2100) {
    result.year = year;
  }

  const model = params.get('model')?.trim().toLowerCase();
  if (model) {
    result.model = model;
  }

  const region = parsePositiveInt(params.get('region'));
  if (region !== undefined) {
    result.region = region;
  }

  const compareRaw = params.get('ids') || params.get('compare');
  if (compareRaw) {
    const seen = new Set();
    const ids = [];
    compareRaw.split(',').forEach((part) => {
      const id = parsePositiveInt(part);
      if (id !== undefined && !seen.has(id) && ids.length < MAX_COMPARE_IDS) {
        seen.add(id);
        ids.push(id);
      }
    });
    if (ids.length > 0) {
      result.compare = ids;
    }
  }

  const lang = params.get('lang')?.trim().toLowerCase();
  if (lang === 'en' || lang === 'english') {
    result.language = 'english';
  } else if (lang === 'ru' || lang === 'russian') {
    result.language = 'russian';
  }

  return result;
}

export function buildUrlSearch({
  tab = 'map',
  view,
  indicator,
  year,
  model,
  region,
  compare = [],
  language = 'russian',
}) {
  const params = new URLSearchParams();
  const activeView = view || tab;

  // Legacy callers pass `tab` without `view`; route-based callers pass `view`
  if (!view) {
    params.set('tab', tab);
  }

  if (activeView !== 'chat') {
    if (activeView !== 'compare' && indicator) params.set('indicator', indicator);
    if (typeof year === 'number' && Number.isFinite(year)) params.set('year', String(year));
    if (model) params.set('model', model);
    if (activeView === 'map' && region) params.set('region', String(region));
    if (Array.isArray(compare) && compare.length > 0) {
      const key = activeView === 'compare' ? 'ids' : 'compare';
      params.set(key, compare.slice(0, MAX_COMPARE_IDS).join(','));
    }
  }

  if (language === 'english') {
    params.set('lang', 'en');
  }

  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

import { useMemo, useState } from 'react';
import { apiUrl, BELARUS_ID, DERIVED_METRIC_MAP, isDerivedMetric, POPULATION } from './config';
import { formatNumber, formatSigned, localeOf, localizeUnit } from './format';
import { useYearlyFetchJson } from './hooks';
import { derivedMetricLabel, derivedMetricUnit, indicatorName, isSigned } from './indicators';
import './BelarusDistrictTable.css';

const SKELETON_ROWS = 8;

function normalizeRows(data, indicator) {
  const derived = DERIVED_METRIC_MAP[indicator];
  return (data || []).map((row) => ({
    id: row.id,
    name_ru: row.name_ru,
    name_en: row.name_en,
    value: derived ? row[derived.field] : row.value,
    unit: derived ? derived.unitRu : row.unit,
    urban_share: derived ? row.urban_share : null,
    over_working_share: derived ? row.over_working_share : null,
    dependency_ratio: derived ? row.dependency_ratio : null,
  }));
}

const isRepublic = (row) => row.id === BELARUS_ID || row.name_en === 'Republic of Belarus';

function SummaryCard({ label, value, hint, accent }) {
  return (
    <div className={`summary-card${accent ? ' summary-card--accent' : ''}`}>
      <div className="summary-card__label">{label}</div>
      <div className="summary-card__value">{value}</div>
      {hint && <div className="summary-card__hint">{hint}</div>}
    </div>
  );
}

function SortIndicator({ state }) {
  return (
    <svg className={`sort-icon sort-icon--${state}`} width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" focusable="false">
      <path d="M5 1L9 5.5H1z" className="sort-icon__up" />
      <path d="M5 13L1 8.5h8z" className="sort-icon__down" />
    </svg>
  );
}

function downloadCsv(rows, columns, fileName) {
  const escape = (cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`;
  const lines = [columns.map((c) => escape(c.title)).join(',')];
  rows.forEach((row) => lines.push(columns.map((c) => escape(c.get(row))).join(',')));

  const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function BelarusDistrictTable({
  t,
  language,
  year,
  model,
  indicators,
  indicator,
  regions = [],
  onSelectTerritory,
  compareIds = [],
  compareFull = false,
  onToggleCompare,
}) {
  const derivedMode = isDerivedMetric(indicator);
  const populationMode = indicator === POPULATION;
  const indicatorMeta = !derivedMode ? indicators.find((item) => item.code === indicator) : null;
  const signed = isSigned(indicator);
  const format = signed ? formatSigned : formatNumber;
  const nameKey = language === 'english' ? 'name_en' : 'name_ru';

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState({ key: 'value', direction: 'desc' });
  const [level, setLevel] = useState('district'); // 'district' | 'region'
  const [regionFilter, setRegionFilter] = useState('');

  const parentParam = derivedMode && level === 'district' && regionFilter
    ? `&parent_id=${regionFilter}`
    : '';

  const tableUrl = derivedMode
    ? `${apiUrl}/population_table/?year=${year}&model=${model}&sort_by=id&sorting_direction=asc&level=${level}${parentParam}`
    : `${apiUrl}/indicators/${indicator}/table/?year=${year}&model=${model}&sort_by=id&sorting_direction=asc`;

  const table = useYearlyFetchJson(tableUrl);
  const countrySummary = useYearlyFetchJson(
    derivedMode ? `${apiUrl}/map/summary/?year=${year}&model=${model}&level=all` : null
  );
  const interesting = useYearlyFetchJson(
    populationMode
      ? `${apiUrl}/population_table/interesting_data?year=${year}&model=${model}&level=${level}`
      : null
  );

  const allRows = useMemo(() => normalizeRows(table.data, indicator), [table.data, indicator]);
  const republic = useMemo(() => {
    const direct = allRows.find(isRepublic);
    if (direct) return direct;
    if (!derivedMode || !countrySummary.data) return undefined;
    return normalizeRows(countrySummary.data, indicator).find(isRepublic);
  }, [allRows, derivedMode, countrySummary.data, indicator]);
  const rows = useMemo(
    () => allRows.filter((row) => !isRepublic(row) && row.value !== null && row.value !== undefined),
    [allRows]
  );

  const hasStructuralCols = useMemo(
    () => populationMode && rows.some((r) => r.urban_share !== null || r.dependency_ratio !== null),
    [populationMode, rows]
  );

  // место в рейтинге не зависит от выбранной сортировки
  const rankById = useMemo(() => {
    const ranked = [...rows].sort((a, b) => b.value - a.value);
    return new Map(ranked.map((row, i) => [row.id, i + 1]));
  }, [rows]);

  const maxAbs = useMemo(() => Math.max(1, ...rows.map((row) => Math.abs(row.value))), [rows]);

  const visibleRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = query
      ? rows.filter((row) => `${row.name_ru} ${row.name_en}`.toLowerCase().includes(query))
      : rows;

    const factor = sort.direction === 'asc' ? 1 : -1;
    const collator = new Intl.Collator(localeOf(language));
    return [...filtered].sort((a, b) => {
      if (sort.key === 'name') return factor * collator.compare(a[nameKey] || '', b[nameKey] || '');
      if (sort.key === 'id') return factor * (a.id - b.id);
      if (sort.key === 'urban_share' || sort.key === 'dependency_ratio') {
        const av = a[sort.key] ?? -Infinity;
        const bv = b[sort.key] ?? -Infinity;
        return factor * (av - bv);
      }
      return factor * (a.value - b.value);
    });
  }, [rows, search, sort, language, nameKey]);

  const unit = derivedMode
    ? derivedMetricUnit(indicator, language)
    : localizeUnit(rows[0]?.unit, language);
  const title = derivedMode
    ? derivedMetricLabel(indicator, t)
    : indicatorName(indicatorMeta, language);
  const valueColumnTitle = t('table.value');

  const toggleSort = (key) => {
    setSort((current) => (
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: key === 'name' || key === 'id' ? 'asc' : 'desc' }
    ));
  };

  const showCompareCol = Boolean(onToggleCompare) && level === 'district';

  const columns = useMemo(() => {
    const cols = [
      { key: 'rank', title: t('table.rank'), sortable: false, className: 'col-rank' },
      { key: 'name', title: level === 'region' ? t('table.region') : t('table.name'), sortable: true, className: 'col-name' },
      { key: 'value', title: valueColumnTitle, sortable: true, className: 'col-value' },
    ];
    if (hasStructuralCols) {
      cols.push(
        { key: 'urban_share', title: t('table.urbanShare'), sortable: true, className: 'col-metric' },
        { key: 'dependency_ratio', title: t('table.dependencyRatio'), sortable: true, className: 'col-metric' }
      );
    }
    cols.push({ key: 'id', title: t('table.id'), sortable: true, className: 'col-id' });
    if (showCompareCol) {
      cols.push({ key: 'compare', title: '', sortable: false, className: 'col-compare' });
    }
    return cols;
  }, [t, level, valueColumnTitle, hasStructuralCols, showCompareCol]);

  const exportCsv = () => {
    const csvCols = [
      { title: t('table.id'), get: (row) => row.id },
      { title: t('table.name'), get: (row) => row[nameKey] },
      { title: `${title}${unit ? `, ${unit}` : ''}`, get: (row) => row.value },
    ];
    if (hasStructuralCols) {
      csvCols.push(
        { title: t('table.urbanShare'), get: (row) => row.urban_share ?? '' },
        { title: t('table.overWorkingShare'), get: (row) => row.over_working_share ?? '' },
        { title: t('table.dependencyRatio'), get: (row) => row.dependency_ratio ?? '' }
      );
    }
    downloadCsv(visibleRows, csvCols, `${title}_${year}.csv`.replace(/[\\/:*?"<>|\s]+/g, '_'));
  };

  // ---------- сводка ----------
  const summary = (() => {
    if (populationMode) {
      const cards = [];
      if (republic) {
        cards.push(<SummaryCard key="republic" accent label={t('table.republic')} value={formatNumber(republic.value, language, 0)} />);
      }
      const d = interesting.data;
      if (d) {
        const nameOf = (item) => (language === 'english' ? item.name_en : item.name_ru);
        if (d.min_population) {
          cards.push(
            <SummaryCard key="min" label={t('table.minPopulation')}
                         value={formatNumber(d.min_population.people, language, 0)}
                         hint={nameOf(d.min_population)} />
          );
        }
        if (d.max_population) {
          cards.push(
            <SummaryCard key="max" label={t('table.maxPopulation')}
                         value={formatNumber(d.max_population.people, language, 0)}
                         hint={nameOf(d.max_population)} />
          );
        }
        if (d.lowest_growth) {
          cards.push(
            <SummaryCard key="lowGrowth" label={t('table.lowGrowth')}
                         value={formatSigned(d.lowest_growth.growth, language, 0)}
                         hint={nameOf(d.lowest_growth)} />
          );
        }
        if (d.highest_growth) {
          cards.push(
            <SummaryCard key="highGrowth" label={t('table.highGrowth')}
                         value={formatSigned(d.highest_growth.growth, language, 0)}
                         hint={nameOf(d.highest_growth)} />
          );
        }
      }
      return cards;
    }

    if (rows.length === 0) return [];
    const best = rows.reduce((a, b) => (b.value > a.value ? b : a));
    const worst = rows.reduce((a, b) => (b.value < a.value ? b : a));
    const average = rows.reduce((sum, row) => sum + row.value, 0) / rows.length;
    return [
      republic && <SummaryCard key="republic" accent label={t('table.republic')} value={format(republic.value, language)} hint={unit} />,
      <SummaryCard key="max" label={t('table.max')} value={format(best.value, language)} hint={best[nameKey]} />,
      <SummaryCard key="min" label={t('table.min')} value={format(worst.value, language)} hint={worst[nameKey]} />,
      <SummaryCard key="avg" label={t('table.average')} value={format(average, language)} hint={unit} />,
      <SummaryCard key="count" label={t('table.count')} value={formatNumber(rows.length, language, 0)} />,
    ].filter(Boolean);
  })();

  const loading = table.loading && !table.data;
  const empty = !loading && !table.error && (table.noData || rows.length === 0);
  const canClickRow = derivedMode && level === 'district' && Boolean(onSelectTerritory);

  return (
    <div className="table-page">
      <aside className="table-sidebar" aria-label={t('table.summary')}>
        <h2 className="table-sidebar__title">{t('table.summary')}</h2>
        <div className="table-sidebar__cards">
          {loading
            ? Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton skeleton--card" />)
            : summary}
        </div>
      </aside>

      <section className="table-card" aria-label={title}>
        <div className="table-toolbar">
          <div className="table-toolbar__heading">
            <h2 className="table-toolbar__title">{title}</h2>
            <p className="table-toolbar__subtitle">
              {year}{unit ? ` · ${unit}` : ''}
              {!table.loading && rows.length > 0 && ` · ${t('table.shown', { shown: visibleRows.length, total: rows.length })}`}
            </p>
          </div>

          <div className="table-toolbar__actions">
            {derivedMode && (
              <div className="table-level-switch" role="group">
                <button
                  type="button"
                  className={`table-level-btn${level === 'district' ? ' is-active' : ''}`}
                  onClick={() => setLevel('district')}
                >
                  {t('table.levelDistrict')}
                </button>
                <button
                  type="button"
                  className={`table-level-btn${level === 'region' ? ' is-active' : ''}`}
                  onClick={() => { setLevel('region'); setRegionFilter(''); }}
                >
                  {t('table.levelRegion')}
                </button>
              </div>
            )}

            {derivedMode && level === 'district' && regions.length > 0 && (
              <select
                className="table-region-select"
                aria-label={t('table.allRegions')}
                value={regionFilter}
                onChange={(event) => setRegionFilter(event.target.value)}
              >
                <option value="">{t('table.allRegions')}</option>
                {regions.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {language === 'english' ? (reg.name_en || reg.name_ru) : (reg.name_ru || reg.name_en)}
                  </option>
                ))}
              </select>
            )}

            <div className="search">
              <svg className="search__icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M10.5 10.5L14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                className="search__input"
                value={search}
                placeholder={t('table.search')}
                aria-label={t('table.search')}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <button type="button" className="search__clear" onClick={() => setSearch('')} aria-label={t('table.clearSearch')}>
                  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                    <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </div>
            <button type="button" className="button-secondary" onClick={exportCsv} disabled={visibleRows.length === 0}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path d="M7 1.5v7M4 6l3 3 3-3M2 11.5h10" fill="none" stroke="currentColor" strokeWidth="1.6"
                      strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t('table.export')}
            </button>
          </div>
        </div>

        <div className="table-scroll">
          {table.error ? (
            <div className="state-message state-message--error" role="alert">
              <strong>{t('common.error')}</strong>
              <span>{t('common.errorHint')}</span>
              <button type="button" className="button-secondary" onClick={table.reload}>{t('common.retry')}</button>
            </div>
          ) : empty ? (
            <div className="state-message">
              <strong>{t('table.noData')}</strong>
              <span>{t('table.noDataHint')}</span>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((column) => {
                    const state = sort.key === column.key ? sort.direction : 'none';
                    return (
                      <th key={column.key} className={column.className} scope="col"
                          aria-sort={state === 'asc' ? 'ascending' : state === 'desc' ? 'descending' : undefined}>
                        {column.sortable ? (
                          <button type="button" className="th-button" onClick={() => toggleSort(column.key)}
                                  title={t('table.sortBy', { column: column.title })}>
                            {column.title}
                            <SortIndicator state={state} />
                          </button>
                        ) : column.title}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: SKELETON_ROWS }, (_, i) => (
                    <tr key={i} aria-hidden="true">
                      <td colSpan={columns.length}><div className="skeleton skeleton--row" /></td>
                    </tr>
                  ))
                ) : visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={columns.length}>
                      <div className="state-message">
                        <strong>{t('table.noResults')}</strong>
                        <span>{t('table.noResultsHint')}</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => {
                    const ratio = Math.min(1, Math.abs(row.value) / maxAbs);
                    const tone = signed ? (row.value > 0 ? 'positive' : row.value < 0 ? 'negative' : '') : '';
                    return (
                      <tr
                        key={row.id}
                        className={canClickRow ? 'data-table__row--clickable' : undefined}
                        title={canClickRow ? t('table.showOnMap') : undefined}
                        onClick={() => { if (canClickRow) onSelectTerritory(row.id); }}
                      >
                        <td className="col-rank">{rankById.get(row.id)}</td>
                        <td className="col-name">{row[nameKey] || row.name_ru}</td>
                        <td className="col-value">
                          <div className="value-cell">
                            <span className={`value-cell__number${tone ? ` value-cell__number--${tone}` : ''}`}>
                              {format(row.value, language, populationMode ? 0 : undefined)}
                            </span>
                            <span className="value-cell__bar" aria-hidden="true">
                              <span
                                className={`value-cell__fill${tone ? ` value-cell__fill--${tone}` : ''}`}
                                style={{ width: `${Math.max(2, ratio * 100)}%` }}
                              />
                            </span>
                          </div>
                        </td>
                        {hasStructuralCols && (
                          <>
                            <td className="col-metric">
                              {row.urban_share !== null && row.urban_share !== undefined ? `${row.urban_share}%` : '—'}
                            </td>
                            <td className="col-metric">
                              {row.dependency_ratio !== null && row.dependency_ratio !== undefined ? row.dependency_ratio : '—'}
                            </td>
                          </>
                        )}
                        <td className="col-id">{row.id}</td>
                        {showCompareCol && (
                          <td className="col-compare">
                            {(() => {
                              const isCompared = compareIds.includes(row.id);
                              return (
                                <button
                                  type="button"
                                  className={`compare-toggle-btn${isCompared ? ' is-active' : ''}`}
                                  disabled={!isCompared && compareFull}
                                  title={!isCompared && compareFull ? t('compare.limitReached') : (isCompared ? t('compare.added') : t('compare.add'))}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onToggleCompare(row.id);
                                  }}
                                >
                                  {isCompared ? '✓' : '+'}
                                </button>
                              );
                            })()}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}

export default BelarusDistrictTable;

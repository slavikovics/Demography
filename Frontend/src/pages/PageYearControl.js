import Select from '../Select';

export default function PageYearControl({ t, year, minYear, maxYear, onChange }) {
  const options = Array.from({ length: maxYear - minYear + 1 }, (_, index) => {
    const value = minYear + index;
    return { value, label: String(value) };
  });

  return (
    <div className="territory-year-control">
      <button type="button" className="territory-year-arrow" disabled={year <= minYear}
        aria-label={t('slider.prev')} onClick={() => onChange(year - 1)}>
        ‹
      </button>
      <Select className="territory-year" menuAlign="right" label={t('common.year')}
        options={options} value={year} onChange={onChange} />
      <button type="button" className="territory-year-arrow" disabled={year >= maxYear}
        aria-label={t('slider.next')} onClick={() => onChange(year + 1)}>
        ›
      </button>
    </div>
  );
}

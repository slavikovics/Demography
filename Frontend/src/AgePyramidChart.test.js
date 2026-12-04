import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AgePyramidChart from './AgePyramidChart';
import { createT } from './i18n';

describe('AgePyramidChart', () => {
  const t = createT('english');

  test('renders pyramid SVG with cohorts and updates readout on hover', () => {
    const cohorts = [
      { age_group: '0 to 4 years of age', label: '0–4', males: 2400, females: 2300, total: 4700 },
      { age_group: '80 and over', label: '80+', males: 1200, females: 3100, total: 4300 },
    ];
    const { container } = render(<AgePyramidChart cohorts={cohorts} t={t} />);
    const svg = screen.getByRole('img');
    expect(svg).toBeInTheDocument();
    expect(screen.getByText('0–4')).toBeInTheDocument();
    expect(screen.getByText('80+')).toBeInTheDocument();

    const hitTargets = container.querySelectorAll('rect[fill="transparent"]');
    expect(hitTargets.length).toBe(2);
    fireEvent.mouseEnter(hitTargets[0]);
    expect(screen.getByText('80+:')).toBeInTheDocument();

    fireEvent.mouseLeave(svg);
    expect(screen.queryByText('80+:')).not.toBeInTheDocument();
  });

  test('renders fallback when cohorts are empty', () => {
    render(<AgePyramidChart cohorts={[]} t={t} />);
    expect(screen.getByText(t('panel.noBreakdown'))).toBeInTheDocument();
  });
});

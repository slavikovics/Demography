import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import RangeSlider from './RangeSlider';

describe('RangeSlider', () => {
  const ticks = [
    { value: 0.7, label: '-30%' },
    { value: 1.0, label: '0%' },
    { value: 1.4, label: '+40%' },
  ];

  test('renders label, value badge, baseline marker, and updates on input and tick clicks', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(
      <RangeSlider
        label="Рождаемость"
        value={1.0}
        valueText="0%"
        min={0.7}
        max={1.4}
        step={0.05}
        baseline={1.0}
        ticks={ticks}
        size="full"
        onChange={onChange}
      />
    );

    const slider = screen.getByRole('slider', { name: 'Рождаемость' });
    expect(slider).toHaveAttribute('aria-valuetext', '0%');
    expect(container.querySelector('.range-slider__baseline')).toBeInTheDocument();
    expect(container.querySelector('.range-slider__value')).not.toHaveClass('is-modified');

    fireEvent.change(slider, { target: { value: '1.2' } });
    expect(onChange).toHaveBeenCalledWith(1.2);

    const plusTick = container.querySelectorAll('.range-tick')[2];
    fireEvent.click(plusTick);
    expect(onChange).toHaveBeenCalledWith(1.4);

    rerender(
      <RangeSlider
        label="Рождаемость"
        value={1.2}
        valueText="+20%"
        min={0.7}
        max={1.4}
        step={0.05}
        baseline={1.0}
        ticks={ticks}
        size="compact"
        onChange={onChange}
      />
    );
    expect(container.querySelector('.range-slider')).toHaveClass('range-slider--compact');
    expect(container.querySelector('.range-slider__value')).toHaveClass('is-modified');
    expect(slider).toHaveAttribute('aria-valuetext', '+20%');
  });
});

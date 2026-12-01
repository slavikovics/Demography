import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { CompareBar, buildDistrictNameMap } from './ComparePanel';
import { createT } from './i18n';
import { extractMapTerritoriesFromMessage } from './utils/territoryLinks';

describe('CompareBar & territory links', () => {
  const t = createT('russian');

  test('buildDistrictNameMap maps regionId to localized label', () => {
    const geo = {
      features: [
        { properties: { regionId: 919071, shapeName: 'Minsk', shapeNameRu: 'г. Минск' } },
        { properties: { regionId: 919205, shapeName: 'Glusk', shapeNameRu: 'Глусский район' } },
      ],
    };
    const ru = buildDistrictNameMap(geo, 'russian');
    const en = buildDistrictNameMap(geo, 'english');
    expect(ru.get(919071)).toBe('г. Минск');
    expect(en.get(919205)).toBe('Glusk');
  });

  test('CompareBar disables open with 1 district and enables with 2', () => {
    const names = new Map([[919071, 'г. Минск'], [919205, 'Глусский район']]);
    const onOpen = jest.fn();
    const { rerender } = render(
      <CompareBar
        t={t}
        compareIds={[919071]}
        nameById={names}
        onRemove={() => {}}
        onClear={() => {}}
        onOpen={onOpen}
      />
    );
    expect(screen.getByRole('button', { name: /Сравнить \(1\)/ })).toBeDisabled();

    rerender(
      <CompareBar
        t={t}
        compareIds={[919071, 919205]}
        nameById={names}
        onRemove={() => {}}
        onClear={() => {}}
        onOpen={onOpen}
      />
    );
    const btn = screen.getByRole('button', { name: /Сравнить \(2\)/ });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test('extractMapTerritoriesFromMessage filters to valid map districts and deduplicates', () => {
    const mapNames = new Map([
      [919071, 'г. Минск'],
      [919205, 'Глусский район'],
    ]);
    const message = {
      parts: [
        {
          type: 'tool',
          arguments: { territory_id: 699961, territory_ids: [919071, 919071] },
          preview: '{"rows":[{"id":919205,"name_ru":"Глусский район"},{"id":699961,"name_ru":"Беларусь"}]}',
        },
      ],
    };
    const links = extractMapTerritoriesFromMessage(message, mapNames);
    expect(links).toEqual([
      { id: 919071, name: 'г. Минск' },
      { id: 919205, name: 'Глусский район' },
    ]);
  });
});

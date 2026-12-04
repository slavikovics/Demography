import { buildUrlSearch, parseUrlState } from './urlState';

describe('urlState', () => {
  test('parses valid query parameters and ignores invalid ones', () => {
    const parsed = parseUrlState(
      '?tab=map&indicator=urban_share&year=2025&model=exponential&region=919207&compare=919071,919207,919071,bad,919130,919126,919150&lang=en'
    );
    expect(parsed).toEqual({
      tab: 'map',
      indicator: 'urban_share',
      year: 2025,
      model: 'exponential',
      region: 919207,
      compare: [919071, 919207, 919130, 919126],
      language: 'english',
    });

    const invalid = parseUrlState('?tab=unknown&year=abc&region=-5&lang=de');
    expect(invalid).toEqual({});
  });

  test('serializes map state and omits non-chat params in chat tab', () => {
    const mapQs = buildUrlSearch({
      tab: 'map',
      indicator: 'population',
      year: 2030,
      model: 'prophet',
      region: 919130,
      compare: [919071, 919130],
      language: 'russian',
    });
    expect(mapQs).toBe(
      '?tab=map&indicator=population&year=2030&model=prophet&region=919130&compare=919071%2C919130'
    );
    expect(parseUrlState(mapQs)).toEqual({
      tab: 'map',
      indicator: 'population',
      year: 2030,
      model: 'prophet',
      region: 919130,
      compare: [919071, 919130],
    });

    const chatQs = buildUrlSearch({
      tab: 'chat',
      indicator: 'population',
      year: 2025,
      model: 'prophet',
      region: 919130,
      language: 'english',
    });
    expect(chatQs).toBe('?tab=chat&lang=en');

    const compareQs = buildUrlSearch({
      view: 'compare',
      indicator: 'urban_share',
      year: 2025,
      model: 'exponential',
      compare: [919071, 919130],
    });
    expect(compareQs).toBe('?indicator=urban_share&year=2025&model=exponential&ids=919071%2C919130');
    expect(parseUrlState(compareQs)).toEqual({
      indicator: 'urban_share',
      year: 2025,
      model: 'exponential',
      compare: [919071, 919130],
    });
  });
});

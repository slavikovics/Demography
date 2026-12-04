import { buildRoutePath, parseRoute } from './router';

describe('router', () => {
  test('parses primary, territory, and compare routes', () => {
    expect(parseRoute('/')).toEqual({ view: 'map' });
    expect(parseRoute('/map/')).toEqual({ view: 'map' });
    expect(parseRoute('/table')).toEqual({ view: 'table' });
    expect(parseRoute('/chat')).toEqual({ view: 'chat' });
    expect(parseRoute('/compare')).toEqual({ view: 'compare' });
    expect(parseRoute('/territory/919071')).toEqual({
      view: 'territory',
      territoryId: 919071,
      section: 'overview',
    });
    expect(parseRoute('/territory/919130/scenario')).toEqual({
      view: 'territory',
      territoryId: 919130,
      section: 'scenario',
    });
    expect(parseRoute('/territory/919130/invalid')).toEqual({
      view: 'territory',
      territoryId: 919130,
      section: 'overview',
    });
  });

  test('supports legacy ?tab= query fallback on root path', () => {
    expect(parseRoute('/', '?tab=table&year=2025')).toEqual({ view: 'table' });
    expect(parseRoute('/', '?tab=chat')).toEqual({ view: 'chat' });
    expect(parseRoute('/unknown')).toEqual({ view: 'map' });
  });

  test('builds canonical paths', () => {
    expect(buildRoutePath({ view: 'map' })).toBe('/');
    expect(buildRoutePath({ view: 'table' })).toBe('/table');
    expect(buildRoutePath({ view: 'chat' })).toBe('/chat');
    expect(buildRoutePath({ view: 'compare' })).toBe('/compare');
    expect(buildRoutePath({ view: 'territory', territoryId: 699961, section: 'age' })).toBe(
      '/territory/699961/age'
    );
  });
});

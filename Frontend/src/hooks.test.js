import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useYearlyFetchJson } from './hooks';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('year changes abort in-flight requests and skip intermediate requests', async () => {
  vi.useFakeTimers();
  let resolveFirstBody;
  const firstBody = new Promise((resolve) => { resolveFirstBody = resolve; });
  const latestData = [{ year: 2027 }];
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: true, status: 200, json: () => firstBody })
    .mockResolvedValueOnce({ ok: true, status: 200, json: async () => latestData });
  vi.stubGlobal('fetch', fetchMock);

  const { result, rerender, unmount } = renderHook(
    (year) => useYearlyFetchJson(`/map/summary/?year=${year}`),
    { initialProps: 2025 }
  );
  await act(() => vi.advanceTimersByTimeAsync(150));

  const firstSignal = fetchMock.mock.calls[0][1].signal;
  rerender(2026);
  expect(firstSignal.aborted).toBe(true);
  await act(() => vi.advanceTimersByTimeAsync(100));
  rerender(2027);

  await act(() => vi.advanceTimersByTimeAsync(149));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0]).toBe('/map/summary/?year=2027');

  await act(async () => resolveFirstBody([{ year: 2025 }]));
  expect(result.current.data).toEqual(latestData);

  rerender(2028);
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(150));
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test('a new request renders as loading before its effect runs', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
  const renders = [];
  const { result, rerender } = renderHook((url) => {
    const state = useYearlyFetchJson(url);
    renders.push({ url, loading: state.loading, noData: state.noData });
    return state;
  }, { initialProps: '/first-year' });

  await act(() => vi.advanceTimersByTimeAsync(150));
  expect(result.current.noData).toBe(true);

  rerender('/next-year');
  expect(renders.find(({ url }) => url === '/next-year')).toEqual({
    url: '/next-year',
    loading: true,
    noData: false,
  });
});

/**
 * Lightweight History API router for SPA routes without external dependencies.
 *
 * Supported routes:
 *   /                           -> { view: 'map' }
 *   /map                        -> { view: 'map' }
 *   /table                      -> { view: 'table' }
 *   /chat                       -> { view: 'chat' }
 *   /territory/:id              -> { view: 'territory', territoryId: Number, section: 'overview' }
 *   /territory/:id/:section     -> { view: 'territory', territoryId: Number, section }
 *   /compare                    -> { view: 'compare' }
 */

export const TERRITORY_SECTIONS = ['overview', 'age', 'urban', 'scenario'];
const VALID_SECTIONS = new Set(TERRITORY_SECTIONS);

export function parseRoute(pathname = '/', search = '') {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const parts = cleanPath.split('/').filter(Boolean);

  if (parts[0] === 'table') {
    return { view: 'table' };
  }
  if (parts[0] === 'chat') {
    return { view: 'chat' };
  }
  if (parts[0] === 'compare') {
    return { view: 'compare' };
  }
  if (parts[0] === 'territory' && parts[1] && /^\d+$/.test(parts[1])) {
    const territoryId = Number(parts[1]);
    const rawSection = (parts[2] || 'overview').toLowerCase();
    const section = VALID_SECTIONS.has(rawSection) ? rawSection : 'overview';
    if (Number.isSafeInteger(territoryId) && territoryId > 0) {
      return { view: 'territory', territoryId, section };
    }
  }

  // Legacy query-param fallback (?tab=table | ?tab=chat) when opening root /
  if (parts.length === 0 && search) {
    const params = new URLSearchParams(search);
    const legacyTab = (params.get('tab') || '').trim().toLowerCase();
    if (legacyTab === 'table') return { view: 'table' };
    if (legacyTab === 'chat') return { view: 'chat' };
  }

  return { view: 'map' };
}

export function buildRoutePath(route) {
  if (!route || route.view === 'map') return '/';
  if (route.view === 'table') return '/table';
  if (route.view === 'chat') return '/chat';
  if (route.view === 'compare') return '/compare';
  if (route.view === 'territory' && route.territoryId) {
    const section = VALID_SECTIONS.has(route.section) ? route.section : 'overview';
    return `/territory/${route.territoryId}/${section}`;
  }
  return '/';
}

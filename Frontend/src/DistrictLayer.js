import { memo, useEffect, useMemo, useRef } from 'react';
import { GeoJSON, useMap } from 'react-leaflet';
import { formatNumber, localizeUnit } from './format';

const BASE_STYLE = { color: '#2d3748', weight: 1, fillColor: '#88c', fillOpacity: 0.3 };
const NO_DATA_COLOR = '#cbd5e0';

/**
 * Interactive Belarus district layer.
 * Mounts GeoJSON once and updates styles and hover readout in-place via refs,
 * avoiding full 119-layer remounts, hover bringToFront DOM thrashing, and
 * Leaflet sticky tooltip layout reads.
 */
function DistrictLayer({
  geoJson, language, selectedId, onFeatureSelect, colorOf, values, noData, unit, renderer,
}) {
  const map = useMap();
  const colored = typeof colorOf === 'function';
  const geoJsonRef = useRef(null);
  const prevSelectedIdRef = useRef(null);

  const dataRef = useRef({ language, colored, values, noData, unit, onFeatureSelect });
  dataRef.current = { language, colored, values, noData, unit, onFeatureSelect };

  const styleFor = useMemo(() => (feature) => {
    const isSelected = selectedId !== null && feature.properties.regionId === selectedId;
    let style = BASE_STYLE;

    if (colored) {
      const value = values?.[feature.properties.regionId];
      const color = noData || value === undefined ? NO_DATA_COLOR : colorOf(value);
      style = { ...BASE_STYLE, fillColor: color || NO_DATA_COLOR, fillOpacity: 0.8, weight: 1, color: '#ffffff' };
    }

    return isSelected ? { ...style, color: '#1a365d', weight: 3, fillOpacity: Math.max(style.fillOpacity, 0.6) } : style;
  }, [colored, colorOf, values, noData, selectedId]);

  const styleForRef = useRef(styleFor);
  styleForRef.current = styleFor;

  // Imperatively managed single hover tooltip (zero React re-renders & zero forced layouts on hover)
  const tooltipRef = useRef({
    el: null,
    titleEl: null,
    valueEl: null,
    rafId: null,
    pendingX: 0,
    pendingY: 0,
    containerRect: null,
    hoveredFeature: null,
    hoveredLayer: null,
  });

  const updateTooltipContent = (feature) => {
    const tip = tooltipRef.current;
    if (!tip.el || !feature) return;
    const { language: lang, colored: isColored, values: vals, noData: isNoData, unit: u } = dataRef.current;
    const { shapeName, shapeNameRu, regionId } = feature.properties || {};
    const title = lang === 'russian' && shapeNameRu ? shapeNameRu : shapeName;
    if (!title) {
      tip.el.classList.remove('is-visible');
      return;
    }

    tip.titleEl.textContent = title;
    if (isColored && !isNoData && vals?.[regionId] !== undefined) {
      const unitText = localizeUnit(u, lang);
      tip.valueEl.textContent = `${formatNumber(vals[regionId], lang)}${unitText ? ` ${unitText}` : ''}`;
      tip.valueEl.hidden = false;
    } else {
      tip.valueEl.textContent = '';
      tip.valueEl.hidden = true;
    }
  };

  const scheduleTooltipPosition = (x, y) => {
    const tip = tooltipRef.current;
    tip.pendingX = x;
    tip.pendingY = y;
    if (tip.rafId !== null) return;
    tip.rafId = window.requestAnimationFrame(() => {
      tip.rafId = null;
      if (!tip.el) return;
      const size = map.getSize();
      const clampedX = Math.max(84, Math.min(size.x - 84, tip.pendingX));
      const clampedY = Math.max(54, tip.pendingY);
      tip.el.style.transform = `translate3d(${Math.round(clampedX)}px, ${Math.round(clampedY)}px, 0) translate(-50%, calc(-100% - 14px))`;
    });
  };

  const hideTooltip = () => {
    const tip = tooltipRef.current;
    if (tip.rafId !== null) {
      window.cancelAnimationFrame(tip.rafId);
      tip.rafId = null;
    }
    if (tip.el) tip.el.classList.remove('is-visible');
  };

  useEffect(() => {
    const container = map.getContainer();
    const el = document.createElement('div');
    el.className = 'district-hover-tooltip';
    el.setAttribute('aria-hidden', 'true');

    const titleEl = document.createElement('strong');
    const valueEl = document.createElement('span');
    valueEl.className = 'district-label__value';
    valueEl.hidden = true;

    el.appendChild(titleEl);
    el.appendChild(valueEl);
    container.appendChild(el);

    const tip = tooltipRef.current;
    tip.el = el;
    tip.titleEl = titleEl;
    tip.valueEl = valueEl;

    const refreshRect = () => {
      tip.containerRect = container.getBoundingClientRect();
    };
    refreshRect();

    const onContainerMouseMove = (event) => {
      if (!tip.hoveredFeature) return;
      const rect = tip.containerRect || container.getBoundingClientRect();
      tip.containerRect = rect;
      scheduleTooltipPosition(event.clientX - rect.left, event.clientY - rect.top);
    };

    const onMapMoveOrZoom = () => {
      tip.hoveredFeature = null;
      if (tip.hoveredLayer && tip.hoveredLayer.feature) {
        tip.hoveredLayer.setStyle(styleForRef.current(tip.hoveredLayer.feature));
      }
      tip.hoveredLayer = null;
      hideTooltip();
    };

    container.addEventListener('mousemove', onContainerMouseMove, { passive: true });
    window.addEventListener('resize', refreshRect, { passive: true });
    map.on('movestart zoomstart', onMapMoveOrZoom);
    map.on('resize', refreshRect);

    return () => {
      container.removeEventListener('mousemove', onContainerMouseMove);
      window.removeEventListener('resize', refreshRect);
      map.off('movestart zoomstart', onMapMoveOrZoom);
      map.off('resize', refreshRect);
      hideTooltip();
      el.remove();
      tip.el = null;
      tip.titleEl = null;
      tip.valueEl = null;
      tip.containerRect = null;
    };
  }, [map]);

  useEffect(() => {
    const group = geoJsonRef.current;
    if (!group) return;
    group.setStyle(styleFor);

    // Only bring the selected polygon to front when selection changes (never on hover)
    if (selectedId !== null && selectedId !== prevSelectedIdRef.current) {
      group.eachLayer((layer) => {
        if (layer.feature?.properties?.regionId === selectedId) {
          layer.bringToFront();
        }
      });
    }
    prevSelectedIdRef.current = selectedId;

    // Keep currently hovered district highlighted and its tooltip text fresh across year/metric changes
    const tip = tooltipRef.current;
    if (tip.hoveredLayer && tip.hoveredFeature) {
      tip.hoveredLayer.setStyle({ weight: 2.5, color: '#1a365d', fillOpacity: colored ? 0.95 : 0.7 });
      updateTooltipContent(tip.hoveredFeature);
    }
  }, [styleFor, selectedId, colored, language, values, noData, unit]);

  const onEachFeature = useMemo(() => (feature, layer) => {
    const regionId = feature.properties?.regionId;

    layer.on({
      mouseover: (event) => {
        const tip = tooltipRef.current;
        tip.hoveredFeature = feature;
        tip.hoveredLayer = event.target;
        event.target.setStyle({
          weight: 2.5,
          color: '#1a365d',
          fillOpacity: dataRef.current.colored ? 0.95 : 0.7,
        });
        updateTooltipContent(feature);
        if (event.containerPoint) {
          scheduleTooltipPosition(event.containerPoint.x, event.containerPoint.y);
        }
        if (tip.el && tip.titleEl?.textContent) {
          tip.el.classList.add('is-visible');
        }
      },
      mouseout: (event) => {
        const tip = tooltipRef.current;
        if (tip.hoveredFeature === feature) {
          tip.hoveredFeature = null;
          tip.hoveredLayer = null;
          hideTooltip();
        }
        event.target.setStyle(styleForRef.current(feature));
      },
      click: () => {
        if (regionId) dataRef.current.onFeatureSelect(feature);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  return (
    <GeoJSON
      ref={geoJsonRef}
      data={geoJson}
      style={styleFor}
      onEachFeature={onEachFeature}
      renderer={renderer}
      smoothFactor={1.2}
    />
  );
}

export default memo(DistrictLayer);

import { useEffect, useState } from 'react';
import { Rectangle, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { useI18n } from '../../i18n';
import type { ScoutCell } from '../../lib/scout';
import { describePlace, type Places } from '../../lib/places';

/** Colour ramp for a 0..1 value: dark blue (little) -> teal -> amber -> orange (a lot). */
export function gridColor(v: number | null): string {
  if (v == null) return '#3a4258';
  const stops: [number, number[]][] = [[0, [40, 52, 110]], [0.35, [40, 150, 160]], [0.7, [235, 180, 60]], [1, [235, 110, 50]]];
  const x = Math.max(0, Math.min(1, v));
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i][0]) {
      const [a, ca] = stops[i - 1], [b, cb] = stops[i];
      const t = (x - a) / (b - a);
      return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * t)).join(',')})`;
    }
  }
  return 'rgb(235,110,50)';
}

/**
 * Oman as VEX Scout sees it: the grid of ~27 km cells, each coloured by a value that serves the page's purpose
 * (built-up land for "Check my land", buildings for "Tower siting"). Clicking a cell zooms the map into it; when
 * the map is zoomed in, the grid fades away so a plot or a tower can be placed precisely.
 */
export default function OmanGrid({ cells, cellDeg, valueOf, label, places, hideFrom = 11 }: {
  cells: ScoutCell[]; cellDeg: number; valueOf: (c: ScoutCell) => { v: number | null; text: string }; label: string; places: Places | null; hideFrom?: number;
}) {
  const { t, loc } = useI18n();
  const map = useMap();
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  useEffect(() => setZoom(map.getZoom()), [map]);
  if (zoom >= hideFrom) return null;
  const h = cellDeg / 2;
  const fade = zoom >= hideFrom - 1 ? 0.25 : 0.5;
  return (
    <>
      {cells.map((c) => {
        const { v, text } = valueOf(c);
        const col = gridColor(v);
        return (
          <Rectangle
            key={c.id}
            bounds={[[c.lat - h, c.lon - h], [c.lat + h, c.lon + h]]}
            pathOptions={{ color: col, weight: 0.5, fillColor: col, fillOpacity: fade }}
            eventHandlers={{ click: (e) => { e.originalEvent.stopPropagation(); map.flyToBounds([[c.lat - h, c.lon - h], [c.lat + h, c.lon + h]], { duration: 0.8, padding: [10, 10] }); } }}
            bubblingMouseEvents={false}
          >
            <Tooltip direction="top">
              {places && <><b>{describePlace(places, c.lat, c.lon, t, loc, false)}</b><br /></>}
              {label}: {text}
              <br /><small>{t('grid.clickZoom')}</small>
            </Tooltip>
          </Rectangle>
        );
      })}
    </>
  );
}

/** Zoom the map to a cell when `cell` changes (used when a cell is picked on the drone's radar). */
export function ZoomToCell({ cell, cellDeg }: { cell: ScoutCell | null; cellDeg: number }) {
  const map = useMap();
  useEffect(() => {
    if (!cell) return;
    const h = cellDeg / 2;
    map.flyToBounds([[cell.lat - h, cell.lon - h], [cell.lat + h, cell.lon + h]], { duration: 0.8 });
  }, [cell, cellDeg, map]);
  return null;
}

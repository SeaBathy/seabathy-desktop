// The details shown on the chart for what was clicked: a zone, a ramp, a name, a wreck, a closure.

import * as maplibregl from 'maplibre-gl';
import { el } from './panels.js';

let popup = null;

export function closeMapInfo() {
  popup?.remove();
  popup = null;
}

/** Shows { badge, colour, title, subtitle, lines, link: { label, url }, actions: [{ label, onClick }], fine } at [lngLat]; only title is needed. */
export function showMapInfo(map, lngLat, { badge, colour, title, subtitle, lines = [], link, actions = [], fine }) {
  closeMapInfo();
  const content = el('div', 'navmark-popup map-info');
  if (badge) {
    const tag = el('span', 'map-info-badge', badge);
    tag.style.borderColor = colour;
    content.append(tag);
  }
  content.append(el('b', '', title));
  if (subtitle) content.append(el('div', 'map-info-sub', subtitle));
  for (const line of lines.filter(Boolean)) content.append(el('div', '', line));
  if (link) {
    const a = el('a', 'map-info-link', link.label);
    a.href = link.url;
    a.target = '_blank';
    a.rel = 'noreferrer';
    content.append(a);
  }
  if (actions.length) {
    const buttons = el('div', 'chip-row');
    for (const { label, onClick } of actions) {
      const b = el('button', 'chip', label);
      b.addEventListener('click', onClick);
      buttons.append(b);
    }
    content.append(buttons);
  }
  if (fine) content.append(el('div', 'map-info-fine', fine));
  popup = new maplibregl.Popup({ offset: 12, maxWidth: '320px', focusAfterOpen: false, padding: { top: 60, bottom: 30, left: 8, right: 8 } }).setLngLat(lngLat).setDOMContent(content).addTo(map);
}

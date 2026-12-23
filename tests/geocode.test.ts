/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMapHtml, dedupeResults, fmtCoords, parseNominatim, parseOpenMeteoGeo, parsePinMessage,
} from '../src/engine/geocode.ts';

test('parseNominatim: street address result (live shape, 2026-12-22)', () => {
  const out = parseNominatim([{
    lat: '30.5685071', lon: '-97.8063576', name: 'Building 1',
    display_name: 'Building 1, 10960, East Crystal Falls Parkway, Leander, Williamson County, Texas, 78641, United States',
  }]);
  assert.equal(out.length, 1);
  assert.equal(out[0].label, 'Building 1');
  assert.ok(Math.abs(out[0].lat - 30.5685071) < 1e-9);
  assert.ok(out[0].detail.includes('Leander'));
  assert.equal(out[0].source, 'osm');
});

test('parseNominatim: house-number-first display name joins number + road', () => {
  const out = parseNominatim([{
    lat: '30.75', lon: '-98.68', name: '',
    display_name: '1234, County Road 210, Llano, Llano County, Texas, 78643, United States',
  }]);
  assert.equal(out[0].label, '1234 County Road 210');
});

test('parseNominatim: junk in, empty out', () => {
  assert.deepEqual(parseNominatim(null), []);
  assert.deepEqual(parseNominatim({}), []);
  assert.deepEqual(parseNominatim([{ lat: 'x', lon: 'y', display_name: 'Nowhere' }]), []);
  assert.deepEqual(parseNominatim([{ lat: '999', lon: '0', display_name: 'Off planet' }]), []);
});

test('parseOpenMeteoGeo: place result (live shape, 2026-12-22)', () => {
  const out = parseOpenMeteoGeo({
    results: [{
      name: 'Leander', latitude: 30.57881, longitude: -97.85307,
      admin1: 'Texas', admin2: 'Williamson', country: 'United States',
    }],
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].label, 'Leander');
  assert.equal(out[0].detail, 'Williamson, Texas, United States');
  assert.equal(out[0].source, 'open-meteo');
  assert.deepEqual(parseOpenMeteoGeo({ generationtime_ms: 0.1 }), []);
  assert.deepEqual(parseOpenMeteoGeo(null), []);
});

test('dedupeResults: collapses same-address buildings, keeps distinct spots', () => {
  const out = dedupeResults([
    { label: 'Building 1', detail: '', lat: 30.56851, lon: -97.80636, source: 'osm' },
    { label: 'Building 2', detail: '', lat: 30.56784, lon: -97.80610, source: 'osm' },
    { label: 'Llano', detail: '', lat: 30.759, lon: -98.676, source: 'osm' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[1].label, 'Llano');
});

test('fmtCoords: hemisphere letters', () => {
  assert.equal(fmtCoords(30.57881, -97.85307), '30.57881° N, 97.85307° W');
  assert.equal(fmtCoords(-33.86, 151.21), '33.86000° S, 151.21000° E');
});

test('buildMapHtml: satellite default, streets toggle, attribution, pin channel', () => {
  const html = buildMapHtml({ lat: 30.57881, lon: -97.85307 }, 15);
  assert.ok(html.includes('World_Imagery'));
  assert.ok(html.includes('tile.openstreetmap.org'));
  assert.ok(html.includes('Esri, Maxar, Earthstar Geographics'));
  assert.ok(html.includes('OpenStreetMap contributors'));
  assert.ok(html.includes('ReactNativeWebView'));
  assert.ok(html.includes('[30.578810, -97.853070]'));
  assert.ok(html.includes('draggable: true'));
});

test('parsePinMessage: accepts pin, rejects junk', () => {
  assert.deepEqual(
    parsePinMessage(JSON.stringify({ type: 'pin', lat: 30.5, lon: -97.8 })),
    { lat: 30.5, lon: -97.8 },
  );
  assert.equal(parsePinMessage('not json'), null);
  assert.equal(parsePinMessage(JSON.stringify({ type: 'other', lat: 1, lon: 2 })), null);
  assert.equal(parsePinMessage(JSON.stringify({ type: 'pin', lat: 999, lon: 2 })), null);
});

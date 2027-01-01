import { describe, it, expect } from 'vitest';
import { VIEWS, DEFAULT_VIEW, streamLook, layerOn } from '../src/views.js';

describe('map views', () => {
  it('offers rules, conditions and access, opening on conditions', () => {
    expect(VIEWS.map((v) => v.id)).toEqual(['rules', 'conditions', 'access']);
    expect(DEFAULT_VIEW).toBe('conditions');
  });

  it('colours streams by regulation in the rules view', () => {
    expect(streamLook('rules', 'standard', 'good').color).toBe('#0a67c2');
    expect(streamLook('rules', 'special', 'unknown').color).toBe('#d9480f');
    expect(streamLook('rules', 'delayed-harvest', 'high').color).toBe('#8e24aa');
  });

  it('colours streams by how they are fishing in the conditions view, whatever their rules', () => {
    expect(streamLook('conditions', 'delayed-harvest', 'good').color).toBe('#1e7b34');
    expect(streamLook('conditions', 'standard', 'low').color).toBe('#b45309');
    expect(streamLook('conditions', 'standard', 'high').color).toBe('#b45309');
    expect(streamLook('conditions', 'special', 'warm').color).toBe('#b91c1c');
    expect(streamLook('conditions', 'standard', 'unknown').color).toBe('#6b7771');
  });

  it('draws every stream thin and blue in the access view', () => {
    const a = streamLook('access', 'delayed-harvest', 'good');
    expect(a.color).toBe('#0a67c2');
    expect(a.weightScale).toBeLessThan(1);
    expect(streamLook('rules', 'standard', 'good').weightScale).toBe(1);
  });

  it('keeps the chosen layers in the rules and conditions views', () => {
    const prefs = { roads: false, gauges: true, land: false };
    expect(layerOn('rules', 'roads', prefs)).toBe(false);
    expect(layerOn('conditions', 'gauges', prefs)).toBe(true);
    expect(layerOn('conditions', 'land', prefs)).toBe(false);
  });

  it('shows land, roads, trails and access points in the access view, and hides gauges and stocking', () => {
    const prefs = { roads: false, closedRoads: false, trails: false, land: false, access: false, gauges: true, stocked: true, pins: true, streams: true };
    for (const id of ['roads', 'closedRoads', 'trails', 'land', 'access']) expect(layerOn('access', id, prefs)).toBe(true);
    expect(layerOn('access', 'gauges', prefs)).toBe(false);
    expect(layerOn('access', 'stocked', prefs)).toBe(false);
    expect(layerOn('access', 'pins', prefs)).toBe(true);
    expect(layerOn('access', 'streams', { streams: false })).toBe(false);
  });
});

import { describe, it, expect } from 'vitest';
import { createPinStore } from '../src/pins.js';

function memoryStorage() {
  /** @type {Map<string, string>} */
  const m = new Map();
  return {
    getItem: (/** @type {string} */ k) => m.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void m.set(k, v),
    removeItem: (/** @type {string} */ k) => void m.delete(k),
  };
}

describe('pins', () => {
  it('saves a pin with its type, note and date and lists it back', () => {
    const pins = createPinStore(memoryStorage());
    const pin = pins.add({ lat: 34.7, lon: -83.73, type: 'parking', note: 'Gravel pull-off' }, new Date('2026-12-24T15:00:00Z'));
    expect(pins.list()).toEqual([{ id: pin.id, lat: 34.7, lon: -83.73, type: 'parking', note: 'Gravel pull-off', date: '2026-12-24T15:00:00.000Z' }]);
  });

  it('keeps pins across app restarts', () => {
    const storage = memoryStorage();
    createPinStore(storage).add({ lat: 34.7, lon: -83.73, type: 'hazard', note: 'Slick ledge' });
    expect(createPinStore(storage).list().map((p) => p.note)).toEqual(['Slick ledge']);
  });

  it('edits and deletes a pin', () => {
    const pins = createPinStore(memoryStorage());
    const a = pins.add({ lat: 1, lon: 2, type: 'other', note: 'a' });
    const b = pins.add({ lat: 3, lon: 4, type: 'other', note: 'b' });
    pins.update(a.id, { note: 'changed', type: 'good-water' });
    pins.remove(b.id);
    expect(pins.list()).toMatchObject([{ id: a.id, note: 'changed', type: 'good-water', lat: 1, lon: 2 }]);
  });

  it('restores a backup onto a fresh phone', () => {
    const old = createPinStore(memoryStorage());
    old.add({ lat: 34.7, lon: -83.73, type: 'access', note: 'Trail to river' });
    old.add({ lat: 34.8, lon: -84.1, type: 'good-water', note: 'Long run' });
    const fresh = createPinStore(memoryStorage());
    expect(fresh.restore(old.backup())).toBe(2);
    expect(fresh.list()).toEqual(old.list());
  });

  it('restoring the same backup twice does not duplicate pins', () => {
    const pins = createPinStore(memoryStorage());
    pins.add({ lat: 34.7, lon: -83.73, type: 'access', note: 'Trail to river' });
    const backup = pins.backup();
    expect(pins.restore(backup)).toBe(0);
    expect(pins.list()).toHaveLength(1);
  });

  it('rejects a file that is not a pin backup and keeps existing pins', () => {
    const pins = createPinStore(memoryStorage());
    pins.add({ lat: 1, lon: 2, type: 'other', note: 'keep me' });
    expect(() => pins.restore('not json')).toThrow();
    expect(() => pins.restore('{"hello":1}')).toThrow();
    expect(pins.list()).toHaveLength(1);
  });

  it('survives storage that holds rubbish', () => {
    const storage = memoryStorage();
    storage.setItem('ga-trout-pins', '{broken');
    expect(createPinStore(storage).list()).toEqual([]);
  });
});

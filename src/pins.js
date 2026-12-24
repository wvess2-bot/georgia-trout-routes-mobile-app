// Pins: the angler's own saved spots, kept on the phone.

/**
 * @typedef {'parking'|'access'|'good-water'|'hazard'|'other'} PinType
 * @typedef {Object} Pin
 * @property {string} id
 * @property {number} lat
 * @property {number} lon
 * @property {PinType} type
 * @property {string} note
 * @property {string} date  ISO time the pin was made
 * @typedef {{getItem(k: string): string|null, setItem(k: string, v: string): void, removeItem(k: string): void}} KeyValueStore
 */

/** @type {{id: PinType, label: string, color: string}[]} */
export const PIN_TYPES = [
  { id: 'parking', label: 'Parking', color: '#3b6fd4' },
  { id: 'access', label: 'Access point', color: '#2e8b57' },
  { id: 'good-water', label: 'Good water', color: '#0e9aa7' },
  { id: 'hazard', label: 'Hazard', color: '#d1432f' },
  { id: 'other', label: 'Other', color: '#6b6b6b' },
];

const KEY = 'ga-trout-pins';
const BACKUP_KIND = 'ga-trout-pins-backup';
const TYPE_IDS = new Set(PIN_TYPES.map((t) => t.id));

/** @param {any} p @returns {p is Pin} */
function isPin(p) {
  return !!p && typeof p.id === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon)
    && TYPE_IDS.has(p.type) && typeof p.note === 'string' && typeof p.date === 'string';
}

let counter = 0;
/** @param {Date} now */
const newId = (now) => `${now.getTime().toString(36)}-${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** @param {KeyValueStore} storage */
export function createPinStore(storage) {
  /** @returns {Pin[]} */
  function load() {
    try {
      const parsed = JSON.parse(storage.getItem(KEY) ?? '[]');
      return Array.isArray(parsed) ? parsed.filter(isPin) : [];
    } catch {
      return [];
    }
  }
  /** @param {Pin[]} pins */
  const save = (pins) => storage.setItem(KEY, JSON.stringify(pins));

  return {
    /** @returns {Pin[]} */
    list: () => load(),

    /**
     * @param {{lat: number, lon: number, type: PinType, note: string}} input
     * @param {Date} [now]
     * @returns {Pin}
     */
    add(input, now = new Date()) {
      /** @type {Pin} */
      const pin = { id: newId(now), lat: input.lat, lon: input.lon, type: input.type, note: input.note, date: now.toISOString() };
      save([...load(), pin]);
      return pin;
    },

    /** @param {string} id @param {{type?: PinType, note?: string}} changes */
    update(id, changes) {
      save(load().map((p) => (p.id === id ? { ...p, type: changes.type ?? p.type, note: changes.note ?? p.note } : p)));
    },

    /** @param {string} id */
    remove(id) {
      save(load().filter((p) => p.id !== id));
    },

    /** @returns {string} the backup file's contents */
    backup: () => JSON.stringify({ kind: BACKUP_KIND, version: 1, pins: load() }, null, 2),

    /**
     * Adds the pins in a backup that are not already on the phone.
     * @param {string} text  a backup file's contents
     * @returns {number} how many pins were added
     */
    restore(text) {
      let parsed;
      try { parsed = JSON.parse(text); } catch { throw new Error('That file is not a pin backup.'); }
      if (parsed?.kind !== BACKUP_KIND || !Array.isArray(parsed.pins)) throw new Error('That file is not a pin backup.');
      const current = load();
      const have = new Set(current.map((p) => p.id));
      const incoming = parsed.pins.filter((/** @type {any} */ p) => isPin(p) && !have.has(p.id));
      save([...current, ...incoming]);
      return incoming.length;
    },
  };
}

import { describe, it, expect } from 'vitest';
import { createNotes } from '../src/notes.js';

const data = {
  compiled: '2026-12-30',
  notes: [
    { name: 'Rock Creek', basin: 'Tennessee', bullets: ['Stocked creek beside the federal hatchery.'], sources: [{ title: 'DNR', url: 'https://georgiawildlife.com/fishing/trout', year: 2026 }, { title: 'Old article', url: 'https://example.org/a', year: 2010 }, { title: 'Undated', url: 'https://example.org/b', year: null }] },
    { name: 'Smith Creek', basin: 'Chattahoochee', bullets: ['Delayed-harvest water below Unicoi Lake.'], sources: [] },
  ],
};

describe('stream notes', () => {
  const notes = createNotes(data);

  it('finds the notes for a stream by its name and basin', () => {
    expect(notes.for('Smith Creek', 'Chattahoochee')?.bullets).toEqual(['Delayed-harvest water below Unicoi Lake.']);
  });

  it('does not give one Rock Creek the notes of another in a different basin', () => {
    expect(notes.for('Rock Creek', 'Tennessee')).not.toBeNull();
    expect(notes.for('Rock Creek', 'Coosa')).toBeNull();
    expect(notes.for('Rock Creek Trib', 'Tennessee')).toBeNull();
  });

  it('lists sources newest first, undated last, and says when the notes were compiled', () => {
    const n = notes.for('Rock Creek', 'Tennessee');
    expect(n?.sources.map((s) => s.year)).toEqual([2026, 2010, null]);
    expect(n?.compiled).toBe('2026-12-30');
  });

  it('drops a source whose link is not a web address', () => {
    const odd = createNotes({ compiled: '2026-12-30', notes: [{ name: 'X Creek', basin: 'Coosa', bullets: ['b'], sources: [{ title: 'bad', url: 'javascript:alert(1)', year: 2025 }] }] });
    expect(odd.for('X Creek', 'Coosa')?.sources).toEqual([]);
  });

  it('says whether each source was read in full or only seen as a search summary', () => {
    const mixed = createNotes({ compiled: '2026-12-30', notes: [{ name: 'X Creek', basin: 'Coosa', bullets: ['b'], sources: [{ title: 'read', url: 'https://a.example/1', year: 2026, opened: true }, { title: 'summary', url: 'https://a.example/2', year: 2025, opened: false }, { title: 'old file', url: 'https://a.example/3', year: 2024 }] }] });
    expect(mixed.for('X Creek', 'Coosa')?.sources.map((s) => s.opened)).toEqual([true, false, false]);
  });

  it('marks a little-known creek', () => {
    const q = createNotes({ compiled: '2026-12-30', notes: [{ name: 'Sea Creek', basin: 'Tennessee', quiet: true, bullets: ['b'], sources: [] }, { name: 'Y Creek', basin: 'Coosa', bullets: ['b'], sources: [] }] });
    expect(q.for('Sea Creek', 'Tennessee')?.quiet).toBe(true);
    expect(q.for('Y Creek', 'Coosa')?.quiet).toBe(false);
  });

  it('copes with no notes file', () => {
    expect(createNotes(null).for('Smith Creek', 'Chattahoochee')).toBeNull();
  });
});

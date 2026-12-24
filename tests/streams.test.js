import { describe, it, expect } from 'vitest';
import { streamDetails } from '../src/streams.js';

// Records below are copied from Georgia DNR's Trout_Stream layer (2026-12-24). RegsText is the wording
// DNR's Special_Regulations layer gives for the same stretch, as the snapshot merges it in.
describe('stream details', () => {
  it('describes an ordinary trout stream with no special regulation', () => {
    const d = streamDetails({ Name: 'Allen Creek', Basin: 'Coosa', Spec_Reg: 'No', Regs: 'None', Delay_har: 'No', Hvy_stock: 'No' });
    expect(d).toEqual({
      name: 'Allen Creek', basin: 'Coosa', kind: 'standard',
      specialRegulation: false, delayedHarvest: false, heavilyStocked: false,
      regulationText: null, regulationLink: null,
    });
  });

  it('carries DNR regulation text for a special-regulation stream', () => {
    const d = streamDetails({ Name: 'Jones Creek', Basin: 'Coosa', Spec_Reg: 'Yes', Regs: 'http://www.eregulations.com/georgia/fishing/trout-fishing/', RegsText: 'Artificial lures only', Delay_har: 'No', Hvy_stock: 'No' });
    expect(d.kind).toBe('special');
    expect(d.specialRegulation).toBe(true);
    expect(d.regulationText).toBe('Artificial lures only');
    expect(d.regulationLink).toBe('http://www.eregulations.com/georgia/fishing/trout-fishing/');
  });

  it('gives only the link when DNR supplies no wording, for delayed-harvest water', () => {
    const d = streamDetails({ Name: 'Smith Creek', Basin: 'Chattahoochee', Spec_Reg: 'Yes', Regs: 'http://www.eregulations.com/georgia/fishing/trout-fishing/', Delay_har: 'Yes', Hvy_stock: 'Yes' });
    expect(d.kind).toBe('delayed-harvest');
    expect(d.delayedHarvest).toBe(true);
    expect(d.heavilyStocked).toBe(true);
    expect(d.regulationText).toBeNull();
    expect(d.regulationLink).toBe('http://www.eregulations.com/georgia/fishing/trout-fishing/');
  });

  it('copes with the blank values the feed uses for missing data', () => {
    const d = streamDetails({ Name: ' ', Basin: ' ', Spec_Reg: ' ', Regs: ' ', Delay_har: ' ', Hvy_stock: ' ' });
    expect(d.name).toBe('Unnamed trout stream');
    expect(d.basin).toBeNull();
    expect(d.kind).toBe('standard');
    expect(d.regulationText).toBeNull();
  });
});

// Stream details: turns a Georgia DNR Trout_Stream record into what the stream tap shows.

/**
 * @typedef {Object} StreamDetails
 * @property {string} name
 * @property {string|null} basin
 * @property {'standard'|'special'|'delayed-harvest'} kind
 * @property {boolean} specialRegulation
 * @property {boolean} delayedHarvest
 * @property {boolean} heavilyStocked
 * @property {string|null} regulationText  DNR's wording, unchanged
 * @property {string|null} regulationLink
 */

/** @param {unknown} v */
const text = (v) => (typeof v === 'string' ? v.trim() : '');
/** @param {unknown} v */
const yes = (v) => text(v).toLowerCase() === 'yes';

/**
 * @param {Record<string, unknown>} props
 * @returns {StreamDetails}
 */
export function streamDetails(props) {
  // Regs holds a link or "None" in the Trout_Stream layer; RegsText is DNR's wording, merged in
  // from its Special_Regulations layer by the snapshot.
  const values = [text(props.RegsText), text(props.Regs)].filter((v) => v !== '' && v.toLowerCase() !== 'none');
  const isLink = (/** @type {string} */ v) => /^https?:\/\//i.test(v);
  const delayedHarvest = yes(props.Delay_har);
  const specialRegulation = yes(props.Spec_Reg);
  return {
    name: text(props.Name) || 'Unnamed trout stream',
    basin: text(props.Basin) || null,
    kind: delayedHarvest ? 'delayed-harvest' : specialRegulation ? 'special' : 'standard',
    specialRegulation,
    delayedHarvest,
    heavilyStocked: yes(props.Hvy_stock),
    regulationText: values.find((v) => !isLink(v)) ?? null,
    regulationLink: values.find(isLink) ?? null,
  };
}

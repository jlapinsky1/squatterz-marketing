import { describe, it, expect } from 'vitest';
import { junkBookingFields } from '../../netlify/functions/_shared/rivetEstimate.js';

describe('junk booking fields', () => {
  it('maps an upstairs apartment cleanout with a couch', () => {
    const fields = junkBookingFields({
      description: 'Apartment / Unit Cleanout - couch in the upstairs bedroom',
      accessNotes: 'one flight of stairs, no elevator',
    });
    expect(fields.quantity).toBe('Whole house / cleanout');
    expect(fields.accessType).toBe('upstairs');
    expect(fields.stairs).toBe('one_flight');
    expect(fields.elevator).toBe('no');
    expect(fields.detectedItems.map((item) => item.item)).toContain('couch');
  });

  it('does not invent stairs or a load size when the notes do not say', () => {
    const fields = junkBookingFields({ description: 'Please come look' });
    expect(fields.quantity).toBeNull();
    expect(fields.accessType).toBeNull();
    expect(fields.stairs).toBeNull();
  });
});

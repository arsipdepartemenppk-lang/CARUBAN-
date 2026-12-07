import { describe, expect, it } from 'vitest';
import {
  haversineDistanceMeters,
  formatIndonesianOsrmStep,
  buildDirectFallbackRoute,
} from '../routeHelpers';

describe('routeHelpers', () => {
  it('computes accurate Haversine distance between Sumber and Weru', () => {
    const meters = haversineDistanceMeters(-6.7604, 108.4774, -6.7061, 108.5015);
    expect(meters).toBeGreaterThan(6000);
    expect(meters).toBeLessThan(7200);
  });

  it('translates OSRM maneuvers into natural Indonesian turn-by-turn directions', () => {
    const depart = formatIndonesianOsrmStep(
      { maneuver: { type: 'depart', location: [108.4774, -6.7604] }, name: 'Jl. R. Dewi Sartika', distance: 120, duration: 15 },
      0,
      4,
      'PAC Palimanan'
    );
    expect(depart.instruction).toBe('Mulai perjalanan menuju Jl. R. Dewi Sartika');
    expect(depart.location).toEqual([-6.7604, 108.4774]);

    const turnLeft = formatIndonesianOsrmStep(
      { maneuver: { type: 'turn', modifier: 'left', location: [108.48, -6.75] }, name: 'Jl. Tuparev', distance: 350, duration: 40 },
      1,
      4,
      'PAC Palimanan'
    );
    expect(turnLeft.instruction).toBe('Belok kiri ke Jl. Tuparev');

    const roundabout = formatIndonesianOsrmStep(
      { maneuver: { type: 'roundabout', exit: 2, location: [108.49, -6.74] }, name: 'Jl. Brigjen Dharsono', distance: 80, duration: 12 },
      2,
      4,
      'PAC Palimanan'
    );
    expect(roundabout.instruction).toContain('keluar ke-2');

    const arrive = formatIndonesianOsrmStep(
      { maneuver: { type: 'arrive', location: [108.43, -6.71] }, name: '', distance: 0, duration: 0 },
      3,
      4,
      'PAC Palimanan'
    );
    expect(arrive.instruction).toBe('Tiba di PAC Palimanan');
  });

  it('builds deterministic direct fallback route with realistic duration per travel mode', () => {
    const driving = buildDirectFallbackRoute(-6.7604, 108.4774, -6.7061, 108.5015, 'driving', 'Tujuan A');
    const walking = buildDirectFallbackRoute(-6.7604, 108.4774, -6.7061, 108.5015, 'walking', 'Tujuan A');

    expect(driving.fallback).toBe(true);
    expect(driving.coordinates).toHaveLength(2);
    expect(driving.steps[0].instruction).toContain('Tujuan A');
    expect(walking.durationSeconds).toBeGreaterThan(driving.durationSeconds);
  });
});

import { describe, it, expect } from 'vitest';
import {
  buildGeocodeCandidates,
  classifyNominatimResultPrecision,
  classifyPhotonPrecision,
  deduplicateGeoResults,
  formatPhotonDisplayName,
  isMatchingGeoCandidate,
  scoreGeoResult,
  type GeocodePlaceResult,
} from '../geocodeHelpers';

describe('geocodeHelpers', () => {
  it('orders granular address/street/village candidates strictly before kecamatan fallback', () => {
    const candidates = buildGeocodeCandidates({
      address: 'Jl. Pengayoman No. 09 (Depan MAN 1 Cirebon), Desa Weru Kidul, Kec. Weru',
      kecamatan: 'Weru',
    });

    expect(candidates.length).toBeGreaterThan(2);
    expect(candidates[0].precision).toBe('address');
    expect(candidates[0].query.toLowerCase()).toContain('pengayoman');

    const last = candidates[candidates.length - 1];
    expect(last.precision).toBe('kecamatan');
    expect(last.query.toLowerCase()).toContain('weru');

    const kecIndex = candidates.findIndex((c) => c.precision === 'kecamatan');
    expect(kecIndex).toBe(candidates.length - 1);
  });

  it('preserves village without "Desa" prefix and parenthetical landmarks', () => {
    const candidates = buildGeocodeCandidates({
      address: 'Blok Pahing RT 02 RW 01, Tukmudal, Kec. Sumber (Dekat Pondok Pesantren Buntet)',
      kecamatan: 'Sumber',
    });

    const queries = candidates.map((c) => c.query.toLowerCase());
    expect(queries.some((q) => q.includes('tukmudal'))).toBe(true);
    expect(queries.some((q) => q.includes('pondok pesantren buntet'))).toBe(true);
    expect(candidates[candidates.length - 1].precision).toBe('kecamatan');
  });

  it('preserves explicit Kota Cirebon or external city context without forcing Kabupaten Cirebon', () => {
    const candidates = buildGeocodeCandidates({
      address: 'Jl. Perjuangan No. 10, Kesambi, Kota Cirebon',
    });

    expect(candidates[0].precision).toBe('address');
    expect(candidates[0].query).toContain('Kota Cirebon');
    expect(candidates[0].query).not.toContain('Kabupaten Cirebon');
  });

  it('classifies Nominatim administrative district results as kecamatan and streets/POIs as address', () => {
    expect(
      classifyNominatimResultPrecision(
        { class: 'boundary', type: 'administrative', addresstype: 'subdistrict' },
        'address'
      )
    ).toBe('kecamatan');

    expect(
      classifyNominatimResultPrecision(
        { class: 'boundary', type: 'administrative', addresstype: 'village' },
        'address'
      )
    ).toBe('village');

    expect(
      classifyNominatimResultPrecision(
        { class: 'highway', type: 'secondary', addresstype: 'road' },
        'address'
      )
    ).toBe('address');
  });

  it('formats Photon display names and classifies precision accurately', () => {
    const name = formatPhotonDisplayName({
      name: 'MAN 1 Cirebon',
      street: 'Jalan Pengayoman',
      housenumber: '9',
      locality: 'Weru Kidul',
      city: 'Weru',
      state: 'Jawa Barat',
    });
    expect(name).toContain('MAN 1 Cirebon');
    expect(name).toContain('Jalan Pengayoman No. 9');
    expect(classifyPhotonPrecision({ osm_value: 'school', type: 'house' })).toBe('address');
    expect(classifyPhotonPrecision({ osm_value: 'village', type: 'locality' })).toBe('village');
    expect(classifyPhotonPrecision({ osm_value: 'administrative', type: 'district' })).toBe('kecamatan');
  });

  it('prefers address-level results over kecamatan centroids and deduplicates close points', () => {
    const context = {
      rawAddress: 'Jl. Tuparev, Kedawung, Cirebon',
      cleanKec: 'Kedawung',
      extractedVillage: '',
    };

    const streetResult: GeocodePlaceResult = {
      lat: -6.7115,
      lng: 108.5322,
      displayName: 'Jalan Tuparev, Kedawung, Kabupaten Cirebon, Jawa Barat',
      precision: 'address',
      source: 'nominatim',
    };
    const kecResult: GeocodePlaceResult = {
      lat: -6.715,
      lng: 108.535,
      displayName: 'Kedawung, Kabupaten Cirebon, Jawa Barat',
      precision: 'kecamatan',
      source: 'nominatim',
    };

    expect(isMatchingGeoCandidate(streetResult, context)).toBe(true);
    expect(scoreGeoResult(streetResult, context)).toBeGreaterThan(scoreGeoResult(kecResult, context));

    const deduped = deduplicateGeoResults([
      streetResult,
      { ...streetResult, lat: -6.7116, lng: 108.5323, source: 'photon' },
      kecResult,
    ]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].precision).toBe('address');
  });
});

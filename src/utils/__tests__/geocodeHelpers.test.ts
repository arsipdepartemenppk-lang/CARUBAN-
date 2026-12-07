import { describe, it, expect } from 'vitest';
import {
  buildGeocodeCandidates,
  classifyNominatimResultPrecision,
  classifyPhotonPrecision,
  deduplicateGeoResults,
  extractGeocodeTokens,
  formatNominatimDisplayName,
  formatPhotonDisplayName,
  hasDetailedAddressTokens,
  isMatchingGeoCandidate,
  scoreGeoResult,
  stripAdministrativeNoise,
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

  it('extracts RT/RW, Blok, No. rumah, Jalan/Gang, Desa, Kecamatan, and non-parenthetical Patokan cleanly', () => {
    const fullAddr =
      'Jl. Ki Ageng Tepak No. 14, Blok Pahing, RT 002/RW 001, Desa Sende, Kec. Arjawinangun, patokan depan Masjid Baiturrahman';
    const tokens = extractGeocodeTokens({ address: fullAddr });

    expect(tokens.streetOnly).toBe('Jalan Ki Ageng Tepak');
    expect(tokens.blokOrDusun).toBe('Blok Pahing');
    expect(tokens.extractedVillage).toBe('Sende');
    expect(tokens.cleanKec).toBe('Arjawinangun');
    expect(tokens.landmarks).toContain('Masjid Baiturrahman');
    expect(tokens.anchorCoords).not.toBeNull();
    expect(hasDetailedAddressTokens(fullAddr)).toBe(true);

    const cleaned = stripAdministrativeNoise(fullAddr);
    expect(cleaned.toLowerCase()).not.toContain('rt');
    expect(cleaned.toLowerCase()).not.toContain('rw');
    expect(cleaned.toLowerCase()).not.toContain('patokan');
    expect(cleaned.toLowerCase()).not.toContain('blok pahing');
    expect(cleaned.toLowerCase()).toContain('jalan ki ageng tepak');
    expect(cleaned.toLowerCase()).toContain('sende');

    const candidates = buildGeocodeCandidates({ address: fullAddr });
    const queries = candidates.map((c) => c.query.toLowerCase());
    expect(queries.some((q) => q.includes('masjid baiturrahman') && q.includes('sende'))).toBe(true);
    expect(queries.some((q) => q === 'sende, kabupaten cirebon, jawa barat, indonesia')).toBe(true);
  });

  it('supports Gang, numeric Blok, and No. Rumah variants cleanly', () => {
    const tokens = extractGeocodeTokens({
      address: 'Gg. Melati No. Rumah 5B Blok A2 RT 03 RW 04 Desa Cempaka Kec. Talun patokan sebelah SDN 1 Cempaka',
    });
    expect(tokens.gangOnly).toBe('Gang Melati');
    expect(tokens.extractedVillage).toBe('Cempaka');
    expect(tokens.cleanKec).toBe('Talun');
    expect(tokens.landmarks).toContain('SDN 1 Cempaka');
    expect(tokens.blokOrDusun).toBe(''); // Blok A2 is numeric lot code, not hamlet name
  });

  it('preserves explicit Kota Cirebon or external city context without forcing Kabupaten Cirebon', () => {
    const candidates = buildGeocodeCandidates({
      address: 'Jl. Perjuangan No. 10, Kesambi, Kota Cirebon',
    });

    expect(candidates[0].precision).toBe('address');
    expect(candidates[0].query).toContain('Kota Cirebon');
    expect(candidates[0].query).not.toContain('Kabupaten Cirebon');
  });

  it('rejects far-away false matches outside target kecamatan radius and ranks closer villages higher', () => {
    const context = {
      rawAddress: 'Blok 03 RT 02 RW 01 Desa Cempaka, Kec. Talun',
      cleanKec: 'Talun',
      extractedVillage: 'Cempaka',
    };

    // Real Cempaka in Talun (~2.2 km from Talun center)
    const cempakaTalun: GeocodePlaceResult = {
      lat: -6.7445,
      lng: 108.512,
      displayName: 'Cempaka, Kabupaten Cirebon, Jawa Barat',
      precision: 'village',
      source: 'nominatim',
    };
    // Homonym Cempaka in Plumbon/Dukupuntang (~6.0 km from Talun center)
    const cempakaPlumbon: GeocodePlaceResult = {
      lat: -6.7428,
      lng: 108.4702,
      displayName: 'Cempaka, Kabupaten Cirebon, Jawa Barat',
      precision: 'village',
      source: 'nominatim',
    };
    // False match in Indramayu (~45 km away)
    const falseFarMatch: GeocodePlaceResult = {
      lat: -6.3264,
      lng: 108.32,
      displayName: 'Jalan Cempaka, Indramayu, Jawa Barat',
      precision: 'address',
      source: 'photon',
    };

    expect(isMatchingGeoCandidate(cempakaTalun, context)).toBe(true);
    expect(isMatchingGeoCandidate(falseFarMatch, context)).toBe(false);
    expect(scoreGeoResult(cempakaTalun, context)).toBeGreaterThan(scoreGeoResult(cempakaPlumbon, context));
  });

  it('demotes unrelated highways that do not match requested village/street/landmark tokens', () => {
    const tokens = extractGeocodeTokens({
      address: 'Blok Pahing RT 02 RW 01, Desa Sende, Kec. Arjawinangun',
    });

    const unrelatedTrunk: GeocodePlaceResult = {
      lat: -6.6649,
      lng: 108.4178,
      displayName: 'Jalan Raya Indramayu - Cirebon, Arjawinangun, Kabupaten Cirebon, Jawa Barat',
      precision: 'address',
      source: 'nominatim',
    };
    const exactVillage: GeocodePlaceResult = {
      lat: -6.6672,
      lng: 108.4301,
      displayName: 'Sende, Kabupaten Cirebon, Jawa Barat',
      precision: 'village',
      source: 'nominatim',
    };

    expect(scoreGeoResult(exactVillage, tokens)).toBeGreaterThan(scoreGeoResult(unrelatedTrunk, tokens));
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

  it('formats Photon and Nominatim display names and classifies precision accurately', () => {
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

    const nomName = formatNominatimDisplayName({
      name: 'Masjid Baiturrahman',
      address: {
        road: 'Jalan Raya Sende',
        village: 'Sende',
        municipality: 'Arjawinangun',
        county: 'Kabupaten Cirebon',
        state: 'Jawa Barat',
      },
    });
    expect(nomName).toContain('Masjid Baiturrahman');
    expect(nomName).toContain('Kec. Arjawinangun');
  });

  it('prefers address-level results over kecamatan centroids and deduplicates close points', () => {
    const context = {
      rawAddress: 'Jl. Tuparev, Kedawung, Cirebon',
      cleanKec: 'Kedawung',
      extractedVillage: '',
      streetOnly: 'Jalan Tuparev',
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

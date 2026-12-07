import { describe, it, expect } from 'vitest';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  extractKecamatanFromText,
  extractPrimaryAddressSegment,
  getKecamatanBaseCoords,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  resolveEntityCoordinates,
} from '../coordinateSync';
import { SHARED_PC_COORDS, SHARED_PC_SECRETARIAT_ADDRESS } from '../../constants/zones';

describe('coordinateSync utilities', () => {
  it('validates lat/lng ranges and filters out zero or non-finite values', () => {
    expect(isValidLatLng(-6.75, 108.5)).toBe(true);
    expect(isValidLatLng(0, 0)).toBe(false);
    expect(isValidLatLng(91, 108.5)).toBe(false);
    expect(isValidLatLng(-6.75, 181)).toBe(false);
    expect(isValidLatLng(undefined, 108.5)).toBe(false);
  });

  it('detects default Cirebon City placeholder coordinates', () => {
    expect(isDefaultCirebonPlaceholder(DEFAULT_CIREBON_LAT, DEFAULT_CIREBON_LNG)).toBe(true);
    expect(isDefaultCirebonPlaceholder(-6.73721, 108.55069)).toBe(true);
    expect(isDefaultCirebonPlaceholder(-6.7068, 108.5005)).toBe(false);
  });

  it('extracts primary address segment before middot/pipe while preserving multi-line address details', () => {
    expect(extractPrimaryAddressSegment(SHARED_PC_SECRETARIAT_ADDRESS)).toContain('Weru Kidul');
    expect(extractPrimaryAddressSegment(SHARED_PC_SECRETARIAT_ADDRESS)).not.toContain('Sumber');
    expect(
      extractPrimaryAddressSegment('Jl. Pengayoman No. 09 (Depan MAN 1 Cirebon), Desa Weru Kidul, Kec. Weru, Kab. Cirebon 45154')
    ).toBe('Jl. Pengayoman No. 09 (Depan MAN 1 Cirebon), Desa Weru Kidul, Kec. Weru, Kab. Cirebon 45154');
    expect(
      extractPrimaryAddressSegment('Jl. Merdeka No. 14 RT 02 RW 01\nDesa Sende, Kec. Arjawinangun\nPatokan Depan Masjid')
    ).toBe('Jl. Merdeka No. 14 RT 02 RW 01, Desa Sende, Kec. Arjawinangun, Patokan Depan Masjid');
  });

  it('extracts kecamatan names cleanly without Susukan/Susukan Lebak or multi-address collision', () => {
    expect(extractKecamatanFromText('Jl. Raya Susukan Lebak No. 4, Kab. Cirebon')).toBe('Susukan Lebak');
    expect(extractKecamatanFromText('Desa Bojongkulon, Kec. Susukan, Kab. Cirebon')).toBe('Susukan');
    expect(extractKecamatanFromText('Jl. Raya Gunung Jati KM 5')).toBe('Gunung Jati');
    expect(
      extractKecamatanFromText('Jl. Pengayoman No. 09 (Depan MAN 1 Cirebon), Desa Weru Kidul, Kec. Weru, Kab. Cirebon 45154')
    ).toBe('Weru');
    expect(extractKecamatanFromText(SHARED_PC_SECRETARIAT_ADDRESS)).toBe('Weru');
    expect(extractKecamatanFromText('Alamat tidak menyebut kecamatan')).toBeUndefined();
  });

  it('aligns SHARED_PC_COORDS with Depan MAN 1 Cirebon / Weru Kidul location', () => {
    expect(SHARED_PC_COORDS.lat).toBeCloseTo(-6.7076, 3);
    expect(SHARED_PC_COORDS.lng).toBeCloseTo(108.5048, 3);
  });

  it('returns kecamatan base coordinates when kecamatan or address matches', () => {
    const weru = getKecamatanBaseCoords('Weru');
    expect(weru.matchedKecamatan).toBe('Weru');
    expect(isDefaultCirebonPlaceholder(weru.lat, weru.lng)).toBe(false);

    const fromAddr = getKecamatanBaseCoords('', 'Desa Ciledug Tengah, Kec. Ciledug, Kab. Cirebon');
    expect(fromAddr.matchedKecamatan).toBe('Ciledug');
    expect(isDefaultCirebonPlaceholder(fromAddr.lat, fromAddr.lng)).toBe(false);
  });

  it('never lets placeholder coordinates override custom secondary or kecamatan coordinates', () => {
    // Primary placeholder + secondary custom coords -> secondary wins
    const secWins = resolveEntityCoordinates({
      primaryLat: DEFAULT_CIREBON_LAT,
      primaryLng: DEFAULT_CIREBON_LNG,
      secondaryLat: -6.8211,
      secondaryLng: 108.6622,
      kecamatan: 'Babakan',
    });
    expect(secWins).toEqual({ lat: -6.8211, lng: 108.6622, isApproximate: false });

    // Primary placeholder + no secondary + valid kecamatan -> kecamatan centroid wins over placeholder
    const kecWins = resolveEntityCoordinates({
      primaryLat: DEFAULT_CIREBON_LAT,
      primaryLng: DEFAULT_CIREBON_LNG,
      kecamatan: 'Arjawinangun',
    });
    expect(kecWins.isApproximate).toBe(true);
    expect(isDefaultCirebonPlaceholder(kecWins.lat, kecWins.lng)).toBe(false);

    // Primary custom coords always win over secondary and kecamatan
    const primWins = resolveEntityCoordinates({
      primaryLat: -6.7123,
      primaryLng: 108.4888,
      secondaryLat: -6.8211,
      secondaryLng: 108.6622,
      kecamatan: 'Palimanan',
    });
    expect(primWins).toEqual({ lat: -6.7123, lng: 108.4888, isApproximate: false });
  });
});

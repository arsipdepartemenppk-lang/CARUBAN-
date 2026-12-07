import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  clampRadiusMeters,
  hasValidVenueCoords,
  validateAttendanceEligibility,
} from '../geoUtils';
import { buildAgendaShareData, resolveAgendaTimeRange } from '../agendaShareUtils';

describe('geoUtils geofencing & radius validation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('clamps radiusMeters strictly within 10..50000 and defaults to 100', () => {
    expect(clampRadiusMeters(undefined)).toBe(100);
    expect(clampRadiusMeters(null)).toBe(100);
    expect(clampRadiusMeters(2)).toBe(10);
    expect(clampRadiusMeters(250)).toBe(250);
    expect(clampRadiusMeters(999999)).toBe(50000);
  });

  it('validates venue coordinates properly without accepting 0,0 or invalid bounds', () => {
    expect(hasValidVenueCoords(0, 0)).toBe(false);
    expect(hasValidVenueCoords(undefined, 108.5)).toBe(false);
    expect(hasValidVenueCoords(-95, 108.5)).toBe(false);
    expect(hasValidVenueCoords(-6.7588, 108.4832)).toBe(true);
  });

  it('returns loc_error when enforceLocation is true and venue coordinates are missing (no fallback)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 10, 0, 0));

    const res = validateAttendanceEligibility(
      {
        date: '2026-12-06',
        startTime: '09:00',
        endTime: '12:00',
        location: 'Aula Kecamatan',
        enforceLocation: true,
        enforceTime: true,
        radiusMeters: 150,
      },
      { lat: -6.7588, lng: 108.4832 }
    );

    expect(res.hasVenueCoords).toBe(false);
    expect(res.locationStatus).toBe('loc_error');
    expect(res.isAllowed).toBe(false);
    expect(res.allowedRadiusMeters).toBe(150);
  });

  it('allows check-in when enforceLocation is false even without GPS or venue coords', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 10, 0, 0));

    const res = validateAttendanceEligibility(
      {
        date: '2026-12-06',
        startTime: '09:00',
        endTime: '12:00',
        location: 'Rapat Daring',
        enforceLocation: false,
        enforceTime: true,
      },
      null
    );

    expect(res.isAllowed).toBe(true);
    expect(res.enforceLocation).toBe(false);
    expect(res.locationStatus).toBe('inside');
  });

  it('validates inside vs outside radiusMeters accurately and handles HH:MM - HH:MM fallback', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 6, 20, 0, 0));

    const inside = validateAttendanceEligibility(
      {
        date: '2026-12-06',
        time: '19:30 - 22:00',
        location: 'Gedung PCNU Cirebon',
        latitude: -6.7588,
        longitude: 108.4832,
        radiusMeters: 100,
        enforceLocation: true,
        enforceTime: true,
      },
      { lat: -6.7589, lng: 108.4833 }
    );
    expect(inside.timeStatus).toBe('during');
    expect(inside.locationStatus).toBe('inside');
    expect(inside.isAllowed).toBe(true);

    const outside = validateAttendanceEligibility(
      {
        date: '2026-12-06',
        time: '19:30 - 22:00',
        location: 'Gedung PCNU Cirebon',
        latitude: -6.7588,
        longitude: 108.4832,
        radiusMeters: 100,
        enforceLocation: true,
        enforceTime: true,
      },
      { lat: -6.765, lng: 108.49 }
    );
    expect(outside.locationStatus).toBe('outside');
    expect(outside.isAllowed).toBe(false);
  });
});

describe('agendaShareUtils share builder', () => {
  it('resolves time range cleanly from startTime/endTime or time string', () => {
    expect(resolveAgendaTimeRange({ time: '09:00 - 12:30' })).toEqual({
      startTime: '09:00',
      endTime: '12:30',
      timeLabel: '09:00 - 12:30 WIB',
    });
    expect(resolveAgendaTimeRange({ startTime: '19:30', endTime: '22:00' }).timeLabel).toBe(
      '19:30 - 22:00 WIB'
    );
  });

  it('builds complete share payload with mapsUrl, radius, attendance and summary links', () => {
    const data = buildAgendaShareData(
      {
        id: 'agenda-123',
        title: 'Makesta Raya PAC Palimanan',
        date: '2026-12-10',
        startTime: '08:00',
        endTime: '17:00',
        location: 'Pondok Pesantren Kempek',
        latitude: -6.7028,
        longitude: 108.4239,
        radiusMeters: 250,
        enforceLocation: true,
        organizer: 'PC IPNU-IPPNU Cirebon',
      },
      'https://carubancore.or.id'
    );

    expect(data.mapsUrl).toBe('https://www.google.com/maps?q=-6.702800,108.423900');
    expect(data.radiusLabel).toContain('250 meter');
    expect(data.attendanceUrl).toBe('https://carubancore.or.id/presensi/public/agenda-123');
    expect(data.summaryUrl).toBe('https://carubancore.or.id/event-summary/agenda-123');
    expect(data.shareText).toContain('Makesta Raya PAC Palimanan');
    expect(data.shareText).toContain(data.mapsUrl!);
    expect(data.whatsappUrl).toContain('https://wa.me/?text=');
  });

  it('omits maps link and shows Bebas Lokasi when enforceLocation is false and coords missing', () => {
    const data = buildAgendaShareData(
      {
        id: 'agenda-456',
        title: 'Rapat Koordinasi Virtual',
        date: '2026-12-12',
        location: 'Google Meet',
        enforceLocation: false,
      },
      'https://carubancore.or.id'
    );

    expect(data.mapsUrl).toBeUndefined();
    expect(data.radiusLabel).toContain('Bebas Lokasi');
    expect(data.shareText).not.toContain('Peta Lokasi:');
  });
});

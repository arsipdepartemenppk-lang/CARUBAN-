import { describe, expect, it } from 'vitest';
import {
  SHARE_SLIDES,
  buildShareAppUrl,
  buildShareCaption,
  buildWhatsAppShareUrl,
  formatShortDisplayUrl,
  isShareAbortError,
} from '../shareAppConfig';

describe('shareAppConfig', () => {
  it('defines 3 distinct Caruban CORE share poster slides covering story, wide, and QR formats', () => {
    expect(SHARE_SLIDES).toHaveLength(3);
    expect(SHARE_SLIDES.map((s) => s.id)).toEqual([
      'hero-story',
      'showcase-wide',
      'qr-card',
    ]);
    for (const slide of SHARE_SLIDES) {
      expect(slide.width).toBeGreaterThanOrEqual(1080);
      expect(slide.height).toBeGreaterThanOrEqual(720);
      expect(slide.fileName.endsWith('.png')).toBe(true);
      expect(slide.title).toContain('Caruban');
    }
  });

  it('normalizes valid http/https share URLs and strips trailing slashes', () => {
    expect(buildShareAppUrl('https://caruban.example.com///')).toBe('https://caruban.example.com');
    expect(buildShareAppUrl('http://localhost:3000/')).toBe('http://localhost:3000');
    expect(buildShareAppUrl('javascript:alert(1)')).toBe('https://caruban-core.app');
    expect(formatShortDisplayUrl('https://caruban.example.com/')).toBe('caruban.example.com');
  });

  it('builds structured WhatsApp captions and encoded wa.me share links', () => {
    const slide = SHARE_SLIDES[0];
    const url = 'https://caruban.example.com';
    const caption = buildShareCaption(slide, url);

    expect(caption).toContain(`*${slide.title}*`);
    expect(caption).toContain(slide.tagline);
    expect(caption).toContain(slide.description);
    expect(caption).toContain(slide.ctaLine);
    expect(caption).toContain(url);

    const waUrl = buildWhatsAppShareUrl(caption);
    expect(waUrl.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(waUrl.replace('https://wa.me/?text=', ''))).toBe(caption);
  });

  it('identifies user-cancelled share errors accurately', () => {
    expect(isShareAbortError({ name: 'AbortError' })).toBe(true);
    expect(isShareAbortError(new Error('Share canceled by user'))).toBe(true);
    expect(isShareAbortError(new Error('Network error'))).toBe(false);
    expect(isShareAbortError(null)).toBe(false);
  });
});

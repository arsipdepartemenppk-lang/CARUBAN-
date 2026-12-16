import { describe, expect, it } from 'vitest';
import { injectShareMetaTags, resolveShareOrigin } from '../shareMetaTags';

describe('shareMetaTags', () => {
  it('resolves forwarded HTTPS origin cleanly for shared Cloud Run links', () => {
    expect(
      resolveShareOrigin({
        forwardedProto: 'https',
        forwardedHost: 'ais-pre-example.asia-southeast1.run.app',
        host: 'localhost:3000',
      })
    ).toBe('https://ais-pre-example.asia-southeast1.run.app');

    expect(
      resolveShareOrigin({
        host: 'localhost:3000',
        protocol: 'http',
      })
    ).toBe('http://localhost:3000');
  });

  it('injects absolute og:image, twitter:image, og:url, and Schema.org image URLs into HTML', () => {
    const sampleHtml = `
      <meta property="og:url" content="/login" />
      <meta property="og:image" content="/og-share-card.png" />
      <meta property="og:image:secure_url" content="/og-share-card.png" />
      <meta name="twitter:image" content="/og-share-card.png" />
      <script type="application/ld+json">{"image": "/og-share-card.png"}</script>
    `;
    const result = injectShareMetaTags(
      sampleHtml,
      'https://ais-pre-example.asia-southeast1.run.app',
      '/'
    );
    expect(result).toContain('content="https://ais-pre-example.asia-southeast1.run.app/login"');
    expect(result).toContain('content="https://ais-pre-example.asia-southeast1.run.app/og-share-card.png"');
    expect(result).toContain('"image": "https://ais-pre-example.asia-southeast1.run.app/og-share-card.png"');
  });
});

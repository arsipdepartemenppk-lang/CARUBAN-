import { describe, expect, it } from 'vitest';
import {
  extractFallbackFromStoreUrl,
  extractImagesFromBundleCode,
  extractLogoUrlFromHtml,
  extractProductsFromBundleCode,
  extractStorePreviewFromHtml,
  isAntiBotChallengePage,
  normalizeExternalUrl,
} from '../../server/marketplacePreviewRoutes';
import {
  detectStorePlatformLabel,
  isLikelyIframeEmbeddable,
  looksLikeWebpageUrl,
  normalizeStoreInputUrl,
} from '../../components/marketplace/MarketplaceImage';
import { getStoreInitials, normalizeStoreNameSpelling } from '../../data/marketplaceStores';

describe('marketplace store preview helpers', () => {
  it('normalizes valid external store URLs and rejects unsafe schemes', () => {
    expect(normalizeExternalUrl('tokopedia.com/caruban-store')).toBe('https://tokopedia.com/caruban-store');
    expect(normalizeExternalUrl('https://shopee.co.id/toko')).toBe('https://shopee.co.id/toko');
    expect(normalizeExternalUrl('Cek toko kami: https://rice-bowl.arsipdepartemenppk.workers.dev/')).toBe(
      'https://rice-bowl.arsipdepartemenppk.workers.dev/'
    );
    expect(normalizeExternalUrl('\u200Bhttps://rice-bowl.arsipdepartemenppk.workers.dev/.,)')).toBe(
      'https://rice-bowl.arsipdepartemenppk.workers.dev/'
    );
    expect(normalizeStoreInputUrl('(https://rice-bowl.arsipdepartemenppk.workers.dev/)')).toBe(
      'https://rice-bowl.arsipdepartemenppk.workers.dev/'
    );
    expect(normalizeStoreInputUrl('Kunjungi https://rice-bowl.arsipdepartemenppk.workers.dev/,')).toBe(
      'https://rice-bowl.arsipdepartemenppk.workers.dev/'
    );
    expect(normalizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeExternalUrl('data:text/html,hi')).toBeNull();
    expect(normalizeExternalUrl('https://user:pass@example.com')).toBeNull();
  });

  it('extracts og:image, title, description, price, and favicon from store HTML', () => {
    const html = `
      <html>
        <head>
          <meta property="og:title" content="Jas Almamater IPNU &amp; Bordir" />
          <meta property="og:image" content="/images/jas-ipnu.jpg" />
          <meta property="og:site_name" content="Toko Pelajar Cirebon" />
          <meta name="description" content="Seragam resmi kualitas premium" />
          <link rel="apple-touch-icon" href="/apple-icon.png" />
          <script type="application/ld+json">
            {"@type":"Product","name":"Jas Almamater","offers":{"price":125000}}
          </script>
        </head>
      </html>
    `;
    const preview = extractStorePreviewFromHtml(html, 'https://toko.pelajarcirebon.id/produk/jas');
    expect(preview.title).toBe('Jas Almamater IPNU & Bordir');
    expect(preview.imageUrl).toBe('https://toko.pelajarcirebon.id/images/jas-ipnu.jpg');
    expect(preview.iconUrl).toBe('https://toko.pelajarcirebon.id/apple-icon.png');
    expect(preview.siteName).toBe('Toko Pelajar Cirebon');
    expect(preview.price).toBe(125000);
  });

  it('extracts homepage links, body hero fallback image, theme color, and platform label', () => {
    const html = `
      <html>
        <head>
          <meta name="theme-color" content="#059669" />
          <title>Toko Resmi IPNU Cirebon</title>
        </head>
        <body>
          <img src="/assets/hero-banner.jpg" alt="Banner" />
          <nav>
            <a href="/katalog">Katalog Lengkap</a>
            <a href="/produk/jas-almamater">Jas Almamater</a>
            <a href="javascript:void(0)">Ignore</a>
          </nav>
        </body>
      </html>
    `;
    const preview = extractStorePreviewFromHtml(html, 'https://shopee.co.id/ipnucirebon');
    expect(preview.platformName).toBe('Shopee');
    expect(preview.themeColor).toBe('#059669');
    expect(preview.imageUrl).toBe('https://shopee.co.id/assets/hero-banner.jpg');
    expect(preview.homepageLinks).toEqual([
      { label: 'Katalog Lengkap', url: 'https://shopee.co.id/katalog' },
      { label: 'Jas Almamater', url: 'https://shopee.co.id/produk/jas-almamater' },
    ]);
  });

  it('detects Indonesian food store details (WA, address, Pre-Order, category, unit) from HTML', () => {
    const html = `
      <html>
        <head>
          <title>Dapur Syifa — Rice Bowl Rumahan</title>
          <meta name="description" content="Rice bowl ayam teriyaki dengan sistem Pre-Order (PO) berlokasi di Palimanan, Kabupaten Cirebon. Hubungi WA 0838-5654-7027. Jam Buka 09:00 - 17:00 WIB." />
        </head>
        <body></body>
      </html>
    `;
    const preview = extractStorePreviewFromHtml(html, 'https://rice-bowl.example.workers.dev');
    expect(preview.storeName).toBe('Dapur Syifa');
    expect(preview.suggestedCategory).toBe('Konsumsi & Katering');
    expect(preview.suggestedUnit).toBe('porsi');
    expect(preview.suggestedStatus).toBe('Pre-Order');
    expect(preview.whatsapp).toBe('6283856547027');
    expect(preview.storeHours).toBe('09:00 - 17:00 WIB');
    expect(preview.storeAddress).toContain('Palimanan');
  });

  it('extracts menu items including scientific price notation and valid image paths from CSR JS bundles', () => {
    const jsCode = `
      const menus = [
        { id: 1, name: "Rice Bowl Chicken Katsu", price: 15e3, description: \`Ayam katsu renyah + saus teriyaki\`, badge: "Best Seller", image: "/src/assets/images/katsu.jpg" },
        { id: 2, name: 'Es Kopi Susu Gula Aren', price: 12000, description: 'Segar dingin nikmat', image: '/assets/kopi-123.webp' },
        { id: 3, name: 'Rice Bowl Chicken Katsu', price: 15000 },
        { id: 4, name: 'Paket Hemat', price: 18000, image: '/src/assets/images/no-ext-placeholder' }
      ];
    `;
    const items = extractProductsFromBundleCode(jsCode, 'https://rice-bowl.example.workers.dev', 'Pre-Order');
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({
      title: 'Rice Bowl Chicken Katsu',
      price: 15000,
      unit: 'porsi',
      category: 'Konsumsi & Katering',
      status: 'Pre-Order',
      promoBadge: 'Best Seller',
      description: 'Ayam katsu renyah + saus teriyaki',
      imageUrl: 'https://rice-bowl.example.workers.dev/src/assets/images/katsu.jpg',
    });
    expect(items[1]).toMatchObject({
      title: 'Es Kopi Susu Gula Aren',
      price: 12000,
      unit: 'cup',
      category: 'Konsumsi & Katering',
      imageUrl: 'https://rice-bowl.example.workers.dev/assets/kopi-123.webp',
    });
    expect(items[2].imageUrl).toBeUndefined();
  });

  it('extracts hero and logo image URLs from SPA JS bundles while ignoring placeholders', () => {
    const jsCode = `
      const cfg = {
        logo: "/src/assets/images/logo.jpg",
        hero: "/src/assets/images/hero_bowls.jpg",
        placeholder: "/src/assets/images/placeholder.png",
        dynamic: "/src/assets/images/\${name}.jpg"
      };
    `;
    const images = extractImagesFromBundleCode(jsCode, 'https://rice-bowl.example.workers.dev');
    expect(images.logoUrl).toBe('https://rice-bowl.example.workers.dev/src/assets/images/logo.jpg');
    expect(images.heroImageUrl).toBe('https://rice-bowl.example.workers.dev/src/assets/images/hero_bowls.jpg');
  });

  it('distinguishes store webpage URLs from direct image URLs', () => {
    expect(looksLikeWebpageUrl('https://shopee.co.id/toko-saya')).toBe(true);
    expect(looksLikeWebpageUrl('https://www.tokopedia.com/unit-usaha')).toBe(true);
    expect(looksLikeWebpageUrl('https://cdn.example.com/product.jpg')).toBe(false);
    expect(looksLikeWebpageUrl('https://res.cloudinary.com/demo/image/upload/v1/sample')).toBe(false);
  });

  it('identifies likely iframe-embeddable store websites vs known frame-blocking platforms', () => {
    expect(isLikelyIframeEmbeddable('https://rice-bowl.arsipdepartemenppk.workers.dev/')).toBe(true);
    expect(isLikelyIframeEmbeddable('https://toko.pelajarcirebon.id')).toBe(true);
    expect(isLikelyIframeEmbeddable('https://shopee.co.id/toko-saya')).toBe(false);
    expect(isLikelyIframeEmbeddable('https://www.tokopedia.com/unit-usaha')).toBe(false);
    expect(isLikelyIframeEmbeddable('https://instagram.com/tokosaya')).toBe(false);
    expect(isLikelyIframeEmbeddable('https://linktr.ee/tokosaya')).toBe(false);
    expect(isLikelyIframeEmbeddable('https://wa.me/628123456789')).toBe(false);
    expect(isLikelyIframeEmbeddable('https://cdn.example.com/menu.jpg')).toBe(false);
    expect(isLikelyIframeEmbeddable('javascript:alert(1)')).toBe(false);
  });

  it('extracts store logo with strict priority: header img > apple-touch-icon > largest favicon > og:image', () => {
    const base = 'https://rice-bowl.arsipdepartemenppk.workers.dev/';
    const withHeaderLogo = `
      <html>
        <head>
          <meta property="og:image" content="/og-food.jpg" />
          <link rel="apple-touch-icon" sizes="180x180" href="/apple-icon.png" />
          <link rel="icon" sizes="32x32" href="/favicon-32.png" />
        </head>
        <body>
          <header><img src="/img/brand-logo.png" alt="Logo Toko" /></header>
        </body>
      </html>
    `;
    expect(extractLogoUrlFromHtml(withHeaderLogo, base, `${base}og-food.jpg`)).toEqual({
      logoUrl: 'https://rice-bowl.arsipdepartemenppk.workers.dev/img/brand-logo.png',
      logoSource: 'header_img',
    });

    const withAppleIcon = `
      <html>
        <head>
          <meta property="og:image" content="/og-food.jpg" />
          <link rel="icon" sizes="32x32" href="/favicon-32.png" />
          <link rel="apple-touch-icon" sizes="120x120" href="/apple-120.png" />
          <link rel="apple-touch-icon" sizes="180x180" href="/apple-180.png" />
        </head>
      </html>
    `;
    expect(extractLogoUrlFromHtml(withAppleIcon, base, `${base}og-food.jpg`)).toEqual({
      logoUrl: 'https://rice-bowl.arsipdepartemenppk.workers.dev/apple-180.png',
      logoSource: 'apple_touch_icon',
    });

    const withFaviconsOnly = `
      <html>
        <head>
          <meta property="og:image" content="/og-food.jpg" />
          <link rel="icon" sizes="16x16" href="/fav-16.png" />
          <link rel="icon" sizes="192x192" href="/fav-192.png" />
        </head>
      </html>
    `;
    expect(extractLogoUrlFromHtml(withFaviconsOnly, base, `${base}og-food.jpg`)).toEqual({
      logoUrl: 'https://rice-bowl.arsipdepartemenppk.workers.dev/fav-192.png',
      logoSource: 'favicon',
    });

    expect(extractLogoUrlFromHtml('<html><head></head><body></body></html>', base, `${base}og-food.jpg`)).toEqual({
      logoUrl: `${base}og-food.jpg`,
      logoSource: 'og_image',
    });
  });

  it('normalizes Rise bowl Syifaudin spelling and builds clean store initials', () => {
    expect(normalizeStoreNameSpelling('Rise bowl Syifaudin')).toBe('Rice Bowl Syifaudin');
    expect(getStoreInitials('Rice Bowl Syifaudin')).toBe('RS');
    expect(getStoreInitials('Toko Pelajar Cirebon')).toBe('PC');
  });

  it('detects Indonesian online marketplace platforms and blocks unsafe iframes including shortlinks', () => {
    expect(detectStorePlatformLabel('s.shopee.co.id')).toBe('Shopee');
    expect(detectStorePlatformLabel('shp.ee')).toBe('Shopee');
    expect(detectStorePlatformLabel('vt.tokopedia.com')).toBe('Tokopedia');
    expect(detectStorePlatformLabel('tokopedia.link')).toBe('Tokopedia');
    expect(detectStorePlatformLabel('vm.tiktok.com')).toBe('TikTok Shop');
    expect(detectStorePlatformLabel('shop.tiktok.com')).toBe('TikTok Shop');
    expect(detectStorePlatformLabel('s.lazada.co.id')).toBe('Lazada');
    expect(detectStorePlatformLabel('bl.id')).toBe('Bukalapak');
    expect(detectStorePlatformLabel('blib.li')).toBe('Blibli');

    for (const url of [
      'https://m.shopee.co.id/ipnucirebon',
      'https://vt.tokopedia.com/t/ZS123456/',
      'https://tk.tokopedia.com/ZS987654/',
      'https://shop-id.tokopedia.com/store',
      'https://vm.tiktok.com/ZM12345/',
      'https://shop.tiktok.com/view/product/123',
      'https://s.lazada.co.id/s.abc12',
      'https://bl.id/u/tokosaya',
      'https://blib.li/tokosaya',
    ]) {
      expect(looksLikeWebpageUrl(url)).toBe(true);
      expect(isLikelyIframeEmbeddable(url)).toBe(false);
    }

    expect(looksLikeWebpageUrl('https://cf.shopee.co.id/file/abc123')).toBe(false);
    expect(looksLikeWebpageUrl('https://p16-oec-va.ibyteimg.com/tos/img')).toBe(false);
    expect(looksLikeWebpageUrl('https://img.lazcdn.com/g/p/item.jpg')).toBe(false);
  });

  it('extracts readable fallback metadata from Shopee, Tokopedia, TikTok, Lazada, Bukalapak, and Blibli URLs', () => {
    expect(
      extractFallbackFromStoreUrl('https://shopee.co.id/Jas-Almamater-IPNU-Bordir-Resmi-i.12345.67890')
    ).toMatchObject({
      platformName: 'Shopee',
      title: 'Jas Almamater IPNU Bordir Resmi',
    });

    expect(
      extractFallbackFromStoreUrl('https://www.tokopedia.com/dapur-pelajar/paket-rice-bowl-katsu')
    ).toMatchObject({
      platformName: 'Tokopedia',
      storeName: 'Dapur Pelajar',
      title: 'Paket Rice Bowl Katsu',
    });

    expect(extractFallbackFromStoreUrl('https://www.tiktok.com/@toko_pelajar_cirebon')).toMatchObject({
      platformName: 'TikTok Shop',
      storeName: 'Toko Pelajar Cirebon',
    });

    expect(
      extractFallbackFromStoreUrl('https://www.lazada.co.id/products/buku-panduan-makesta-i998877.html')
    ).toMatchObject({
      platformName: 'Lazada',
      title: 'Buku Panduan Makesta',
    });

    expect(
      extractFallbackFromStoreUrl('https://www.bukalapak.com/u/pelajar_mart')
    ).toMatchObject({
      platformName: 'Bukalapak',
      storeName: 'Pelajar Mart',
    });

    expect(
      extractFallbackFromStoreUrl('https://www.blibli.com/p/peci-nasional-hitam/ps--ABC-123')
    ).toMatchObject({
      platformName: 'Blibli',
      title: 'Peci Nasional Hitam',
    });

    expect(
      extractFallbackFromStoreUrl('https://shop-id.tokopedia.com/pdp/jas-ipnu-bordir-premium/1729998877')
    ).toMatchObject({
      platformName: 'Tokopedia',
      title: 'Jas Ipnu Bordir Premium',
      storeName: 'Tokopedia',
    });

    expect(
      extractFallbackFromStoreUrl('https://shopee.co.id/universal-link/Rice-Bowl-Teriyaki-i.12345.67890')
    ).toMatchObject({
      platformName: 'Shopee',
      title: 'Rice Bowl Teriyaki',
      storeName: 'Shopee',
    });

    expect(detectStorePlatformLabel('lynk.id')).toBe('Link Bio Toko');
    expect(detectStorePlatformLabel('desty.page')).toBe('Link Bio Toko');
    expect(isLikelyIframeEmbeddable('https://lynk.id/tokopelajar')).toBe(false);

    // Shortener random code should not become bogus product title
    expect(extractFallbackFromStoreUrl('https://vt.tiktok.com/ZS2AbC99/').title).toBe('');
    expect(extractFallbackFromStoreUrl('https://s.shopee.co.id/3fK9xL2m').title).toBe('');
  });

  it('detects anti-bot challenge HTML pages', () => {
    expect(isAntiBotChallengePage('<html><head><title>Just a moment...</title></head></html>', 'Just a moment...')).toBe(true);
    expect(isAntiBotChallengePage('<div class="captcha_verify_container"></div>', 'Toko')).toBe(true);
    expect(isAntiBotChallengePage('<div class="cf-chl-widget"></div>', 'Store')).toBe(true);
    expect(isAntiBotChallengePage('<html><body><h1>Toko Resmi IPNU</h1></body></html>', 'Toko Resmi IPNU')).toBe(false);
  });
});

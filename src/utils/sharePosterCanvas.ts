import QRCode from 'qrcode';
import {
  formatShortDisplayUrl,
  type ShareSlideConfig,
  type ShareSlideId,
} from './shareAppConfig';

const FONT_STACK = `'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawIslamicLattice(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  step = 110,
  alpha = 0.08
) {
  ctx.save();
  ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
  ctx.lineWidth = 1.4;

  for (let y = -step; y <= h + step; y += step) {
    for (let x = -step; x <= w + step; x += step) {
      const cx = x + (Math.round(y / step) % 2 === 0 ? 0 : step / 2);
      const r = step * 0.34;
      // 8-point star (rub el hizb style)
      ctx.save();
      ctx.translate(cx, y);
      for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 4);
        ctx.strokeRect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();
}

function drawBrandMarkBadge(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  x: number,
  y: number,
  size: number,
  withShadow = true
) {
  ctx.save();
  if (withShadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = size * 0.28;
    ctx.shadowOffsetY = size * 0.08;
  }
  roundRect(ctx, x, y, size, size, size * 0.24);
  ctx.fillStyle = '#0B7B5D';
  ctx.fill();
  ctx.restore();

  if (logoImg) {
    ctx.save();
    roundRect(ctx, x, y, size, size, size * 0.24);
    ctx.clip();
    ctx.drawImage(logoImg, x, y, size, size);
    ctx.restore();
  } else {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(size * 0.44)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CC', x + size / 2, y + size / 2 + 2);
    ctx.restore();
  }

  ctx.save();
  roundRect(ctx, x, y, size, size, size * 0.24);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = Math.max(2, size * 0.03);
  ctx.stroke();
  ctx.restore();
}

function drawPhoneShell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  drawScreen: (sx: number, sy: number, sw: number, sh: number) => void
) {
  const bezel = Math.max(7, Math.round(w * 0.032));
  const outerR = Math.round(w * 0.13);
  const innerR = Math.max(12, outerR - bezel);

  // Drop shadow
  ctx.save();
  ctx.shadowColor = 'rgba(2, 18, 13, 0.55)';
  ctx.shadowBlur = Math.round(w * 0.12);
  ctx.shadowOffsetY = Math.round(w * 0.055);
  roundRect(ctx, x, y, w, h, outerR);
  ctx.fillStyle = '#0E1714';
  ctx.fill();
  ctx.restore();

  // Metallic rim highlight
  ctx.save();
  roundRect(ctx, x, y, w, h, outerR);
  ctx.strokeStyle = 'rgba(255,255,255,0.26)';
  ctx.lineWidth = Math.max(2, w * 0.008);
  ctx.stroke();
  ctx.restore();

  // Clipped screen
  const sx = x + bezel;
  const sy = y + bezel;
  const sw = w - bezel * 2;
  const sh = h - bezel * 2;

  ctx.save();
  roundRect(ctx, sx, sy, sw, sh, innerR);
  ctx.clip();
  ctx.fillStyle = '#F4F8F6';
  ctx.fillRect(sx, sy, sw, sh);
  drawScreen(sx, sy, sw, sh);
  ctx.restore();

  // Dynamic Island notch
  const notchW = sw * 0.3;
  const notchH = Math.max(10, sw * 0.068);
  ctx.save();
  roundRect(ctx, sx + (sw - notchW) / 2, sy + sw * 0.025, notchW, notchH, notchH / 2);
  ctx.fillStyle = '#0A110F';
  ctx.fill();
  ctx.restore();

  // Home bar
  const barW = sw * 0.34;
  const barH = Math.max(3, Math.round(sw * 0.015));
  ctx.save();
  roundRect(ctx, sx + (sw - barW) / 2, sy + sh - barH - sw * 0.03, barW, barH, barH / 2);
  ctx.fillStyle = 'rgba(15, 23, 20, 0.25)';
  ctx.fill();
  ctx.restore();
}

function drawBerandaScreen(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  logoImg: HTMLImageElement | null
) {
  const pad = sw * 0.055;
  const headerH = sh * 0.3;

  // Emerald arched header
  const grad = ctx.createLinearGradient(sx, sy, sx + sw, sy + headerH);
  grad.addColorStop(0, '#047857');
  grad.addColorStop(1, '#064E3B');
  ctx.fillStyle = grad;
  ctx.fillRect(sx, sy, sw, headerH);

  // Subtle decorative arc
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(sx + sw * 0.85, sy + headerH * 0.25, sw * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(sx + sw * 0.12, sy + headerH * 0.9, sw * 0.28, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Status bar time
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `700 ${Math.round(sw * 0.04)}px ${FONT_STACK}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('09:41', sx + pad, sy + sw * 0.034);

  // White arch card top transition
  ctx.save();
  ctx.fillStyle = '#F4F8F6';
  ctx.beginPath();
  ctx.moveTo(sx, sy + headerH - sw * 0.06);
  ctx.quadraticCurveTo(sx + sw / 2, sy + headerH - sw * 0.13, sx + sw, sy + headerH - sw * 0.06);
  ctx.lineTo(sx + sw, sy + headerH + 4);
  ctx.lineTo(sx, sy + headerH + 4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Brand + title inside header
  const logoSz = sw * 0.13;
  drawBrandMarkBadge(ctx, logoImg, sx + (sw - logoSz) / 2, sy + sw * 0.145, logoSz, false);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${Math.round(sw * 0.064)}px ${FONT_STACK}`;
  ctx.fillText('Caruban CORE', sx + sw / 2, sy + sw * 0.305);

  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 ${Math.round(sw * 0.033)}px ${FONT_STACK}`;
  ctx.fillText('PC IPNU & IPPNU Kab. Cirebon', sx + sw / 2, sy + sw * 0.39);

  // Hero pill
  const pillW = sw * 0.68;
  const pillH = sw * 0.088;
  const pillX = sx + (sw - pillW) / 2;
  const pillY = sy + sw * 0.455;
  roundRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fill();
  ctx.fillStyle = '#FCD34D';
  ctx.font = `700 ${Math.round(sw * 0.032)}px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('Digitalisasi Organisasi & Kader', sx + sw / 2, pillY + pillH / 2);

  // Feature grid (2 rows x 4 cols)
  const modules = [
    { label: 'Al-Quran', color: '#059669', tag: 'Q' },
    { label: 'Amaliah', color: '#0D9488', tag: 'A' },
    { label: 'Agenda', color: '#EA580C', tag: 'R' },
    { label: 'Presensi', color: '#0284C7', tag: 'QR' },
    { label: 'Ruang SK', color: '#16A34A', tag: 'SK' },
    { label: 'Pustaka', color: '#4F46E5', tag: 'P' },
    { label: 'Beasiswa', color: '#D97706', tag: 'B' },
    { label: 'Market', color: '#BE123C', tag: 'M' },
  ];

  const gridTop = sy + headerH + sw * 0.02;
  const cols = 4;
  const cellW = (sw - pad * 2) / cols;
  const rowH = sw * 0.21;

  modules.forEach((mod, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = sx + pad + col * cellW + cellW / 2;
    const cy = gridTop + row * rowH;
    const tile = sw * 0.125;

    roundRect(ctx, cx - tile / 2, cy, tile, tile, tile * 0.3);
    ctx.fillStyle = `${mod.color}18`;
    ctx.fill();
    ctx.strokeStyle = `${mod.color}38`;
    ctx.lineWidth = Math.max(1, sw * 0.004);
    ctx.stroke();

    ctx.fillStyle = mod.color;
    ctx.font = `800 ${Math.round(sw * 0.039)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mod.tag, cx, cy + tile / 2 + 1);

    ctx.fillStyle = '#0F172A';
    ctx.font = `600 ${Math.round(sw * 0.029)}px ${FONT_STACK}`;
    ctx.textBaseline = 'top';
    ctx.fillText(mod.label, cx, cy + tile + sw * 0.018);
  });

  // Search bar mockup
  const searchY = gridTop + rowH * 2 + sw * 0.025;
  const searchH = sw * 0.095;
  roundRect(ctx, sx + pad, searchY, sw - pad * 2, searchH, searchH / 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#DCE5E0';
  ctx.lineWidth = Math.max(1, sw * 0.004);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${Math.round(sw * 0.032)}px ${FONT_STACK}`;
  ctx.fillText('Cari surat, materi, agenda, kader...', sx + pad + sw * 0.05, searchY + searchH / 2);

  // Highlighted feature cards
  const sectionY = searchY + searchH + sw * 0.055;
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `800 ${Math.round(sw * 0.04)}px ${FONT_STACK}`;
  ctx.fillText('Layanan Unggulan', sx + pad, sectionY);

  ctx.fillStyle = '#059669';
  ctx.textAlign = 'right';
  ctx.font = `700 ${Math.round(sw * 0.03)}px ${FONT_STACK}`;
  ctx.fillText('Lihat semua', sx + sw - pad, sectionY + sw * 0.008);

  const cards = [
    {
      tag: 'ADMINISTRASI',
      title: 'TOR & Rundown Otomatis (AI)',
      sub: 'Susun kerangka acara & RAB rapi dalam hitungan detik',
      accent: '#059669',
    },
    {
      tag: 'ORGANISASI',
      title: 'Ruang Kerja SK & Database NIA',
      sub: 'Arsip surat, notulensi, kas & kompilasi LPJ terpadu',
      accent: '#D97706',
    },
    {
      tag: 'KEAGAMAAN',
      title: 'Al-Quran & Amaliah Ahlussunnah',
      sub: 'Tahlil, istighotsah, maulid & jadwal ibadah harian',
      accent: '#0D9488',
    },
  ];

  let cardY = sectionY + sw * 0.075;
  const cardH = sw * 0.175;
  for (const c of cards) {
    if (cardY + cardH > sy + sh - sw * 0.16) break;
    roundRect(ctx, sx + pad, cardY, sw - pad * 2, cardH, sw * 0.038);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2ECE7';
    ctx.lineWidth = Math.max(1, sw * 0.004);
    ctx.stroke();

    // Accent bar
    roundRect(ctx, sx + pad + sw * 0.028, cardY + sw * 0.032, sw * 0.015, cardH - sw * 0.064, sw * 0.01);
    ctx.fillStyle = c.accent;
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = c.accent;
    ctx.font = `800 ${Math.round(sw * 0.024)}px ${FONT_STACK}`;
    ctx.fillText(c.tag, sx + pad + sw * 0.07, cardY + sw * 0.032);

    ctx.fillStyle = '#0F172A';
    ctx.font = `800 ${Math.round(sw * 0.035)}px ${FONT_STACK}`;
    ctx.fillText(c.title, sx + pad + sw * 0.07, cardY + sw * 0.072);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(sw * 0.026)}px ${FONT_STACK}`;
    ctx.fillText(c.sub, sx + pad + sw * 0.07, cardY + sw * 0.12);

    cardY += cardH + sw * 0.028;
  }

  // Bottom navigation bar
  const navH = sw * 0.135;
  const navY = sy + sh - navH;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(sx, navY, sw, navH);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sx, navY);
  ctx.lineTo(sx + sw, navY);
  ctx.stroke();

  const tabs = ['Beranda', 'Anggota', 'Peta', 'CORE'];
  tabs.forEach((t, i) => {
    const tx = sx + (sw / tabs.length) * (i + 0.5);
    ctx.fillStyle = i === 0 ? '#059669' : '#94A3B8';
    ctx.beginPath();
    ctx.arc(tx, navY + navH * 0.34, sw * 0.02, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `${i === 0 ? '800' : '600'} ${Math.round(sw * 0.026)}px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(t, tx, navY + navH * 0.53);
  });
}

function drawQuranMiniScreen(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number
) {
  ctx.fillStyle = '#065F46';
  ctx.fillRect(sx, sy, sw, sh * 0.18);

  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(sw * 0.075)}px ${FONT_STACK}`;
  ctx.fillText('Al-Quran', sx + sw / 2, sy + sh * 0.115);

  ctx.fillStyle = '#FAF6EE';
  ctx.fillRect(sx, sy + sh * 0.18, sw, sh * 0.82);

  // Ayat decorative frame
  roundRect(ctx, sx + sw * 0.08, sy + sh * 0.24, sw * 0.84, sh * 0.13, sw * 0.05);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#065F46';
  ctx.font = `800 ${Math.round(sw * 0.068)}px ${FONT_STACK}`;
  ctx.fillText('QS. Al-Fatihah', sx + sw / 2, sy + sh * 0.295);
  ctx.fillStyle = '#047857';
  ctx.font = `600 ${Math.round(sw * 0.042)}px ${FONT_STACK}`;
  ctx.fillText('Makkiyah · 7 Ayat', sx + sw / 2, sy + sh * 0.34);

  const lines = [
    'بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِيْمِ',
    'اَلْحَمْدُ لِلّٰهِ رَبِّ الْعٰلَمِيْنَ',
    'الرَّحْمٰنِ الرَّحِيْمِ',
    'مٰلِكِ يَوْمِ الدِّيْنِ',
  ];
  let ly = sy + sh * 0.45;
  lines.forEach((line, idx) => {
    ctx.fillStyle = '#1E293B';
    ctx.font = `700 ${Math.round(sw * 0.074)}px 'Amiri', 'Traditional Arabic', serif`;
    ctx.fillText(line, sx + sw / 2, ly);
    ctx.strokeStyle = 'rgba(5,150,105,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sx + sw * 0.12, ly + sh * 0.06);
    ctx.lineTo(sx + sw * 0.88, ly + sh * 0.06);
    ctx.stroke();

    // Small verse badge
    ctx.fillStyle = '#059669';
    ctx.font = `700 ${Math.round(sw * 0.042)}px ${FONT_STACK}`;
    ctx.fillText(`(${idx + 1})`, sx + sw / 2, ly + sh * 0.042);
    ly += sh * 0.12;
  });
}

function drawQrFeatureMiniScreen(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  qrCanvas: HTMLCanvasElement
) {
  ctx.fillStyle = '#064E3B';
  ctx.fillRect(sx, sy, sw, sh * 0.19);
  ctx.fillStyle = '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(sw * 0.07)}px ${FONT_STACK}`;
  ctx.fillText('Presensi QR', sx + sw / 2, sy + sh * 0.12);

  // White QR container
  const box = sw * 0.66;
  const bx = sx + (sw - box) / 2;
  const by = sy + sh * 0.25;
  roundRect(ctx, bx, by, box, box, sw * 0.06);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.drawImage(qrCanvas, bx + box * 0.08, by + box * 0.08, box * 0.84, box * 0.84);

  // Verified badge
  roundRect(ctx, sx + sw * 0.12, by + box + sh * 0.06, sw * 0.76, sh * 0.085, sw * 0.04);
  ctx.fillStyle = '#DCFCE7';
  ctx.fill();
  ctx.fillStyle = '#065F46';
  ctx.font = `800 ${Math.round(sw * 0.048)}px ${FONT_STACK}`;
  ctx.fillText('Geofence Aktif · Sah', sx + sw / 2, by + box + sh * 0.102);

  // Bottom mini info
  ctx.fillStyle = '#0F172A';
  ctx.font = `800 ${Math.round(sw * 0.055)}px ${FONT_STACK}`;
  ctx.fillText('TOR & Rundown AI', sx + sw / 2, by + box + sh * 0.2);
  ctx.fillStyle = '#64748B';
  ctx.font = `600 ${Math.round(sw * 0.042)}px ${FONT_STACK}`;
  ctx.fillText('Otomatis & Terstruktur', sx + sw / 2, by + box + sh * 0.255);
}

function drawPwaPill(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  fontSize: number,
  leftAlign = false
) {
  const pills = ['Web App / PWA', 'Android · iOS · Desktop'];
  const padX = fontSize * 0.9;
  const pillH = fontSize * 2.15;
  const gap = fontSize * 0.6;

  ctx.save();
  ctx.font = `700 ${fontSize}px ${FONT_STACK}`;
  const widths = pills.map((t) => ctx.measureText(t).width + padX * 2);
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * (pills.length - 1);
  let curX = leftAlign ? centerX : centerX - totalW / 2;

  pills.forEach((label, idx) => {
    const pw = widths[idx];
    roundRect(ctx, curX, y, pw, pillH, pillH * 0.35);
    ctx.fillStyle = idx === 0 ? 'rgba(16, 185, 129, 0.22)' : 'rgba(15, 23, 20, 0.62)';
    ctx.fill();
    ctx.strokeStyle = idx === 0 ? 'rgba(110, 231, 183, 0.55)' : 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(1.5, fontSize * 0.08);
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, curX + pw / 2, y + pillH / 2 + 1);
    curX += pw + gap;
  });
  ctx.restore();
}

function renderHeroStory(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  logoImg: HTMLImageElement | null,
  shortUrl: string
) {
  // Deep emerald & warm twilight backdrop (ATM from Screenshot 1)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#042F24');
  bg.addColorStop(0.38, '#065F46');
  bg.addColorStop(0.76, '#053A2C');
  bg.addColorStop(1, '#021C15');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Warm golden-amber atmospheric aura behind hero phone
  const warmGlow = ctx.createRadialGradient(w * 0.72, h * 0.56, 40, w * 0.68, h * 0.56, w * 0.8);
  warmGlow.addColorStop(0, 'rgba(245, 158, 11, 0.42)');
  warmGlow.addColorStop(0.45, 'rgba(217, 119, 6, 0.16)');
  warmGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = warmGlow;
  ctx.fillRect(0, 0, w, h);

  // Soft emerald highlight top-left
  const emeraldGlow = ctx.createRadialGradient(w * 0.2, h * 0.2, 30, w * 0.2, h * 0.2, w * 0.7);
  emeraldGlow.addColorStop(0, 'rgba(52, 211, 153, 0.26)');
  emeraldGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
  ctx.fillStyle = emeraldGlow;
  ctx.fillRect(0, 0, w, h);

  drawIslamicLattice(ctx, w, h, 118, 0.065);

  // Mosque arch silhouette subtly framing bottom half
  ctx.save();
  ctx.strokeStyle = 'rgba(252, 211, 77, 0.16)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.62, w * 0.58, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();
  ctx.restore();

  // Brand lockup at top
  const badgeSz = 112;
  drawBrandMarkBadge(ctx, logoImg, (w - badgeSz) / 2, 108, badgeSz);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FCD34D';
  ctx.font = `700 28px ${FONT_STACK}`;
  ctx.fillText('PC IPNU · PC IPPNU KABUPATEN CIREBON', w / 2, 248);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 84px ${FONT_STACK}`;
  ctx.fillText('Caruban CORE', w / 2, 294);

  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 36px ${FONT_STACK}`;
  ctx.fillText('Super App Pelajar NU Terlengkap', w / 2, 396);

  // Golden accent bar
  roundRect(ctx, w / 2 - 64, 462, 128, 6, 3);
  ctx.fillStyle = '#FBBF24';
  ctx.fill();

  // Centerpiece hero phone
  const phoneW = 560;
  const phoneH = 1090;
  const phoneX = (w - phoneW) / 2;
  const phoneY = 516;
  drawPhoneShell(ctx, phoneX, phoneY, phoneW, phoneH, (sx, sy, sw, sh) => {
    drawBerandaScreen(ctx, sx, sy, sw, sh, logoImg);
  });

  // Bottom badges + URL
  drawPwaPill(ctx, w / 2, 1666, 26, false);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.font = `700 32px ${FONT_STACK}`;
  ctx.fillText(shortUrl, w / 2, 1756, 920);

  ctx.fillStyle = 'rgba(209, 250, 229, 0.78)';
  ctx.font = `500 24px ${FONT_STACK}`;
  ctx.fillText('Digitalisasi Organisasi, Melestarikan Tradisi', w / 2, 1810);
}

function renderShowcaseWide(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  logoImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement,
  shortUrl: string
) {
  // Rich emerald geometric banner (ATM from Screenshot 2)
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#045D47');
  bg.addColorStop(0.5, '#07785B');
  bg.addColorStop(1, '#033C2E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Warm golden accent glow right behind fanned phones
  const glow = ctx.createRadialGradient(w * 0.74, h * 0.5, 40, w * 0.74, h * 0.5, 440);
  glow.addColorStop(0, 'rgba(110, 231, 183, 0.25)');
  glow.addColorStop(1, 'rgba(110, 231, 183, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  drawIslamicLattice(ctx, w, h, 96, 0.085);

  // Left editorial column
  const leftX = 72;
  drawBrandMarkBadge(ctx, logoImg, leftX, 118, 76);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FCD34D';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('PC IPNU · PC IPPNU KAB. CIREBON', leftX, 224);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 58px ${FONT_STACK}`;
  ctx.fillText('Caruban CORE', leftX, 260);
  ctx.font = `900 52px ${FONT_STACK}`;
  ctx.fillStyle = '#A7F3D0';
  ctx.fillText('Super App', leftX, 326);

  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `500 22px ${FONT_STACK}`;
  ctx.fillText('Al-Quran, Amaliah, Ruang Kerja SK,', leftX, 408);
  ctx.fillText('Agenda QR, TOR AI & Marketplace.', leftX, 438);

  drawPwaPill(ctx, leftX, 496, 17, true);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 21px ${FONT_STACK}`;
  ctx.fillText(shortUrl, leftX, 558, 445);

  // Right multi-screen showcase (3 staggered clean phones)
  // Back-left phone: Al-Quran
  drawPhoneShell(ctx, 560, -48, 226, 440, (sx, sy, sw, sh) => {
    drawQuranMiniScreen(ctx, sx, sy, sw, sh);
  });

  // Back-right phone: Presensi QR & TOR AI
  drawPhoneShell(ctx, 1004, 156, 226, 440, (sx, sy, sw, sh) => {
    drawQrFeatureMiniScreen(ctx, sx, sy, sw, sh, qrCanvas);
  });

  // Front-center phone: Beranda
  drawPhoneShell(ctx, 738, 92, 290, 566, (sx, sy, sw, sh) => {
    drawBerandaScreen(ctx, sx, sy, sw, sh, logoImg);
  });

  // Top gold accent strip
  ctx.fillStyle = '#FBBF24';
  ctx.fillRect(0, 0, w, 7);
}

function renderQrCard(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  logoImg: HTMLImageElement | null,
  qrCanvas: HTMLCanvasElement,
  shortUrl: string
) {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#04382B');
  bg.addColorStop(0.55, '#065F46');
  bg.addColorStop(1, '#02231B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  drawIslamicLattice(ctx, w, h, 104, 0.075);

  // Top golden line
  ctx.fillStyle = '#FBBF24';
  ctx.fillRect(0, 0, w, 12);

  // Logo & heading
  const logoSz = 96;
  drawBrandMarkBadge(ctx, logoImg, (w - logoSz) / 2, 74, logoSz);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FCD34D';
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText('PC IPNU & PC IPPNU KABUPATEN CIREBON', w / 2, 194);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 66px ${FONT_STACK}`;
  ctx.fillText('Caruban CORE', w / 2, 232);

  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 29px ${FONT_STACK}`;
  ctx.fillText('Pindai QR untuk Membuka & Memasang', w / 2, 314);

  // Elevated white QR card
  const cardW = 540;
  const cardH = 560;
  const cardX = (w - cardW) / 2;
  const cardY = 382;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.38)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 18;
  roundRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  const qrSize = 420;
  ctx.drawImage(qrCanvas, cardX + (cardW - qrSize) / 2, cardY + 38, qrSize, qrSize);

  // URL pill inside white card
  const urlPillW = 460;
  const urlPillH = 54;
  const urlPillX = (w - urlPillW) / 2;
  const urlPillY = cardY + cardH - 78;
  roundRect(ctx, urlPillX, urlPillY, urlPillW, urlPillH, 27);
  ctx.fillStyle = '#ECFDF5';
  ctx.fill();
  ctx.strokeStyle = '#A7F3D0';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#065F46';
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(shortUrl, w / 2, urlPillY + urlPillH / 2 + 1, 420);

  // 2x2 highlight pillars
  const pillars = [
    { title: 'Al-Quran & Amaliah', desc: 'Ibadah harian & kitab' },
    { title: 'Ruang Kerja SK & NIA', desc: 'Data kader & administrasi' },
    { title: 'Agenda, QR & TOR AI', desc: 'Presensi & rundown otomatis' },
    { title: 'Pustaka & Marketplace', desc: 'Literasi & ekonomi pimpinan' },
  ];

  const pGap = 22;
  const pW = (w - 130 - pGap) / 2;
  const pH = 104;
  const pStartY = 994;

  pillars.forEach((p, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const px = 65 + col * (pW + pGap);
    const py = pStartY + row * (pH + pGap);

    roundRect(ctx, px, py, pW, pH, 22);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(167,243,208,0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FCD34D';
    ctx.font = `800 25px ${FONT_STACK}`;
    ctx.fillText(p.title, px + 28, py + 22);

    ctx.fillStyle = '#D1FAE5';
    ctx.font = `500 20px ${FONT_STACK}`;
    ctx.fillText(p.desc, px + 28, py + 58);
  });

  // Bottom footer
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = `600 23px ${FONT_STACK}`;
  ctx.fillText('Web App / PWA  ·  Android, iOS & Desktop', w / 2, 1262);
}

export async function renderSharePosterToBlob(
  slide: ShareSlideConfig,
  appUrl: string
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = slide.width;
  canvas.height = slide.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pembuatan poster gambar.');
  }

  const shortUrl = formatShortDisplayUrl(appUrl);
  const logoImg = await loadImage('/pwa-512x512.png');

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, appUrl, {
    width: 480,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#064E3B',
      light: '#FFFFFF',
    },
  });

  const slideId: ShareSlideId = slide.id;
  if (slideId === 'hero-story') {
    renderHeroStory(ctx, slide.width, slide.height, logoImg, shortUrl);
  } else if (slideId === 'showcase-wide') {
    renderShowcaseWide(ctx, slide.width, slide.height, logoImg, qrCanvas, shortUrl);
  } else {
    renderQrCard(ctx, slide.width, slide.height, logoImg, qrCanvas, shortUrl);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Gagal mengekspor gambar poster.'));
      },
      'image/png',
      0.95
    );
  });
}

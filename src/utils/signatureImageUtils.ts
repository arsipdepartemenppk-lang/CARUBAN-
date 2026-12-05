const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const MAX_SIGNATURE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ProcessSignatureOptions {
  removeWhiteBg?: boolean;
  maxDimension?: number;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar tanda tangan.'));
      }
    };
    reader.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Format gambar tanda tangan tidak valid atau rusak.'));
    img.src = src;
  });
}

/**
 * Memproses file gambar tanda tangan (PNG/JPG/WebP/SVG) menjadi PNG beresolusi rapi,
 * opsional menghapus latar belakang kertas putih agar transparan, dan memangkas margin kosong.
 */
export async function processUploadedSignatureFile(
  file: File,
  options: ProcessSignatureOptions = {}
): Promise<string> {
  const { removeWhiteBg = true, maxDimension = 900 } = options;

  if (!ALLOWED_IMAGE_MIME.has(file.type) && !/\.(png|jpe?g|webp|svg)$/i.test(file.name)) {
    throw new Error('Format file harus berupa PNG, JPG, WebP, atau SVG.');
  }
  if (file.size > MAX_SIGNATURE_FILE_BYTES) {
    throw new Error('Ukuran file tanda tangan maksimal 5 MB.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);

  const srcWidth = img.naturalWidth || img.width || 400;
  const srcHeight = img.naturalHeight || img.height || 200;
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar kanvas.');
  }

  ctx.clearRect(0, 0, targetWidth, targetHeight);
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
  const pixels = imageData.data;

  let minX = targetWidth;
  let minY = targetHeight;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < targetWidth; x++) {
      const idx = (y * targetWidth + x) * 4;
      const r = pixels[idx];
      const g = pixels[idx + 1];
      const b = pixels[idx + 2];
      let a = pixels[idx + 3];

      if (removeWhiteBg && a > 0) {
        const minChannel = Math.min(r, g, b);
        const maxChannel = Math.max(r, g, b);
        const saturationSpread = maxChannel - minChannel;

        // Near-white / light-gray paper background -> transparent
        if (minChannel >= 215 && saturationSpread <= 30) {
          a = 0;
          pixels[idx + 3] = 0;
        } else if (minChannel >= 185 && saturationSpread <= 28) {
          // Soft edge feathering to prevent jagged halos
          const ratio = (215 - minChannel) / 30;
          a = Math.max(0, Math.min(255, Math.round(a * ratio)));
          pixels[idx + 3] = a;
        }
      }

      if (a > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Trim excessive transparent margins while keeping a small breathing room
  if (maxX >= minX && maxY >= minY) {
    const pad = 8;
    const cropX = Math.max(0, minX - pad);
    const cropY = Math.max(0, minY - pad);
    const cropW = Math.min(targetWidth - cropX, maxX - minX + 1 + pad * 2);
    const cropH = Math.min(targetHeight - cropY, maxY - minY + 1 + pad * 2);

    if (cropW > 0 && cropH > 0) {
      const trimmedCanvas = document.createElement('canvas');
      trimmedCanvas.width = cropW;
      trimmedCanvas.height = cropH;
      const trimmedCtx = trimmedCanvas.getContext('2d');
      if (trimmedCtx) {
        trimmedCtx.drawImage(canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
        return trimmedCanvas.toDataURL('image/png');
      }
    }
  }

  return canvas.toDataURL('image/png');
}

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import { execFile } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

function createLucideDirectImportsPlugin(): Plugin {
  const iconExportMap = new Map<string, { file: string; exported: string }>();
  const lucideEsmDir = path.resolve(__dirname, 'node_modules/lucide-react/dist/esm');
  const lucideEntryPath = path.join(lucideEsmDir, 'lucide-react.mjs');

  const ensureLoaded = () => {
    if (iconExportMap.size > 0 || !fs.existsSync(lucideEntryPath)) return;
    const raw = fs.readFileSync(lucideEntryPath, 'utf8');
    const lineRe = /^export\s+\{([^}]+)\}\s+from\s+['"]\.\/([^'"]+)['"];?/gm;
    let match: RegExpExecArray | null;
    while ((match = lineRe.exec(raw)) !== null) {
      const specifiers = match[1].split(',');
      const relFile = match[2];
      const absFile = path.resolve(lucideEsmDir, relFile);
      for (const spec of specifiers) {
        const parts = spec.trim().split(/\s+as\s+/);
        const orig = parts[0]?.trim();
        const alias = (parts[1] || parts[0])?.trim();
        if (orig && alias) {
          iconExportMap.set(alias, { file: absFile, exported: orig });
        }
      }
    }
  };

  return {
    name: 'lucide-direct-imports',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      ensureLoaded();
    },
    transform(code, id) {
      if (id.includes('node_modules') || !code.includes('lucide-react')) return null;
      ensureLoaded();
      if (iconExportMap.size === 0) return null;

      let changed = false;
      const rewritten = code.replace(
        /import\s*\{([^}]+)\}\s*from\s*['"]lucide-react['"]\s*;?/g,
        (full, specBlock: string) => {
          const origNewlines = (full.match(/\n/g) || []).length;
          const specs = specBlock
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const outStatements: string[] = [];
          for (const spec of specs) {
            if (spec.startsWith('type ')) continue;
            const [rawImported, rawLocal] = spec.split(/\s+as\s+/).map((s) => s.trim());
            const entry = iconExportMap.get(rawImported);
            if (!entry) {
              return full;
            }
            const localName = rawLocal || rawImported;
            outStatements.push(
              `import { ${entry.exported} as ${localName} } from ${JSON.stringify(entry.file)};`
            );
          }
          changed = true;
          return outStatements.join(' ') + '\n'.repeat(origNewlines);
        }
      );

      return changed ? { code: rewritten, map: null } : null;
    },
  };
}

const ESBUILD_VENDOR_ENTRIES: Record<string, string> = {
  'react': 'react',
  'react-dom': 'react-dom',
  'react-dom-client': 'react-dom/client',
  'react-jsx-runtime': 'react/jsx-runtime',
  'react-router-dom': 'react-router-dom',
  'recharts': 'recharts',
  'framer-motion': 'framer-motion',
  'react-markdown': 'react-markdown',
  'leaflet': 'leaflet',
  'react-leaflet': 'react-leaflet',
  'react-qr-code': 'react-qr-code',
  'react-joyride': 'react-joyride',
  'react-easy-crop': 'react-easy-crop',
  'qrcode': 'qrcode',
  'date-fns': 'date-fns',
  'date-fns-locale': 'date-fns/locale',
  'xlsx': 'xlsx',
  'pdfjs-dist': 'pdfjs-dist',
  'html5-qrcode': 'html5-qrcode',
  'jspdf': 'jspdf',
  'jspdf-autotable': 'jspdf-autotable',
  'html2canvas': 'html2canvas',
  'jszip': 'jszip',
  'crypto-js': 'crypto-js',
  'fuse-js': 'fuse.js',
  'idb': 'idb',
  'browser-image-compression': 'browser-image-compression',
  'firebase-app': 'firebase/app',
  'firebase-auth': 'firebase/auth',
  'firebase-firestore': 'firebase/firestore',
  'firebase-storage': 'firebase/storage',
  'firebase-messaging': 'firebase/messaging',
  'maplibre-gl': 'maplibre-gl',
  'tailwind-merge': 'tailwind-merge',
  'clsx': 'clsx',
};

const CJS_NAMED_WRAPPER_SPECS = [
  'react',
  'react-dom',
  'react-dom/client',
  'react/jsx-runtime',
  'react-qr-code',
];

function getCjsNamedExports(specifier: string): string[] {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const resolved = require.resolve(specifier);
    delete require.cache[resolved];
    const mod = require(resolved);
    return Object.keys(mod).filter(
      (k) =>
        /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) &&
        k !== 'default' &&
        k !== '__esModule' &&
        k !== 'act' &&
        k !== 'captureOwnerStack'
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
}

function getVendorCacheKey(): string {
  const hash = crypto.createHash('sha256');
  hash.update(JSON.stringify(ESBUILD_VENDOR_ENTRIES));
  hash.update(JSON.stringify(CJS_NAMED_WRAPPER_SPECS));
  const lockPath = path.resolve(__dirname, 'package-lock.json');
  if (fs.existsSync(lockPath)) {
    hash.update(fs.readFileSync(lockPath));
  } else {
    const pkgPath = path.resolve(__dirname, 'package.json');
    if (fs.existsSync(pkgPath)) {
      hash.update(fs.readFileSync(pkgPath));
    }
  }
  return hash.digest('hex').slice(0, 16);
}

function createEsbuildVendorPlugin(): Plugin {
  const specifierToUrl = new Map<string, string>();
  let cacheDir: string | null = null;
  let outputFileNames: string[] = [];

  return {
    name: 'esbuild-vendor-prebundle',
    apply: 'build',
    enforce: 'pre',
    async buildStart() {
      specifierToUrl.clear();
      outputFileNames = [];

      const cacheRoot = path.resolve(__dirname, 'node_modules/.cache');
      fs.mkdirSync(cacheRoot, { recursive: true });
      const targetCacheDir = path.join(cacheRoot, `caruban-vendor-${getVendorCacheKey()}`);
      const readyMarker = path.join(targetCacheDir, '.ready');
      cacheDir = targetCacheDir;

      if (!fs.existsSync(readyMarker)) {
        const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caruban-vendor-'));
        try {
          const shimExports: Record<string, string[]> = {};
          for (const spec of CJS_NAMED_WRAPPER_SPECS) {
            shimExports[spec] = getCjsNamedExports(spec);
          }

      const runnerScript = `
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';

const entries = ${JSON.stringify(ESBUILD_VENDOR_ENTRIES)};
const shimExports = ${JSON.stringify(shimExports)};
const rootDir = ${JSON.stringify(__dirname)};
const outDir = ${JSON.stringify(tempOutDir)};

const shimPlugin = {
  name: 'cjs-named-shim',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.kind !== 'entry-point') return null;
      if (shimExports[args.path] || args.path === 'date-fns/locale') {
        return { path: args.path, namespace: 'esbuild-vendor-shim' };
      }
      return null;
    });
    build.onLoad({ filter: /.*/, namespace: 'esbuild-vendor-shim' }, (args) => {
      if (args.path === 'date-fns/locale') {
        return {
          contents: "export { id } from 'date-fns/locale/id';",
          resolveDir: rootDir,
          loader: 'js',
        };
      }
      const names = shimExports[args.path] || [];
      const contents = [
        'import mod from ' + JSON.stringify(args.path) + ';',
        'const resolvedDefault = (mod && typeof mod === "object" && mod.__esModule && "default" in mod) ? mod.default : mod;',
        'export default resolvedDefault;',
        names.length > 0 ? 'export const { ' + names.join(', ') + ' } = mod;' : '',
      ].join('\\n');
      return { contents, resolveDir: rootDir, loader: 'js' };
    });
  },
};

await esbuild.build({
  entryPoints: entries,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  treeShaking: true,
  legalComments: 'none',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  mainFields: ['browser', 'module', 'main'],
  conditions: ['browser', 'import', 'module', 'default'],
  outdir: outDir,
  entryNames: 'vendor-[name]-[hash]',
  chunkNames: 'vendor-chunk-[hash]',
  plugins: [shimPlugin],
  write: true,
});
`;

          // Run esbuild in an isolated short-lived subprocess so its ~330MB service exits before Rollup runs
          await execFileAsync(process.execPath, ['--input-type=module', '-e', runnerScript], {
            cwd: __dirname,
            env: { ...process.env, NODE_OPTIONS: '' },
            maxBuffer: 10 * 1024 * 1024,
          });

          fs.rmSync(targetCacheDir, { recursive: true, force: true });
          fs.mkdirSync(targetCacheDir, { recursive: true });
          for (const file of fs.readdirSync(tempOutDir)) {
            if (file.endsWith('.js')) {
              fs.copyFileSync(path.join(tempOutDir, file), path.join(targetCacheDir, file));
            }
          }
          fs.writeFileSync(readyMarker, new Date().toISOString());
        } finally {
          fs.rmSync(tempOutDir, { recursive: true, force: true });
        }
      }

      const sortedKeys = Object.keys(ESBUILD_VENDOR_ENTRIES).sort((a, b) => b.length - a.length);
      const files = fs.readdirSync(targetCacheDir).filter((f) => f.endsWith('.js'));
      outputFileNames = files;

      const entryNameToUrl = new Map<string, string>();
      for (const baseName of files) {
        for (const key of sortedKeys) {
          if (baseName.startsWith(`vendor-${key}-`) && baseName.endsWith('.js')) {
            entryNameToUrl.set(key, `/assets/${baseName}`);
            break;
          }
        }
      }

      for (const [entryKey, specifier] of Object.entries(ESBUILD_VENDOR_ENTRIES)) {
        const url = entryNameToUrl.get(entryKey);
        if (url) {
          specifierToUrl.set(specifier, url);
        }
      }
    },
    resolveId(source) {
      const prebundledUrl = specifierToUrl.get(source);
      if (prebundledUrl) {
        return { id: prebundledUrl, external: true };
      }
      return null;
    },
    generateBundle() {
      if (!cacheDir) return;
      for (const baseName of outputFileNames) {
        const filePath = path.join(cacheDir, baseName);
        if (fs.existsSync(filePath)) {
          this.emitFile({
            type: 'asset',
            fileName: `assets/${baseName}`,
            source: fs.readFileSync(filePath),
          });
        }
      }
    },
  };
}

function collectReferencedAiStudioAssets(): Set<string> {
  const referenced = new Set<string>();
  const scanDirs = [path.resolve(__dirname, 'src')];
  const scanFiles = [path.resolve(__dirname, 'index.html'), path.resolve(__dirname, 'server.ts')];

  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx|js|jsx|html|css|json)$/i.test(entry.name)) {
        scanFiles.push(fullPath);
      }
    }
  };
  for (const dir of scanDirs) walk(dir);

  const refRe = /\/assets\/aistudio\/([A-Za-z0-9._-]+)/g;
  for (const filePath of scanFiles) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = refRe.exec(text)) !== null) {
      if (match[1]) referenced.add(match[1]);
    }
  }
  return referenced;
}

function createPruneUnusedAiStudioAssetsPlugin(): Plugin {
  return {
    name: 'prune-unused-aistudio-assets',
    apply: 'build',
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || path.resolve(__dirname, 'dist');
      const distAiStudioDir = path.join(outDir, 'assets', 'aistudio');
      if (!fs.existsSync(distAiStudioDir)) return;

      const referenced = collectReferencedAiStudioAssets();
      for (const entry of fs.readdirSync(distAiStudioDir)) {
        if (!referenced.has(entry)) {
          fs.rmSync(path.join(distAiStudioDir, entry), { recursive: true, force: true });
        }
      }
      if (fs.readdirSync(distAiStudioDir).length === 0) {
        fs.rmdirSync(distAiStudioDir);
      }
    },
  };
}

function collectAppSyncMetadata() {
  const now = new Date();
  const buildIso = now.toISOString();
  const buildEdition = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(now);

  const appTsxPath = path.resolve(__dirname, 'src/App.tsx');
  const layoutTsxPath = path.resolve(__dirname, 'src/components/Layout/AppLayout.tsx');
  const panduanTsPath = path.resolve(__dirname, 'src/data/panduanData.ts');

  const routeSet = new Set<string>();
  if (fs.existsSync(appTsxPath)) {
    const appSource = fs.readFileSync(appTsxPath, 'utf8');
    const routeRe = /<Route\s+path=["']([^"']+)["']/g;
    let match: RegExpExecArray | null;
    while ((match = routeRe.exec(appSource)) !== null) {
      if (match[1] && match[1] !== '*') {
        routeSet.add(match[1]);
      }
    }
  }

  let hashAcc = 2166136261;
  for (const filePath of [appTsxPath, layoutTsxPath, panduanTsPath]) {
    if (!fs.existsSync(filePath)) continue;
    const text = fs.readFileSync(filePath, 'utf8');
    for (let i = 0; i < text.length; i++) {
      hashAcc ^= text.charCodeAt(i);
      hashAcc = Math.imul(hashAcc, 16777619) >>> 0;
    }
  }

  const pkgPath = path.resolve(__dirname, 'package.json');
  let pkgVersion = '1.0.0';
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (parsed?.version && parsed.version !== '0.0.0') {
        pkgVersion = String(parsed.version);
      }
    } catch {
      // ignore invalid package.json
    }
  }

  const dateStamp = buildIso.slice(0, 10).replace(/-/g, '');
  const shortHash = hashAcc.toString(16).padStart(8, '0').slice(0, 6).toUpperCase();

  return {
    buildEdition,
    buildIso,
    buildSignature: `v${pkgVersion} · ${dateStamp}-${shortHash}`,
    activeRoutes: Array.from(routeSet),
  };
}

export default defineConfig(({ command, mode }) => {
  const isProdBuild = command === 'build' || mode === 'production';
  if (command === 'build') {
    process.env.NODE_ENV = 'production';
  }
  const appSyncMeta = collectAppSyncMetadata();
  return {
    define: {
      'process.env.NODE_ENV': JSON.stringify(isProdBuild ? 'production' : mode || 'development'),
      '__APP_BUILD_EDITION__': JSON.stringify(appSyncMeta.buildEdition),
      '__APP_BUILD_ISO__': JSON.stringify(appSyncMeta.buildIso),
      '__APP_BUILD_SIGNATURE__': JSON.stringify(appSyncMeta.buildSignature),
      '__APP_ACTIVE_ROUTES__': JSON.stringify(appSyncMeta.activeRoutes),
    },
    build: {
      outDir: 'dist',
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: 'esbuild',
      reportCompressedSize: false,
      sourcemap: false,
      chunkSizeWarningLimit: 3000,
      rollupOptions: {
        cache: false,
        maxParallelFileOps: 12,
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            return 'vendor-misc';
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      createLucideDirectImportsPlugin(),
      createEsbuildVendorPlugin(),
      createPruneUnusedAiStudioAssetsPlugin(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        includeAssets: [
          'favicon.ico',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-192x192.png',
          'pwa-maskable-512x512.png',
        ],
        devOptions: {
          enabled: false,
          type: 'module',
        },
        manifest: {
          id: '/',
          name: 'Caruban Core — PC IPNU IPPNU Kabupaten Cirebon',
          short_name: 'Caruban Core',
          description:
            'Pusat komando digital resmi PC IPNU IPPNU Kabupaten Cirebon. Kelola keanggotaan, akreditasi komisariat, presensi, dan pemetaan wilayah.',
          theme_color: '#059669',
          background_color: '#059669',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,json,webmanifest}'],
          globIgnores: ['**/books/**', '**/data/**', '**/assets/aistudio/**', '**/pdf.worker.min.mjs', '**/cmaps/**', '**/standard_fonts/**'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'lucide-react',
        'framer-motion',
        'clsx',
        'tailwind-merge',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/storage',
        'react-markdown',
        'react-qr-code',
        'html5-qrcode',
        'jszip',
      ],
    },
    server: {
      hmr: false,
      allowedHosts: [
        '.run.app',
        '.aistudio.google.com',
        '.googleusercontent.com',
        'localhost',
        '127.0.0.1',
      ],
    },
  };
});

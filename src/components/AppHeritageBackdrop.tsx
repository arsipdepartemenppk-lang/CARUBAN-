import React, { useState } from 'react';
import { useTheme } from './ThemeProvider';
import { useFirebase } from './FirebaseProvider';
import { LOGO_IPNU, LOGO_IPPNU } from '../utils/pdfUtils';
import { isAdminOrDeveloper, isPermanentAdminDeveloperEmail } from '../utils/rbac';
import { LoginFoundersBackdrop } from './LoginFoundersBackdrop';
import { cn } from '../lib/utils';

const FallbackEmblemSvg: React.FC<{ label: 'IPNU' | 'IPPNU'; isDark: boolean }> = ({
  label,
  isDark,
}) => (
  <svg
    viewBox="0 0 120 120"
    className={cn('w-full h-full', isDark ? 'text-emerald-300' : 'text-emerald-800')}
    fill="none"
    aria-hidden="true"
  >
    <circle cx="60" cy="60" r="52" stroke="currentColor" strokeWidth="2.5" strokeDasharray="4 3" />
    <circle cx="60" cy="60" r="42" stroke="currentColor" strokeWidth="1.5" />
    <polygon
      points="60,22 66,44 88,44 70,57 77,79 60,66 43,79 50,57 32,44 54,44"
      stroke="currentColor"
      strokeWidth="2"
      fill="currentColor"
      fillOpacity="0.14"
    />
    <text
      x="60"
      y="102"
      textAnchor="middle"
      fontSize="11"
      fontWeight="700"
      fill="currentColor"
      letterSpacing="2"
    >
      {label}
    </text>
  </svg>
);

export const AppHeritageBackdrop: React.FC = () => {
  const { resolvedTheme, backdropMode } = useTheme();
  const { user, userData, role } = useFirebase();
  const [ipnuError, setIpnuError] = useState(false);
  const [ippnuError, setIppnuError] = useState(false);

  if (backdropMode === 'plain') {
    return null;
  }

  const isDark = resolvedTheme === 'dark';
  const isAdminDev =
    isAdminOrDeveloper(role) || isPermanentAdminDeveloperEmail(user?.email);
  const banom = userData?.banom;

  const showSingleIpnu = !isAdminDev && banom === 'IPNU';
  const showSingleIppnu = !isAdminDev && banom === 'IPPNU';
  const showDualEmblem = isAdminDev || (!showSingleIpnu && !showSingleIppnu);
  const isFoundersMode = backdropMode === 'founders';

  const renderEmblems = (sizeClass: string) => (
    <>
      {showSingleIpnu && (
        <div className={cn(sizeClass, 'flex items-center justify-center p-2')}>
          {!ipnuError ? (
            <img
              src={LOGO_IPNU}
              alt="Watermark IPNU"
              referrerPolicy="no-referrer"
              onError={() => setIpnuError(true)}
              className={cn(
                'w-full h-full object-contain',
                isDark ? 'brightness-110 contrast-110 saturate-75' : 'contrast-110 saturate-75'
              )}
            />
          ) : (
            <FallbackEmblemSvg label="IPNU" isDark={isDark} />
          )}
        </div>
      )}

      {showSingleIppnu && (
        <div className={cn(sizeClass, 'flex items-center justify-center p-2')}>
          {!ippnuError ? (
            <img
              src={LOGO_IPPNU}
              alt="Watermark IPPNU"
              referrerPolicy="no-referrer"
              onError={() => setIppnuError(true)}
              className={cn(
                'w-full h-full object-contain',
                isDark ? 'brightness-110 contrast-110 saturate-75' : 'contrast-110 saturate-75'
              )}
            />
          ) : (
            <FallbackEmblemSvg label="IPPNU" isDark={isDark} />
          )}
        </div>
      )}

      {showDualEmblem && (
        <div className="flex items-center justify-center gap-3 sm:gap-5 px-2">
          <div className={cn(sizeClass, 'flex items-center justify-center')}>
            {!ipnuError ? (
              <img
                src={LOGO_IPNU}
                alt="Watermark IPNU"
                referrerPolicy="no-referrer"
                onError={() => setIpnuError(true)}
                className={cn(
                  'w-full h-full object-contain',
                  isDark ? 'brightness-110 contrast-110 saturate-75' : 'contrast-110 saturate-75'
                )}
              />
            ) : (
              <FallbackEmblemSvg label="IPNU" isDark={isDark} />
            )}
          </div>
          <div className={cn(sizeClass, 'flex items-center justify-center')}>
            {!ippnuError ? (
              <img
                src={LOGO_IPPNU}
                alt="Watermark IPPNU"
                referrerPolicy="no-referrer"
                onError={() => setIppnuError(true)}
                className={cn(
                  'w-full h-full object-contain',
                  isDark ? 'brightness-110 contrast-110 saturate-75' : 'contrast-110 saturate-75'
                )}
              />
            ) : (
              <FallbackEmblemSvg label="IPPNU" isDark={isDark} />
            )}
          </div>
        </div>
      )}
    </>
  );

  return (
    <>
      {isFoundersMode ? (
        <>
          <LoginFoundersBackdrop isDark={isDark} variant="workspace" />
          {/* Subtle Mega Mendung corner accent over founders slideshow */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
          >
            <svg
              viewBox="0 0 360 220"
              className={cn(
                'absolute top-12 right-0 w-72 sm:w-96 h-auto',
                isDark ? 'text-emerald-300/[0.11]' : 'text-emerald-800/[0.09]'
              )}
              fill="none"
            >
              <path
                d="M360 18 C320 18 308 42 280 42 C252 42 246 18 214 18 C184 18 176 48 144 48 C114 48 108 26 76 26 C46 26 32 54 0 54"
                stroke="currentColor"
                strokeWidth="1.4"
              />
              <path
                d="M360 46 C328 46 318 72 288 72 C258 72 252 48 220 48 C190 48 182 80 148 80 C118 80 112 58 84 58"
                stroke="currentColor"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        </>
      ) : (
        /* Logo-Only Heritage Mode */
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
        >
          <div
            className={cn(
              'absolute -top-24 -right-24 w-[480px] h-[480px] rounded-full blur-3xl transition-opacity duration-500',
              isDark ? 'bg-emerald-500/[0.11]' : 'bg-emerald-500/[0.10]'
            )}
          />
          <div
            className={cn(
              'absolute -bottom-28 -left-24 w-[440px] h-[440px] rounded-full blur-3xl transition-opacity duration-500',
              isDark ? 'bg-amber-400/[0.06]' : 'bg-teal-500/[0.08]'
            )}
          />

          <svg
            className={cn(
              'absolute inset-0 w-full h-full',
              isDark ? 'text-emerald-300/[0.045]' : 'text-emerald-900/[0.04]'
            )}
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <pattern
                id="caruban-stationery-stars"
                width="96"
                height="96"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M0 96 L96 0"
                  stroke="currentColor"
                  strokeWidth="0.6"
                  strokeDasharray="2 6"
                  opacity="0.45"
                />
                <circle cx="48" cy="48" r="1.4" fill="currentColor" />
                <circle cx="48" cy="36" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="57" cy="40" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="60" cy="49" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="54" cy="58" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="42" cy="58" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="36" cy="49" r="0.85" fill="currentColor" opacity="0.7" />
                <circle cx="39" cy="40" r="0.85" fill="currentColor" opacity="0.7" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#caruban-stationery-stars)" />
          </svg>

          <div className="absolute inset-0 flex items-center justify-center sm:justify-end sm:items-end sm:p-12 lg:p-16 pb-20 lg:pb-14">
            <div
              className={cn(
                'relative flex items-center justify-center transition-opacity duration-500',
                isDark ? 'opacity-[0.13]' : 'opacity-[0.11]'
              )}
            >
              <div
                className={cn(
                  'absolute rounded-full border border-dashed pointer-events-none',
                  showDualEmblem ? 'w-72 h-72 sm:w-96 sm:h-96' : 'w-60 h-60 sm:w-80 sm:h-80',
                  isDark ? 'border-emerald-300/45' : 'border-emerald-800/40'
                )}
              />
              {renderEmblems(showDualEmblem ? 'w-28 h-28 sm:w-40 sm:h-40' : 'w-48 h-48 sm:w-64 sm:h-64')}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Floating Corner Seal so IPNU-IPPNU emblem remains visible across all menus */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none select-none fixed bottom-20 lg:bottom-5 right-4 lg:right-6 z-0 transition-opacity duration-500',
          isDark ? 'opacity-[0.10]' : 'opacity-[0.09]'
        )}
      >
        {renderEmblems(showDualEmblem ? 'w-11 h-11 sm:w-12 sm:h-12' : 'w-12 h-12 sm:w-14 sm:h-14')}
      </div>
    </>
  );
};

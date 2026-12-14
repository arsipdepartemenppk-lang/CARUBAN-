import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { cn } from '../lib/utils';

import foundingHallImg from '../assets/images/founding_heritage_hall_1795519033939.jpg';

const founderIpnuImg = '/assets/aistudio/download_dc59a8ab.jpg';
const founderIppnuImg = '/assets/aistudio/download__1__83928daa.jpg';

interface FounderPortrait {
  id: 'ipnu' | 'ippnu';
  image: string;
  name: string;
  role: string;
  alt: string;
  objectPosition: string;
}

const FOUNDER_PORTRAITS: FounderPortrait[] = [
  {
    id: 'ipnu',
    image: founderIpnuImg,
    name: 'Prof. Dr. KH. M. Tolchah Mansoer',
    role: 'Pendiri IPNU · 1954',
    alt: 'Potret arsip Prof. Dr. KH. Mohammad Tolchah Mansoer, S.H., Pendiri IPNU',
    objectPosition: 'center 18%',
  },
  {
    id: 'ippnu',
    image: founderIppnuImg,
    name: 'Nyai Hj. Umroh Machfudzoh',
    role: 'Pendiri IPPNU · 1955',
    alt: 'Potret arsip Nyai Hj. Umroh Machfudzoh, Pendiri IPPNU',
    objectPosition: 'center 18%',
  },
];

interface LoginFoundersBackdropProps {
  isDark: boolean;
  variant?: 'login' | 'workspace';
}

export const LoginFoundersBackdrop: React.FC<LoginFoundersBackdropProps> = ({
  isDark,
  variant = 'login',
}) => {
  const shouldReduceMotion = useReducedMotion();
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const isWorkspace = variant === 'workspace';

  useEffect(() => {
    if (shouldReduceMotion) return;
    const timer = window.setInterval(() => {
      setSpotlightIndex((prev) => (prev + 1) % FOUNDER_PORTRAITS.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion]);

  const activePortrait = FOUNDER_PORTRAITS[spotlightIndex];

  return (
    <div
      aria-hidden="true"
      className={cn(
        isWorkspace ? 'absolute inset-0 z-0' : 'fixed inset-0 z-0',
        'overflow-hidden pointer-events-none select-none',
        isDark ? 'bg-zinc-950' : isWorkspace ? 'bg-[#f1f5f9]' : 'bg-[#EFECE4]'
      )}
    >
      {/* 1. Continuous 1954 Founding Conference Hall Stage (slow architectural breathing pan) */}
      <motion.img
        src={foundingHallImg}
        alt="Suasana arsip konferensi pelajar Nahdlatul Ulama tahun 1954"
        referrerPolicy="no-referrer"
        initial={shouldReduceMotion ? { scale: 1.04, x: '0%' } : { scale: 1.04, x: '-1.2%' }}
        animate={
          shouldReduceMotion
            ? { scale: 1.04, x: '0%' }
            : {
                scale: [1.04, 1.1, 1.04],
                x: ['-1.2%', '1.2%', '-1.2%'],
              }
        }
        transition={{
          duration: shouldReduceMotion ? 0 : 22,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className={cn(
          'w-full h-full object-cover object-center will-change-transform',
          isWorkspace
            ? isDark
              ? 'opacity-28 contrast-[1.06] saturate-[0.85]'
              : 'opacity-28 contrast-[1.03] saturate-[0.88]'
            : isDark
            ? 'opacity-48 contrast-[1.08] saturate-[0.88]'
            : 'opacity-85 contrast-[1.05] saturate-[0.95]'
        )}
      />

      {/* 2. Subtle Warm Window Sunbeam Shimmer synced with the hall's left windows */}
      {!shouldReduceMotion && (
        <motion.div
          animate={{ opacity: [0.18, 0.34, 0.18], x: ['-1%', '1.5%', '-1%'] }}
          transition={{ duration: 11, repeat: Infinity, ease: 'easeInOut' }}
          className={cn(
            'absolute inset-0 mix-blend-screen pointer-events-none',
            isDark
              ? 'bg-[radial-gradient(ellipse_55%_65%_at_22%_35%,rgba(251,191,36,0.12)_0%,transparent_70%)]'
              : 'bg-[radial-gradient(ellipse_55%_65%_at_22%_35%,rgba(255,248,230,0.38)_0%,transparent_72%)]'
          )}
        />
      )}

      {/* 3. Contrast & Atmospheric Depth Scrims */}
      <div
        className={cn(
          'absolute inset-0 transition-colors duration-500',
          isWorkspace
            ? isDark
              ? 'bg-gradient-to-br from-zinc-950/78 via-zinc-950/68 to-emerald-950/78'
              : 'bg-gradient-to-br from-slate-100/78 via-slate-100/66 to-emerald-50/72'
            : isDark
            ? 'bg-gradient-to-br from-zinc-950/70 via-zinc-950/50 to-emerald-950/72'
            : 'bg-gradient-to-b from-[#F7F4EC]/25 via-transparent to-stone-950/28'
        )}
      />
      <div
        className={cn(
          'absolute inset-0',
          isWorkspace
            ? isDark
              ? 'bg-[radial-gradient(circle_at_center,rgba(9,9,11,0.35)_0%,rgba(9,9,11,0.85)_100%)]'
              : 'bg-[radial-gradient(circle_at_center,rgba(241,245,249,0.28)_25%,rgba(241,245,249,0.72)_100%)]'
            : isDark
            ? 'bg-[radial-gradient(circle_at_center,rgba(9,9,11,0.22)_0%,rgba(9,9,11,0.8)_100%)]'
            : 'bg-[radial-gradient(circle_at_center,transparent_38%,rgba(15,23,42,0.22)_100%)]'
        )}
      />

      {/* 4. Museum Exhibition Portrait Layer */}
      {!isWorkspace ? (
        <>
          {/* Desktop / Tablet: Flanking Museum Portrait Plates inside the Conference Hall */}
          <div className="hidden md:flex absolute inset-0 items-center justify-between px-6 lg:px-14 xl:px-24">
            {FOUNDER_PORTRAITS.map((portrait, idx) => {
              const isSpotlight = idx === spotlightIndex;
              const isLeft = idx === 0;
              return (
                <motion.div
                  key={portrait.id}
                  initial={false}
                  animate={
                    shouldReduceMotion
                      ? { opacity: isSpotlight ? 0.96 : 0.72, scale: 1, y: 0 }
                      : {
                          opacity: isSpotlight ? 0.96 : 0.62,
                          scale: isSpotlight ? 1.03 : 0.95,
                          y: isSpotlight ? -6 : 6,
                        }
                  }
                  transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
                  className={cn(
                    'flex flex-col items-center',
                    isLeft ? '-translate-y-4 lg:-translate-y-6' : 'translate-y-4 lg:translate-y-6'
                  )}
                >
                  {/* Archival Museum Matboard Frame */}
                  <div
                    className={cn(
                      'relative p-2.5 lg:p-3 rounded-xl border transition-shadow duration-700',
                      isDark
                        ? 'bg-zinc-900/75 border-amber-200/20 shadow-[0_24px_56px_-12px_rgba(0,0,0,0.75)]'
                        : 'bg-[#F8F5ED]/88 border-stone-800/18 shadow-[0_24px_56px_-14px_rgba(28,25,23,0.34)]',
                      isSpotlight &&
                        (isDark
                          ? 'ring-1 ring-emerald-400/25'
                          : 'ring-1 ring-emerald-800/15')
                    )}
                  >
                    <div
                      className={cn(
                        'relative w-40 h-40 lg:w-48 lg:h-48 xl:w-52 xl:h-52 overflow-hidden rounded-lg border',
                        isDark ? 'border-white/10 bg-zinc-950' : 'border-stone-900/15 bg-stone-200'
                      )}
                    >
                      {!failedImages[portrait.id] ? (
                        <motion.img
                          src={portrait.image}
                          alt={portrait.alt}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [portrait.id]: true }))
                          }
                          animate={
                            shouldReduceMotion
                              ? { scale: 1.02 }
                              : { scale: isSpotlight ? 1.07 : 1.01 }
                          }
                          transition={{ duration: 6.5, ease: 'easeInOut' }}
                          style={{ objectPosition: portrait.objectPosition }}
                          className={cn(
                            'w-full h-full object-cover will-change-transform',
                            isDark
                              ? 'grayscale-[0.55] sepia-[0.18] contrast-[1.08]'
                              : 'grayscale-[0.45] sepia-[0.2] contrast-[1.06]'
                          )}
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-emerald-950 to-stone-900" />
                      )}

                      {/* Subtle Glass & Archival Vignette */}
                      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_55%,rgba(0,0,0,0.28)_100%)] pointer-events-none" />
                    </div>

                    {/* Museum Accession Caption */}
                    <div className="mt-2.5 text-center px-1 max-w-[12rem] lg:max-w-[13rem]">
                      <p
                        className={cn(
                          'text-[11px] font-semibold tracking-tight leading-snug truncate',
                          isDark ? 'text-zinc-100' : 'text-stone-900'
                        )}
                        style={{ fontFamily: 'var(--font-book)' }}
                      >
                        {portrait.name}
                      </p>
                      <p
                        className={cn(
                          'text-[10px] tracking-wide mt-0.5 tabular-nums',
                          isDark ? 'text-zinc-400' : 'text-stone-600'
                        )}
                      >
                        {portrait.role}
                      </p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Mobile: Subtle Compact Archival Portraits in Upper Corners above the Login Form */}
          <div className="flex md:hidden absolute top-14 inset-x-0 justify-between px-4 pointer-events-none">
            {FOUNDER_PORTRAITS.map((portrait, idx) => {
              const isSpotlight = idx === spotlightIndex;
              return (
                <motion.div
                  key={portrait.id}
                  animate={
                    shouldReduceMotion
                      ? { opacity: 0.72 }
                      : {
                          opacity: isSpotlight ? 0.85 : 0.48,
                          scale: isSpotlight ? 1.03 : 0.96,
                        }
                  }
                  transition={{ duration: 1.2, ease: 'easeInOut' }}
                  className={cn(
                    'p-1.5 rounded-xl border backdrop-blur-xs',
                    isDark
                      ? 'bg-zinc-900/70 border-amber-200/20 shadow-lg'
                      : 'bg-[#F8F5ED]/80 border-stone-800/15 shadow-md'
                  )}
                >
                  <div className="w-20 h-20 overflow-hidden rounded-lg">
                    {!failedImages[portrait.id] && (
                      <img
                        src={portrait.image}
                        alt={portrait.alt}
                        referrerPolicy="no-referrer"
                        style={{ objectPosition: portrait.objectPosition }}
                        className="w-full h-full object-cover grayscale-[0.45] sepia-[0.18] contrast-[1.06]"
                      />
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </>
      ) : (
        /* Workspace Mode: Quiet Archival Portrait Vignette in Bottom-Left Margin */
        <div className="hidden sm:block absolute bottom-20 lg:bottom-8 left-6 lg:left-10">
          <AnimatePresence mode="wait">
            <motion.div
              key={activePortrait.id}
              initial={shouldReduceMotion ? { opacity: 0.4 } : { opacity: 0, y: 8, scale: 0.97 }}
              animate={shouldReduceMotion ? { opacity: 0.45 } : { opacity: 0.45, y: 0, scale: 1 }}
              exit={shouldReduceMotion ? { opacity: 0.4 } : { opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                'p-2 rounded-xl border backdrop-blur-xs',
                isDark
                  ? 'bg-zinc-900/60 border-white/10 shadow-xl'
                  : 'bg-[#F8F5ED]/75 border-stone-800/15 shadow-lg'
              )}
            >
              <div className="w-28 h-28 lg:w-32 lg:h-32 overflow-hidden rounded-lg relative">
                {!failedImages[activePortrait.id] && (
                  <img
                    src={activePortrait.image}
                    alt={activePortrait.alt}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [activePortrait.id]: true }))
                    }
                    style={{ objectPosition: activePortrait.objectPosition }}
                    className="w-full h-full object-cover grayscale-[0.65] sepia-[0.18] contrast-[1.05]"
                  />
                )}
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_50%,rgba(0,0,0,0.22)_100%)] pointer-events-none" />
              </div>
              <p
                className={cn(
                  'mt-1.5 text-[10px] text-center font-medium truncate max-w-[8rem]',
                  isDark ? 'text-zinc-300' : 'text-stone-700'
                )}
                style={{ fontFamily: 'var(--font-book)' }}
              >
                {activePortrait.name}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { cn } from '../lib/utils';

import founderIpnuImg from '../assets/images/founder_ipnu_tolchah_1795519031582.jpg';
import founderIppnuImg from '../assets/images/founder_ippnu_umroh_1795519034304.jpg';
import foundingHallImg from '../assets/images/founding_heritage_hall_1795519033939.jpg';

interface FounderSlide {
  id: string;
  image: string;
  alt: string;
  initialScale: number;
  targetScale: number;
  panX: [string, string];
  objectPosition: string;
}

const FOUNDER_SLIDES: FounderSlide[] = [
  {
    id: 'founder-ipnu',
    image: founderIpnuImg,
    alt: 'Potret arsip Prof. Dr. KH. Mohammad Tolchah Mansoer, S.H., Pendiri IPNU',
    initialScale: 1.16,
    targetScale: 1.24,
    panX: ['0%', '-1.8%'],
    objectPosition: '36% 24%',
  },
  {
    id: 'founder-ippnu',
    image: founderIppnuImg,
    alt: 'Potret arsip Nyai Hj. Umroh Machfudzoh, Pendiri IPPNU',
    initialScale: 1.04,
    targetScale: 1.12,
    panX: ['-1.2%', '1.4%'],
    objectPosition: '58% 22%',
  },
  {
    id: 'founding-heritage',
    image: foundingHallImg,
    alt: 'Suasana arsip konferensi pelajar Nahdlatul Ulama tahun 1954',
    initialScale: 1.05,
    targetScale: 1.13,
    panX: ['1.4%', '-1.4%'],
    objectPosition: 'center center',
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
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const isWorkspace = variant === 'workspace';

  useEffect(() => {
    if (shouldReduceMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % FOUNDER_SLIDES.length);
    }, 7000);
    return () => window.clearInterval(timer);
  }, [shouldReduceMotion]);

  const currentSlide = FOUNDER_SLIDES[activeIndex];

  return (
    <div
      aria-hidden="true"
      className={cn(
        isWorkspace ? 'absolute inset-0 z-0' : 'fixed inset-0 z-0',
        'overflow-hidden pointer-events-none select-none',
        isDark ? 'bg-zinc-950' : isWorkspace ? 'bg-[#f1f5f9]' : 'bg-[#F3EFE6]'
      )}
    >
      <AnimatePresence mode="sync" initial={false}>
        <motion.div
          key={currentSlide.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: shouldReduceMotion ? 0.3 : 1.5, ease: 'easeInOut' }}
          className="absolute inset-0"
        >
          {!failedImages[currentSlide.id] ? (
            <motion.img
              src={currentSlide.image}
              alt={currentSlide.alt}
              referrerPolicy="no-referrer"
              onError={() =>
                setFailedImages((prev) => ({ ...prev, [currentSlide.id]: true }))
              }
              initial={
                shouldReduceMotion
                  ? { scale: currentSlide.initialScale, x: '0%' }
                  : { scale: currentSlide.initialScale, x: currentSlide.panX[0] }
              }
              animate={
                shouldReduceMotion
                  ? { scale: currentSlide.initialScale, x: '0%' }
                  : { scale: currentSlide.targetScale, x: currentSlide.panX[1] }
              }
              transition={{
                duration: shouldReduceMotion ? 0 : 7.5,
                ease: 'easeOut',
              }}
              style={{ objectPosition: currentSlide.objectPosition }}
              className={cn(
                'w-full h-full object-cover will-change-transform',
                isWorkspace
                  ? isDark
                    ? 'opacity-35 contrast-[1.06] saturate-[0.88]'
                    : 'opacity-35 contrast-[1.03] saturate-[0.92]'
                  : isDark
                  ? 'opacity-55 contrast-[1.06] saturate-[0.88]'
                  : 'opacity-100 contrast-[1.05] saturate-[1.02]'
              )}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-emerald-950 via-stone-900 to-zinc-950" />
          )}
        </motion.div>
      </AnimatePresence>

      {/* Measured directional & radial scrims ensuring crisp contrast across login and workspace */}
      <div
        className={cn(
          'absolute inset-0 transition-colors duration-500',
          isWorkspace
            ? isDark
              ? 'bg-gradient-to-br from-zinc-950/75 via-zinc-950/65 to-emerald-950/75'
              : 'bg-gradient-to-br from-slate-100/75 via-slate-100/60 to-emerald-50/70'
            : isDark
            ? 'bg-gradient-to-br from-zinc-950/70 via-zinc-950/55 to-emerald-950/70'
            : 'bg-gradient-to-b from-white/15 via-transparent to-stone-900/20'
        )}
      />
      <div
        className={cn(
          'absolute inset-0',
          isWorkspace
            ? isDark
              ? 'bg-[radial-gradient(circle_at_center,rgba(9,9,11,0.35)_0%,rgba(9,9,11,0.82)_100%)]'
              : 'bg-[radial-gradient(circle_at_center,rgba(241,245,249,0.25)_20%,rgba(241,245,249,0.68)_100%)]'
            : isDark
            ? 'bg-[radial-gradient(circle_at_center,rgba(9,9,11,0.3)_0%,rgba(9,9,11,0.78)_100%)]'
            : 'bg-[radial-gradient(circle_at_center,transparent_40%,rgba(15,23,42,0.18)_100%)]'
        )}
      />
    </div>
  );
};

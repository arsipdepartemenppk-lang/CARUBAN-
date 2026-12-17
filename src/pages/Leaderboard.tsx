import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, query, limit } from 'firebase/firestore';
import { db } from '../firebase';
import {
  Trophy,
  Medal,
  Map as MapIcon,
  Star,
  Loader2,
  ArrowUpDown,
  UserPlus,
  ClipboardCheck,
  BookOpenText,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { cn } from '../lib/utils';
import { useFirebase } from '../components/FirebaseProvider';
import { isAdminOrDeveloper, isPKOrAbove } from '../utils/rbac';
import {
  CoreEvaluationRecord,
  isVerifiedCoreStatus,
  PK_JENJANG_OPTIONS,
} from '../constants/coreRules';
import { mapMasterPkDoc } from '../services/pkService';

interface PK {
  id: string;
  namaPK: string;
  zona?: string;
  koorzon?: string;
  kecamatan?: string;
  organisasi?: string;
  excellentRating?: number;
  coreScore?: number;
  coreGrade?: 'A' | 'B' | 'C' | 'D';
  jumlahAnggota?: number;
  status?: string;
}

interface RankedPKItem {
  id: string;
  namaPK: string;
  zona: string;
  kecamatan: string;
  organisasi: string;
  jumlahAnggota: number;
  visitRating: number; // 0..5
  coreScore: number | null; // 0..100 from core_evaluations
  coreGrade: string | null;
  compositeScore: number; // 0..100 unified score
  isVerifiedCore: boolean;
}

interface ZoneScore {
  zona: string;
  averageScore: number;
  averageCore: number | null;
  pkCount: number;
  verifiedCount: number;
}

function normalizeNameKey(value?: string): string {
  return (value || '').toLowerCase().replace(/^pk\s+/i, '').replace(/[^a-z0-9]/g, '');
}

const Leaderboard: React.FC = () => {
  const { role } = useFirebase();
  const canViewAllUsers = isAdminOrDeveloper(role);
  const canViewCoreEvaluations = isPKOrAbove(role);

  const [pks, setPks] = useState<PK[]>([]);
  const [evaluations, setEvaluations] = useState<CoreEvaluationRecord[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [viewType, setViewType] = useState<'pk' | 'zone' | 'user'>('pk');
  const [filterZona, setFilterZona] = useState<string>('Semua');
  const [filterOrganisasi, setFilterOrganisasi] = useState<string>('Semua');

  useEffect(() => {
    let cancelled = false;
    const loadLeaderboard = async () => {
      try {
        const pksTask = getDocs(query(collection(db, 'master_pk'), limit(500)))
          .then((snapshot) => {
            if (!cancelled) {
              setPks(
                snapshot.docs.map((d) => {
                  const raw = d.data();
                  const mapped = mapMasterPkDoc(d.id, raw);
                  return {
                    ...mapped,
                    excellentRating: raw.excellentRating,
                    coreScore: raw.coreScore,
                    coreGrade: raw.coreGrade,
                  } as PK;
                })
              );
            }
          })
          .catch((err) => console.warn('Leaderboard master_pk load notice:', err));

        const evalTask = canViewCoreEvaluations
          ? getDocs(query(collection(db, 'core_evaluations'), limit(300)))
              .then((snapshot) => {
                if (cancelled) return;
                const list = snapshot.docs
                  .map((d) => ({ id: d.id, ...d.data() } as CoreEvaluationRecord))
                  .filter((ev) => !['PR', 'PAC', 'PC'].includes((ev.entityType || '').toUpperCase()));
                setEvaluations(list);
              })
              .catch((err) => console.warn('Leaderboard core_evaluations load notice:', err))
          : Promise.resolve().then(() => !cancelled && setEvaluations([]));

        let usersTask: Promise<void>;
        if (canViewAllUsers) {
          usersTask = getDocs(query(collection(db, 'users'), limit(300)))
            .then((snapshot) => {
              if (!cancelled) {
                setUsers(snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() })));
              }
            })
            .catch((err) => console.warn('Leaderboard users load notice:', err));
        } else {
          setUsers([]);
          if (viewType === 'user') setViewType('pk');
          usersTask = Promise.resolve();
        }

        await Promise.allSettled([pksTask, evalTask, usersTask]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadLeaderboard();
    return () => {
      cancelled = true;
    };
  }, [canViewAllUsers, canViewCoreEvaluations]);

  const rankedPKs = useMemo<RankedPKItem[]>(() => {
    const items: RankedPKItem[] = [];
    const matchedEvalIds = new Set<string>();

    const sortedEvals = [...evaluations].sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );

    pks.forEach((pk) => {
      const pkNorm = normalizeNameKey(pk.namaPK);
      const matchingEvals = sortedEvals.filter(
        (ev) =>
          ev.pkDocId === pk.id ||
          (normalizeNameKey(ev.entityName) &&
            pkNorm &&
            normalizeNameKey(ev.entityName) === pkNorm)
      );
      matchingEvals.forEach((ev) => matchedEvalIds.add(ev.id));

      const verifiedEval = matchingEvals.find((ev) => isVerifiedCoreStatus(ev.status));
      const activeEval = verifiedEval || matchingEvals[0];

      const visitRating = Number(pk.excellentRating || 0);
      const coreScore =
        activeEval !== undefined
          ? Number(activeEval.finalScore || 0)
          : pk.coreScore !== undefined
          ? Number(pk.coreScore)
          : null;
      const coreGrade =
        activeEval?.grade || pk.coreGrade || null;

      // Unified ecosystem score (0-100): prioritizes verified/latest CORE score, blended with Visitasi rating when both exist
      const visitScaled = visitRating > 0 ? Math.min(100, visitRating * 20) : 0;
      const compositeScore =
        coreScore !== null && visitRating > 0
          ? Math.round((coreScore * 0.7 + visitScaled * 0.3) * 10) / 10
          : coreScore !== null
          ? coreScore
          : Math.round(visitScaled * 10) / 10;

      items.push({
        id: pk.id,
        namaPK: pk.namaPK,
        zona: pk.zona || 'Tanpa Zona',
        kecamatan: pk.kecamatan || '-',
        organisasi: pk.organisasi || 'IPNU',
        jumlahAnggota: Number(pk.jumlahAnggota || 0),
        visitRating,
        coreScore,
        coreGrade,
        compositeScore,
        isVerifiedCore: Boolean(verifiedEval),
      });
    });

    // Include PK evaluations whose school is not yet in Master PK
    sortedEvals.forEach((ev) => {
      if (matchedEvalIds.has(ev.id)) return;
      if (!PK_JENJANG_OPTIONS.includes(ev.entityType as any) && ev.entityType !== 'PK') {
        // Still allow if not PR/PAC/PC
      }
      const alreadyExists = items.some(
        (it) => normalizeNameKey(it.namaPK) === normalizeNameKey(ev.entityName)
      );
      if (alreadyExists) return;

      items.push({
        id: `eval-${ev.id}`,
        namaPK: ev.entityName,
        zona: ev.zona || 'Tanpa Zona',
        kecamatan: ev.kecamatan || '-',
        organisasi: ev.organisasi || 'IPNU',
        jumlahAnggota: 0,
        visitRating: 0,
        coreScore: ev.finalScore,
        coreGrade: ev.grade,
        compositeScore: ev.finalScore,
        isVerifiedCore: isVerifiedCoreStatus(ev.status),
      });
    });

    return items;
  }, [pks, evaluations]);

  const zones = useMemo<ZoneScore[]>(() => {
    const zoneMap = new Map<
      string,
      { totalScore: number; coreTotal: number; coreCount: number; count: number; verifiedCount: number }
    >();

    rankedPKs.forEach((pk) => {
      const zona = pk.zona || 'Tanpa Zona';
      if (!zoneMap.has(zona)) {
        zoneMap.set(zona, { totalScore: 0, coreTotal: 0, coreCount: 0, count: 0, verifiedCount: 0 });
      }
      const curr = zoneMap.get(zona)!;
      curr.totalScore += pk.compositeScore;
      curr.count += 1;
      if (pk.coreScore !== null) {
        curr.coreTotal += pk.coreScore;
        curr.coreCount += 1;
      }
      if (pk.isVerifiedCore) {
        curr.verifiedCount += 1;
      }
    });

    return Array.from(zoneMap.entries()).map(([zona, stats]) => ({
      zona,
      averageScore: stats.count > 0 ? Math.round((stats.totalScore / stats.count) * 10) / 10 : 0,
      averageCore:
        stats.coreCount > 0 ? Math.round((stats.coreTotal / stats.coreCount) * 10) / 10 : null,
      pkCount: stats.count,
      verifiedCount: stats.verifiedCount,
    }));
  }, [rankedPKs]);

  const sortedData = useMemo(() => {
    if (viewType === 'zone') {
      return [...zones].sort((a, b) =>
        sortOrder === 'desc' ? b.averageScore - a.averageScore : a.averageScore - b.averageScore
      );
    }
    if (viewType === 'user') {
      return [...users].sort((a, b) => {
        const scoreA = a.poinSkill || 0;
        const scoreB = b.poinSkill || 0;
        return sortOrder === 'desc' ? scoreB - scoreA : scoreA - scoreB;
      });
    }
    return rankedPKs
      .filter((pk) => filterZona === 'Semua' || pk.zona === filterZona)
      .filter((pk) => filterOrganisasi === 'Semua' || pk.organisasi === filterOrganisasi)
      .sort((a, b) =>
        sortOrder === 'desc'
          ? b.compositeScore - a.compositeScore
          : a.compositeScore - b.compositeScore
      );
  }, [rankedPKs, users, zones, sortOrder, viewType, filterZona, filterOrganisasi]);

  const uniqueZonas = useMemo(
    () => ['Semua', ...Array.from(new Set(rankedPKs.map((pk) => pk.zona).filter(Boolean))).sort()],
    [rankedPKs]
  );
  const uniqueOrgs = useMemo(
    () => ['Semua', ...Array.from(new Set(rankedPKs.map((pk) => pk.organisasi).filter(Boolean))).sort()],
    [rankedPKs]
  );

  const getRankIcon = (index: number, isDesc: boolean) => {
    if (!isDesc) return <span className="text-[var(--text-muted)] font-bold tabular-nums">{index + 1}</span>;
    switch (index) {
      case 0:
        return <Trophy className="text-amber-500" size={22} />;
      case 1:
        return <Medal className="text-slate-400" size={22} />;
      case 2:
        return <Medal className="text-amber-700" size={22} />;
      default:
        return <span className="text-[var(--text-muted)] font-bold tabular-nums">{index + 1}</span>;
    }
  };

  return (
    <div className="text-[var(--text-main)] space-y-5">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 border-b border-[var(--border-main)] pb-4">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Pemeringkatan Terintegrasi Ekosistem CORE PK
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text-main)]">
            Leaderboard Pimpinan Komisariat (PK)
          </h1>
          <p className="text-xs text-[var(--text-muted)] max-w-2xl leading-relaxed">
            Dihitung langsung dari skor Evaluasi 5 Pilar CORE PK dan rating hasil Visitasi Koorzon. Gunakan urutan terbalik untuk memantau PK yang perlu prioritas pendampingan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/core"
            className="px-3 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ClipboardCheck size={14} className="text-emerald-600" />
            <span>Modul CORE</span>
          </Link>
          <Link
            to="/core-rules"
            className="px-3 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpenText size={14} className="text-sky-600" />
            <span>Tata Aturan</span>
          </Link>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div className="bg-[var(--bg-card)] p-1 rounded-xl border border-[var(--border-main)] inline-flex">
          <button
            type="button"
            onClick={() => setViewType('pk')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              viewType === 'pk'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Komisariat (PK)
          </button>
          <button
            type="button"
            onClick={() => setViewType('zone')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
              viewType === 'zone'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Zona Koorzon
          </button>
          {canViewAllUsers && (
            <button
              type="button"
              onClick={() => setViewType('user')}
              className={cn(
                'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                viewType === 'user'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              Poin Kader
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
          className="flex items-center gap-2 px-3.5 py-2 bg-[var(--bg-card)] hover:bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] transition-colors cursor-pointer text-xs font-semibold text-[var(--text-main)]"
        >
          <ArrowUpDown size={15} className="text-[var(--text-muted)]" />
          <span>{sortOrder === 'desc' ? 'Urutan: Terbaik' : 'Urutan: Prioritas Binaan'}</span>
        </button>
      </div>

      {viewType === 'pk' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-muted)]">Filter Zona</label>
            <select
              value={filterZona}
              onChange={(e) => setFilterZona(e.target.value)}
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl p-2.5 text-xs font-medium outline-none focus:border-emerald-600 text-[var(--text-main)]"
            >
              {uniqueZonas.map((z) => (
                <option key={z} value={z}>
                  {z === 'Semua' ? 'Semua Zona' : z}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-[var(--text-muted)]">Filter Banom</label>
            <select
              value={filterOrganisasi}
              onChange={(e) => setFilterOrganisasi(e.target.value)}
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl p-2.5 text-xs font-medium outline-none focus:border-emerald-600 text-[var(--text-main)]"
            >
              {uniqueOrgs.map((o) => (
                <option key={o} value={o}>
                  {o === 'Semua' ? 'Semua Banom' : o}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center p-20">
          <Loader2 className="animate-spin text-emerald-600" size={36} />
        </div>
      ) : sortedData.length === 0 ? (
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-12 text-center text-sm text-[var(--text-muted)]">
          Belum ada data peringkat untuk filter yang dipilih.
        </div>
      ) : (
        <div className="space-y-3">
          {sortedData.map((item, index) => {
            const isZone = viewType === 'zone';
            const isUser = viewType === 'user';

            const pkItem = !isZone && !isUser ? (item as RankedPKItem) : null;
            const zoneItem = isZone ? (item as ZoneScore) : null;
            const userItem = isUser ? (item as any) : null;

            const title = zoneItem
              ? zoneItem.zona
              : userItem
              ? userItem.displayName || userItem.email || 'Pengguna'
              : pkItem!.namaPK;

            const subtitle = zoneItem
              ? `${zoneItem.pkCount} Komisariat · ${zoneItem.verifiedCount} Terverifikasi CORE${
                  zoneItem.averageCore !== null ? ` · Rata-rata CORE ${zoneItem.averageCore}%` : ''
                }`
              : userItem
              ? `${userItem.role || 'Anggota'}${userItem.asalPimpinan ? ` · ${userItem.asalPimpinan}` : ''}`
              : `${pkItem!.organisasi} · ${pkItem!.zona} · Kec. ${pkItem!.kecamatan}${
                  pkItem!.coreScore !== null
                    ? ` · CORE ${pkItem!.coreScore}% (Grade ${pkItem!.coreGrade || '-'})`
                    : ''
                }${pkItem!.visitRating > 0 ? ` · Visitasi ${pkItem!.visitRating.toFixed(1)}/5` : ''}`;

            const mainScore = zoneItem
              ? zoneItem.averageScore
              : userItem
              ? Number(userItem.poinSkill || 0)
              : pkItem!.compositeScore;

            const scoreColorClass = isUser
              ? 'text-emerald-600 dark:text-emerald-400'
              : mainScore >= 85
              ? 'text-emerald-600 dark:text-emerald-400'
              : mainScore >= 70
              ? 'text-sky-600 dark:text-sky-400'
              : mainScore >= 50
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-rose-600 dark:text-rose-400';

            return (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14 }}
                key={zoneItem ? zoneItem.zona : userItem ? userItem.id : pkItem!.id}
                className={cn(
                  'bg-[var(--bg-card)] border p-4 sm:p-5 rounded-2xl flex items-center justify-between gap-4 transition-colors',
                  index === 0 && sortOrder === 'desc'
                    ? 'border-amber-500/50 bg-amber-500/5'
                    : 'border-[var(--border-main)]'
                )}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div
                    className={cn(
                      'w-11 h-11 rounded-xl flex items-center justify-center border shrink-0',
                      index === 0 && sortOrder === 'desc'
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-[var(--bg-app)] border-[var(--border-main)]'
                    )}
                  >
                    {getRankIcon(index, sortOrder === 'desc')}
                  </div>

                  <div className="hidden sm:flex w-10 h-10 rounded-xl items-center justify-center shrink-0 bg-[var(--bg-app)] text-emerald-600 dark:text-emerald-400">
                    {isZone ? <MapIcon size={18} /> : isUser ? <UserPlus size={18} /> : <Star size={18} />}
                  </div>

                  <div className="min-w-0">
                    <h3 className="font-bold text-base text-[var(--text-main)] truncate">{title}</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">{subtitle}</p>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className={cn('text-2xl font-bold tabular-nums', scoreColorClass)}>
                    {isUser ? mainScore : `${mainScore.toFixed(1)}%`}
                  </div>
                  <div className="text-[11px] font-medium text-[var(--text-muted)]">
                    {isUser ? 'Poin Kaderisasi' : isZone ? 'Skor Zona' : 'Skor Ekosistem'}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Leaderboard;

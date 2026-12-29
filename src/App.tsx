import React, { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { lazyWithRetry } from './components/LazyRoute';
import { ThemeProvider } from './components/ThemeProvider';
import { FirebaseProvider } from './components/FirebaseProvider';
import { WorkspaceProvider } from './components/workspace/WorkspaceProvider';
import { NotificationProvider } from './components/NotificationProvider';
import { ToastProvider } from './components/Toast';
import AppLayout from './components/Layout/AppLayout';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProtectedRoute } from './components/ProtectedRoute';
import {
  ADMIN_ONLY_ROLES,
  ADMINISTRATION_ROLES,
  CORE_REPORTING_ROLES,
  NON_USER_ROLES,
  PIMPINAN_DIRECTORY_ROLES,
} from './utils/rbac';

// Initial routes loaded eagerly
import Login from './pages/Login';
import Beranda from './pages/Beranda';

// All secondary routes loaded on demand to keep initial bundle and build memory footprint lean
const DataAnggota = lazyWithRetry(() => import('./pages/DataAnggota'));
const DataMasterPK = lazyWithRetry(() => import('./pages/DataMasterPK'));
const DataVisitasi = lazyWithRetry(() => import('./pages/DataVisitasi'));
const Maps = lazyWithRetry(() => import('./pages/Maps'));
const Pelaporan = lazyWithRetry(() => import('./pages/Pelaporan'));
const Agenda = lazyWithRetry(() => import('./pages/Agenda'));
const SuratMasuk = lazyWithRetry(() => import('./pages/SuratMasuk'));
const SuratKeluar = lazyWithRetry(() => import('./pages/SuratKeluar'));
const TemplateSurat = lazyWithRetry(() => import('./pages/TemplateSurat'));
const Core = lazyWithRetry(() => import('./pages/Core'));
const CoreRules = lazyWithRetry(() => import('./pages/CoreRules'));
const Leaderboard = lazyWithRetry(() => import('./pages/Leaderboard'));
const DatabasePimpinan = lazyWithRetry(() => import('./pages/DatabasePimpinan'));
const ProfilPengguna = lazyWithRetry(() => import('./pages/ProfilPengguna'));
const PengaturanUser = lazyWithRetry(() => import('./pages/PengaturanUser'));
const AlQuran = lazyWithRetry(() => import('./pages/AlQuran'));
const Amaliah = lazyWithRetry(() => import('./pages/Amaliah'));
const PerpustakaanAI = lazyWithRetry(() => import('./pages/PerpustakaanAI'));
const PengembanganKader = lazyWithRetry(() => import('./pages/PengembanganKader'));
const Panduan = lazyWithRetry(() => import('./pages/Panduan'));
const MarketplacePimpinan = lazyWithRetry(() => import('./pages/MarketplacePimpinan'));
const Beasiswa = lazyWithRetry(() => import('./pages/Beasiswa'));
const AdminUserManagement = lazyWithRetry(() => import('./pages/AdminUserManagement'));
const AdminPKManagement = lazyWithRetry(() => import('./pages/AdminPKManagement'));
const AttendanceSystem = lazyWithRetry(() => import('./pages/AttendanceSystem'));
const VerifySurat = lazyWithRetry(() => import('./pages/VerifySurat'));
const EventSummary = lazyWithRetry(() => import('./pages/EventSummary'));
const PublicAttendance = lazyWithRetry(() => import('./pages/PublicAttendance'));
const PublicBeasiswaRegister = lazyWithRetry(() => import('./pages/PublicBeasiswaRegister'));
const WorkspaceShell = lazyWithRetry(() => import('./components/workspace/WorkspaceShell'));
const BagikanAplikasi = lazyWithRetry(() => import('./pages/BagikanAplikasi'));

const RedirectWithQuery: React.FC<{ to: string }> = ({ to }) => {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
};

export default function App() {
  return (
    <ThemeProvider>
      <FirebaseProvider>
        <WorkspaceProvider>
          <NotificationProvider>
            <ToastProvider>
              <BrowserRouter>
              <Suspense
                fallback={
                  <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[var(--bg-app)] text-[var(--text-main)]">
                    <div className="w-8 h-8 border-2 border-[var(--accent-primary)] border-t-transparent rounded-full animate-spin" />
                    <p className="text-xs font-medium text-[var(--text-muted)]">Memuat Caruban Core...</p>
                  </div>
                }
              >
                <Routes>
                  {/* Public Authentication & Verification Routes */}
                  <Route path="/login" element={<Login />} />
                  <Route path="/verify/:id" element={<VerifySurat />} />
                  <Route path="/verify" element={<VerifySurat />} />
                  <Route path="/event-summary/:agendaId/:attendanceId" element={<EventSummary />} />
                  <Route path="/event-summary/:agendaId" element={<EventSummary />} />
                  <Route path="/presensi/public/:agendaId" element={<PublicAttendance />} />
                  <Route path="/beasiswa/daftar/:beasiswaId" element={<PublicBeasiswaRegister />} />
                  <Route path="/beasiswa/daftar" element={<PublicBeasiswaRegister />} />
                  <Route path="/bagikan" element={<BagikanAplikasi />} />
                  <Route path="/share" element={<Navigate to="/bagikan" replace />} />

                  {/* Authenticated Application Layout Routes */}
                  <Route element={<AppLayout />}>
                    <Route path="/" element={<Beranda />} />
                    <Route path="/anggota" element={<DataAnggota />} />
                    <Route path="/members" element={<RedirectWithQuery to="/anggota" />} />
                    
                    {/* Master PK */}
                    <Route path="/master-pk" element={<DataMasterPK />} />
                    <Route path="/pk" element={<DataMasterPK />} />
                    <Route path="/pk-management" element={
                      <ProtectedRoute allowedRoles={ADMIN_ONLY_ROLES}>
                        <AdminPKManagement />
                      </ProtectedRoute>
                    } />

                    {/* Ruang Kerja Pimpinan */}
                    <Route path="/ruang-kerja" element={
                      <ProtectedRoute>
                        <WorkspaceShell />
                      </ProtectedRoute>
                    } />

                    {/* Visitasi & Monitoring */}
                    <Route path="/visitasi" element={
                      <ProtectedRoute
                        allowedRoles={CORE_REPORTING_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode && cap.canInputVisitasiOrCore}
                      >
                        <DataVisitasi />
                      </ProtectedRoute>
                    } />
                    <Route path="/data-visitasi" element={<RedirectWithQuery to="/visitasi" />} />
                    
                    {/* Maps & Geolocation */}
                    <Route path="/maps" element={<Maps />} />
                    <Route path="/peta" element={<Maps />} />

                    {/* Laporan & Analytics */}
                    <Route path="/laporan" element={
                      <ProtectedRoute allowedRoles={CORE_REPORTING_ROLES}>
                        <Pelaporan />
                      </ProtectedRoute>
                    } />
                    <Route path="/pelaporan" element={
                      <ProtectedRoute allowedRoles={CORE_REPORTING_ROLES}>
                        <Pelaporan />
                      </ProtectedRoute>
                    } />

                    {/* Layanan Keagamaan */}
                    <Route path="/alquran" element={<AlQuran />} />
                    <Route path="/amaliah" element={<Amaliah />} />

                    {/* AI & Perpustakaan */}
                    <Route path="/perpustakaan" element={<PerpustakaanAI />} />



                    {/* Kaderisasi & Beasiswa */}
                    <Route path="/kaderisasi" element={
                      <ProtectedRoute allowedRoles={NON_USER_ROLES}>
                        <PengembanganKader />
                      </ProtectedRoute>
                    } />
                    <Route path="/beasiswa" element={<Beasiswa />} />
                    <Route path="/marketplace" element={<MarketplacePimpinan />} />
                    <Route path="/donasi" element={<RedirectWithQuery to="/marketplace" />} />

                    {/* Administrasi & Persuratan */}
                    <Route path="/agenda" element={<Agenda />} />
                    <Route path="/presensi" element={<AttendanceSystem />} />
                    <Route path="/attendance" element={<AttendanceSystem />} />
                    <Route path="/templates" element={
                      <ProtectedRoute
                        allowedRoles={ADMINISTRATION_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode && cap.canManageLettersLockedTier}
                      >
                        <TemplateSurat />
                      </ProtectedRoute>
                    } />
                    <Route path="/template-surat" element={
                      <ProtectedRoute
                        allowedRoles={ADMINISTRATION_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode && cap.canManageLettersLockedTier}
                      >
                        <TemplateSurat />
                      </ProtectedRoute>
                    } />
                    <Route path="/surat-masuk" element={
                      <ProtectedRoute
                        allowedRoles={ADMINISTRATION_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode}
                      >
                        <SuratMasuk />
                      </ProtectedRoute>
                    } />
                    <Route path="/surat-keluar" element={
                      <ProtectedRoute
                        allowedRoles={ADMINISTRATION_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode}
                      >
                        <SuratKeluar />
                      </ProtectedRoute>
                    } />

                    {/* Modul CORE & Evaluasi */}
                    <Route path="/core" element={
                      <ProtectedRoute
                        allowedRoles={CORE_REPORTING_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode && cap.canInputVisitasiOrCore}
                      >
                        <Core />
                      </ProtectedRoute>
                    } />
                    <Route path="/core-rules" element={<CoreRules />} />
                    <Route path="/leaderboard" element={<Leaderboard />} />
                    <Route path="/database-pimpinan" element={
                      <ProtectedRoute
                        allowedRoles={PIMPINAN_DIRECTORY_ROLES}
                        workspaceCapabilityCheck={(cap) => cap.isWorkspaceMode}
                      >
                        <DatabasePimpinan />
                      </ProtectedRoute>
                    } />

                    {/* Pengaturan & Profil */}
                    <Route path="/profile" element={<ProfilPengguna />} />
                    <Route path="/settings" element={<PengaturanUser />} />
                    <Route path="/pengaturan" element={<PengaturanUser />} />
                    <Route path="/panduan" element={<Panduan />} />

                    {/* Admin Panel - Strict Super Admin & Developer Only */}
                    <Route path="/admin/users" element={
                      <ProtectedRoute allowedRoles={ADMIN_ONLY_ROLES}>
                        <AdminUserManagement />
                      </ProtectedRoute>
                    } />
                    <Route path="/admin/roles" element={
                      <ProtectedRoute allowedRoles={ADMIN_ONLY_ROLES}>
                        <AdminUserManagement />
                      </ProtectedRoute>
                    } />
                    <Route path="/admin/hak-akses" element={
                      <ProtectedRoute allowedRoles={ADMIN_ONLY_ROLES}>
                        <AdminUserManagement />
                      </ProtectedRoute>
                    } />
                    <Route path="/admin/pk" element={
                      <ProtectedRoute allowedRoles={ADMIN_ONLY_ROLES}>
                        <AdminPKManagement />
                      </ProtectedRoute>
                    } />
                  </Route>

                  {/* Fallback Catch-all Route */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>

              {/* Offline Indicator */}
              <OfflineIndicator />
            </BrowserRouter>
          </ToastProvider>
        </NotificationProvider>
        </WorkspaceProvider>
      </FirebaseProvider>
    </ThemeProvider>
  );
}

import React, { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import toast, { Toaster } from 'react-hot-toast';
import { HospitalProvider, useHospital } from './contexts/HospitalContext';
import { AuditTrailProvider } from './contexts/AuditTrailContext';
import { NotificationProvider } from './contexts/NotificationContext';
import { WorkflowProvider } from './contexts/WorkflowContext';
import { PatientFlowProvider } from './contexts/PatientFlowContext';
import { KeyboardShortcutsProvider } from './contexts/KeyboardShortcutsContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import ErrorBoundary from './components/ErrorBoundary';
import { PublicHospitalPortal } from './components/Portal/PublicHospitalPortal';
import { VerifyDocument } from './components/Portal/VerifyDocument';
import { PatientMobileApp } from './components/Mobile/PatientMobileApp';
import { OfflineIndicator } from './components/PWA/OfflineIndicator';
import { AntrianProvider } from "./contexts/AntrianContext";

// Aplikasi inti & karyawan dimuat terpisah; tidak tersedia di domain web publik.
const PrivateRoutes = lazy(() => import('./PrivateRoutes'));
const PUBLIC_HOSTS = new Set(['myitaru.my.id', 'www.myitaru.my.id', 'db-publik.myitaru.my.id']);
const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
const isPublicHost = PUBLIC_HOSTS.has(currentHost);
// Halaman awal per subdomain. Service worker menyajikan index.html dari cache tanpa
// lewat redirect worker, jadi pengalihan "/" juga harus dilakukan di sisi klien.
const HOST_HOME: Record<string, string> = {
  'karyawan.myitaru.my.id': '/portal-karyawan',
  'app.myitaru.my.id': '/staff/login',
  'db-karyawan.myitaru.my.id': '/portal-karyawan',
  'db-inti.myitaru.my.id': '/staff/login',
};
const hostHome = HOST_HOME[currentHost];
const publicPage = (page: React.ReactElement) =>
  hostHome ? <Navigate to={hostHome} replace /> : <ErrorBoundary>{page}</ErrorBoundary>;


function AppContent() {
  const { currentUser, logout, loading } = useAuth();
  const { isDarkMode } = useHospital();

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  useEffect(() => {
    const handleViewerBlock = () => {
      toast.error('Akun Google (Viewer Mode) tidak memiliki izin untuk menyimpan data.', {
        id: 'viewer-block-toast',
      });
    };
    window.addEventListener('viewer-mode-block', handleViewerBlock);
    return () => window.removeEventListener('viewer-mode-block', handleViewerBlock);
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-50 font-sans transition-colors duration-300 flex flex-col">
      <Toaster position="top-right" />
      <OfflineIndicator />

      <main className="flex-1 flex flex-col min-w-0 relative w-full scroll-smooth">
        <ErrorBoundary>
          <Routes>
            {/* 1. Portal Publik Pasien (Khusus Pendaftaran Online & Cek Nomor Antrean) + App Mobile Pasien */}
            <Route path="/" element={publicPage(<PublicHospitalPortal />)} />
            <Route path="/portal" element={publicPage(<PublicHospitalPortal />)} />
            <Route path="/verify/:code" element={<ErrorBoundary><VerifyDocument /></ErrorBoundary>} />
            <Route path="/mobile/*" element={publicPage(<PatientMobileApp />)} />

            <Route
              path="*"
              element={
                isPublicHost ? (
                  <Navigate to="/" replace />
                ) : (
                  <Suspense
                    fallback={
                      <div className="min-h-screen flex items-center justify-center">
                        <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin" />
                      </div>
                    }
                  >
                    <PrivateRoutes />
                  </Suspense>
                )
              }
            />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <HospitalProvider>
            <AntrianProvider>
              <ToastProvider>
                <NotificationProvider>
                  <AuditTrailProvider>
                    <WorkflowProvider>
                      <PatientFlowProvider>
                        <KeyboardShortcutsProvider>
                          <ErrorBoundary>
                            <AppContent />
                          </ErrorBoundary>
                        </KeyboardShortcutsProvider>
                      </PatientFlowProvider>
                    </WorkflowProvider>
                  </AuditTrailProvider>
                </NotificationProvider>
              </ToastProvider>
            </AntrianProvider>
          </HospitalProvider>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;

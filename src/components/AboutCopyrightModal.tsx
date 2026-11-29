import React from 'react';
import { X, ShieldCheck } from 'lucide-react';

interface AboutCopyrightModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AboutCopyrightModal({ isOpen, onClose }: AboutCopyrightModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
        <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            <span>Tentang MYITARU SIMK</span>
          </h3>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="text-sm text-slate-600 dark:text-slate-300 space-y-3">
          <p>
            <strong>MYITARU SIMK (Sistem Informasi Manajemen Klinik &amp; Rumah Sakit)</strong> adalah platform ekosistem kesehatan digital terintegrasi yang dikembangkan untuk profesional medis, manajemen, dan pasien.
          </p>
          <p className="text-xs text-slate-500">
            Hak Cipta © 2026 MYITARU Health Tech. Seluruh hak cipta dilindungi undang-undang. Mematuhi standar interoperabilitas Kemenkes SatuSehat &amp; BPJS V-Claim.
          </p>
        </div>
        <button
          onClick={onClose}
          className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm transition-colors"
        >
          Tutup
        </button>
      </div>
    </div>
  );
}

export function SystemCopyrightFooterBadge() {
  return (
    <div className="text-center py-4 text-xs text-slate-500 dark:text-slate-400">
      MYITARU SIMK © 2026 · Sistem Informasi Kesehatan Terintegrasi
    </div>
  );
}

export default AboutCopyrightModal;

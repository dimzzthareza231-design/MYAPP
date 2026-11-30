import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ShieldCheck, ShieldX, ArrowLeft } from 'lucide-react';
import { ClinicLogoMark } from './ClinicBrand';
import { verifyVerificationCode } from '../../utils/qr';

/** Halaman publik hasil pemindaian QR verifikasi dokumen cetak MYITARU. */
export const VerifyDocument: React.FC = () => {
  const { code = '' } = useParams();
  const result = verifyVerificationCode(decodeURIComponent(code));
  const checkedAt = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900 flex flex-col items-center px-4 py-10">
      <ClinicLogoMark subtitle="Verifikasi Dokumen Elektronik" />
      <div className="mt-8 w-full max-w-md bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm p-6 text-center">
        {result.valid ? (
          <ShieldCheck className="w-16 h-16 mx-auto text-emerald-600" aria-hidden />
        ) : (
          <ShieldX className="w-16 h-16 mx-auto text-red-600" aria-hidden />
        )}
        <h1 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
          {result.valid ? 'Kode Verifikasi Valid' : 'Kode Verifikasi Tidak Valid'}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {result.valid
            ? 'Kode ini diterbitkan oleh sistem MYITARU dan formatnya utuh.'
            : `${result.reason}. Pastikan QR dipindai dari dokumen asli.`}
        </p>
        <dl className="mt-6 text-left text-sm divide-y divide-slate-100 dark:divide-slate-700">
          {result.valid && (
            <>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-slate-500">Jenis dokumen</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-100">{result.typeLabel}</dd>
              </div>
              <div className="flex justify-between gap-4 py-2">
                <dt className="text-slate-500">Nomor referensi</dt>
                <dd className="font-mono text-slate-800 dark:text-slate-100 break-all">{result.id}</dd>
              </div>
            </>
          )}
          <div className="flex justify-between gap-4 py-2">
            <dt className="text-slate-500">Kode</dt>
            <dd className="font-mono text-xs text-slate-800 dark:text-slate-100 break-all">{result.code || '-'}</dd>
          </div>
          <div className="flex justify-between gap-4 py-2">
            <dt className="text-slate-500">Diperiksa</dt>
            <dd className="text-slate-800 dark:text-slate-100">{checkedAt} WIB</dd>
          </div>
        </dl>
        <p className="mt-4 text-[11px] text-slate-400">
          Isi dokumen tidak ditampilkan di halaman publik untuk melindungi data pasien.
        </p>
      </div>
      <Link to="/" className="mt-6 inline-flex items-center gap-1 text-sm font-semibold text-[#0B3D91] dark:text-sky-400">
        <ArrowLeft className="w-4 h-4" /> Kembali ke beranda
      </Link>
    </div>
  );
};

export default VerifyDocument;

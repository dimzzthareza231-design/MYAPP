export type OperatingMode = 'klinik' | 'rumah_sakit';

export interface OperatingModeConfig {
  id: OperatingMode;
  label: string;
  description: string;
  badgeColor: string;
}

export const OPERATING_MODES: OperatingModeConfig[] = [
  {
    id: 'klinik',
    label: 'Modul Klinik',
    description: 'Operasional Klinik Pratama & Utama',
    badgeColor: 'bg-blue-500/20 text-blue-300 border-blue-500/40'
  },
  {
    id: 'rumah_sakit',
    label: 'Modul Rumah Sakit',
    description: 'Sistem Lengkap SIMRS & Layanan Terintegrasi',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
  }
];

export type OperatingMode = 'klinik' | 'rumah_sakit';

export interface OperatingModeConfig {
  id: OperatingMode;
  label: string;
  description: string;
  badgeColor: string;
}


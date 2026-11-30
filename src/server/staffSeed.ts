/**
 * Akun staf bawaan (sama dengan akun demo sebelumnya). Hanya hash PBKDF2 yang disimpan;
 * kata sandi tidak lagi dikirim ke browser. Ganti kata sandi lewat Manajemen Pengguna.
 */
import type { StaffSeed } from './staffAuth';

export const STAFF_SEED: StaffSeed[] = [
  {
    id: "staff-super-admin",
    username: "superadmin",
    nama: "Super Admin MYITARU",
    roleId: "super_admin",
    email: "superadmin@myitaru.id",
    passwordHash: "pbkdf2$100000$MO6DTfqJ5kDUGRf-JZY8Qg$0INwB-mqTA7VrcFj56zVPx4DHD7tVvNtR0H8GYFcMDQ",
  },
  {
    id: "staff-admin",
    username: "admin",
    nama: "Administrator SIMK",
    roleId: "admin",
    email: "admin@myitaru.id",
    passwordHash: "pbkdf2$100000$S_6dOanE0rUy_UwlKtpIVg$tO2nDsoPZCvb7OxTV5DbaAU8ySLOZeNVgcq5Clz2Rk0",
  },
  {
    id: "staff-dokter",
    username: "dokter",
    nama: "dr. Hendra Wijaya, Sp.PD",
    roleId: "dokter",
    email: "dokter@myitaru.id",
    passwordHash: "pbkdf2$100000$39Fdj974MspwYPJzTeBKLA$XRwFJxGCqT9Cnytm_V44yY5Yg3yxHiw6VZI3nVOU-xs",
  },
  {
    id: "staff-perawat",
    username: "perawat",
    nama: "Ns. Sari Rahayu, S.Kep",
    roleId: "perawat",
    email: "perawat@myitaru.id",
    passwordHash: "pbkdf2$100000$tb3_Q4uMQJl-wD_mK0_R7Q$HWXwTaHLQeZiORTsY-G7wfzBCMUSawdTmvQebN2_MiU",
  },
  {
    id: "staff-rmik",
    username: "rmik",
    nama: "Budi Pratama, A.Md.RMIK",
    roleId: "rekam_medis",
    email: "rmik@myitaru.id",
    passwordHash: "pbkdf2$100000$rq4bprnyqGsNm3At0yCB9A$AbAeUtTSlQEWL-5jZcdyEL4SLDcopnjM1aXE9QHuoCE",
  },
  {
    id: "staff-apoteker",
    username: "apoteker",
    nama: "apt. Rina Kusuma, S.Farm",
    roleId: "apoteker",
    email: "apoteker@myitaru.id",
    passwordHash: "pbkdf2$100000$KV6pddseCEqlftwotvSK_Q$NFevwnfk4feTLVIt5KSpZNfXIjR5tg8d-aAu0V2tOew",
  },
  {
    id: "staff-lab",
    username: "lab",
    nama: "Andi Kurniawan, A.Md.AK",
    roleId: "laboran",
    email: "lab@myitaru.id",
    passwordHash: "pbkdf2$100000$sTXyMWVWmYDa426qOVYC3Q$KSranU99two58mzzC0zMTFGbk2wwVV_wG78Kpl8Ba7Q",
  },
  {
    id: "staff-kasir",
    username: "kasir",
    nama: "Dewi Anggraini, S.E",
    roleId: "kasir",
    email: "kasir@myitaru.id",
    passwordHash: "pbkdf2$100000$m1MmJx8q4UN13cgpx4sgqA$RqbIqeMcpNa-oeJaOREaVjNJJxRWXCtXORYWfBGsYwo",
  },
  {
    id: "staff-pendaftaran",
    username: "pendaftaran",
    nama: "Petugas Admisi",
    roleId: "pendaftaran",
    email: "admisi@myitaru.id",
    passwordHash: "pbkdf2$100000$DgzjZ2vkPbVlYIhuD-bAVQ$d0yWsfLRZqu0Tceukwkh6RtzoBhAS07ATATvAXNqRX0",
  },
  {
    id: "staff-mhs",
    username: "mhs001",
    nama: "Koas / Mahasiswa Klinis",
    roleId: "dokter",
    email: "mhs001@myitaru.id",
    passwordHash: "pbkdf2$100000$orKJwXLrMtEj7axnfP_D3g$ikHZ-X5yD40xo0uH6P73Se0zBmmeuPEp3w3ADswxDMk",
  },
];

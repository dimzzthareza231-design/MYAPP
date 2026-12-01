import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import {
  User as FirebaseUser,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  setPersistence,
  browserLocalPersistence,
  getMultiFactorResolver,
  TotpMultiFactorGenerator,
  type MultiFactorError,
  type MultiFactorResolver
} from 'firebase/auth';
import { doc, getDoc, setDoc, onSnapshot, collection, deleteDoc } from 'firebase/firestore';
import { auth, db, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import { stopModuleSync } from '../lib/moduleSync';
import { logAuthAttempt } from '../lib/activityLogger';
import { hasModuleAccess, getRoleById, setCustomPermissions } from '../data/roles';
import { type FacilityMode, isModuleAllowedInFacilityMode } from '../data/moduleRegistry';
import { saveAuthSession, getAuthSession, clearAuthSession } from '../utils/sessionStore';
import { installStaffFetch, startStaffSession, clearStaffToken, getStaffToken } from '../lib/staffSession';

installStaffFetch();

export interface User {
  id: string;
  username: string;
  password?: string;
  nama: string;
  roleId: string;
  email: string;
  photoURL?: string;
  aktif: boolean;
  dibuatPada: string;
  isGoogleAuth?: boolean;
  mustChangePassword?: boolean;
}

interface AuthContextType {
  currentUser: User | null;
  firebaseUser: FirebaseUser | null;
  users: User[];
  loading: boolean;
  isReadOnly: boolean;
  login: (usernameOrEmail: string, password: string) => Promise<{ success: boolean; message: string; mfaFlow?: 'enrollment' | 'challenge' }>;
  requestPasswordReset: (email: string) => Promise<{ success: boolean; message: string }>;
  mfaFlow: MfaFlow | null;
  completeMfa: (code: string) => Promise<{ success: boolean; message: string }>;
  completeMfaEnrollment: (code: string) => Promise<{ success: boolean; message: string; reauthenticationRequired?: boolean }>;
  cancelMfa: () => Promise<void>;
  signInWithGoogle: () => Promise<{ success: boolean; message: string; isCancelled?: boolean }>;
  logout: () => Promise<void>;
  hasAccess: (moduleId: string) => boolean;
  facilityMode: FacilityMode;
  setFacilityMode: (mode: FacilityMode) => void;
  isAdmin: boolean;
  // User management
  addUser: (user: Omit<User, 'id' | 'dibuatPada' | 'password'> & { password: string }) => Promise<void>;
  updateUser: (id: string, data: Partial<User>) => Promise<void>;
  deleteUser: (id: string) => Promise<void>;
}

const FACILITY_MODE_STORAGE_KEY = 'myitaru_facility_mode';
const STAFF_USERS_STORAGE_KEY = 'myitaru_staff_users_v1';
const SUPER_ADMIN_EMAIL = 'dimzzthareza231@gmail.com';

export const DEFAULT_STAFF_USERS: User[] = [
  {
    id: 'staff-super-admin',
    username: 'superadmin',
    nama: 'Super Admin MYITARU',
    roleId: 'super_admin',
    email: 'superadmin@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-admin',
    username: 'admin',
    nama: 'Administrator SIMK',
    roleId: 'admin',
    email: 'admin@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-dokter',
    username: 'dokter',
    nama: 'dr. Hendra Wijaya, Sp.PD',
    roleId: 'dokter',
    email: 'dokter@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-perawat',
    username: 'perawat',
    nama: 'Ns. Sari Rahayu, S.Kep',
    roleId: 'perawat',
    email: 'perawat@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-rmik',
    username: 'rmik',
    nama: 'Budi Pratama, A.Md.RMIK',
    roleId: 'rekam_medis',
    email: 'rmik@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-apoteker',
    username: 'apoteker',
    nama: 'apt. Rina Kusuma, S.Farm',
    roleId: 'apoteker',
    email: 'apoteker@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-lab',
    username: 'lab',
    nama: 'Andi Kurniawan, A.Md.AK',
    roleId: 'laboran',
    email: 'lab@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-kasir',
    username: 'kasir',
    nama: 'Dewi Anggraini, S.E',
    roleId: 'kasir',
    email: 'kasir@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-pendaftaran',
    username: 'pendaftaran',
    nama: 'Petugas Admisi',
    roleId: 'pendaftaran',
    email: 'admisi@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  },
  {
    id: 'staff-mhs',
    username: 'mhs001',
    nama: 'Koas / Mahasiswa Klinis',
    roleId: 'dokter',
    email: 'mhs001@myitaru.id',
    aktif: true,
    dibuatPada: '2026-01-01'
  }
];

function readInitialFacilityMode(): FacilityMode {
  try {
    const saved = localStorage.getItem(FACILITY_MODE_STORAGE_KEY);
    return saved === 'rumah_sakit' ? 'rumah_sakit' : 'klinik';
  } catch {
    return 'klinik';
  }
}

function loadStoredStaffUsers(): User[] {
  try {
    const raw = localStorage.getItem(STAFF_USERS_STORAGE_KEY);
    if (!raw) return DEFAULT_STAFF_USERS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_STAFF_USERS;
    const mergedMap = new Map<string, User>();
    DEFAULT_STAFF_USERS.forEach((u) => mergedMap.set(u.id, u));
    parsed.forEach((u: any) => {
      if (u && typeof u.id === 'string' && typeof u.username === 'string' && getRoleById(u.roleId)) {
        const { password: _pw, ...safe } = u;
        mergedMap.set(u.id, safe);
      }
    });
    return Array.from(mergedMap.values());
  } catch {
    return DEFAULT_STAFF_USERS;
  }
}

function saveStoredStaffUsers(list: User[]) {
  try {
    // Kata sandi tidak pernah disimpan di browser
    localStorage.setItem(STAFF_USERS_STORAGE_KEY, JSON.stringify(list.map(({ password: _pw, ...u }) => u)));
  } catch {
    // non-blocking
  }
}

/** Tukar Firebase ID token dengan token sesi staf dari server. */
async function exchangeFirebaseSession(fUser: FirebaseUser): Promise<{ ok: boolean; message: string }> {
  try {
    const idToken = await fUser.getIdToken();
    const r = await startStaffSession('/api/staff/session/firebase', { idToken });
    return { ok: r.ok, message: r.ok ? '' : `Sesi server staf gagal dibuat: ${r.data?.message || 'coba lagi'}` };
  } catch {
    return { ok: false, message: 'Sesi server staf gagal dibuat. Periksa koneksi lalu coba lagi.' };
  }
}

async function staffApi(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) throw new Error(data?.message || `Permintaan gagal (HTTP ${res.status}).`);
  return data;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

type MfaFlow =
  | { type: 'enrollment'; qrCodeUrl: string; secretKey: string; challengeToken?: string; userId?: string; local?: boolean }
  | { type: 'challenge'; challengeToken?: string; userId?: string; local?: boolean };

async function resolveFirebaseProfile(fUser: FirebaseUser): Promise<User> {
  const email = fUser.email || '';
  const isOwnerSuperAdmin =
    email.toLowerCase() === SUPER_ADMIN_EMAIL && fUser.emailVerified !== false;
  const fallbackRoleId = isOwnerSuperAdmin ? 'super_admin' : 'viewer';
  const fallbackName = fUser.displayName || (isOwnerSuperAdmin ? 'Super Admin (Owner)' : email.split('@')[0] || 'Pengguna Google');
  const fallbackUsername = email ? email.split('@')[0] : fUser.uid.slice(0, 12);

  if (!db) {
    return {
      id: fUser.uid,
      username: fallbackUsername,
      nama: fallbackName,
      email,
      photoURL: fUser.photoURL || undefined,
      roleId: fallbackRoleId,
      aktif: true,
      dibuatPada: new Date().toISOString().split('T')[0],
      isGoogleAuth: true
    };
  }

  try {
    const userDocRef = doc(db, 'users', fUser.uid);
    const profileSnapshot = await getDoc(userDocRef);

    if (profileSnapshot.exists()) {
      const profile = profileSnapshot.data();
      const roleId =
        isOwnerSuperAdmin
          ? 'super_admin'
          : typeof profile.roleId === 'string' && getRoleById(profile.roleId)
            ? profile.roleId
            : 'viewer';

      if (profile.aktif === false) {
        throw new Error('Akun dinonaktifkan oleh administrator. Hubungi admin fasilitas.');
      }

      return {
        id: fUser.uid,
        username: typeof profile.username === 'string' && profile.username ? profile.username : fallbackUsername,
        nama: typeof profile.nama === 'string' && profile.nama ? profile.nama : fallbackName,
        email: email || (typeof profile.email === 'string' ? profile.email : ''),
        photoURL: fUser.photoURL || (typeof profile.photoURL === 'string' ? profile.photoURL : undefined),
        roleId,
        aktif: true,
        dibuatPada: typeof profile.dibuatPada === 'string' ? profile.dibuatPada : new Date().toISOString().split('T')[0],
        isGoogleAuth: true
      };
    }

    // Provision profile document conforming strictly to firestore.rules isValidUser()
    const today = new Date().toISOString().split('T')[0];
    const nowIso = new Date().toISOString();
    const newProfilePayload: Record<string, unknown> = {
      id: fUser.uid,
      uid: fUser.uid,
      username: fallbackUsername.slice(0, 64),
      nama: fallbackName.slice(0, 120),
      email: email.slice(0, 160),
      roleId: fallbackRoleId,
      aktif: true,
      dibuatPada: today,
      isGoogleAuth: true,
      updatedAt: nowIso
    };
    if (fUser.photoURL) {
      newProfilePayload.photoURL = fUser.photoURL.slice(0, 500);
    }

    await setDoc(userDocRef, newProfilePayload);

    return {
      id: fUser.uid,
      username: fallbackUsername,
      nama: fallbackName,
      email,
      photoURL: fUser.photoURL || undefined,
      roleId: fallbackRoleId,
      aktif: true,
      dibuatPada: today,
      isGoogleAuth: true
    };
  } catch (err: any) {
    if (err?.message?.includes('dinonaktifkan')) {
      throw err;
    }
    console.warn('[Auth] Firestore profile sync fallback used:', err?.message || err);
    return {
      id: fUser.uid,
      username: fallbackUsername,
      nama: fallbackName,
      email,
      photoURL: fUser.photoURL || undefined,
      roleId: fallbackRoleId,
      aktif: true,
      dibuatPada: new Date().toISOString().split('T')[0],
      isGoogleAuth: true
    };
  }
}

// Hapus salinan data pasien di browser agar tidak terbaca pengguna berikutnya di komputer yang sama.
function clearPatientCache() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (
        /^(hospital_|simrs_|klinik_|bpjs_|db_|myitaru_igd_)/.test(key) &&
        key !== 'simrs_theme' &&
        key !== 'hospital_theme'
      ) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    /* storage tidak tersedia */
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<User[]>(loadStoredStaffUsers);
  const [facilityMode, setFacilityModeState] = useState<FacilityMode>(readInitialFacilityMode);
  const [mfaFlow, setMfaFlow] = useState<MfaFlow | null>(null);

  const pendingMfaResolver = useRef<MultiFactorResolver | null>(null);
  const suppressAuthRestore = useRef(false);

  const setFacilityMode = useCallback((mode: FacilityMode) => {
    setFacilityModeState(mode);
    try {
      localStorage.setItem(FACILITY_MODE_STORAGE_KEY, mode);
    } catch {
      /* storage tidak tersedia */
    }
  }, []);

  const clearMfaFlow = () => {
    pendingMfaResolver.current = null;
    setMfaFlow(null);
  };

  // Initialize Firebase Auth persistence in IndexedDB
  useEffect(() => {
    if (isFirebaseConfigured && auth) {
      setPersistence(auth, browserLocalPersistence).catch((err) => {
        console.warn('Firebase Auth persistence setup notice:', err);
      });
    }
  }, []);

  // Sync users list from Cloud Firestore when authenticated as Super Admin / Admin via Firebase
  useEffect(() => {
    const isAdminSession =
      currentUser?.roleId === 'super_admin' ||
      currentUser?.roleId === 'admin';

    if (!isFirebaseConfigured || !db || !firebaseUser || !isAdminSession) {
      return;
    }

    const unsubscribe = onSnapshot(
      collection(db, 'users'),
      (snapshot) => {
        const cloudUsers: User[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && typeof d.roleId === 'string' && getRoleById(d.roleId)) {
            cloudUsers.push({
              id: docSnap.id,
              username: d.username || docSnap.id,
              nama: d.nama || 'Staff Klinik',
              roleId: d.roleId || 'viewer',
              email: d.email || '',
              photoURL: d.photoURL,
              aktif: d.aktif !== false,
              dibuatPada: d.dibuatPada || '',
              isGoogleAuth: d.isGoogleAuth ?? false
            });
          }
        });
        if (cloudUsers.length > 0) {
          setUsers((prev) => {
            const map = new Map<string, User>();
            prev.forEach((u) => map.set(u.id, u));
            cloudUsers.forEach((u) => map.set(u.id, u));
            return Array.from(map.values());
          });
        }
      },
      (error) => {
        console.warn('Firestore users collection snapshot notice:', error.message);
      }
    );

    return () => unsubscribe();
  }, [firebaseUser, currentUser?.roleId]);

  // Restore session from Firebase Auth or IndexedDB local staff session
  useEffect(() => {
    let isMounted = true;

    const restoreFallbackLocalSession = async () => {
      try {
        const savedSession = await getAuthSession();
        if (isMounted && savedSession && typeof savedSession.id === 'string' && getRoleById(savedSession.roleId) && getStaffToken()) {
          setCurrentUser(savedSession as User);
        }
      } catch (err) {
        console.warn('Could not restore local session:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    if (!isFirebaseConfigured || !auth) {
      void restoreFallbackLocalSession();
      return () => {
        isMounted = false;
      };
    }

    const unsubscribe = onAuthStateChanged(auth, async (fUser) => {
      if (!isMounted) return;
      setFirebaseUser(fUser);

      if (suppressAuthRestore.current) {
        setLoading(false);
        return;
      }

      if (fUser) {
        try {
          const resolvedProfile = await resolveFirebaseProfile(fUser);
          if (!getStaffToken()) await exchangeFirebaseSession(fUser);
          if (isMounted) {
            setCurrentUser(resolvedProfile);
            await saveAuthSession(resolvedProfile);
          }
        } catch (error) {
          console.error('Firebase session validation failed:', error);
          if (isMounted) {
            setCurrentUser(null);
          }
          await clearAuthSession();
          try {
            await firebaseSignOut(auth);
          } catch (signOutError) {
            console.error('Failed to clear rejected Firebase identity:', signOutError);
          }
        } finally {
          if (isMounted) setLoading(false);
        }
      } else {
        await restoreFallbackLocalSession();
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // Google Sign-In with Firebase Auth persistence
  const signInWithGoogle = async (): Promise<{ success: boolean; message: string; isCancelled?: boolean }> => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      return { success: false, message: 'Firebase belum dikonfigurasi. Silakan gunakan login staf di formulir.' };
    }
    try {
      await setPersistence(auth, browserLocalPersistence);
      const result = await signInWithPopup(auth, googleProvider);
      const fUser = result.user;

      const loggedUser = await resolveFirebaseProfile(fUser);
      const serverSession = await exchangeFirebaseSession(fUser);
      if (!serverSession.ok) {
        await firebaseSignOut(auth).catch(() => {});
        return { success: false, message: serverSession.message };
      }
      setFirebaseUser(fUser);
      setCurrentUser(loggedUser);
      await saveAuthSession(loggedUser);

      logAuthAttempt({
        action: 'GOOGLE_SIGN_IN',
        status: 'SUCCESS',
        email: loggedUser.email,
        nama: loggedUser.nama,
        roleId: loggedUser.roleId,
        authProvider: 'google.com',
        message: 'Google Sign-in popup verified by Firebase Auth.'
      });

      return { success: true, message: `Selamat datang, ${loggedUser.nama}!` };
    } catch (error: any) {
      logAuthAttempt({
        action: 'GOOGLE_SIGN_IN',
        status: error?.code?.includes('cancelled') || error?.code?.includes('closed') ? 'WARNING' : 'FAILED',
        email: 'unauthenticated',
        authProvider: 'google.com',
        errorCode: error?.code,
        message: error?.message || 'Login dengan Google dibatalkan atau gagal.'
      });

      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
        return { success: false, isCancelled: true, message: 'Login dengan Google dibatalkan.' };
      }
      if (error?.code === 'auth/popup-blocked') {
        return { success: false, message: 'Jendela popup login diblokir peramban. Mohon izinkan popup di peramban Anda.' };
      }
      if (error?.code === 'auth/network-request-failed') {
        return { success: false, message: 'Koneksi jaringan terputus. Silakan coba kembali.' };
      }
      if (error?.code === 'auth/unauthorized-domain') {
        return {
          success: false,
          message: 'Domain pratinjau belum terdaftar di Firebase Console Authorized Domains. Gunakan login akun staf di formulir.'
        };
      }
      console.warn('Firebase Google Sign-In notice:', error?.message || error);
      return { success: false, message: error?.message || 'Gagal masuk dengan Google' };
    }
  };

  // Staff login supporting built-in/registered staff accounts AND Firebase Email/Password
  const login = async (
    usernameOrEmail: string,
    password: string
  ): Promise<{ success: boolean; message: string; mfaFlow?: 'enrollment' | 'challenge' }> => {
    const identifier = usernameOrEmail.trim().toLowerCase();
    if (!identifier || !password.trim()) {
      return { success: false, message: 'Username/email dan kata sandi wajib diisi.' };
    }

    // 1. Akun staf lokal: diverifikasi server (hash kata sandi tidak pernah dikirim ke browser)
    const server = await startStaffSession('/api/staff/session/password', { username: identifier, password });
    if (server.ok) {
      const u = server.data.user;
      const profile = users.find((x) => x.id === u.id);
      const sessionUser: User = {
        ...(profile || {}),
        id: u.id,
        username: u.username,
        nama: u.nama,
        roleId: u.roleId,
        email: u.email,
        aktif: true,
        dibuatPada: profile?.dibuatPada || new Date().toISOString().slice(0, 10),
        isGoogleAuth: false,
        mustChangePassword: !!server.data.mustChangePassword
      };
      setCurrentUser(sessionUser);
      await saveAuthSession(sessionUser);
      clearMfaFlow();
      logAuthAttempt({
        action: 'STAFF_LOGIN',
        status: 'SUCCESS',
        email: sessionUser.email,
        nama: sessionUser.nama,
        roleId: sessionUser.roleId,
        authProvider: 'staff-server',
        message: 'Staff login verified by server.'
      });
      return {
        success: true,
        message: `Selamat datang, ${sessionUser.nama} (${getRoleById(sessionUser.roleId)?.nama || 'Staf'})`
      };
    }
    if (server.status !== 401 || !identifier.includes('@') || !isFirebaseConfigured || !auth) {
      logAuthAttempt({
        action: 'STAFF_LOGIN',
        status: 'FAILED',
        email: identifier,
        authProvider: 'staff-server',
        message: server.data?.message || 'Login staf ditolak server.'
      });
      return { success: false, message: server.data?.message || 'Login gagal.' };
    }

    // 2. If identifier looks like an email and Firebase Auth is configured, try Firebase Email/Password
    if (identifier.includes('@') && isFirebaseConfigured && auth) {
      suppressAuthRestore.current = true;
      try {
        const credential = await signInWithEmailAndPassword(auth, identifier, password);
        const loggedUser = await resolveFirebaseProfile(credential.user);
        const serverSession = await exchangeFirebaseSession(credential.user);
        if (!serverSession.ok) {
          suppressAuthRestore.current = false;
          await firebaseSignOut(auth).catch(() => {});
          return { success: false, message: serverSession.message };
        }
        setFirebaseUser(credential.user);
        setCurrentUser(loggedUser);
        await saveAuthSession(loggedUser);
        suppressAuthRestore.current = false;
        clearMfaFlow();

        logAuthAttempt({
          action: 'STAFF_LOGIN',
          status: 'SUCCESS',
          email: loggedUser.email,
          nama: loggedUser.nama,
          roleId: loggedUser.roleId,
          authProvider: 'password',
          message: 'Firebase email/password session validated.'
        });

        return {
          success: true,
          message: `Selamat datang, ${loggedUser.nama} (${getRoleById(loggedUser.roleId)?.nama || 'Staf'})`
        };
      } catch (error: any) {
        if (error?.code === 'auth/multi-factor-auth-required') {
          try {
            const resolver = getMultiFactorResolver(auth, error as MultiFactorError);
            if (!resolver.hints.some((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID)) {
              suppressAuthRestore.current = false;
              return { success: false, message: 'Faktor MFA belum didukung pada layar login. Hubungi administrator.' };
            }
            pendingMfaResolver.current = resolver;
            setMfaFlow({ type: 'challenge' });
            return {
              success: false,
              mfaFlow: 'challenge',
              message: 'Masukkan kode 6 digit dari aplikasi autentikator.'
            };
          } catch {
            suppressAuthRestore.current = false;
            return { success: false, message: 'Tantangan MFA tidak dapat diproses. Silakan coba kembali.' };
          }
        }
        suppressAuthRestore.current = false;
        logAuthAttempt({
          action: 'STAFF_LOGIN',
          status: 'FAILED',
          email: identifier,
          authProvider: 'password',
          errorCode: error?.code,
          message: error?.message || 'Autentikasi gagal.'
        });

        if (error?.code === 'auth/invalid-credential' || error?.code === 'auth/wrong-password' || error?.code === 'auth/user-not-found') {
          return { success: false, message: 'Email atau kata sandi tidak sesuai.' };
        }
        return { success: false, message: error?.message || 'Autentikasi gagal.' };
      }
    }

    return {
      success: false,
      message: 'Username/email atau kata sandi tidak valid. Pilih kartu peran di kiri untuk mengisi username staf.'
    };
  };

  const requestPasswordReset = async (input: string): Promise<{ success: boolean; message: string }> => {
    if (!isFirebaseConfigured || !auth) {
      return { success: false, message: 'Reset sandi lokal dilakukan melalui administrator sistem.' };
    }
    const email = input.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { success: false, message: 'Masukkan alamat email pegawai yang valid untuk reset sandi.' };
    }

    try {
      await sendPasswordResetEmail(auth, email);
    } catch (error: any) {
      if (error?.code === 'auth/user-not-found' || error?.code === 'auth/invalid-email') {
        return {
          success: true,
          message: 'Jika akun tersedia di Firebase, tautan pengaturan ulang telah dikirim ke email tersebut.'
        };
      }
      if (error?.code === 'auth/network-request-failed') {
        return { success: false, message: 'Koneksi jaringan terputus. Silakan coba kembali.' };
      }
      if (error?.code === 'auth/too-many-requests') {
        return { success: false, message: 'Terlalu banyak permintaan. Silakan coba lagi nanti.' };
      }
      console.error('Firebase password reset failed:', error?.code || error);
      return { success: false, message: 'Permintaan reset sandi gagal. Hubungi administrator.' };
    }

    return {
      success: true,
      message: 'Jika akun tersedia, instruksi pengaturan ulang telah dikirim ke email tersebut.'
    };
  };

  const completeMfa = async (code: string): Promise<{ success: boolean; message: string }> => {
    const resolver = pendingMfaResolver.current;
    const factor = resolver?.hints.find((hint) => hint.factorId === TotpMultiFactorGenerator.FACTOR_ID);
    if (!resolver || !factor) {
      return { success: false, message: 'Tantangan MFA sudah tidak berlaku. Silakan login kembali.' };
    }
    if (!/^\d{6}$/.test(code)) {
      return { success: false, message: 'Masukkan kode autentikator 6 digit.' };
    }
    try {
      const credential = await resolver.resolveSignIn(
        TotpMultiFactorGenerator.assertionForSignIn(factor.uid, code)
      );
      const loggedUser = await resolveFirebaseProfile(credential.user);
      const serverSession = await exchangeFirebaseSession(credential.user);
      if (!serverSession.ok) return { success: false, message: serverSession.message };
      setFirebaseUser(credential.user);
      setCurrentUser(loggedUser);
      await saveAuthSession(loggedUser);
      suppressAuthRestore.current = false;
      clearMfaFlow();
      return { success: true, message: `Selamat datang, ${loggedUser.nama}!` };
    } catch (error: any) {
      return { success: false, message: error?.message || 'Verifikasi MFA gagal.' };
    }
  };

  const completeMfaEnrollment = async (_code: string): Promise<{ success: boolean; message: string; reauthenticationRequired?: boolean }> => {
    clearMfaFlow();
    return { success: false, message: 'Pendaftaran MFA tidak diperlukan.' };
  };

  const cancelMfa = async () => {
    if (isFirebaseConfigured && auth?.currentUser) {
      await firebaseSignOut(auth).catch(() => {});
    }
    suppressAuthRestore.current = false;
    clearMfaFlow();
    setCurrentUser(null);
    setFirebaseUser(null);
    await clearAuthSession();
  };

  const logout = async () => {
    await stopModuleSync(true);
    clearPatientCache();
    if (currentUser) {
      logAuthAttempt({
        action: 'LOGOUT',
        status: 'SUCCESS',
        email: currentUser.email,
        nama: currentUser.nama,
        roleId: currentUser.roleId,
        message: 'Pengguna keluar dari sesi aplikasi.'
      });
    }

    await clearAuthSession();
    clearStaffToken();
    if (isFirebaseConfigured && auth?.currentUser) {
      await firebaseSignOut(auth).catch((err) => {
        console.warn('Firebase signOut notice:', err);
      });
    }
    clearMfaFlow();
    setCurrentUser(null);
    setFirebaseUser(null);
  };

  // Matriks izin role dimuat dari server setelah login (bukan localStorage).
  const [permissionsVersion, setPermissionsVersion] = useState(0);
  useEffect(() => {
    const bump = () => setPermissionsVersion((v) => v + 1);
    window.addEventListener('staff-permissions-changed', bump);
    return () => window.removeEventListener('staff-permissions-changed', bump);
  }, []);
  useEffect(() => {
    if (!currentUser || !getStaffToken()) {
      setCustomPermissions({});
      return;
    }
    let cancelled = false;
    staffApi('/api/staff/permissions', 'GET')
      .then((d) => {
        if (cancelled) return;
        setCustomPermissions(d.overrides);
        setPermissionsVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.roleId]);

  const hasAccess = useCallback(
    (moduleId: string): boolean => {
      if (!currentUser) return false;
      if (!isModuleAllowedInFacilityMode(moduleId, facilityMode)) return false;
      return hasModuleAccess(currentUser.roleId, moduleId);
    },
    // permissionsVersion: hitung ulang saat matriks izin dari server berubah
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentUser, facilityMode, permissionsVersion]
  );

  const addUser = async (userData: Omit<User, 'id' | 'dibuatPada' | 'password'> & { password: string }) => {
    const created = await staffApi('/api/staff/users', 'POST', userData);
    const newId: string = created.user.id;
    const { password: _secret, ...profileData } = userData;
    const newUser: User = {
      ...profileData,
      id: newId,
      dibuatPada: created.user.dibuatPada || new Date().toISOString().split('T')[0],
      mustChangePassword: true
    };
    setUsers((prev) => {
      const next = [...prev, newUser];
      saveStoredStaffUsers(next);
      return next;
    });

    try {
      if (isFirebaseConfigured && db && auth?.currentUser) {
        const { password: _pw, ...safeUser } = newUser;
        await setDoc(doc(db, 'users', newId), {
          id: newId,
          uid: newId,
          username: safeUser.username,
          nama: safeUser.nama,
          email: safeUser.email,
          roleId: safeUser.roleId,
          aktif: safeUser.aktif,
          dibuatPada: safeUser.dibuatPada,
          updatedAt: new Date().toISOString()
        });
      }
    } catch (err) {
      console.warn('Could not sync user to Firestore:', err);
    }
  };

  const updateUser = async (id: string, data: Partial<User>) => {
    const target = users.find((u) => u.id === id);
    if (!target?.isGoogleAuth) {
      const { nama, email, aktif, roleId, password } = data;
      await staffApi(`/api/staff/users/${encodeURIComponent(id)}`, 'PUT', { nama, email, aktif, roleId, password });
    }
    const { password: _secret, ...safeData } = data;
    data = safeData;
    setUsers((prev) => {
      const next = prev.map((u) => (u.id === id ? { ...u, ...data } : u));
      saveStoredStaffUsers(next);
      return next;
    });

    if (currentUser && (currentUser.id === id || (data.username && currentUser.username === data.username))) {
      const updated = { ...currentUser, ...data };
      setCurrentUser(updated);
      await saveAuthSession(updated);
    }

    try {
      if (isFirebaseConfigured && db && auth?.currentUser) {
        const { password: _pw, mustChangePassword: _mcp, ...safeUpdates } = data;
        await setDoc(
          doc(db, 'users', id),
          {
            ...safeUpdates,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );
      }
    } catch (err) {
      console.warn('Could not sync user update to Firestore:', err);
    }
  };

  const deleteUser = async (id: string) => {
    if (!users.find((u) => u.id === id)?.isGoogleAuth) {
      await staffApi(`/api/staff/users/${encodeURIComponent(id)}`, 'DELETE').catch((err) => {
        if (!/tidak ditemukan/i.test(String(err?.message))) throw err;
      });
    }
    setUsers((prev) => {
      const next = prev.filter((u) => u.id !== id);
      saveStoredStaffUsers(next);
      return next;
    });

    try {
      if (isFirebaseConfigured && db && auth?.currentUser) {
        await deleteDoc(doc(db, 'users', id));
      }
    } catch (err) {
      console.warn('Could not delete user from Firestore:', err);
    }
  };

  const isAdmin = currentUser?.roleId === 'super_admin' || currentUser?.roleId === 'admin';
  const isReadOnly = currentUser?.roleId === 'viewer';

  // Server menolak sesi (kedaluwarsa / akun dinonaktifkan): keluar ke halaman login
  const logoutRef = useRef(logout);
  logoutRef.current = logout;
  useEffect(() => {
    if (!currentUser) return;
    const onExpired = () => void logoutRef.current();
    window.addEventListener('staff-session-expired', onExpired);
    return () => window.removeEventListener('staff-session-expired', onExpired);
  }, [currentUser]);

  // Admin: daftar akun staf lokal diambil dari server (sumber kebenaran)
  useEffect(() => {
    if (!isAdmin) return;
    staffApi('/api/staff/users', 'GET')
      .then((data) => {
        const serverUsers: User[] = (data.users || []).map((u: any) => ({ ...u, isGoogleAuth: false }));
        setUsers((prev) => {
          const byId = new Map(prev.filter((u) => u.isGoogleAuth).map((u) => [u.id, u]));
          serverUsers.forEach((u) => byId.set(u.id, u));
          const next = Array.from(byId.values());
          saveStoredStaffUsers(next);
          return next;
        });
      })
      .catch((err) => console.warn('Daftar akun staf dari server gagal dimuat:', err?.message));
  }, [isAdmin]);

  useEffect(() => {
    if (isReadOnly) {
      document.body.classList.add('viewer-mode');
    } else {
      document.body.classList.remove('viewer-mode');
    }
  }, [isReadOnly]);

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        firebaseUser,
        users,
        loading,
        isReadOnly,
        login,
        requestPasswordReset,
        mfaFlow,
        completeMfa,
        completeMfaEnrollment,
        cancelMfa,
        signInWithGoogle,
        logout,
        hasAccess,
        facilityMode,
        setFacilityMode,
        isAdmin,
        addUser,
        updateUser,
        deleteUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider');
  }
  return context;
}

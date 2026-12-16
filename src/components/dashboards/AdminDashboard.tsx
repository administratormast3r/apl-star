import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  DEFAULT_BANNER_PATH,
  DEFAULT_LOGO_PATH,
  resolveAssetImageUrl,
} from '../../lib/base-path';
import { wibTodayISO } from '../../lib/wib-date';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CloudUpload,
  Code2,
  Copy,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileBarChart2,
  FileSpreadsheet,
  Fingerprint,
  FolderArchive,
  GraduationCap,
  History,
  Image as ImageIcon,
  KeyRound,
  LogIn,
  MessageSquare,
  PenTool,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  School,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FULL_GOOGLE_APPS_SCRIPT } from '../../lib/apps-script-source';
import {
  exportDatabaseExcelWorkbook,
  exportGuruTemplateExcel,
  exportKartuSiswaMassalPDF,
  exportKelasTemplateExcel,
  parseDatabaseExcelWorkbook,
} from '../../lib/export-utils';
import {
  checkPlatformFingerprintAvailability,
  createHardwareOrTapFingerprint,
  enrollStudentFingerprintWebAuthn,
  FINGER_OPTIONS,
  parseFingerprintTemplate,
  type FingerLabel,
} from '../../lib/fingerprint-biometric';
import { sendWhatsAppViaServer } from '../../lib/fonnte';
import {
  DEFAULT_ROLE_PERMISSIONS,
  formatNisn,
  PERMISSION_CATALOG,
  type ActivityCategory,
  type ActivityLog,
  type AttendanceStatus,
  type GuruRole,
  type PermissionKey,
  type PublicUser,
  type SheetGuru,
  type SheetIzin,
  type SheetKelas,
  type SheetPelanggaran,
  type SheetPresensi,
  type SheetSettingSekolah,
  type SheetSiswa,
  type SignatureMode,
  type UserRole,
  type WeeklyChartDay,
  type WhatsAppLog,
} from '../../types/star';
import { AttendanceValidationNotice } from '../ui/AttendanceValidationNotice';
import { SchoolBanner } from '../ui/SchoolBanner';
import { SchoolGeofenceMap } from '../ui/SchoolGeofenceMap';
import { SignatureBuilder, SignatureModal } from '../ui/SignatureBuilder';
import { TablePagination } from '../ui/TablePagination';
import { WeeklyAttendanceChart } from '../ui/WeeklyAttendanceChart';

interface AdminDashboardProps {
  activeTab: string;
  onOpenDocs: () => void;
  onNavigate?: (tabId: string) => void;
}

type SheetSectionTab = 'koneksi' | 'aktivitas' | 'fonnte';
type UserTableCategory = 'staff' | 'siswa' | 'ortu';

const ALL_ROLES: UserRole[] = ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'];
const STAFF_ROLES: UserRole[] = ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel'];

const DEFAULT_LOGO_PREVIEW = DEFAULT_LOGO_PATH;
const DEFAULT_BANNER_PREVIEW = DEFAULT_BANNER_PATH;

async function resizeImageToDataUrl(
  file: File,
  maxWidth: number,
  maxHeight: number,
  mimeType: 'image/png' | 'image/jpeg' = 'image/jpeg'
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('File gambar tidak valid atau gagal dibaca.'));
      img.src = objectUrl;
    });
    const ratio = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
    const w = Math.max(1, Math.round(img.width * ratio));
    const h = Math.max(1, Math.round(img.height * ratio));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');
    ctx.drawImage(img, 0, 0, w, h);
    return mimeType === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.8);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ activeTab, onOpenDocs: _onOpenDocs, onNavigate }) => {
  const {
    apiFetch,
    token,
    user,
    settings: authSettings,
    refreshMe,
    refreshAuthStatus,
    refreshConnectivity,
    triggerSync,
    syncBusy,
    runBlockingTask,
    setTokenAndUserDirect,
  } = useAuth();

  const sheetSectionKey = `star_sheet_section_${user?.Username || 'admin'}`;
  const [sheetSection, setSheetSection] = useState<SheetSectionTab>(() => {
    try {
      const saved = localStorage.getItem(sheetSectionKey) as SheetSectionTab | null;
      if (saved && ['koneksi', 'aktivitas', 'fonnte'].includes(saved)) {
        return saved;
      }
    } catch {
      // ignore storage error
    }
    return 'koneksi';
  });

  useEffect(() => {
    try {
      localStorage.setItem(sheetSectionKey, sheetSection);
    } catch {
      // ignore storage error
    }
  }, [sheetSection, sheetSectionKey]);

  // Pagination states (default 10 items per page)
  const [presensiPage, setPresensiPage] = useState(1);
  const [presensiPageSize, setPresensiPageSize] = useState(10);
  const [siswaPage, setSiswaPage] = useState(1);
  const [siswaPageSize, setSiswaPageSize] = useState(10);
  const [guruPage, setGuruPage] = useState(1);
  const [guruPageSize, setGuruPageSize] = useState(10);
  const [kelasPage, setKelasPage] = useState(1);
  const [kelasPageSize, setKelasPageSize] = useState(10);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPageSize, setUsersPageSize] = useState(10);
  const [siswaUsersPage, setSiswaUsersPage] = useState(1);
  const [siswaUsersPageSize, setSiswaUsersPageSize] = useState(10);
  const [guruUsersPage, setGuruUsersPage] = useState(1);
  const [guruUsersPageSize, setGuruUsersPageSize] = useState(10);
  const [syncLogPage, setSyncLogPage] = useState(1);
  const [syncLogPageSize, setSyncLogPageSize] = useState(10);

  const [summary, setSummary] = useState<{
    totalSiswa: number;
    totalGuru: number;
    hadirHariIni: number;
    terlambatHariIni: number;
    izinSakitHariIni: number;
    alpaHariIni: number;
    pendingIzin: number;
    weeklyChart: WeeklyChartDay[];
  } | null>(null);

  const [siswaList, setSiswaList] = useState<SheetSiswa[]>([]);
  const [guruList, setGuruList] = useState<SheetGuru[]>([]);
  const [kelasList, setKelasList] = useState<SheetKelas[]>([]);
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [userList, setUserList] = useState<PublicUser[]>([]);
  const [waLogs, setWaLogs] = useState<WhatsAppLog[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [activityQuery, setActivityQuery] = useState('');
  const [activityCategoryFilter, setActivityCategoryFilter] = useState<'ALL' | ActivityCategory>('ALL');
  const [activityPage, setActivityPage] = useState(1);
  const [activityPageSize, setActivityPageSize] = useState(10);
  const [setting, setSetting] = useState<SheetSettingSekolah | null>(null);
  const [academicYearsInfo, setAcademicYearsInfo] = useState<{
    active: { tahunAjaran: string; semester: 'Gasal' | 'Genap'; periodKey?: string };
    list: Array<{
      tahunAjaran: string;
      semester: 'Gasal' | 'Genap';
      periodKey?: string;
      file: string;
      active: boolean;
    }>;
  } | null>(null);
  const [newTaInput, setNewTaInput] = useState('');
  const [newSemInput, setNewSemInput] = useState<'Gasal' | 'Genap'>('Gasal');
  const [cloneCurrentTa, setCloneCurrentTa] = useState(true);

  const fetchAcademicYearsList = async () => {
    try {
      const res = await apiFetch<{
        active: { tahunAjaran: string; semester: 'Gasal' | 'Genap'; periodKey?: string };
        list: Array<{
          tahunAjaran: string;
          semester: 'Gasal' | 'Genap';
          periodKey?: string;
          file: string;
          active: boolean;
        }>;
      }>('/api/academic-years');
      setAcademicYearsInfo(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetchAcademicYearsList();
  }, []);

  const handleSwitchAcademicYear = async (tahunAjaran: string, semester: 'Gasal' | 'Genap') => {
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/academic-years/switch', {
        method: 'POST',
        body: JSON.stringify({ tahunAjaran, semester }),
      });
      setNotice({ type: 'ok', text: res.message });
      setTimeout(() => window.location.reload(), 1000);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal berpindah tahun ajaran.' });
    }
  };

  const handleCreateAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaInput.trim()) {
      setNotice({ type: 'err', text: 'Tahun ajaran baru wajib diisi (misal: 2026/2027).' });
      return;
    }
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/academic-years/create', {
        method: 'POST',
        body: JSON.stringify({
          tahunAjaran: newTaInput.trim(),
          semester: newSemInput,
          cloneFromCurrent: cloneCurrentTa,
        }),
      });
      setNotice({ type: 'ok', text: res.message });
      setNewTaInput('');
      await fetchAcademicYearsList();
      setTimeout(() => window.location.reload(), 1000);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat tahun ajaran baru.' });
    }
  };

  const [rolePermsDraft, setRolePermsDraft] = useState<Record<UserRole, PermissionKey[]>>(DEFAULT_ROLE_PERMISSIONS);
  const [selectedPermRole, setSelectedPermRole] = useState<UserRole>('Walas');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [connectivityChecking, setConnectivityChecking] = useState(false);

  // Auto-dismiss all notification banners after 5 seconds
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Keep live DB connectivity & sync status updated in real time via SSE without overwriting unsaved form fields
  useEffect(() => {
    if (!authSettings) return;
    setSetting((prev) =>
      prev
        ? {
            ...prev,
            Sheets_Connected: authSettings.Sheets_Connected,
            Spreadsheet_Online: authSettings.Spreadsheet_Online,
            Last_Connectivity_Check_At: authSettings.Last_Connectivity_Check_At,
            Last_Sync_At: authSettings.Last_Sync_At,
            Last_Sync_Status: authSettings.Last_Sync_Status,
            Last_Sync_Message: authSettings.Last_Sync_Message,
            Pending_Sheets_Sync: authSettings.Pending_Sheets_Sync,
            App_Script_Version: authSettings.App_Script_Version,
          }
        : prev
    );
  }, [authSettings]);

  // Forms state
  const [sampleBusy, setSampleBusy] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [newSiswa, setNewSiswa] = useState({
    NISN: '',
    Nama: '',
    Kelas: 'X.A',
    No_HP_Ortu: '',
  });
  const [newGuru, setNewGuru] = useState({
    NIP: '',
    Nama_Guru: '',
    Role_Guru: 'Walas' as GuruRole,
    Kelas_Wali: '',
    Mata_Pelajaran: '',
    No_HP_Guru: '',
    TTD_Mode: 'barcode' as SignatureMode,
    TTD_Image_URL: '',
  });
  const [showNewGuruTtd, setShowNewGuruTtd] = useState(false);
  const [guruRefMinimized, setGuruRefMinimized] = useState<boolean>(() => {
    try {
      return localStorage.getItem('star_admin_guru_ref_min') === '1';
    } catch {
      return false;
    }
  });
  const [impersonatingUsername, setImpersonatingUsername] = useState<string | null>(null);
  const [signatureModalTarget, setSignatureModalTarget] = useState<
    | {
        kind: 'guru';
        guruId: string;
        roleLabel: string;
        nama: string;
        nip: string;
        mode: SignatureMode;
        imageUrl: string;
      }
    | {
        kind: 'kepsek' | 'wks';
        roleLabel: string;
        nama: string;
        nip: string;
        mode: SignatureMode;
        imageUrl: string;
      }
    | null
  >(null);
  const [signatureSaving, setSignatureSaving] = useState(false);
  const [newKelas, setNewKelas] = useState({
    Nama_Kelas: '',
    Tingkat: 'X',
    Wali_Kelas_NIP: '',
    Kapasitas: 36,
  });
  const [newUser, setNewUser] = useState({
    Username: '',
    Password: '',
    Role: 'Siswa' as UserRole,
    NISN_NIP_Terkait: '',
    No_HP: '',
    Nama_Lengkap: '',
  });

  // Search & Sort States for Siswa, Guru, Kelas & Users Tables (Req #16)
  const [siswaQuery, setSiswaQuery] = useState('');
  const [siswaSort, setSiswaSort] = useState<{
    field: 'NISN' | 'Nama' | 'Kelas' | 'Fingerprint';
    dir: 'asc' | 'desc';
  }>({ field: 'Nama', dir: 'asc' });

  const [guruQuery, setGuruQuery] = useState('');
  const [guruSort, setGuruSort] = useState<{
    field: 'NIP' | 'Nama_Guru' | 'Role_Guru' | 'Kelas_Wali' | 'Mata_Pelajaran';
    dir: 'asc' | 'desc';
  }>({ field: 'Nama_Guru', dir: 'asc' });

  const [kelasQuery, setKelasQuery] = useState('');
  const [kelasSort, setKelasSort] = useState<{
    field: 'Nama_Kelas' | 'Tingkat' | 'Wali_Kelas' | 'Jumlah_Siswa';
    dir: 'asc' | 'desc';
  }>({ field: 'Nama_Kelas', dir: 'asc' });

  const [userTableCategory, setUserTableCategory] = useState<UserTableCategory>('staff');
  const [userQuery, setUserQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [userKelasFilter, setUserKelasFilter] = useState<string>('ALL');
  const [userPassStatusFilter, setUserPassStatusFilter] = useState<'ALL' | 'INITIAL' | 'CUSTOM'>('ALL');
  const [userSort, setUserSort] = useState<{
    field: 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait';
    dir: 'asc' | 'desc';
  }>({ field: 'Role', dir: 'asc' });
  const [saveSettingsBusy, setSaveSettingsBusy] = useState(false);

  // Bulk Select & Bulk Edit States (Req #15)
  const [selectedSiswaIds, setSelectedSiswaIds] = useState<string[]>([]);
  const [bulkSiswaDraft, setBulkSiswaDraft] = useState({ Kelas: '', No_HP_Ortu: '' });

  const [selectedGuruIds, setSelectedGuruIds] = useState<string[]>([]);
  const [bulkGuruDraft, setBulkGuruDraft] = useState<{
    Role_Guru: '' | GuruRole;
    Kelas_Wali: string;
    Mata_Pelajaran: string;
  }>({ Role_Guru: '', Kelas_Wali: '', Mata_Pelajaran: '' });

  const [selectedKelasIds, setSelectedKelasIds] = useState<string[]>([]);
  const [bulkKelasDraft, setBulkKelasDraft] = useState({
    Tingkat: '',
    Wali_Kelas_NIP: '',
    Kapasitas: '',
  });

  const [editUserTarget, setEditUserTarget] = useState<{
    Username: string;
    Nama_Lengkap: string;
    Role: UserRole;
    NISN_NIP_Terkait: string;
    No_HP: string;
    NewPassword: string;
  } | null>(null);
  const [resetTarget, setResetTarget] = useState<{ username: string; password: string } | null>(null);
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [showFonnteToken, setShowFonnteToken] = useState(false);
  const [showRestorePass, setShowRestorePass] = useState(false);
  const [showNewUserPass, setShowNewUserPass] = useState(false);
  const [showEditUserPass, setShowEditUserPass] = useState(false);

  // User selection & bulk edit states (Pengaturan User)
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkUserRole, setBulkUserRole] = useState<'' | UserRole>('');
  const [bulkUserPass, setBulkUserPass] = useState('');

  // Siswa page - User Accounts table state
  const [siswaUserQuery, setSiswaUserQuery] = useState('');
  const [siswaUserRoleFilter, setSiswaUserRoleFilter] = useState<'ALL' | 'Siswa' | 'Ortu'>('ALL');
  const [siswaUserSort, setSiswaUserSort] = useState<{
    field: 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait';
    dir: 'asc' | 'desc';
  }>({ field: 'Username', dir: 'asc' });
  const [selectedSiswaUserIds, setSelectedSiswaUserIds] = useState<string[]>([]);
  const [bulkSiswaUserPass, setBulkSiswaUserPass] = useState('');

  // Guru page - User Accounts table state
  const [guruUserQuery, setGuruUserQuery] = useState('');
  const [guruUserRoleFilter, setGuruUserRoleFilter] = useState<'ALL' | 'Walas' | 'Guru_Mapel' | 'WKS' | 'Kepsek'>('ALL');
  const [guruUserSort, setGuruUserSort] = useState<{
    field: 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait';
    dir: 'asc' | 'desc';
  }>({ field: 'Username', dir: 'asc' });
  const [selectedGuruUserIds, setSelectedGuruUserIds] = useState<string[]>([]);
  const [bulkGuruUserRole, setBulkGuruUserRole] = useState<'' | UserRole>('');
  const [bulkGuruUserPass, setBulkGuruUserPass] = useState('');

  // Fingerprint Biometric Enrollment Modal State
  const [enrollSiswa, setEnrollSiswa] = useState<SheetSiswa | null>(null);
  const [enrollFingerLabel, setEnrollFingerLabel] = useState<FingerLabel>('Jempol Kanan');
  const [enrollUsbCode, setEnrollUsbCode] = useState('');
  const [enrollSensorReady, setEnrollSensorReady] = useState<boolean | null>(null);
  const [enrollingBusy, setEnrollingBusy] = useState(false);

  // Fonnte & Server Security Settings State
  const [fonnteTokenInput, setFonnteTokenInput] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);
  const [testWaHp, setTestWaHp] = useState('');
  const [testWaMsg, setTestWaMsg] = useState(
    'Uji koneksi WhatsApp STAR - Kedisiplinan yang Terdata dengan Presisi.'
  );

  // Dashboard Attendance Table Filters, Sort & Edit Modal State
  const todayISO = wibTodayISO();
  const [presensiQuery, setPresensiQuery] = useState('');
  const [presensiKelasFilter, setPresensiKelasFilter] = useState('ALL');
  const [presensiStatusFilter, setPresensiStatusFilter] = useState('ALL');
  const [presensiDateFilter, setPresensiDateFilter] = useState('');
  const [presensiSort, setPresensiSort] = useState<{
    field: 'Tanggal' | 'NISN' | 'Nama' | 'Kelas' | 'Jam_Masuk' | 'Status' | 'Metode';
    dir: 'asc' | 'desc';
  }>({ field: 'Tanggal', dir: 'desc' });
  const [editPresensiTarget, setEditPresensiTarget] = useState<{
    ID: string;
    Nama: string;
    Kelas: string;
    Tanggal: string;
    Status: AttendanceStatus;
    Jam_Masuk: string;
    Jam_Pulang: string;
    Metode: string;
    Alasan_Terlambat?: string;
  } | null>(null);
  const [editPresensiBusy, setEditPresensiBusy] = useState(false);

  // Dedicated Edit Modals for Siswa, Guru & Kelas
  const [editSiswaTarget, setEditSiswaTarget] = useState<{
    originalNisn: string;
    NISN: string;
    Nama: string;
    Kelas: string;
    No_HP_Ortu: string;
  } | null>(null);
  const [editSiswaBusy, setEditSiswaBusy] = useState(false);

  const [editGuruTarget, setEditGuruTarget] = useState<{
    originalId: string;
    NIP: string;
    Nama_Guru: string;
    Role_Guru: GuruRole;
    Kelas_Wali: string;
    Mata_Pelajaran: string;
    No_HP_Guru: string;
    TTD_Mode: SignatureMode;
    TTD_Image_URL: string;
  } | null>(null);
  const [editGuruBusy, setEditGuruBusy] = useState(false);

  const [editKelasTarget, setEditKelasTarget] = useState<{
    originalName: string;
    Nama_Kelas: string;
    Tingkat: string;
    Wali_Kelas_NIP: string;
    Kapasitas: number;
  } | null>(null);
  const [editKelasBusy, setEditKelasBusy] = useState(false);

  // In-app Confirmation Modal (replaces window.confirm in iframe sandbox)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Backup & Restore + Google Apps Script Viewer State
  const [restoreDefaultPass, setRestoreDefaultPass] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [backupExcelBusy, setBackupExcelBusy] = useState(false);
  const [generateUsersBusy, setGenerateUsersBusy] = useState(false);
  const [restoreResult, setRestoreResult] = useState<Record<string, number> | null>(null);
  const [showBackupScript, setShowBackupScript] = useState(true);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedSheetUrl, setCopiedSheetUrl] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [sum, sis, gur, kls, pres, usr, setg, logs, actLogs] = await Promise.all([
        apiFetch<typeof summary>('/api/dashboard/summary'),
        apiFetch<SheetSiswa[]>('/api/siswa'),
        apiFetch<SheetGuru[]>('/api/guru'),
        apiFetch<SheetKelas[]>('/api/kelas'),
        apiFetch<SheetPresensi[]>('/api/presensi'),
        apiFetch<PublicUser[]>('/api/users'),
        apiFetch<SheetSettingSekolah>('/api/settings'),
        apiFetch<WhatsAppLog[]>('/api/notifications/logs'),
        apiFetch<ActivityLog[]>('/api/activity-logs?limit=500'),
      ]);
      setSummary(sum);
      setSiswaList(sis);
      setGuruList(gur);
      setKelasList(kls);
      setPresensiList(pres);
      setUserList(usr);
      setSetting(setg);
      setRolePermsDraft(setg.Role_Permissions || DEFAULT_ROLE_PERMISSIONS);
      setWaLogs(logs);
      setActivityLogs(actLogs);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredActivityLogs = useMemo(() => {
    const q = activityQuery.trim().toLowerCase();
    return activityLogs.filter((item) => {
      if (activityCategoryFilter !== 'ALL' && item.Kategori !== activityCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.Nama.toLowerCase().includes(q) ||
        item.Username.toLowerCase().includes(q) ||
        item.Role.toLowerCase().includes(q) ||
        item.Aksi.toLowerCase().includes(q) ||
        item.Detail.toLowerCase().includes(q)
      );
    });
  }, [activityLogs, activityCategoryFilter, activityQuery]);

  const activityTotalPages = Math.max(1, Math.ceil(filteredActivityLogs.length / activityPageSize));
  const safeActivityPage = Math.min(activityPage, activityTotalPages);
  const paginatedActivityLogs = useMemo(() => {
    const start = (safeActivityPage - 1) * activityPageSize;
    return filteredActivityLogs.slice(start, start + activityPageSize);
  }, [filteredActivityLogs, safeActivityPage, activityPageSize]);

  const handleSeedSample = async (e: React.FormEvent) => {
    e.preventDefault();
    setSampleBusy(true);
    try {
      await runBlockingTask(
        'Membuat Data Percobaan Sekolah...',
        async () => {
          const res = await apiFetch<{ message: string }>('/api/admin/seed-sample', {
            method: 'POST',
            body: JSON.stringify({}),
          });
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
          await refreshMe();
        },
        'Mengisi data sampel Siswa, Guru, Kelas, Presensi, Izin, dan Pelanggaran.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data percobaan.' });
    } finally {
      setSampleBusy(false);
    }
  };

  const handleResetSchoolData = async () => {
    setResetBusy(true);
    try {
      await runBlockingTask(
        'Mereset Seluruh Data Sekolah ke 0...',
        async () => {
          const res = await apiFetch<{ message: string; settings?: SheetSettingSekolah }>('/api/admin/reset-data', {
            method: 'POST',
            body: JSON.stringify({ confirmReset: true }),
          });
          if (res.settings) setSetting(res.settings);
          setResetConfirmOpen(false);
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
          await refreshMe();
        },
        'Menghapus data sekolah dan menyinkronkan reset ke Google Spreadsheet.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mereset data sekolah.' });
    } finally {
      setResetBusy(false);
    }
  };

  const handleAddSiswa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/siswa', {
        method: 'POST',
        body: JSON.stringify({ ...newSiswa, NISN_Ortu_Login: newSiswa.NISN }),
      });
      setNotice({ type: 'ok', text: `Siswa ${newSiswa.Nama} berhasil disimpan.` });
      setNewSiswa({ NISN: '', Nama: '', Kelas: 'X.A', No_HP_Ortu: '' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan siswa.' });
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await runBlockingTask(
        'Mengimpor Data Siswa dari Excel...',
        async () => {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf);
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });
          const mapped = rows.map((r) => {
            const rawNisn = String(r.NISN ?? r.nisn ?? '').trim();
            return {
              NISN: formatNisn(rawNisn) || rawNisn,
              Nama: String(r.Nama ?? r.nama ?? '').trim(),
              Kelas: String(r.Kelas ?? r.kelas ?? '').trim(),
              No_HP_Ortu: String(r.No_HP_Ortu ?? r.no_hp_ortu ?? '').trim(),
            };
          });
          const res = await apiFetch<{ added: number; updated: number }>('/api/siswa/bulk', {
            method: 'POST',
            body: JSON.stringify({ rows: mapped }),
          });
          setNotice({
            type: 'ok',
            text: `Import Excel selesai: ${res.added} siswa baru, ${res.updated} diperbarui.`,
          });
          await loadAll();
        },
        `Memproses file "${file.name}" ke database Siswa.`
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membaca file Excel.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadSiswaTemplate = () => {
    void runBlockingTask('Membuat Template Excel Siswa...', () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['NISN', 'Nama', 'Kelas', 'No_HP_Ortu'],
        ['0012345678', 'Contoh Siswa Satu', 'X.A', '6281234567890'],
      ]);
      ws['!cols'] = [{ wch: 15 }, { wch: 26 }, { wch: 12 }, { wch: 18 }];
      if (ws['A2']) {
        ws['A2'].t = 's';
        ws['A2'].z = '@';
      }
      XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
      XLSX.writeFile(wb, 'Template_Import_Siswa_STAR.xlsx');
    });
  };

  const openFingerprintEnrollment = (s: SheetSiswa) => {
    const parsedMeta = parseFingerprintTemplate(s.Fingerprint_Template_JSON);
    setEnrollSiswa(s);
    setEnrollFingerLabel(parsedMeta?.fingerLabel || 'Jempol Kanan');
    setEnrollUsbCode('');
    void checkPlatformFingerprintAvailability().then(setEnrollSensorReady);
  };

  const handleEnrollFingerprintWebAuthn = async () => {
    if (!enrollSiswa) return;
    setEnrollingBusy(true);
    try {
      const challengeResp = await apiFetch<{ challengeId: string; challenge: string }>(
        '/api/biometric/challenge',
        { method: 'POST', body: JSON.stringify({}) }
      );
      const outcome = await enrollStudentFingerprintWebAuthn({
        challengeBase64: challengeResp.challenge,
        nisn: enrollSiswa.NISN,
        nama: enrollSiswa.Nama,
        fingerLabel: enrollFingerLabel,
      });
      if (!outcome.ok) {
        setNotice({ type: 'err', text: outcome.message });
        return;
      }
      await apiFetch(`/api/siswa/${encodeURIComponent(enrollSiswa.NISN)}/fingerprint`, {
        method: 'PUT',
        body: JSON.stringify({
          fingerprintId: outcome.data.fingerprintId,
          templateJson: outcome.data.templateJson,
          challengeId: challengeResp.challengeId,
        }),
      });
      setNotice({
        type: 'ok',
        text: `Sidik jari (${enrollFingerLabel}) untuk ${enrollSiswa.Nama} berhasil didaftarkan via sensor WebAuthn.`,
      });
      setEnrollSiswa(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mendaftarkan sidik jari siswa.' });
    } finally {
      setEnrollingBusy(false);
    }
  };

  const handleSaveSchoolFingerprintEnrollment = async () => {
    if (!enrollSiswa) return;
    setEnrollingBusy(true);
    try {
      const generated = await createHardwareOrTapFingerprint({
        nisn: enrollSiswa.NISN,
        fingerLabel: enrollFingerLabel,
        rawSensorCode: enrollUsbCode.trim() || undefined,
      });
      await apiFetch(`/api/siswa/${encodeURIComponent(enrollSiswa.NISN)}/fingerprint`, {
        method: 'PUT',
        body: JSON.stringify({
          fingerprintId: generated.fingerprintId,
          templateJson: generated.templateJson,
        }),
      });
      setNotice({
        type: 'ok',
        text: `Registrasi fingerprint ${enrollSiswa.Nama} (${enrollFingerLabel}) berhasil disimpan ke Sheet Siswa.`,
      });
      setEnrollSiswa(null);
      setEnrollUsbCode('');
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan registrasi fingerprint.' });
    } finally {
      setEnrollingBusy(false);
    }
  };

  const handleResetFingerprintEnrollment = async () => {
    if (!enrollSiswa) return;
    setEnrollingBusy(true);
    try {
      await apiFetch(`/api/siswa/${encodeURIComponent(enrollSiswa.NISN)}/fingerprint`, {
        method: 'DELETE',
      });
      setNotice({
        type: 'ok',
        text: `Registrasi fingerprint ${enrollSiswa.Nama} berhasil dihapus.`,
      });
      setEnrollSiswa(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mereset data fingerprint.' });
    } finally {
      setEnrollingBusy(false);
    }
  };

  const handleAddGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/guru', { method: 'POST', body: JSON.stringify(newGuru) });
      setNotice({ type: 'ok', text: `Guru ${newGuru.Nama_Guru} berhasil disimpan.` });
      setNewGuru({
        NIP: '',
        Nama_Guru: '',
        Role_Guru: 'Walas',
        Kelas_Wali: '',
        Mata_Pelajaran: '',
        No_HP_Guru: '',
        TTD_Mode: 'barcode',
        TTD_Image_URL: '',
      });
      setShowNewGuruTtd(false);
      await Promise.all([loadAll(), refreshMe()]);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan guru.' });
    }
  };

  const handleToggleGuruRefMinimized = () => {
    setGuruRefMinimized((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('star_admin_guru_ref_min', next ? '1' : '0');
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleImpersonateUser = async (targetUser: PublicUser) => {
    if (user?.Role !== 'Admin') return;
    if (targetUser.Username.toLowerCase() === user.Username.toLowerCase()) return;
    setImpersonatingUsername(targetUser.Username);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>(
        `/api/users/${encodeURIComponent(targetUser.Username)}/impersonate`,
        { method: 'POST' }
      );
      try {
        localStorage.setItem(`star_ui_state_${res.user.Username}`, 'dashboard');
      } catch {
        // ignore storage error
      }
      setTokenAndUserDirect(res.token, res.user);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : `Gagal masuk ke akun ${targetUser.Username}.`,
      });
    } finally {
      setImpersonatingUsername(null);
    }
  };

  const handleSaveSignatureModal = async (next: { TTD_Mode: SignatureMode; TTD_Image_URL: string }) => {
    if (!signatureModalTarget) return;
    setSignatureSaving(true);
    try {
      if (signatureModalTarget.kind === 'guru') {
        await apiFetch(`/api/guru/${encodeURIComponent(signatureModalTarget.guruId)}/signature`, {
          method: 'PUT',
          body: JSON.stringify(next),
        });
        setNotice({
          type: 'ok',
          text: `TTD ${signatureModalTarget.nama} (${next.TTD_Mode === 'image' ? 'Gambar TTD' : 'Barcode QR'}) tersimpan & langsung disinkronkan ke database.`,
        });
        setSignatureModalTarget(null);
        await Promise.all([loadAll(), refreshMe()]);
      } else if (signatureModalTarget.kind === 'kepsek') {
        await persistSettingsPatch(
          {
            TTD_Kepsek_Mode: next.TTD_Mode,
            TTD_Kepsek_Image_URL: next.TTD_Image_URL,
          },
          `TTD Kepala Sekolah (${next.TTD_Mode === 'image' ? 'Gambar TTD' : 'Barcode QR'}) berhasil disimpan ke database & laporan.`
        );
        setSignatureModalTarget(null);
        await loadAll();
      } else {
        await persistSettingsPatch(
          {
            TTD_WKS_Mode: next.TTD_Mode,
            TTD_WKS_Image_URL: next.TTD_Image_URL,
          },
          `TTD Wakil Kepala Sekolah (${next.TTD_Mode === 'image' ? 'Gambar TTD' : 'Barcode QR'}) berhasil disimpan ke database & laporan.`
        );
        setSignatureModalTarget(null);
        await loadAll();
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan digital.',
      });
    } finally {
      setSignatureSaving(false);
    }
  };

  const handleImportGuruExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await runBlockingTask(
        'Mengimpor Data Guru dari Excel...',
        async () => {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf, { type: 'array' });
          const preferredSheet =
            wb.SheetNames.find((n) => /^(guru|template_guru|data_guru|data guru)$/i.test(n.trim())) ||
            wb.SheetNames[0];
          const ws = wb.Sheets[preferredSheet];
          if (!ws) {
            throw new Error('Sheet data guru tidak ditemukan di dalam file.');
          }

          // Detect header row automatically (supports optional title rows above header)
          const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: false });
          const normKey = (v: unknown) =>
            String(v ?? '')
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '_')
              .replace(/^_+|_+$/g, '');

          let headerRowIdx = 0;
          for (let i = 0; i < Math.min(matrix.length, 10); i++) {
            const rowKeys = (matrix[i] || []).map(normKey);
            if (
              rowKeys.some((k) =>
                ['nama_guru', 'nama', 'nama_lengkap', 'guru', 'nip'].includes(k)
              )
            ) {
              headerRowIdx = i;
              break;
            }
          }

          const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
            defval: '',
            raw: false,
            range: headerRowIdx,
          });

          const pickField = (normRow: Record<string, string>, keys: string[]) => {
            for (const k of keys) {
              if (normRow[k]) return normRow[k];
            }
            return '';
          };

          const placeholderNipRe = /^(?:-+|–+|—+|_+|\.+|0+|n\/?a|null|none|kosong|tidak\s*ada|belum\s*ada)$/i;

          const mapped = rawRows
            .map((r) => {
              const normRow: Record<string, string> = {};
              for (const [k, v] of Object.entries(r)) {
                const nk = normKey(k);
                if (nk && !(nk in normRow)) {
                  normRow[nk] = String(v ?? '').trim();
                }
              }
              const rawNip = pickField(normRow, ['nip', 'nip_nuptk', 'nuptk', 'kode_guru']);
              const cleanNip = placeholderNipRe.test(rawNip) ? '' : rawNip;
              return {
                NIP: cleanNip,
                Nama_Guru: pickField(normRow, ['nama_guru', 'nama', 'nama_lengkap', 'guru']),
                Role_Guru: pickField(normRow, ['role_guru', 'role', 'jabatan', 'peran', 'tugas']) || 'Mapel',
                Kelas_Wali: pickField(normRow, ['kelas_wali', 'wali_kelas', 'kelas']),
                Mata_Pelajaran: pickField(normRow, ['mata_pelajaran', 'mapel', 'bidang_studi']),
                No_HP_Guru: pickField(normRow, ['no_hp_guru', 'no_hp', 'hp', 'no_wa', 'wa', 'telepon', 'telp']),
              };
            })
            .filter((row) => row.Nama_Guru.length > 0);

          if (mapped.length === 0) {
            throw new Error(
              'Tidak ditemukan baris guru dengan kolom Nama_Guru (atau Nama). Pastikan baris header berada di bagian atas sheet.'
            );
          }

          const res = await apiFetch<{ added: number; updated: number; skipped?: number }>('/api/guru/bulk', {
            method: 'POST',
            body: JSON.stringify({ rows: mapped }),
          });
          setNotice({
            type: 'ok',
            text: `Import Excel Guru selesai: ${res.added} guru baru, ${res.updated} diperbarui${
              res.skipped ? `, ${res.skipped} baris kosong dilewati` : ''
            }.`,
          });
          await Promise.all([loadAll(), refreshMe()]);
        },
        `Memproses file "${file.name}" ke database Guru.`
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membaca file Excel Guru.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleAddKelas = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/kelas', { method: 'POST', body: JSON.stringify(newKelas) });
      setNotice({ type: 'ok', text: `Kelas ${newKelas.Nama_Kelas} berhasil disimpan.` });
      setNewKelas({ Nama_Kelas: '', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan data kelas.' });
    }
  };

  const handleImportKelasExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await runBlockingTask(
        'Mengimpor Data Kelas dari Excel...',
        async () => {
          const buf = await file.arrayBuffer();
          const wb = XLSX.read(buf);
          const ws = wb.Sheets[wb.SheetNames[0]];
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });
          const mapped = rows.map((r) => ({
            Nama_Kelas: String(r.Nama_Kelas ?? r.nama_kelas ?? r.Kelas ?? '').trim(),
            Tingkat: String(r.Tingkat ?? r.tingkat ?? 'X').trim(),
            Wali_Kelas_NIP: String(r.Wali_Kelas_NIP ?? r.wali_kelas_nip ?? '').trim(),
            Kapasitas: Number(r.Kapasitas ?? r.kapasitas ?? 36) || 36,
          }));
          const res = await apiFetch<{ added: number; updated: number }>('/api/kelas/bulk', {
            method: 'POST',
            body: JSON.stringify({ rows: mapped }),
          });
          setNotice({
            type: 'ok',
            text: `Import Excel Kelas selesai: ${res.added} kelas baru, ${res.updated} diperbarui.`,
          });
          await loadAll();
        },
        `Memproses file "${file.name}" ke database Kelas.`
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membaca file Excel Kelas.' });
    } finally {
      e.target.value = '';
    }
  };

  // Bulk Edit & Delete handlers
  const handleBulkUpdateSiswa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSiswaIds.length === 0) return;
    if (!bulkSiswaDraft.Kelas.trim() && !bulkSiswaDraft.No_HP_Ortu.trim()) {
      setNotice({ type: 'err', text: 'Isi minimal satu kolom perubahan untuk edit massal siswa.' });
      return;
    }
    try {
      const res = await apiFetch<{ updated: number }>('/api/siswa/bulk-update', {
        method: 'PUT',
        body: JSON.stringify({ nisnList: selectedSiswaIds, updates: bulkSiswaDraft }),
      });
      setNotice({ type: 'ok', text: `${res.updated} data siswa berhasil diperbarui sekaligus.` });
      setSelectedSiswaIds([]);
      setBulkSiswaDraft({ Kelas: '', No_HP_Ortu: '' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal edit massal siswa.' });
    }
  };

  const handleBulkDeleteSiswa = () => {
    if (selectedSiswaIds.length === 0) return;
    const targetIds = [...selectedSiswaIds];
    setConfirmDialog({
      title: 'Hapus Massal Data Siswa',
      message: `Yakin ingin menghapus ${targetIds.length} data siswa yang dipilih? Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: `Ya, Hapus ${targetIds.length} Siswa`,
      onConfirm: async () => {
        const res = await apiFetch<{ deleted: number }>('/api/siswa/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ nisnList: targetIds }),
        });
        setNotice({ type: 'ok', text: `${res.deleted} siswa terpilih berhasil dihapus.` });
        setSelectedSiswaIds([]);
        await loadAll();
      },
    });
  };

  const handleSaveEditSiswa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSiswaTarget) return;
    setEditSiswaBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/siswa/${encodeURIComponent(editSiswaTarget.originalNisn)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            NISN: editSiswaTarget.NISN,
            Nama: editSiswaTarget.Nama,
            Kelas: editSiswaTarget.Kelas,
            No_HP_Ortu: editSiswaTarget.No_HP_Ortu,
          }),
        }
      );
      setNotice({ type: 'ok', text: res.message || `Data siswa ${editSiswaTarget.Nama} berhasil diperbarui.` });
      setEditSiswaTarget(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui data siswa.' });
    } finally {
      setEditSiswaBusy(false);
    }
  };

  const handleBulkUpdateGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedGuruIds.length === 0) return;
    if (!bulkGuruDraft.Role_Guru && !bulkGuruDraft.Kelas_Wali.trim() && !bulkGuruDraft.Mata_Pelajaran.trim()) {
      setNotice({ type: 'err', text: 'Isi minimal satu kolom perubahan untuk edit massal guru.' });
      return;
    }
    try {
      const res = await apiFetch<{ updated: number }>('/api/guru/bulk-update', {
        method: 'PUT',
        body: JSON.stringify({
          nipList: selectedGuruIds,
          updates: {
            Role_Guru: bulkGuruDraft.Role_Guru || undefined,
            Kelas_Wali: bulkGuruDraft.Kelas_Wali,
            Mata_Pelajaran: bulkGuruDraft.Mata_Pelajaran,
          },
        }),
      });
      setNotice({ type: 'ok', text: `${res.updated} data guru berhasil diperbarui sekaligus.` });
      setSelectedGuruIds([]);
      setBulkGuruDraft({ Role_Guru: '', Kelas_Wali: '', Mata_Pelajaran: '' });
      await Promise.all([loadAll(), refreshMe()]);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal edit massal guru.' });
    }
  };

  const handleBulkDeleteGuru = () => {
    if (selectedGuruIds.length === 0) return;
    const targetIds = [...selectedGuruIds];
    setConfirmDialog({
      title: 'Hapus Massal Data Guru',
      message: `Yakin ingin menghapus ${targetIds.length} data guru yang dipilih? Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: `Ya, Hapus ${targetIds.length} Guru`,
      onConfirm: async () => {
        const res = await apiFetch<{ deleted: number }>('/api/guru/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ nipList: targetIds }),
        });
        setNotice({ type: 'ok', text: `${res.deleted} guru terpilih berhasil dihapus.` });
        setSelectedGuruIds([]);
        await Promise.all([loadAll(), refreshMe()]);
      },
    });
  };

  const handleSaveEditGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGuruTarget) return;
    setEditGuruBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/guru/${encodeURIComponent(editGuruTarget.originalId)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            NIP: editGuruTarget.NIP,
            Nama_Guru: editGuruTarget.Nama_Guru,
            Role_Guru: editGuruTarget.Role_Guru,
            Kelas_Wali: editGuruTarget.Kelas_Wali,
            Mata_Pelajaran: editGuruTarget.Mata_Pelajaran,
            No_HP_Guru: editGuruTarget.No_HP_Guru,
            TTD_Mode: editGuruTarget.TTD_Mode,
            TTD_Image_URL: editGuruTarget.TTD_Image_URL,
          }),
        }
      );
      setNotice({ type: 'ok', text: res.message || `Data guru ${editGuruTarget.Nama_Guru} berhasil diperbarui.` });
      setEditGuruTarget(null);
      await Promise.all([loadAll(), refreshMe()]);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui data guru.' });
    } finally {
      setEditGuruBusy(false);
    }
  };

  const handleBulkUpdateKelas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedKelasIds.length === 0) return;
    if (
      !bulkKelasDraft.Tingkat.trim() &&
      !bulkKelasDraft.Wali_Kelas_NIP.trim() &&
      !bulkKelasDraft.Kapasitas.trim()
    ) {
      setNotice({ type: 'err', text: 'Isi minimal satu kolom perubahan untuk edit massal kelas.' });
      return;
    }
    try {
      const res = await apiFetch<{ updated: number }>('/api/kelas/bulk-update', {
        method: 'PUT',
        body: JSON.stringify({
          namaList: selectedKelasIds,
          updates: {
            Tingkat: bulkKelasDraft.Tingkat,
            Wali_Kelas_NIP: bulkKelasDraft.Wali_Kelas_NIP,
            Kapasitas: bulkKelasDraft.Kapasitas ? Number(bulkKelasDraft.Kapasitas) : undefined,
          },
        }),
      });
      setNotice({ type: 'ok', text: `${res.updated} data kelas berhasil diperbarui sekaligus.` });
      setSelectedKelasIds([]);
      setBulkKelasDraft({ Tingkat: '', Wali_Kelas_NIP: '', Kapasitas: '' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal edit massal kelas.' });
    }
  };

  const handleBulkDeleteKelas = () => {
    if (selectedKelasIds.length === 0) return;
    const targetIds = [...selectedKelasIds];
    setConfirmDialog({
      title: 'Hapus Massal Data Kelas',
      message: `Yakin ingin menghapus ${targetIds.length} data kelas yang dipilih?`,
      confirmLabel: `Ya, Hapus ${targetIds.length} Kelas`,
      onConfirm: async () => {
        const res = await apiFetch<{ deleted: number }>('/api/kelas/bulk-delete', {
          method: 'POST',
          body: JSON.stringify({ namaList: targetIds }),
        });
        setNotice({ type: 'ok', text: `${res.deleted} kelas terpilih berhasil dihapus.` });
        setSelectedKelasIds([]);
        await loadAll();
      },
    });
  };

  const handleSaveEditKelas = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editKelasTarget) return;
    setEditKelasBusy(true);
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/kelas/${encodeURIComponent(editKelasTarget.originalName)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            Nama_Kelas: editKelasTarget.Nama_Kelas,
            Tingkat: editKelasTarget.Tingkat,
            Wali_Kelas_NIP: editKelasTarget.Wali_Kelas_NIP,
            Kapasitas: Number(editKelasTarget.Kapasitas) || 36,
          }),
        }
      );
      setNotice({ type: 'ok', text: res.message || `Data kelas ${editKelasTarget.Nama_Kelas} berhasil diperbarui.` });
      setEditKelasTarget(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui data kelas.' });
    } finally {
      setEditKelasBusy(false);
    }
  };

  const persistSettingsPatch = async (
    patch: Partial<SheetSettingSekolah>,
    successMessage: string
  ) => {
    if (!setting) return;
    setSetting((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      setSetting((prev) =>
        prev
          ? {
              ...prev,
              ...patch,
              Logo_Sekolah_URL: updated.Logo_Sekolah_URL,
              Banner_Sekolah_URL: updated.Banner_Sekolah_URL,
              TTD_Barcode_Aktif: updated.TTD_Barcode_Aktif,
              Auto_Sync_Interval_Min: updated.Auto_Sync_Interval_Min,
              Latitude_Sekolah: updated.Latitude_Sekolah,
              Longitude_Sekolah: updated.Longitude_Sekolah,
              Sheets_Connected: updated.Sheets_Connected,
              Spreadsheet_Online: updated.Spreadsheet_Online,
              Last_Connectivity_Check_At: updated.Last_Connectivity_Check_At,
              Last_Sync_At: updated.Last_Sync_At,
              Last_Sync_Status: updated.Last_Sync_Status,
              Last_Sync_Message: updated.Last_Sync_Message,
              Pending_Sheets_Sync: updated.Pending_Sheets_Sync,
            }
          : updated
      );
      await Promise.all([refreshMe(), refreshAuthStatus()]);
      setNotice({ type: 'ok', text: successMessage });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan perubahan pengaturan ke database.',
      });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setting) return;
    if (!setting.Nama_Sekolah.trim()) {
      setNotice({ type: 'err', text: 'Nama Sekolah wajib diisi sebelum menyimpan.' });
      return;
    }
    if (!Number.isFinite(setting.Latitude_Sekolah) || !Number.isFinite(setting.Longitude_Sekolah)) {
      setNotice({ type: 'err', text: 'Koordinat Latitude dan Longitude sekolah wajib berupa angka valid.' });
      return;
    }
    const radiusVal = Number(setting.Radius_Meter);
    if (!Number.isFinite(radiusVal) || radiusVal < 20 || radiusVal > 2000) {
      setNotice({ type: 'err', text: 'Radius geofencing harus antara 20 sampai 2000 meter.' });
      return;
    }
    setSaveSettingsBusy(true);
    try {
      const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...setting,
          Radius_Meter: radiusVal,
        }),
      });
      setSetting(updated);
      await Promise.all([refreshMe(), refreshAuthStatus()]);
      setNotice({
        type: 'ok',
        text: 'Seluruh pengaturan sekolah, geofencing, logo, banner & pejabat TTD Barcode berhasil disimpan.',
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan setting.' });
    } finally {
      setSaveSettingsBusy(false);
    }
  };

  const handleSaveFonnte = async (e: React.FormEvent) => {
    e.preventDefault();
    setSecurityBusy(true);
    try {
      const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ Fonnte_Token: fonnteTokenInput }),
      });
      setSetting(updated);
      setFonnteTokenInput('');
      setNotice({ type: 'ok', text: 'Token Fonnte berhasil disimpan secara aman di server.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan token Fonnte.' });
    } finally {
      setSecurityBusy(false);
    }
  };

  const handleClearFonnte = async () => {
    setSecurityBusy(true);
    try {
      const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ Clear_Fonnte_Token: true }),
      });
      setSetting(updated);
      setFonnteTokenInput('');
      setNotice({ type: 'ok', text: 'Token Fonnte berhasil dihapus dari server.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus token Fonnte.' });
    } finally {
      setSecurityBusy(false);
    }
  };

  const handleTestWa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    try {
      const log = await sendWhatsAppViaServer(token, {
        targetHp: testWaHp,
        namaPenerima: 'Uji Coba Admin',
        jenis: 'Test Koneksi Fonnte',
        message: testWaMsg,
      });
      setNotice({ type: log.Status === 'Gagal' ? 'err' : 'ok', text: `${log.Status}: ${log.Detail}` });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengirim test WA.' });
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const createdRole = newUser.Role;
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNotice({ type: 'ok', text: `User ${newUser.Username} (${createdRole}) berhasil dibuat.` });
      setNewUser({ Username: '', Password: '', Role: 'Siswa', NISN_NIP_Terkait: '', No_HP: '', Nama_Lengkap: '' });
      setUserTableCategory(createdRole === 'Siswa' ? 'siswa' : createdRole === 'Ortu' ? 'ortu' : 'staff');
      setUsersPage(1);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat user.' });
    }
  };

  const handleBulkGenerateAllUsers = async () => {
    if (generateUsersBusy) return;
    setGenerateUsersBusy(true);
    try {
      await runBlockingTask(
        'Meng-generate Massal Semua Akun Pengguna...',
        async () => {
          const res = await apiFetch<{ message: string; createdCount: number; skippedCount?: number }>(
            '/api/users/bulk-generate-all',
            { method: 'POST' }
          );
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
        },
        'Membuat akun Siswa, Orang Tua, Guru, dan Wali Kelas ke 4 sheet pengguna.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun pengguna.' });
    } finally {
      setGenerateUsersBusy(false);
    }
  };

  const handleBulkGenerateSiswaUsers = async () => {
    if (generateUsersBusy) return;
    setGenerateUsersBusy(true);
    try {
      await runBlockingTask(
        'Meng-generate Akun Siswa & Orang Tua...',
        async () => {
          const res = await apiFetch<{ message: string; createdCount: number; skippedCount?: number }>(
            '/api/users/bulk-generate-siswa',
            { method: 'POST' }
          );
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
        },
        'Membuat akun Siswa (Users_Siswa) dan Orang Tua (Users_Ortu).'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun Siswa & Ortu.' });
    } finally {
      setGenerateUsersBusy(false);
    }
  };

  const handleBulkGenerateGuruUsers = async () => {
    if (generateUsersBusy) return;
    setGenerateUsersBusy(true);
    try {
      await runBlockingTask(
        'Meng-generate Akun Guru & Wali Kelas...',
        async () => {
          const res = await apiFetch<{ message: string; createdCount: number; skippedCount?: number }>(
            '/api/users/bulk-generate-guru',
            { method: 'POST' }
          );
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
        },
        'Membuat akun Guru Mapel, Wali Kelas, WKS, dan Kepala Sekolah.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun Guru & Walas.' });
    } finally {
      setGenerateUsersBusy(false);
    }
  };

  const handleBulkUpdateUsers = async (
    usernames: string[],
    updates: { Role?: UserRole; newPassword?: string },
    onDone?: () => void
  ) => {
    if (usernames.length === 0) return;
    if (!updates.Role && (!updates.newPassword || updates.newPassword.length < 6)) {
      setNotice({ type: 'err', text: 'Pilih Role baru atau masukkan Password baru minimal 6 karakter.' });
      return;
    }
    try {
      const res = await apiFetch<{ updated: number; message: string }>('/api/users/bulk-update', {
        method: 'PUT',
        body: JSON.stringify({ usernames, updates }),
      });
      setNotice({ type: 'ok', text: res.message });
      onDone?.();
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui akun secara massal.' });
    }
  };

  const handleBulkDeleteUsers = async (usernames: string[], onDone?: () => void) => {
    if (usernames.length === 0) return;
    try {
      const res = await apiFetch<{ deleted: number; message: string }>('/api/users/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ usernames }),
      });
      setNotice({ type: 'ok', text: res.message });
      onDone?.();
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus akun terpilih.' });
    }
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserTarget) return;
    try {
      await apiFetch(`/api/users/${encodeURIComponent(editUserTarget.Username)}`, {
        method: 'PUT',
        body: JSON.stringify({
          Nama_Lengkap: editUserTarget.Nama_Lengkap,
          Role: editUserTarget.Role,
          NISN_NIP_Terkait: editUserTarget.NISN_NIP_Terkait,
          No_HP: editUserTarget.No_HP,
          NewPassword: editUserTarget.NewPassword || undefined,
        }),
      });
      setNotice({ type: 'ok', text: `Data akun ${editUserTarget.Username} berhasil diperbarui.` });
      setEditUserTarget(null);
      await loadAll();
      await refreshMe();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui user.' });
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      const res = await apiFetch<{ message: string }>(
        `/api/users/${encodeURIComponent(resetTarget.username)}/reset-password`,
        {
          method: 'PUT',
          body: JSON.stringify({ newPassword: resetTarget.password }),
        }
      );
      setNotice({ type: 'ok', text: res.message });
      setResetTarget(null);
      setShowResetPassword(false);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal reset password.' });
    }
  };

  const persistRolePermissions = async (
    nextPerms: Record<UserRole, PermissionKey[]>,
    successMessage: string
  ) => {
    setRolePermsDraft(nextPerms);
    try {
      const updated = await apiFetch<Record<UserRole, PermissionKey[]>>('/api/role-permissions', {
        method: 'PUT',
        body: JSON.stringify({ permissions: nextPerms }),
      });
      setRolePermsDraft(updated);
      await refreshMe();
      setNotice({ type: 'ok', text: successMessage });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan hak akses role ke database.',
      });
    }
  };

  const handleToggleRolePermission = (role: UserRole, perm: PermissionKey) => {
    if (role === 'Admin' && (perm === 'manage_users' || perm === 'manage_settings')) {
      return; // safety lock so Admin cannot lock themselves out
    }
    const current = rolePermsDraft[role] || [];
    const exists = current.includes(perm);
    const nextPerms: Record<UserRole, PermissionKey[]> = {
      ...rolePermsDraft,
      [role]: exists ? current.filter((p) => p !== perm) : [...current, perm],
    };
    void persistRolePermissions(
      nextPerms,
      `Hak akses role ${role} langsung disimpan ke database & Google Spreadsheet.`
    );
  };

  const handleResetRolePermissionsDefault = () => {
    void persistRolePermissions(
      DEFAULT_ROLE_PERMISSIONS,
      'Hak akses 7 Role direset ke default & langsung disimpan ke database.'
    );
  };

  const handleSaveRolePermissions = async () => {
    await persistRolePermissions(
      rolePermsDraft,
      'Pengaturan hak akses 7 Role berhasil disimpan & diterapkan.'
    );
  };

  const handleBackupDownload = async () => {
    try {
      await runBlockingTask(
        'Membuat File Backup JSON (13 Sheet)...',
        async () => {
          const data = await apiFetch<Record<string, unknown>>('/api/backup');
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `STAR_Backup_13Sheets_${wibTodayISO()}.json`;
          a.click();
          URL.revokeObjectURL(url);
          setNotice({ type: 'ok', text: 'Backup JSON lengkap 13-Sheet berhasil diunduh.' });
        },
        'Mengemas seluruh 13 sheet database STAR ke file JSON.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat backup JSON.' });
    }
  };

  const handleBackupExcelDownload = async () => {
    if (backupExcelBusy) return;
    setBackupExcelBusy(true);
    try {
      await runBlockingTask(
        'Membuat File Backup Excel 13-Sheet (.xlsx)...',
        async () => {
          const data = await apiFetch<Parameters<typeof exportDatabaseExcelWorkbook>[0]>('/api/backup');
          const fileName = exportDatabaseExcelWorkbook(data);
          setNotice({ type: 'ok', text: `Backup Excel 13-Sheet (${fileName}) berhasil diunduh.` });
        },
        'Menyusun workbook Excel lengkap 13 sheet STAR.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat backup Excel.' });
    } finally {
      setBackupExcelBusy(false);
    }
  };

  const handleCopyGoogleScript = async () => {
    try {
      await navigator.clipboard.writeText(FULL_GOOGLE_APPS_SCRIPT);
      setCopiedScript(true);
      setNotice({ type: 'ok', text: 'Script Google Apps Script berhasil disalin ke clipboard.' });
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setNotice({ type: 'err', text: 'Gagal menyalin otomatis. Silakan blok dan salin teks script secara manual.' });
    }
  };

  const handleSaveEditKehadiran = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPresensiTarget) return;
    setEditPresensiBusy(true);
    try {
      const res = await apiFetch<{ presensi: SheetPresensi; message: string }>(
        `/api/presensi/${encodeURIComponent(editPresensiTarget.ID)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            Status: editPresensiTarget.Status,
            Jam_Masuk: editPresensiTarget.Jam_Masuk,
            Jam_Pulang: editPresensiTarget.Jam_Pulang,
            Metode: editPresensiTarget.Metode,
            Alasan_Terlambat:
              editPresensiTarget.Status === 'Terlambat'
                ? editPresensiTarget.Alasan_Terlambat || ''
                : '',
          }),
        }
      );
      setPresensiList((prev) => prev.map((p) => (p.ID === res.presensi.ID ? res.presensi : p)));
      setNotice({ type: 'ok', text: res.message });
      setEditPresensiTarget(null);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui data kehadiran.' });
    } finally {
      setEditPresensiBusy(false);
    }
  };

  const handleSyncSheets = async (direction: 'push' | 'pull' | 'ensureAndPush') => {
    try {
      const res = await triggerSync(direction);
      setNotice({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Sinkronisasi gagal.' });
      await loadAll();
    }
  };

  const handleCheckConnectivityNow = async () => {
    if (connectivityChecking) return;
    setConnectivityChecking(true);
    try {
      const latest = await refreshConnectivity();
      const online = latest ? latest.Spreadsheet_Online !== false : false;
      setNotice({
        type: online ? 'ok' : 'err',
        text: online
          ? `Koneksi Google Spreadsheet Online (${latest?.Last_Sync_Message || 'Terhubung'}).`
          : latest?.Last_Sync_Message || 'Koneksi Google Spreadsheet Offline / belum terjangkau.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memeriksa koneksi Google Spreadsheet.',
      });
    } finally {
      setConnectivityChecking(false);
    }
  };

  const handleClearActivityLogs = () => {
    setConfirmDialog({
      title: 'Bersihkan Semua Log Aktivitas',
      message:
        'Yakin ingin menghapus seluruh data Log Aktivitas secara permanen dari aplikasi dan sheet Log_Aktivitas di Google Spreadsheet?',
      confirmLabel: 'Ya, Bersihkan Semua Log',
      onConfirm: async () => {
        const res = await apiFetch<{ cleared: number; message: string; settings?: SheetSettingSekolah }>(
          '/api/activity-logs',
          { method: 'DELETE' }
        );
        setActivityLogs([]);
        setActivityPage(1);
        if (res.settings) {
          setSetting(res.settings);
        }
        setNotice({
          type: 'ok',
          text: res.message || 'Seluruh log aktivitas berhasil dibersihkan.',
        });
      },
    });
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !setting) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256, 256, 'image/png');
      await persistSettingsPatch(
        { Logo_Sekolah_URL: dataUrl },
        'Logo sekolah baru langsung disimpan ke database & Google Spreadsheet.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat logo.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !setting) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 1280, 540, 'image/jpeg');
      await persistSettingsPatch(
        { Banner_Sekolah_URL: dataUrl },
        'Banner sekolah baru langsung disimpan ke database & Google Spreadsheet.'
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat banner.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleRestoreFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreBusy(true);
    setRestoreResult(null);
    try {
      await runBlockingTask(
        'Memulihkan Database dari File Backup...',
        async () => {
          let payload: Record<string, unknown>;
          const lower = file.name.toLowerCase();
          if (lower.endsWith('.json')) {
            const text = await file.text();
            payload = JSON.parse(text) as Record<string, unknown>;
          } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
            const buf = await file.arrayBuffer();
            payload = parseDatabaseExcelWorkbook(buf);
          } else {
            throw new Error('Gunakan file cadangan berformat .json atau .xlsx (13-Sheet STAR).');
          }

          if (restoreDefaultPass.trim().length >= 6) {
            payload.defaultNewUserPassword = restoreDefaultPass.trim();
          }

          const res = await apiFetch<{
            message: string;
            restoredCounts: Record<string, number>;
          }>('/api/restore', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

          setRestoreResult(res.restoredCounts);
          setNotice({ type: 'ok', text: res.message });
          await loadAll();
          await refreshMe();
        },
        `Memulihkan isi database dari "${file.name}".`
      );
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal merestore database.' });
    } finally {
      setRestoreBusy(false);
      e.target.value = '';
    }
  };

  const getGuruId = (g: SheetGuru) =>
    g.NIP?.trim() ? g.NIP.trim() : `NAMA::${g.Nama_Guru.trim()}`;

  const classGroups = Array.from(
    new Set([
      ...kelasList.map((k) => k.Nama_Kelas),
      ...siswaList.map((s) => s.Kelas),
      ...presensiList.map((p) => p.Kelas),
    ])
  )
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));

  const filteredDashboardPresensi = useMemo(() => {
    const q = presensiQuery.trim().toLowerCase();
    return presensiList.filter((p) => {
      if (presensiKelasFilter !== 'ALL' && p.Kelas !== presensiKelasFilter) return false;
      if (presensiStatusFilter !== 'ALL' && p.Status !== presensiStatusFilter) return false;
      if (presensiDateFilter && p.Tanggal !== presensiDateFilter) return false;
      if (q) {
        const hay = `${p.Nama} ${p.NISN} ${p.Kelas} ${p.Status} ${p.Metode} ${p.Mata_Pelajaran || ''} ${p.Tanggal}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [presensiList, presensiQuery, presensiKelasFilter, presensiStatusFilter, presensiDateFilter]);

  const sortedDashboardPresensi = useMemo(() => {
    return [...filteredDashboardPresensi].sort((a, b) => {
      const va = String(a[presensiSort.field] || '').toLowerCase();
      const vb = String(b[presensiSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return presensiSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [filteredDashboardPresensi, presensiSort]);

  const sortedFilteredSiswa = useMemo(() => {
    const q = siswaQuery.trim().toLowerCase();
    const list = siswaList.filter(
      (s) =>
        !q ||
        s.NISN.toLowerCase().includes(q) ||
        s.Nama.toLowerCase().includes(q) ||
        s.Kelas.toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      let va = '';
      let vb = '';
      if (siswaSort.field === 'Fingerprint') {
        va = a.Fingerprint_ID || a.Fingerprint_Template_JSON ? '1' : '0';
        vb = b.Fingerprint_ID || b.Fingerprint_Template_JSON ? '1' : '0';
      } else {
        va = (a[siswaSort.field] || '').toLowerCase();
        vb = (b[siswaSort.field] || '').toLowerCase();
      }
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return siswaSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [siswaList, siswaQuery, siswaSort]);

  const sortedFilteredGuru = useMemo(() => {
    const q = guruQuery.trim().toLowerCase();
    const list = guruList.filter(
      (g) =>
        !q ||
        g.NIP.toLowerCase().includes(q) ||
        g.Nama_Guru.toLowerCase().includes(q) ||
        g.Role_Guru.toLowerCase().includes(q) ||
        g.Kelas_Wali.toLowerCase().includes(q) ||
        g.Mata_Pelajaran.toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      const va = (a[guruSort.field] || '').toLowerCase();
      const vb = (b[guruSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return guruSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [guruList, guruQuery, guruSort]);

  const sortedFilteredKelas = useMemo(() => {
    const q = kelasQuery.trim().toLowerCase();
    const enriched = kelasList.map((k) => {
      const members = siswaList.filter((s) => s.Kelas.toLowerCase() === k.Nama_Kelas.toLowerCase());
      const walas = guruList.find(
        (g) =>
          (k.Wali_Kelas_NIP && (g.NIP === k.Wali_Kelas_NIP || g.Nama_Guru === k.Wali_Kelas_NIP)) ||
          g.Kelas_Wali.toLowerCase() === k.Nama_Kelas.toLowerCase()
      );
      return {
        ...k,
        walasNama: walas?.Nama_Guru || 'Belum ditetapkan',
        jumlahSiswa: members.length,
      };
    });
    const filtered = enriched.filter(
      (k) =>
        !q ||
        k.Nama_Kelas.toLowerCase().includes(q) ||
        k.Tingkat.toLowerCase().includes(q) ||
        k.walasNama.toLowerCase().includes(q)
    );
    return filtered.sort((a, b) => {
      if (kelasSort.field === 'Jumlah_Siswa') {
        const cmp = a.jumlahSiswa - b.jumlahSiswa;
        return kelasSort.dir === 'asc' ? cmp : -cmp;
      }
      const va =
        kelasSort.field === 'Wali_Kelas'
          ? a.walasNama.toLowerCase()
          : (a[kelasSort.field] || '').toLowerCase();
      const vb =
        kelasSort.field === 'Wali_Kelas'
          ? b.walasNama.toLowerCase()
          : (b[kelasSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return kelasSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [kelasList, siswaList, guruList, kelasQuery, kelasSort]);

  const siswaByNisnMap = useMemo(() => {
    const map = new Map<string, SheetSiswa>();
    for (const s of siswaList) {
      const raw = String(s.NISN || '').trim();
      const normalized = formatNisn(raw) || raw;
      if (raw) map.set(raw, s);
      if (normalized) map.set(normalized, s);
    }
    return map;
  }, [siswaList]);

  const userKelasOptions = useMemo(() => {
    const set = new Set<string>();
    for (const k of kelasList) {
      if (k.Nama_Kelas) set.add(k.Nama_Kelas);
    }
    for (const s of siswaList) {
      if (s.Kelas) set.add(s.Kelas);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
  }, [kelasList, siswaList]);

  const userCategoryCounts = useMemo(() => {
    let staff = 0;
    let siswa = 0;
    let ortu = 0;
    for (const u of userList) {
      if (u.Role === 'Siswa') siswa += 1;
      else if (u.Role === 'Ortu') ortu += 1;
      else staff += 1;
    }
    return { staff, siswa, ortu };
  }, [userList]);

  const sortedFilteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const list = userList.filter((u) => {
      if (userTableCategory === 'staff' && (u.Role === 'Siswa' || u.Role === 'Ortu')) return false;
      if (userTableCategory === 'siswa' && u.Role !== 'Siswa') return false;
      if (userTableCategory === 'ortu' && u.Role !== 'Ortu') return false;

      if (userTableCategory === 'staff' && userRoleFilter !== 'ALL' && u.Role !== userRoleFilter) return false;

      const linkedKey = String(u.NISN_NIP_Terkait || '').trim();
      const linkedSiswa = siswaByNisnMap.get(formatNisn(linkedKey) || linkedKey);
      const linkedKelas = linkedSiswa?.Kelas || '';

      if (
        (userTableCategory === 'siswa' || userTableCategory === 'ortu') &&
        userKelasFilter !== 'ALL' &&
        linkedKelas !== userKelasFilter
      ) {
        return false;
      }

      if (userPassStatusFilter === 'INITIAL' && !u.Must_Change_Password) return false;
      if (userPassStatusFilter === 'CUSTOM' && u.Must_Change_Password) return false;
      if (
        q &&
        !u.Username.toLowerCase().includes(q) &&
        !u.Nama_Lengkap.toLowerCase().includes(q) &&
        !u.Role.toLowerCase().includes(q) &&
        !(u.NISN_NIP_Terkait || '').toLowerCase().includes(q) &&
        !linkedKelas.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const va = (a[userSort.field] || '').toLowerCase();
      const vb = (b[userSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return userSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [
    userList,
    userTableCategory,
    userQuery,
    userRoleFilter,
    userKelasFilter,
    userPassStatusFilter,
    userSort,
    siswaByNisnMap,
  ]);

  useEffect(() => {
    setUsersPage(1);
  }, [userTableCategory, userQuery, userRoleFilter, userKelasFilter, userPassStatusFilter]);

  const usersTotalPages = Math.max(1, Math.ceil(sortedFilteredUsers.length / usersPageSize));
  const safeUsersPage = Math.min(usersPage, usersTotalPages);
  const paginatedUsers = useMemo(
    () => sortedFilteredUsers.slice((safeUsersPage - 1) * usersPageSize, safeUsersPage * usersPageSize),
    [sortedFilteredUsers, safeUsersPage, usersPageSize]
  );

  const sortedFilteredSiswaUsers = useMemo(() => {
    const q = siswaUserQuery.trim().toLowerCase();
    const list = userList.filter((u) => {
      if (u.Role !== 'Siswa' && u.Role !== 'Ortu') return false;
      if (siswaUserRoleFilter !== 'ALL' && u.Role !== siswaUserRoleFilter) return false;
      if (
        q &&
        !u.Username.toLowerCase().includes(q) &&
        !u.Nama_Lengkap.toLowerCase().includes(q) &&
        !(u.NISN_NIP_Terkait || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const va = (a[siswaUserSort.field] || '').toLowerCase();
      const vb = (b[siswaUserSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return siswaUserSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [userList, siswaUserQuery, siswaUserRoleFilter, siswaUserSort]);

  const sortedFilteredGuruUsers = useMemo(() => {
    const q = guruUserQuery.trim().toLowerCase();
    const list = userList.filter((u) => {
      if (u.Role !== 'Walas' && u.Role !== 'Guru_Mapel' && u.Role !== 'WKS' && u.Role !== 'Kepsek') return false;
      if (guruUserRoleFilter !== 'ALL' && u.Role !== guruUserRoleFilter) return false;
      if (
        q &&
        !u.Username.toLowerCase().includes(q) &&
        !u.Nama_Lengkap.toLowerCase().includes(q) &&
        !(u.NISN_NIP_Terkait || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      const va = (a[guruUserSort.field] || '').toLowerCase();
      const vb = (b[guruUserSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return guruUserSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [userList, guruUserQuery, guruUserRoleFilter, guruUserSort]);

  useEffect(() => {
    setPresensiPage(1);
  }, [presensiQuery, presensiKelasFilter, presensiStatusFilter, presensiDateFilter]);

  useEffect(() => {
    setSiswaPage(1);
  }, [siswaQuery]);

  useEffect(() => {
    setSiswaUsersPage(1);
  }, [siswaUserQuery, siswaUserRoleFilter]);

  useEffect(() => {
    setGuruPage(1);
  }, [guruQuery]);

  useEffect(() => {
    setGuruUsersPage(1);
  }, [guruUserQuery, guruUserRoleFilter]);

  useEffect(() => {
    setKelasPage(1);
  }, [kelasQuery]);

  useEffect(() => {
    setActivityPage(1);
  }, [activityQuery, activityCategoryFilter]);

  const presensiTotalPages = Math.max(1, Math.ceil(sortedDashboardPresensi.length / presensiPageSize));
  const safePresensiPage = Math.min(presensiPage, presensiTotalPages);

  const siswaTotalPages = Math.max(1, Math.ceil(sortedFilteredSiswa.length / siswaPageSize));
  const safeSiswaPage = Math.min(siswaPage, siswaTotalPages);

  const siswaUsersTotalPages = Math.max(1, Math.ceil(sortedFilteredSiswaUsers.length / siswaUsersPageSize));
  const safeSiswaUsersPage = Math.min(siswaUsersPage, siswaUsersTotalPages);

  const guruTotalPages = Math.max(1, Math.ceil(sortedFilteredGuru.length / guruPageSize));
  const safeGuruPage = Math.min(guruPage, guruTotalPages);
  const paginatedGuru = useMemo(
    () => sortedFilteredGuru.slice((safeGuruPage - 1) * guruPageSize, safeGuruPage * guruPageSize),
    [sortedFilteredGuru, safeGuruPage, guruPageSize]
  );

  const guruUsersTotalPages = Math.max(1, Math.ceil(sortedFilteredGuruUsers.length / guruUsersPageSize));
  const safeGuruUsersPage = Math.min(guruUsersPage, guruUsersTotalPages);
  const paginatedGuruUsers = useMemo(
    () => sortedFilteredGuruUsers.slice((safeGuruUsersPage - 1) * guruUsersPageSize, safeGuruUsersPage * guruUsersPageSize),
    [sortedFilteredGuruUsers, safeGuruUsersPage, guruUsersPageSize]
  );

  const kelasTotalPages = Math.max(1, Math.ceil(sortedFilteredKelas.length / kelasPageSize));
  const safeKelasPage = Math.min(kelasPage, kelasTotalPages);
  const paginatedKelas = useMemo(
    () => sortedFilteredKelas.slice((safeKelasPage - 1) * kelasPageSize, safeKelasPage * kelasPageSize),
    [sortedFilteredKelas, safeKelasPage, kelasPageSize]
  );

  const waLogsTotalPages = Math.max(1, Math.ceil(waLogs.length / syncLogPageSize));
  const safeWaLogsPage = Math.min(syncLogPage, waLogsTotalPages);
  const paginatedWaLogs = useMemo(
    () => waLogs.slice((safeWaLogsPage - 1) * syncLogPageSize, safeWaLogsPage * syncLogPageSize),
    [waLogs, safeWaLogsPage, syncLogPageSize]
  );

  const cardCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5';
  const inputCls =
    'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none';

  return (
    <div className="space-y-6">
      {notice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            notice.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* TAB: DASHBOARD ADMIN */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <SchoolBanner
            settings={setting}
            userRole="Admin"
            userName={user?.Nama_Lengkap || 'Admin'}
            quickStatText={`${summary?.hadirHariIni ?? 0} / ${summary?.totalSiswa ?? 0} Hadir Hari Ini`}
          />

          <AttendanceValidationNotice
            mode="overview"
            scopeLabel="Seluruh Sekolah"
            totalSiswa={summary?.totalSiswa ?? siswaList.length}
            hadirCount={summary?.hadirHariIni ?? 0}
            terlambatCount={summary?.terlambatHariIni ?? 0}
            izinSakitCount={summary?.izinSakitHariIni ?? 0}
            alpaCount={summary?.alpaHariIni ?? 0}
            pendingIzinCount={summary?.pendingIzin ?? 0}
            outsideRadiusCount={
              setting?.Radius_Meter
                ? presensiList.filter(
                    (p) =>
                      p.Tanggal === todayISO &&
                      !p.Mata_Pelajaran &&
                      p.Status === 'Hadir' &&
                      Number.isFinite(p.Jarak_Meter) &&
                      p.Jarak_Meter > setting.Radius_Meter
                  ).length
                : 0
            }
            reviewTab="laporan"
            reviewLabel="Periksa Laporan"
            scanTab="scan-gerbang"
            onRefresh={loadAll}
            onNavigate={onNavigate}
          />

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate?.('siswa')}
              className="group text-left rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-50 to-white dark:from-blue-950/50 dark:to-slate-900 p-4 sm:p-5 hover:border-blue-400 dark:hover:border-blue-700 hover:shadow-md transition"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-300">Total Siswa Terdaftar</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Users className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-extrabold text-[#1E3A8A] dark:text-white tabular-nums">
                {summary?.totalSiswa ?? 0}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-300">
                <span>{classGroups.length} Rombel &middot; Kelola Siswa</span>
                <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="group text-left rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/50 dark:to-slate-900 p-4 sm:p-5 hover:border-emerald-400 dark:hover:border-emerald-700 hover:shadow-md transition"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">Hadir Hari Ini</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary?.hadirHariIni ?? 0}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                <span>Tepat waktu &le; {setting?.Jam_Batas_Terlambat}</span>
                <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="group text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/50 dark:to-slate-900 p-4 sm:p-5 hover:border-amber-400 dark:hover:border-amber-700 hover:shadow-md transition"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Terlambat / Alpa</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500 text-white">
                  <FileBarChart2 className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {(summary?.terlambatHariIni ?? 0) + (summary?.alpaHariIni ?? 0)}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                <span>
                  {summary?.terlambatHariIni ?? 0} Terlambat · {summary?.alpaHariIni ?? 0} Alpa
                </span>
                <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.('pengaturan-users')}
              className="group text-left rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-gradient-to-br from-indigo-50 to-white dark:from-indigo-950/50 dark:to-slate-900 p-4 sm:p-5 hover:border-indigo-400 dark:hover:border-indigo-700 hover:shadow-md transition"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-indigo-800 dark:text-indigo-300">Guru &amp; Akun RBAC</p>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-2.5 text-3xl font-extrabold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {summary?.totalGuru ?? 0} / {userList.length}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-indigo-700 dark:text-indigo-300">
                <span>7 Peran Aktif RBAC</span>
                <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
              </p>
            </button>
          </div>

          {summary && <WeeklyAttendanceChart days={summary.weeklyChart} />}

          {/* Quick Access Admin Settings & Database Cards */}
          <div className="rounded-2xl border border-[#1E3A8A]/20 bg-gradient-to-br from-[#1E3A8A]/10 via-amber-500/10 to-emerald-500/10 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Settings className="h-4 w-4 text-[#D4AF37]" />
              <span>Akses Cepat Pengaturan Sistem, Sekolah &amp; Database Google Spreadsheet</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Kelola identitas sekolah, geofencing GPS, logo &amp; TTD barcode, token Fonnte API, serta cadangan database dengan cepat dari tombol pintasan berikut:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <button
                type="button"
                onClick={() => onNavigate?.('pengaturan')}
                className="flex items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#1E3A8A] transition text-left shadow-xs"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1E3A8A] text-white shrink-0">
                  <School className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Pengaturan Sekolah</p>
                  <p className="text-[10px] text-slate-500 truncate">Nama, Koordinat, GPS &amp; TTD</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate?.('pengaturan-sheet')}
                className="flex items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#1E3A8A] transition text-left shadow-xs"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shrink-0">
                  <Database className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Database &amp; Fonnte</p>
                  <p className="text-[10px] text-slate-500 truncate">Spreadsheet &amp; WhatsApp API</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate?.('pengaturan-users')}
                className="flex items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#1E3A8A] transition text-left shadow-xs"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shrink-0">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Manajemen User &amp; Role</p>
                  <p className="text-[10px] text-slate-500 truncate">7 Peran &amp; Matriks Akses</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate?.('pengaturan-backup')}
                className="flex items-center gap-3 rounded-xl bg-white dark:bg-slate-900 p-3.5 border border-slate-200 dark:border-slate-800 hover:border-[#1E3A8A] transition text-left shadow-xs"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-600 text-white shrink-0">
                  <Archive className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">Backup &amp; Restore</p>
                  <p className="text-[10px] text-slate-500 truncate">Ekspor/Impor Berkas Cadangan</p>
                </div>
              </button>
            </div>
          </div>

          {/* Tabel Kehadiran Siswa dengan Filter Lengkap */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/60 text-[#1E3A8A] dark:text-[#D4AF37]">
                    <CalendarCheck2 className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Tabel Kehadiran Siswa
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Menampilkan {Math.min(sortedDashboardPresensi.length, 100)} dari{' '}
                      {sortedDashboardPresensi.length} catatan{' '}
                      {presensiDateFilter ? `(Tanggal ${presensiDateFilter})` : '(Semua Tanggal)'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
                  <select
                    value={presensiSort.field}
                    onChange={(e) =>
                      setPresensiSort((prev) => ({
                        ...prev,
                        field: e.target.value as
                          | 'Tanggal'
                          | 'NISN'
                          | 'Nama'
                          | 'Kelas'
                          | 'Jam_Masuk'
                          | 'Status'
                          | 'Metode',
                      }))
                    }
                    aria-label="Urutkan Tabel Kehadiran"
                    className={inputCls}
                  >
                    <option value="Tanggal">Tanggal</option>
                    <option value="Nama">Nama Siswa</option>
                    <option value="NISN">NISN</option>
                    <option value="Kelas">Kelas</option>
                    <option value="Jam_Masuk">Jam Masuk</option>
                    <option value="Status">Status</option>
                    <option value="Metode">Metode</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setPresensiSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {presensiSort.dir === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )}
                    <span>{presensiSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPresensiDateFilter((prev) => (prev === todayISO ? '' : todayISO))
                    }
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      presensiDateFilter === todayISO
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {presensiDateFilter === todayISO ? 'Tampilkan Semua Tanggal' : 'Hari Ini Saja'}
                  </button>
                  {(presensiQuery ||
                    presensiKelasFilter !== 'ALL' ||
                    presensiStatusFilter !== 'ALL' ||
                    presensiDateFilter) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPresensiQuery('');
                        setPresensiKelasFilter('ALL');
                        setPresensiStatusFilter('ALL');
                        setPresensiDateFilter('');
                      }}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Reset Filter
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <div className="relative lg:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={presensiQuery}
                    onChange={(e) => setPresensiQuery(e.target.value)}
                    placeholder="Cari nama siswa, NISN, kelas, atau metode..."
                    className={`w-full ${inputCls} pl-9`}
                  />
                </div>
                <select
                  value={presensiKelasFilter}
                  onChange={(e) => setPresensiKelasFilter(e.target.value)}
                  aria-label="Filter Kelas Kehadiran"
                  className={inputCls}
                >
                  <option value="ALL">Semua Kelas ({classGroups.length})</option>
                  {classGroups.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <select
                  value={presensiStatusFilter}
                  onChange={(e) => setPresensiStatusFilter(e.target.value)}
                  aria-label="Filter Status Kehadiran"
                  className={inputCls}
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
                <input
                  type="date"
                  value={presensiDateFilter}
                  onChange={(e) => setPresensiDateFilter(e.target.value)}
                  aria-label="Filter Tanggal Kehadiran"
                  className={inputCls}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    {(
                      [
                        { key: 'Tanggal', label: 'Tanggal' },
                        { key: 'NISN', label: 'NISN' },
                        { key: 'Nama', label: 'Nama Siswa' },
                        { key: 'Kelas', label: 'Kelas' },
                        { key: 'Jam_Masuk', label: 'Masuk / Pulang' },
                        { key: 'Status', label: 'Status' },
                        { key: 'Metode', label: 'Metode' },
                      ] as const
                    ).map((col) => (
                      <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setPresensiSort((prev) => ({
                              field: col.key,
                              dir: prev.field === col.key && prev.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                          className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedDashboardPresensi.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada catatan kehadiran siswa yang cocok dengan filter.
                      </td>
                    </tr>
                  ) : (
                    sortedDashboardPresensi
                      .slice((safePresensiPage - 1) * presensiPageSize, safePresensiPage * presensiPageSize)
                      .map((p, idx) => {
                        const statusBadge =
                          p.Status === 'Hadir'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : p.Status === 'Terlambat'
                              ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              : p.Status === 'Alpa'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300';
                        return (
                          <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{p.Tanggal}</td>
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{p.NISN}</td>
                            <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                            <td className="px-4 py-3 font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">
                              {p.Kelas}
                            </td>
                            <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                              {p.Jam_Masuk || '-'} / {p.Jam_Pulang || '-'}
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadge}`}>
                                {p.Status}
                              </span>
                              {p.Alasan_Terlambat && (
                                <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                                  Alasan: {p.Alasan_Terlambat}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                              {p.Mata_Pelajaran ? `${p.Metode} (${p.Mata_Pelajaran})` : p.Metode}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditPresensiTarget({
                                    ID: p.ID,
                                    Nama: p.Nama,
                                    Kelas: p.Kelas,
                                    Tanggal: p.Tanggal,
                                    Status: p.Status,
                                    Jam_Masuk: p.Jam_Masuk || '-',
                                    Jam_Pulang: p.Jam_Pulang || '',
                                    Metode: p.Metode || '',
                                    Alasan_Terlambat: p.Alasan_Terlambat || '',
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safePresensiPage}
              totalPages={presensiTotalPages}
              pageSize={presensiPageSize}
              totalItems={sortedDashboardPresensi.length}
              onPageChange={setPresensiPage}
              onPageSizeChange={setPresensiPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB: DATA SISWA */}
      {activeTab === 'siswa' && (
        <div className="space-y-6">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Manajemen Data Siswa &amp; Biometrik
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Import massal Excel, cetak kartu QR massal, dan registrasi biometrik fingerprint siswa.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadSiswaTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Template Excel
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                <Upload className="h-4 w-4" />
                Import Excel (.xlsx)
                <input type="file" accept=".xlsx,.xls" onChange={handleImportExcel} className="hidden" />
              </label>
              {setting && siswaList.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await runBlockingTask(
                        'Membuat PDF Kartu QR Siswa Massal...',
                        async () => {
                          await exportKartuSiswaMassalPDF(setting, siswaList);
                        },
                        `Menyiapkan kartu QR untuk ${siswaList.length} siswa.`
                      );
                      setNotice({ type: 'ok', text: `Kartu QR massal untuk ${siswaList.length} siswa berhasil diunduh.` });
                    } catch (err) {
                      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat PDF kartu QR massal.' });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
                >
                  <QrCode className="h-4 w-4 text-[#D4AF37]" />
                  Cetak QR Kartu Massal (PDF)
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleAddSiswa} className={`${cardCls} space-y-2.5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tambah / Perbarui Siswa</h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Mendukung NISN berawalan angka 0 (mis. <code className="font-mono">0012345678</code>) untuk akun Siswa &amp; Ortu (<code className="font-mono">ortu_0012345678</code>).
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                required
                maxLength={10}
                value={newSiswa.NISN}
                onChange={(e) => setNewSiswa({ ...newSiswa, NISN: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                placeholder="NISN (mis. 0012345678)"
                className={`${inputCls} font-mono`}
              />
              <input
                required
                value={newSiswa.Nama}
                onChange={(e) => setNewSiswa({ ...newSiswa, Nama: e.target.value })}
                placeholder="Nama Lengkap"
                className={`${inputCls} lg:col-span-2`}
              />
              <input
                required
                value={newSiswa.Kelas}
                onChange={(e) => setNewSiswa({ ...newSiswa, Kelas: e.target.value })}
                placeholder="Kelas (contoh: X.A)"
                className={inputCls}
              />
              <div className="flex gap-2 lg:col-span-2">
                <input
                  value={newSiswa.No_HP_Ortu}
                  onChange={(e) => setNewSiswa({ ...newSiswa, No_HP_Ortu: e.target.value })}
                  placeholder="WA Ortu (628...)"
                  className={`w-full ${inputCls}`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] shrink-0"
                >
                  <Plus className="h-4 w-4" /> Simpan
                </button>
              </div>
            </div>
          </form>

          {enrollSiswa && (
            <div className="rounded-2xl border border-[#D4AF37] bg-amber-50/40 dark:bg-amber-950/20 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#1E3A8A] text-[#D4AF37]">
                    <Fingerprint className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Registrasi Biometrik Fingerprint — {enrollSiswa.Nama} ({enrollSiswa.NISN})
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Daftarkan sidik jari siswa via sensor perangkat WebAuthn, scanner USB reader, atau perangkat sekolah.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEnrollSiswa(null)}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900"
                >
                  Tutup
                </button>
              </div>

              {enrollSiswa.Fingerprint_ID && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-emerald-800 dark:text-emerald-300">Terdaftar: </span>
                    <span className="font-mono text-emerald-900 dark:text-emerald-200">{enrollSiswa.Fingerprint_ID}</span>
                    {(() => {
                      const meta = parseFingerprintTemplate(enrollSiswa.Fingerprint_Template_JSON);
                      return meta ? (
                        <span className="ml-2 text-emerald-700 dark:text-emerald-300">
                          ({meta.fingerLabel} · {meta.mode})
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <button
                    type="button"
                    disabled={enrollingBusy}
                    onClick={() => void handleResetFingerprintEnrollment()}
                    className="rounded-lg border border-rose-300 dark:border-rose-700 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    Hapus Sidik Jari
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    1. Pilih Jari yang Didaftarkan
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {FINGER_OPTIONS.map((finger) => (
                      <button
                        key={finger}
                        type="button"
                        onClick={() => setEnrollFingerLabel(finger)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                          enrollFingerLabel === finger
                            ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {finger}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={enrollingBusy}
                    onClick={() => void handleEnrollFingerprintWebAuthn()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Fingerprint className="h-4 w-4" />
                    <span>
                      {enrollingBusy
                        ? 'Memindai Sensor...'
                        : enrollSensorReady === false
                          ? 'Coba Daftar via Sensor Perangkat (WebAuthn)'
                          : 'Pindai Sidik Jari Sekarang (Sensor WebAuthn)'}
                    </span>
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
                  <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                    2. Scanner Fingerprint USB / Mode Sensor Sekolah
                  </label>
                  <input
                    type="text"
                    value={enrollUsbCode}
                    onChange={(e) => setEnrollUsbCode(e.target.value)}
                    placeholder="Opsional: Tempel hasil scan USB Fingerprint Reader..."
                    className={`w-full ${inputCls} font-mono placeholder:font-sans`}
                  />
                  <button
                    type="button"
                    disabled={enrollingBusy}
                    onClick={() => void handleSaveSchoolFingerprintEnrollment()}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                  >
                    <Fingerprint className="h-4 w-4 text-[#D4AF37]" />
                    <span>
                      {enrollUsbCode.trim()
                        ? 'Simpan Template Scanner USB ke Sheet Siswa'
                        : 'Daftarkan Fingerprint (Mode Sensor Sekolah)'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Search, Sort & Bulk Toolbar */}
          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={siswaQuery}
                  onChange={(e) => setSiswaQuery(e.target.value)}
                  placeholder="Cari NISN, Nama, atau Kelas siswa..."
                  className={`w-full pl-9 ${inputCls}`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  Urutkan:
                </span>
                <select
                  value={siswaSort.field}
                  onChange={(e) =>
                    setSiswaSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'NISN' | 'Nama' | 'Kelas' | 'Fingerprint',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Nama">Nama Siswa</option>
                  <option value="NISN">NISN</option>
                  <option value="Kelas">Kelas</option>
                  <option value="Fingerprint">Status Fingerprint</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setSiswaSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {siswaSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{siswaSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                </button>
              </div>
            </div>

            {selectedSiswaIds.length > 0 && (
              <form
                onSubmit={handleBulkUpdateSiswa}
                className="rounded-xl border border-[#D4AF37] bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    {selectedSiswaIds.length} Siswa Dipilih — Edit Massal Sekaligus
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleBulkDeleteSiswa()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3 w-3" /> Hapus Terpilih
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedSiswaIds([])}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      Batal Pilih
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    value={bulkSiswaDraft.Kelas}
                    onChange={(e) => setBulkSiswaDraft({ ...bulkSiswaDraft, Kelas: e.target.value })}
                    placeholder="Ubah Kelas (opsional)"
                    className={inputCls}
                  />
                  <input
                    value={bulkSiswaDraft.No_HP_Ortu}
                    onChange={(e) => setBulkSiswaDraft({ ...bulkSiswaDraft, No_HP_Ortu: e.target.value })}
                    placeholder="Ubah No WA Ortu (opsional)"
                    className={inputCls}
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#1E3A8A] px-3 py-2 text-xs font-bold text-white hover:bg-[#172e6e]"
                  >
                    Terapkan Edit Massal
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua siswa"
                      checked={
                        sortedFilteredSiswa.length > 0 &&
                        sortedFilteredSiswa.every((s) => selectedSiswaIds.includes(s.NISN))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedSiswaIds(sortedFilteredSiswa.map((s) => s.NISN));
                        } else {
                          setSelectedSiswaIds([]);
                        }
                      }}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </th>
                  {[
                    { key: 'NISN' as const, label: 'NISN' },
                    { key: 'Nama' as const, label: 'Nama Siswa' },
                    { key: 'Kelas' as const, label: 'Kelas' },
                  ].map((col) => (
                    <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setSiswaSort((prev) => ({
                            field: col.key,
                            dir: prev.field === col.key && prev.dir === 'asc' ? 'desc' : 'asc',
                          }))
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">WA Orang Tua</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() =>
                        setSiswaSort((prev) => ({
                          field: 'Fingerprint',
                          dir: prev.field === 'Fingerprint' && prev.dir === 'asc' ? 'desc' : 'asc',
                        }))
                      }
                      className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                    >
                      <span>Biometrik Fingerprint</span>
                      <ArrowUpDown className="h-3 w-3 opacity-60" />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedFilteredSiswa
                  .slice((safeSiswaPage - 1) * siswaPageSize, safeSiswaPage * siswaPageSize)
                  .map((s, idx) => {
                    const checked = selectedSiswaIds.includes(s.NISN);
                    return (
                      <tr
                        key={`${s.NISN}-${idx}`}
                        className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                          checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                        }`}
                      >
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedSiswaIds((prev) =>
                                e.target.checked ? [...prev, s.NISN] : prev.filter((id) => id !== s.NISN)
                              );
                            }}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {s.NISN}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{s.Nama}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {s.Kelas}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {s.No_HP_Ortu || '-'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {(() => {
                            const hasFp = Boolean(s.Fingerprint_ID || s.Fingerprint_Template_JSON);
                            const fpMeta = parseFingerprintTemplate(s.Fingerprint_Template_JSON);
                            return (
                              <span
                                className={
                                  hasFp
                                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }
                              >
                                {hasFp
                                  ? `Terdaftar${fpMeta?.fingerLabel ? ` (${fpMeta.fingerLabel})` : ''}`
                                  : 'Belum Enroll'}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setEditSiswaTarget({
                                originalNisn: s.NISN,
                                NISN: s.NISN,
                                Nama: s.Nama,
                                Kelas: s.Kelas,
                                No_HP_Ortu: s.No_HP_Ortu || '',
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => openFingerprintEnrollment(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Fingerprint className="h-3.5 w-3.5" /> Sidik Jari
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Hapus Data Siswa',
                                message: `Yakin ingin menghapus data siswa "${s.Nama}" (${s.NISN})?`,
                                confirmLabel: 'Ya, Hapus Siswa',
                                onConfirm: async () => {
                                  await apiFetch(`/api/siswa/${encodeURIComponent(s.NISN)}`, { method: 'DELETE' });
                                  setSelectedSiswaIds((prev) => prev.filter((id) => id !== s.NISN));
                                  setNotice({ type: 'ok', text: `Siswa ${s.Nama} berhasil dihapus.` });
                                  await loadAll();
                                },
                              })
                            }
                            className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            aria-label={`Hapus ${s.Nama}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                {sortedFilteredSiswa.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data siswa yang sesuai. Muat Data Sampel atau Import Excel di atas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            currentPage={safeSiswaPage}
            totalPages={siswaTotalPages}
            pageSize={siswaPageSize}
            totalItems={sortedFilteredSiswa.length}
            onPageChange={setSiswaPage}
            onPageSizeChange={setSiswaPageSize}
          />

          {/* TABEL KHUSUS AKUN PENGGUNA SISWA & ORANG TUA (BISA DIEDIT MASSAL) */}
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Tabel Akun Pengguna Siswa &amp; Orang Tua
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Akun login Siswa disimpan di sheet <span className="font-semibold text-emerald-600">Users_Siswa</span> dan Orang Tua di sheet khusus <span className="font-semibold text-emerald-600">Users_Ortu</span>. Akun yang sudah terbuat otomatis dilewati bila di-generate ulang.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={generateUsersBusy}
                onClick={() => void handleBulkGenerateSiswaUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition shadow-sm"
              >
                <Sparkles className="h-4 w-4" />
                <span>{generateUsersBusy ? 'Memproses Akun...' : 'Generate Massal Akun Siswa & Ortu'}</span>
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className={`${cardCls} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={siswaUserQuery}
                  onChange={(e) => setSiswaUserQuery(e.target.value)}
                  placeholder="Cari Username, Nama Lengkap, atau NISN Siswa/Ortu..."
                  className={`w-full pl-9 ${inputCls}`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Filter Role:</span>
                <select
                  value={siswaUserRoleFilter}
                  onChange={(e) => setSiswaUserRoleFilter(e.target.value as 'ALL' | 'Siswa' | 'Ortu')}
                  className={inputCls}
                >
                  <option value="ALL">Semua (Siswa &amp; Ortu)</option>
                  <option value="Siswa">Hanya Siswa</option>
                  <option value="Ortu">Hanya Orang Tua</option>
                </select>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
                <select
                  value={siswaUserSort.field}
                  onChange={(e) =>
                    setSiswaUserSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Username">Username</option>
                  <option value="Nama_Lengkap">Nama Lengkap</option>
                  <option value="Role">Role</option>
                  <option value="NISN_NIP_Terkait">NISN Terkait</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setSiswaUserSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {siswaUserSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{siswaUserSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                </button>
              </div>
            </div>

            {/* Bulk Action Toolbar for Siswa Accounts */}
            {selectedSiswaUserIds.length > 0 && (
              <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-2 py-1 text-xs font-bold text-white">
                    {selectedSiswaUserIds.length} Terpilih
                  </span>
                  <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                    Aksi massal untuk akun siswa / ortu yang dicentang:
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      placeholder="Password baru (min 6)..."
                      value={bulkSiswaUserPass}
                      onChange={(e) => setBulkSiswaUserPass(e.target.value)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={bulkSiswaUserPass.length < 6}
                      onClick={() =>
                        void handleBulkUpdateUsers(
                          selectedSiswaUserIds,
                          { newPassword: bulkSiswaUserPass },
                          () => {
                            setSelectedSiswaUserIds([]);
                            setBulkSiswaUserPass('');
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Reset Password Massal</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const targetIds = [...selectedSiswaUserIds];
                      setConfirmDialog({
                        title: 'Hapus Massal Akun Siswa & Ortu',
                        message: `Yakin ingin menghapus ${targetIds.length} akun siswa/ortu terpilih?`,
                        confirmLabel: `Ya, Hapus ${targetIds.length} Akun`,
                        onConfirm: () => handleBulkDeleteUsers(targetIds, () => setSelectedSiswaUserIds([])),
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus Massal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSiswaUserIds([])}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua akun siswa"
                        checked={
                          sortedFilteredSiswaUsers.length > 0 &&
                          sortedFilteredSiswaUsers.every((u) => selectedSiswaUserIds.includes(u.Username))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedSiswaUserIds(sortedFilteredSiswaUsers.map((u) => u.Username));
                          } else {
                            setSelectedSiswaUserIds([]);
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                    </th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Username</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Nama Lengkap</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Role</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">NISN Terkait</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">No. HP</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {sortedFilteredSiswaUsers
                    .slice((safeSiswaUsersPage - 1) * siswaUsersPageSize, safeSiswaUsersPage * siswaUsersPageSize)
                    .map((u) => {
                      const checked = selectedSiswaUserIds.includes(u.Username);
                      return (
                        <tr
                          key={u.Username}
                          className={`transition ${checked ? 'bg-blue-50/50 dark:bg-blue-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`}
                        >
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedSiswaUserIds((prev) => [...prev, u.Username]);
                                } else {
                                  setSelectedSiswaUserIds((prev) => prev.filter((id) => id !== u.Username));
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                            />
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {u.Username}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{u.Nama_Lengkap}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                                u.Role === 'Siswa'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  : 'bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                              }`}
                            >
                              {u.Role === 'Siswa' ? 'Siswa' : 'Orang Tua'}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.NISN_NIP_Terkait || '-'}</td>
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.No_HP || '-'}</td>
                          <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                            {user?.Role === 'Admin' && (
                              <button
                                type="button"
                                disabled={
                                  impersonatingUsername === u.Username ||
                                  u.Username.toLowerCase() === user.Username.toLowerCase()
                                }
                                onClick={() => void handleImpersonateUser(u)}
                                title={`Masuk langsung ke akun ${u.Username}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <LogIn className="h-3.5 w-3.5" />
                                <span>{impersonatingUsername === u.Username ? 'Masuk...' : 'Login'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEditUserTarget({
                                  Username: u.Username,
                                  Nama_Lengkap: u.Nama_Lengkap,
                                  Role: u.Role,
                                  NISN_NIP_Terkait: u.NISN_NIP_Terkait || '',
                                  No_HP: u.No_HP || '',
                                  NewPassword: '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setResetTarget({ username: u.Username, password: '' })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Reset
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDialog({
                                  title: 'Hapus Akun Pengguna',
                                  message: `Yakin ingin menghapus akun "${u.Username}" (${u.Nama_Lengkap})?`,
                                  confirmLabel: 'Ya, Hapus Akun',
                                  onConfirm: async () => {
                                    await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                                    setSelectedSiswaUserIds((prev) => prev.filter((id) => id !== u.Username));
                                    setNotice({ type: 'ok', text: `Akun ${u.Username} berhasil dihapus.` });
                                    await loadAll();
                                  },
                                })
                              }
                              className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              aria-label={`Hapus ${u.Username}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  {sortedFilteredSiswaUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada akun siswa &amp; orang tua. Klik tombol <strong>Generate Massal Akun Siswa &amp; Ortu</strong> di atas untuk membuat akun otomatis dari data siswa.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeSiswaUsersPage}
              totalPages={siswaUsersTotalPages}
              pageSize={siswaUsersPageSize}
              totalItems={sortedFilteredSiswaUsers.length}
              onPageChange={setSiswaUsersPage}
              onPageSizeChange={setSiswaUsersPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB: DATA GURU */}
      {activeTab === 'guru' && (
        <div className="space-y-6">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Manajemen Data Guru &amp; Wali Kelas
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unduh template Excel Guru, import data guru massal, urutkan kolom, dan edit beberapa guru sekaligus.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void runBlockingTask(
                    'Membuat Template Excel Guru...',
                    () => exportGuruTemplateExcel(),
                    'Menyiapkan file Template_Import_Guru_STAR.xlsx.'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Template Excel Guru
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                <Upload className="h-4 w-4" />
                Import Excel (.xlsx)
                <input type="file" accept=".xlsx,.xls,.csv" onChange={handleImportGuruExcel} className="hidden" />
              </label>
            </div>
          </div>

          {/* Tabel Referensi Kategori Jabatan & Aturan NIP Import Guru (Dapat Di-minimize) */}
          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Tabel Referensi Kategori Jabatan (<code className="font-mono text-xs">Role_Guru</code>) &amp; Aturan Import
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kolom <strong className="text-slate-700 dark:text-slate-200">NIP bersifat opsional (boleh dikosongkan)</strong>. Guru tanpa NIP dicocokkan berdasarkan nama dan akun loginnya otomatis dibuat dari nama guru.
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleGuruRefMinimized}
                aria-expanded={!guruRefMinimized}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 shrink-0 transition"
              >
                {guruRefMinimized ? (
                  <>
                    <ChevronDown className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    <span>Tampilkan</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    <span>Minimize</span>
                  </>
                )}
              </button>
            </div>
            {!guruRefMinimized && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">Kode Kategori</th>
                      <th className="px-3 py-2 font-semibold whitespace-nowrap">Jabatan</th>
                      <th className="px-3 py-2 font-semibold">Penulisan yang Diterima di Excel</th>
                      <th className="px-3 py-2 font-semibold">Keterangan &amp; Kolom Terkait</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
                    <tr>
                      <td className="px-3 py-2 font-mono font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">Kepsek</td>
                      <td className="px-3 py-2 font-medium whitespace-nowrap">Kepala Sekolah</td>
                      <td className="px-3 py-2 text-[11px]"><code className="font-mono">Kepsek</code>, <code className="font-mono">Kepala Sekolah</code></td>
                      <td className="px-3 py-2 text-[11px]">Monitoring sekolah, approve izin guru, TTD barcode laporan. <span className="text-slate-500">Kelas_Wali kosong.</span></td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-mono font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">WKS</td>
                      <td className="px-3 py-2 font-medium whitespace-nowrap">WKS Kesiswaan</td>
                      <td className="px-3 py-2 text-[11px]"><code className="font-mono">WKS</code>, <code className="font-mono">WKS Kesiswaan</code>, <code className="font-mono">Wakasek</code></td>
                      <td className="px-3 py-2 text-[11px]">Approval izin &gt;3 hari, pelanggaran, surat panggilan, TTD barcode. <span className="text-slate-500">Kelas_Wali kosong.</span></td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-mono font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">Walas</td>
                      <td className="px-3 py-2 font-medium whitespace-nowrap">Wali Kelas</td>
                      <td className="px-3 py-2 text-[11px]"><code className="font-mono">Walas</code>, <code className="font-mono">Wali Kelas</code>, <code className="font-mono">Guru Wali</code></td>
                      <td className="px-3 py-2 text-[11px]">Wajib isi kolom <code className="font-mono">Kelas_Wali</code> (contoh: <code className="font-mono">X.A</code>, <code className="font-mono">XI.B</code>).</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 font-mono font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">Mapel</td>
                      <td className="px-3 py-2 font-medium whitespace-nowrap">Guru Mapel (Default)</td>
                      <td className="px-3 py-2 text-[11px]"><code className="font-mono">Mapel</code>, <code className="font-mono">Guru Mapel</code>, <code className="font-mono">Guru</code></td>
                      <td className="px-3 py-2 text-[11px]">Scan QR cepat saat jam pelajaran. Dipakai otomatis jika kategori kosong.</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <form onSubmit={handleAddGuru} className={`${cardCls} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tambah / Perbarui Data Guru</h4>
              <button
                type="button"
                onClick={() => setShowNewGuruTtd((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>{showNewGuruTtd ? 'Sembunyikan TTD & Pratinjau' : 'Atur TTD Barcode / Gambar & Pratinjau'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                value={newGuru.NIP}
                onChange={(e) => setNewGuru({ ...newGuru, NIP: e.target.value })}
                placeholder="NIP (opsional)"
                className={inputCls}
              />
              <input
                required
                value={newGuru.Nama_Guru}
                onChange={(e) => setNewGuru({ ...newGuru, Nama_Guru: e.target.value })}
                placeholder="Nama Guru & Gelar"
                className={`${inputCls} lg:col-span-2`}
              />
              <select
                value={newGuru.Role_Guru}
                onChange={(e) => setNewGuru({ ...newGuru, Role_Guru: e.target.value as GuruRole })}
                className={inputCls}
              >
                <option value="Walas">Wali Kelas</option>
                <option value="WKS">WKS Kesiswaan</option>
                <option value="Kepsek">Kepala Sekolah</option>
                <option value="Mapel">Guru Mapel</option>
              </select>
              <input
                value={newGuru.Kelas_Wali}
                onChange={(e) => setNewGuru({ ...newGuru, Kelas_Wali: e.target.value })}
                placeholder="Kelas Wali (jika Walas)"
                className={inputCls}
              />
              <input
                value={newGuru.Mata_Pelajaran}
                onChange={(e) => setNewGuru({ ...newGuru, Mata_Pelajaran: e.target.value })}
                placeholder="Mata Pelajaran"
                className={inputCls}
              />
              <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
                <input
                  value={newGuru.No_HP_Guru}
                  onChange={(e) => setNewGuru({ ...newGuru, No_HP_Guru: e.target.value })}
                  placeholder="No. HP / WhatsApp Guru (628...)"
                  className={`flex-1 ${inputCls}`}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] shrink-0"
                >
                  <Plus className="h-4 w-4" /> Simpan Guru
                </button>
              </div>
            </div>
            {showNewGuruTtd && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                <SignatureBuilder
                  compact
                  roleLabel={
                    newGuru.Role_Guru === 'Kepsek'
                      ? 'Kepala Sekolah'
                      : newGuru.Role_Guru === 'WKS'
                        ? 'Wakil Kepala Sekolah'
                        : newGuru.Role_Guru === 'Walas'
                          ? `Wali Kelas (${newGuru.Kelas_Wali || '-'})`
                          : 'Guru Mapel'
                  }
                  nama={newGuru.Nama_Guru}
                  nip={newGuru.NIP}
                  ttdMode={newGuru.TTD_Mode}
                  ttdImageUrl={newGuru.TTD_Image_URL}
                  onChange={(next) =>
                    setNewGuru((prev) => ({
                      ...prev,
                      TTD_Mode: next.TTD_Mode,
                      TTD_Image_URL: next.TTD_Image_URL,
                    }))
                  }
                />
              </div>
            )}
          </form>

          {/* Guru Search, Sort & Bulk Edit Toolbar */}
          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={guruQuery}
                  onChange={(e) => setGuruQuery(e.target.value)}
                  placeholder="Cari NIP, Nama Guru, Jabatan, Kelas Wali, atau Mapel..."
                  className={`w-full pl-9 ${inputCls}`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
                <select
                  value={guruSort.field}
                  onChange={(e) =>
                    setGuruSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'NIP' | 'Nama_Guru' | 'Role_Guru' | 'Kelas_Wali' | 'Mata_Pelajaran',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Nama_Guru">Nama Guru</option>
                  <option value="NIP">NIP</option>
                  <option value="Role_Guru">Jabatan</option>
                  <option value="Kelas_Wali">Kelas Wali</option>
                  <option value="Mata_Pelajaran">Mata Pelajaran</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setGuruSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {guruSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{guruSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                </button>
              </div>
            </div>

            {selectedGuruIds.length > 0 && (
              <form
                onSubmit={handleBulkUpdateGuru}
                className="rounded-xl border border-[#D4AF37] bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    {selectedGuruIds.length} Guru Dipilih — Edit Massal Sekaligus
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleBulkDeleteGuru()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3 w-3" /> Hapus Terpilih
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedGuruIds([])}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      Batal Pilih
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={bulkGuruDraft.Role_Guru}
                    onChange={(e) => setBulkGuruDraft({ ...bulkGuruDraft, Role_Guru: e.target.value as '' | GuruRole })}
                    className={inputCls}
                  >
                    <option value="">Ubah Jabatan (opsional)</option>
                    <option value="Walas">Wali Kelas</option>
                    <option value="WKS">WKS Kesiswaan</option>
                    <option value="Kepsek">Kepala Sekolah</option>
                    <option value="Mapel">Guru Mapel</option>
                  </select>
                  <input
                    value={bulkGuruDraft.Kelas_Wali}
                    onChange={(e) => setBulkGuruDraft({ ...bulkGuruDraft, Kelas_Wali: e.target.value })}
                    placeholder="Ubah Kelas Wali (opsional)"
                    className={inputCls}
                  />
                  <input
                    value={bulkGuruDraft.Mata_Pelajaran}
                    onChange={(e) => setBulkGuruDraft({ ...bulkGuruDraft, Mata_Pelajaran: e.target.value })}
                    placeholder="Ubah Mata Pelajaran (opsional)"
                    className={inputCls}
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#1E3A8A] px-3 py-2 text-xs font-bold text-white hover:bg-[#172e6e]"
                  >
                    Terapkan Edit Massal
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua guru"
                      checked={
                        sortedFilteredGuru.length > 0 &&
                        sortedFilteredGuru.every((g) => selectedGuruIds.includes(getGuruId(g)))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedGuruIds(sortedFilteredGuru.map((g) => getGuruId(g)));
                        } else {
                          setSelectedGuruIds([]);
                        }
                      }}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </th>
                  {[
                    { key: 'NIP' as const, label: 'NIP' },
                    { key: 'Nama_Guru' as const, label: 'Nama Guru' },
                    { key: 'Role_Guru' as const, label: 'Jabatan' },
                    { key: 'Kelas_Wali' as const, label: 'Kelas Wali' },
                    { key: 'Mata_Pelajaran' as const, label: 'Mata Pelajaran' },
                  ].map((col) => (
                    <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setGuruSort((prev) => ({
                            field: col.key,
                            dir: prev.field === col.key && prev.dir === 'asc' ? 'desc' : 'asc',
                          }))
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">No. HP</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">TTD Laporan</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedGuru.map((g, idx) => {
                  const guruId = getGuruId(g);
                  const checked = selectedGuruIds.includes(guruId);
                  const hasCustomTtdImage = g.TTD_Mode === 'image' && Boolean(g.TTD_Image_URL);
                  const guruRoleLabel =
                    g.Role_Guru === 'Kepsek'
                      ? 'Kepala Sekolah'
                      : g.Role_Guru === 'WKS'
                        ? 'Wakil Kepala Sekolah'
                        : g.Role_Guru === 'Walas'
                          ? `Wali Kelas (${g.Kelas_Wali || '-'})`
                          : 'Guru Mapel';
                  return (
                    <tr
                      key={`${guruId}-${idx}`}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                        checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedGuruIds((prev) =>
                              e.target.checked ? [...prev, guruId] : prev.filter((id) => id !== guruId)
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{g.NIP || '-'}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{g.Nama_Guru}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{g.Role_Guru}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{g.Kelas_Wali || '-'}</td>
                      <td className="px-4 py-3">{g.Mata_Pelajaran || '-'}</td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{g.No_HP_Guru || '-'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                            hasCustomTtdImage
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-blue-50 text-[#1E3A8A] border border-blue-200 dark:bg-blue-950/40 dark:text-[#D4AF37] dark:border-blue-800'
                          }`}
                        >
                          {hasCustomTtdImage ? <ImageIcon className="h-3 w-3" /> : <QrCode className="h-3 w-3" />}
                          <span>{hasCustomTtdImage ? 'Gambar TTD' : 'Barcode QR'}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setSignatureModalTarget({
                              kind: 'guru',
                              guruId,
                              roleLabel: guruRoleLabel,
                              nama: g.Nama_Guru,
                              nip: g.NIP || '',
                              mode: g.TTD_Mode === 'image' && g.TTD_Image_URL ? 'image' : 'barcode',
                              imageUrl: g.TTD_Image_URL || '',
                            })
                          }
                          title={`Buat TTD Barcode / Upload Gambar TTD untuk ${g.Nama_Guru}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 px-2 py-1 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-[#1E3A8A]/10"
                        >
                          <PenTool className="h-3.5 w-3.5" /> TTD
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditGuruTarget({
                              originalId: guruId,
                              NIP: g.NIP || '',
                              Nama_Guru: g.Nama_Guru,
                              Role_Guru: g.Role_Guru,
                              Kelas_Wali: g.Kelas_Wali || '',
                              Mata_Pelajaran: g.Mata_Pelajaran || '',
                              No_HP_Guru: g.No_HP_Guru || '',
                              TTD_Mode: g.TTD_Mode === 'image' && g.TTD_Image_URL ? 'image' : 'barcode',
                              TTD_Image_URL: g.TTD_Image_URL || '',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: 'Hapus Data Guru',
                              message: `Yakin ingin menghapus data guru "${g.Nama_Guru}"?`,
                              confirmLabel: 'Ya, Hapus Guru',
                              onConfirm: async () => {
                                await apiFetch(`/api/guru/${encodeURIComponent(guruId)}`, { method: 'DELETE' });
                                setSelectedGuruIds((prev) => prev.filter((id) => id !== guruId));
                                setNotice({ type: 'ok', text: `Guru ${g.Nama_Guru} berhasil dihapus.` });
                                await Promise.all([loadAll(), refreshMe()]);
                              },
                            })
                          }
                          className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          aria-label={`Hapus ${g.Nama_Guru}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {sortedFilteredGuru.length === 0 && (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data guru yang sesuai. Gunakan Template &amp; Import Excel di atas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            currentPage={safeGuruPage}
            totalPages={guruTotalPages}
            pageSize={guruPageSize}
            totalItems={sortedFilteredGuru.length}
            onPageChange={setGuruPage}
            onPageSizeChange={setGuruPageSize}
          />

          {/* TABEL KHUSUS AKUN PENGGUNA GURU, WALI KELAS & PIMPINAN (BISA DIEDIT MASSAL) */}
          <div className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Tabel Akun Pengguna Guru, Wali Kelas &amp; Pimpinan
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Akun login untuk Guru Mapel, Walas, WKS, dan Kepsek disimpan di sheet{' '}
                    <span className="font-semibold text-emerald-600">Users_Guru</span>. Akun yang sudah ada otomatis dilewati bila di-generate ulang.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={generateUsersBusy}
                onClick={() => void handleBulkGenerateGuruUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition shadow-sm"
              >
                <Sparkles className="h-4 w-4" />
                <span>{generateUsersBusy ? 'Memproses Akun...' : 'Generate Massal Akun Guru & Walas'}</span>
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className={`${cardCls} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={guruUserQuery}
                  onChange={(e) => setGuruUserQuery(e.target.value)}
                  placeholder="Cari Username, Nama Guru, Role, atau NIP..."
                  className={`w-full pl-9 ${inputCls}`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Filter Role:</span>
                <select
                  value={guruUserRoleFilter}
                  onChange={(e) => setGuruUserRoleFilter(e.target.value as 'ALL' | 'Walas' | 'Guru_Mapel' | 'WKS' | 'Kepsek')}
                  className={inputCls}
                >
                  <option value="ALL">Semua Jabatan</option>
                  <option value="Walas">Wali Kelas</option>
                  <option value="Guru_Mapel">Guru Mapel</option>
                  <option value="WKS">WKS Kesiswaan</option>
                  <option value="Kepsek">Kepala Sekolah</option>
                </select>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
                <select
                  value={guruUserSort.field}
                  onChange={(e) =>
                    setGuruUserSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Username">Username</option>
                  <option value="Nama_Lengkap">Nama Guru</option>
                  <option value="Role">Role / Jabatan</option>
                  <option value="NISN_NIP_Terkait">NIP Terkait</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setGuruUserSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {guruUserSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{guruUserSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                </button>
              </div>
            </div>

            {/* Bulk Action Toolbar for Guru Accounts */}
            {selectedGuruUserIds.length > 0 && (
              <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-2 py-1 text-xs font-bold text-white">
                    {selectedGuruUserIds.length} Terpilih
                  </span>
                  <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                    Aksi massal untuk akun guru terpilih:
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={bulkGuruUserRole}
                      onChange={(e) => setBulkGuruUserRole(e.target.value as UserRole)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="">-- Pilih Role Baru --</option>
                      <option value="Walas">Wali Kelas</option>
                      <option value="Guru_Mapel">Guru Mapel</option>
                      <option value="WKS">WKS Kesiswaan</option>
                      <option value="Kepsek">Kepala Sekolah</option>
                    </select>
                    <button
                      type="button"
                      disabled={!bulkGuruUserRole}
                      onClick={() =>
                        void handleBulkUpdateUsers(
                          selectedGuruUserIds,
                          { Role: bulkGuruUserRole as UserRole },
                          () => {
                            setSelectedGuruUserIds([]);
                            setBulkGuruUserRole('');
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
                    >
                      <span>Ubah Role</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="password"
                      placeholder="Password baru (min 6)..."
                      value={bulkGuruUserPass}
                      onChange={(e) => setBulkGuruUserPass(e.target.value)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={bulkGuruUserPass.length < 6}
                      onClick={() =>
                        void handleBulkUpdateUsers(
                          selectedGuruUserIds,
                          { newPassword: bulkGuruUserPass },
                          () => {
                            setSelectedGuruUserIds([]);
                            setBulkGuruUserPass('');
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Reset Password</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const targetIds = [...selectedGuruUserIds];
                      setConfirmDialog({
                        title: 'Hapus Massal Akun Guru',
                        message: `Yakin ingin menghapus ${targetIds.length} akun guru terpilih?`,
                        confirmLabel: `Ya, Hapus ${targetIds.length} Akun`,
                        onConfirm: () => handleBulkDeleteUsers(targetIds, () => setSelectedGuruUserIds([])),
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Hapus Massal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedGuruUserIds([])}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua akun guru"
                        checked={
                          sortedFilteredGuruUsers.length > 0 &&
                          sortedFilteredGuruUsers.every((u) => selectedGuruUserIds.includes(u.Username))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedGuruUserIds(sortedFilteredGuruUsers.map((u) => u.Username));
                          } else {
                            setSelectedGuruUserIds([]);
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                    </th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Username</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Nama Guru / Pengguna</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Role</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">NIP Terkait</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">No. HP</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedGuruUsers.map((u) => {
                    const checked = selectedGuruUserIds.includes(u.Username);
                    return (
                      <tr
                        key={u.Username}
                        className={`transition ${checked ? 'bg-indigo-50/50 dark:bg-indigo-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`}
                      >
                        <td className="px-3 py-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedGuruUserIds((prev) => [...prev, u.Username]);
                              } else {
                                setSelectedGuruUserIds((prev) => prev.filter((id) => id !== u.Username));
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                          />
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {u.Username}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{u.Nama_Lengkap}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                              u.Role === 'Walas'
                                ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                                : u.Role === 'Guru_Mapel'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                : u.Role === 'WKS'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {u.Role === 'Walas'
                              ? 'Wali Kelas'
                              : u.Role === 'Guru_Mapel'
                              ? 'Guru Mapel'
                              : u.Role === 'WKS'
                              ? 'WKS Kesiswaan'
                              : 'Kepala Sekolah'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.NISN_NIP_Terkait || '-'}</td>
                        <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.No_HP || '-'}</td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          {user?.Role === 'Admin' && (
                            <button
                              type="button"
                              disabled={
                                impersonatingUsername === u.Username ||
                                u.Username.toLowerCase() === user.Username.toLowerCase()
                              }
                              onClick={() => void handleImpersonateUser(u)}
                              title={`Masuk langsung ke akun ${u.Username}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <LogIn className="h-3.5 w-3.5" />
                              <span>{impersonatingUsername === u.Username ? 'Masuk...' : 'Login'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setEditUserTarget({
                                Username: u.Username,
                                Nama_Lengkap: u.Nama_Lengkap,
                                Role: u.Role,
                                NISN_NIP_Terkait: u.NISN_NIP_Terkait || '',
                                No_HP: u.No_HP || '',
                                NewPassword: '',
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetTarget({ username: u.Username, password: '' })}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Reset
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Hapus Akun Guru',
                                message: `Yakin ingin menghapus akun "${u.Username}" (${u.Nama_Lengkap})?`,
                                confirmLabel: 'Ya, Hapus Akun',
                                onConfirm: async () => {
                                  await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                                  setSelectedGuruUserIds((prev) => prev.filter((id) => id !== u.Username));
                                  setNotice({ type: 'ok', text: `Akun ${u.Username} berhasil dihapus.` });
                                  await loadAll();
                                },
                              })
                            }
                            className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                            aria-label={`Hapus ${u.Username}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {sortedFilteredGuruUsers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada akun guru &amp; walas. Klik tombol <strong>Generate Massal Akun Guru &amp; Walas</strong> di atas untuk membuat akun otomatis dari data guru.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeGuruUsersPage}
              totalPages={guruUsersTotalPages}
              pageSize={guruUsersPageSize}
              totalItems={sortedFilteredGuruUsers.length}
              onPageChange={setGuruUsersPage}
              onPageSizeChange={setGuruUsersPageSize}
            />
          </div>
        </div>
      )}

      {/* TAB: DATA KELAS (Complete Page with Template, Excel Import, Sortable Table & Bulk Edit) */}
      {activeTab === 'kelas' && (
        <div className="space-y-6">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Manajemen Data Kelas &amp; Rombongan Belajar
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kelola daftar kelas, tetapkan wali kelas, unduh template &amp; import Excel kelas, urutkan kolom, dan edit massal.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  void runBlockingTask(
                    'Membuat Template Excel Kelas...',
                    () => exportKelasTemplateExcel(),
                    'Menyiapkan file Template_Import_Kelas_STAR.xlsx.'
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Template Excel Kelas
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                <Upload className="h-4 w-4" />
                Import Excel (.xlsx)
                <input type="file" accept=".xlsx,.xls" onChange={handleImportKelasExcel} className="hidden" />
              </label>
            </div>
          </div>

          <form onSubmit={handleAddKelas} className={`${cardCls} space-y-3`}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tambah / Perbarui Data Kelas</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                required
                value={newKelas.Nama_Kelas}
                onChange={(e) => setNewKelas({ ...newKelas, Nama_Kelas: e.target.value })}
                placeholder="Nama Kelas (contoh: X.A, XI.B, XII.C)"
                className={inputCls}
              />
              <select
                value={newKelas.Tingkat}
                onChange={(e) => setNewKelas({ ...newKelas, Tingkat: e.target.value })}
                className={inputCls}
              >
                <option value="X">Tingkat X</option>
                <option value="XI">Tingkat XI</option>
                <option value="XII">Tingkat XII</option>
                <option value="Umum">Umum</option>
              </select>
              <select
                value={newKelas.Wali_Kelas_NIP}
                onChange={(e) => setNewKelas({ ...newKelas, Wali_Kelas_NIP: e.target.value })}
                className={`${inputCls} lg:col-span-2`}
              >
                <option value="">-- Pilih Wali Kelas (Opsional) --</option>
                {guruList.map((g, idx) => {
                  const val = g.NIP?.trim() || g.Nama_Guru.trim();
                  return (
                    <option key={`${getGuruId(g)}-${idx}`} value={val}>
                      {g.NIP?.trim() ? `${g.Nama_Guru} (${g.NIP})` : g.Nama_Guru}
                    </option>
                  );
                })}
              </select>
              <div className="flex gap-2 lg:col-span-2">
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={newKelas.Kapasitas}
                  onChange={(e) => setNewKelas({ ...newKelas, Kapasitas: Number(e.target.value) || 36 })}
                  placeholder="Kapasitas"
                  className={`w-28 ${inputCls} font-mono tabular-nums`}
                />
                <button
                  type="submit"
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] shrink-0"
                >
                  <Plus className="h-4 w-4" /> Simpan
                </button>
              </div>
            </div>
          </form>

          {/* Kelas Search, Sort & Bulk Edit Toolbar */}
          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={kelasQuery}
                  onChange={(e) => setKelasQuery(e.target.value)}
                  placeholder="Cari Nama Kelas, Tingkat, atau Wali Kelas..."
                  className={`w-full pl-9 ${inputCls}`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
                <select
                  value={kelasSort.field}
                  onChange={(e) =>
                    setKelasSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'Nama_Kelas' | 'Tingkat' | 'Wali_Kelas' | 'Jumlah_Siswa',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Nama_Kelas">Nama Kelas</option>
                  <option value="Tingkat">Tingkat</option>
                  <option value="Wali_Kelas">Wali Kelas</option>
                  <option value="Jumlah_Siswa">Jumlah Siswa</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setKelasSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {kelasSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{kelasSort.dir === 'asc' ? 'Naik' : 'Turun'}</span>
                </button>
              </div>
            </div>

            {selectedKelasIds.length > 0 && (
              <form
                onSubmit={handleBulkUpdateKelas}
                className="rounded-xl border border-[#D4AF37] bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    {selectedKelasIds.length} Kelas Dipilih — Edit Massal Sekaligus
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleBulkDeleteKelas()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3 w-3" /> Hapus Terpilih
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedKelasIds([])}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold"
                    >
                      Batal Pilih
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={bulkKelasDraft.Tingkat}
                    onChange={(e) => setBulkKelasDraft({ ...bulkKelasDraft, Tingkat: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Ubah Tingkat (opsional)</option>
                    <option value="X">Tingkat X</option>
                    <option value="XI">Tingkat XI</option>
                    <option value="XII">Tingkat XII</option>
                  </select>
                  <select
                    value={bulkKelasDraft.Wali_Kelas_NIP}
                    onChange={(e) => setBulkKelasDraft({ ...bulkKelasDraft, Wali_Kelas_NIP: e.target.value })}
                    className={inputCls}
                  >
                    <option value="">Ubah Wali Kelas (opsional)</option>
                    {guruList.map((g, idx) => {
                      const val = g.NIP?.trim() || g.Nama_Guru.trim();
                      return (
                        <option key={`${getGuruId(g)}-${idx}`} value={val}>
                          {g.NIP?.trim() ? `${g.Nama_Guru} (${g.NIP})` : g.Nama_Guru}
                        </option>
                      );
                    })}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={bulkKelasDraft.Kapasitas}
                    onChange={(e) => setBulkKelasDraft({ ...bulkKelasDraft, Kapasitas: e.target.value })}
                    placeholder="Ubah Kapasitas"
                    className={inputCls}
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#1E3A8A] px-3 py-2 text-xs font-bold text-white hover:bg-[#172e6e]"
                  >
                    Terapkan Edit Massal
                  </button>
                </div>
              </form>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua kelas"
                      checked={
                        sortedFilteredKelas.length > 0 &&
                        sortedFilteredKelas.every((k) => selectedKelasIds.includes(k.Nama_Kelas))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedKelasIds(sortedFilteredKelas.map((k) => k.Nama_Kelas));
                        } else {
                          setSelectedKelasIds([]);
                        }
                      }}
                      className="h-4 w-4 rounded border-slate-300"
                    />
                  </th>
                  {[
                    { key: 'Nama_Kelas' as const, label: 'Nama Kelas' },
                    { key: 'Tingkat' as const, label: 'Tingkat' },
                    { key: 'Wali_Kelas' as const, label: 'Wali Kelas' },
                    { key: 'Jumlah_Siswa' as const, label: 'Siswa / Kapasitas' },
                  ].map((col) => (
                    <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          setKelasSort((prev) => ({
                            field: col.key,
                            dir: prev.field === col.key && prev.dir === 'asc' ? 'desc' : 'asc',
                          }))
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                      >
                        <span>{col.label}</span>
                        <ArrowUpDown className="h-3 w-3 opacity-60" />
                      </button>
                    </th>
                  ))}
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedKelas.map((k, idx) => {
                  const checked = selectedKelasIds.includes(k.Nama_Kelas);
                  return (
                    <tr
                      key={`${k.Nama_Kelas}-${idx}`}
                      className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                        checked ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                      }`}
                    >
                      <td className="px-3 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedKelasIds((prev) =>
                              e.target.checked
                                ? [...prev, k.Nama_Kelas]
                                : prev.filter((id) => id !== k.Nama_Kelas)
                            );
                          }}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                      </td>
                      <td className="px-4 py-3 font-extrabold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">
                        {k.Nama_Kelas}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{k.Tingkat}</td>
                      <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100">
                        {k.walasNama}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">
                        {k.jumlahSiswa} / {k.Kapasitas || 36} Siswa
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setEditKelasTarget({
                              originalName: k.Nama_Kelas,
                              Nama_Kelas: k.Nama_Kelas,
                              Tingkat: k.Tingkat,
                              Wali_Kelas_NIP: k.Wali_Kelas_NIP || '',
                              Kapasitas: k.Kapasitas || 36,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: 'Hapus Data Kelas',
                              message: `Yakin ingin menghapus kelas "${k.Nama_Kelas}"?`,
                              confirmLabel: 'Ya, Hapus Kelas',
                              onConfirm: async () => {
                                await apiFetch(`/api/kelas/${encodeURIComponent(k.Nama_Kelas)}`, {
                                  method: 'DELETE',
                                });
                                setSelectedKelasIds((prev) => prev.filter((id) => id !== k.Nama_Kelas));
                                setNotice({ type: 'ok', text: `Kelas ${k.Nama_Kelas} berhasil dihapus.` });
                                await loadAll();
                              },
                            })
                          }
                          className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          aria-label={`Hapus kelas ${k.Nama_Kelas}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {sortedFilteredKelas.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data kelas. Tambah kelas di atas atau Import Excel Data Kelas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            currentPage={safeKelasPage}
            totalPages={kelasTotalPages}
            pageSize={kelasPageSize}
            totalItems={sortedFilteredKelas.length}
            onPageChange={setKelasPage}
            onPageSizeChange={setKelasPageSize}
          />
        </div>
      )}

      {/* ROUTE 1: SETTING SEKOLAH, LOGO, BANNER, GEOFENCE & 3 TTD BARCODE */}
      {activeTab === 'pengaturan' && setting && (
        <form onSubmit={handleSaveSettings} noValidate className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Identitas & Geofence */}
            <div className={`lg:col-span-6 ${cardCls} space-y-4`}>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Identitas Sekolah, Jam Masuk &amp; Geofencing
              </h4>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Sekolah
                </label>
                <input
                  value={setting.Nama_Sekolah}
                  onChange={(e) => setSetting({ ...setting, Nama_Sekolah: e.target.value })}
                  className={`w-full ${inputCls}`}
                />
              </div>

              <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/30 p-3 space-y-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Tahun Ajaran Aktif
                    </label>
                    <input
                      value={setting.Tahun_Ajaran || '2025/2026'}
                      readOnly
                      className={`w-full ${inputCls} bg-slate-100 dark:bg-slate-800/80 cursor-not-allowed`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Semester Aktif
                    </label>
                    <input
                      value={setting.Semester || 'Gasal'}
                      readOnly
                      className={`w-full ${inputCls} bg-slate-100 dark:bg-slate-800/80 cursor-not-allowed`}
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    Database &amp; 13 Sheet Google Spreadsheet terpisah otomatis per periode.
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate?.('pengaturan-sheet')}
                    className="font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
                  >
                    Kelola / Ganti Tahun Ajaran &rarr;
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Alamat Sekolah (Kop Surat Laporan PDF)
                </label>
                <input
                  value={setting.Alamat_Sekolah}
                  onChange={(e) => setSetting({ ...setting, Alamat_Sekolah: e.target.value })}
                  className={`w-full ${inputCls}`}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Latitude Sekolah
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(setting.Latitude_Sekolah) ? setting.Latitude_Sekolah : ''}
                    onChange={(e) => setSetting({ ...setting, Latitude_Sekolah: Number(e.target.value) })}
                    className={`w-full ${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Longitude Sekolah
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(setting.Longitude_Sekolah) ? setting.Longitude_Sekolah : ''}
                    onChange={(e) => setSetting({ ...setting, Longitude_Sekolah: Number(e.target.value) })}
                    className={`w-full ${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Radius (Meter)
                  </label>
                  <input
                    type="number"
                    min={20}
                    max={2000}
                    value={setting.Radius_Meter}
                    onChange={(e) => setSetting({ ...setting, Radius_Meter: Number(e.target.value) })}
                    className={`w-full ${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Batas Terlambat
                  </label>
                  <input
                    type="time"
                    value={setting.Jam_Batas_Terlambat}
                    onChange={(e) => setSetting({ ...setting, Jam_Batas_Terlambat: e.target.value })}
                    className={`w-full ${inputCls} font-mono tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Pulang Min.
                  </label>
                  <input
                    type="time"
                    value={setting.Jam_Pulang_Min}
                    onChange={(e) => setSetting({ ...setting, Jam_Pulang_Min: e.target.value })}
                    className={`w-full ${inputCls} font-mono tabular-nums`}
                  />
                </div>
              </div>
            </div>

            {/* Peta Geofence */}
            <div className={`lg:col-span-6 ${cardCls} space-y-3`}>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Peta Titik Pusat Sekolah (Klik Peta untuk Memilih)
              </h4>
              <SchoolGeofenceMap
                schoolLat={setting.Latitude_Sekolah}
                schoolLng={setting.Longitude_Sekolah}
                radiusMeters={setting.Radius_Meter}
                interactiveSelect
                onSelectSchoolCoords={(lat, lng) =>
                  void persistSettingsPatch(
                    { Latitude_Sekolah: lat, Longitude_Sekolah: lng },
                    `Koordinat sekolah (${lat.toFixed(5)}, ${lng.toFixed(5)}) langsung disimpan ke database.`
                  )
                }
                heightClass="h-72"
              />
            </div>
          </div>

          {/* Branding Logo Aplikasi / Laporan & Banner Sekolah */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className={`lg:col-span-6 ${cardCls} space-y-4`}>
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pengaturan Logo Aplikasi &amp; Kop Surat Laporan
                </h4>
              </div>

              <div className="flex items-center gap-4">
                <div className="h-20 w-20 shrink-0 rounded-full bg-white p-1.5 shadow-xs overflow-hidden border border-slate-200 dark:border-slate-700">
                  <img
                    src={resolveAssetImageUrl(setting.Logo_Sekolah_URL, DEFAULT_LOGO_PREVIEW)}
                    alt="Preview Logo Sekolah"
                    className="h-full w-full rounded-full object-contain bg-white"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const fallback = resolveAssetImageUrl(undefined, DEFAULT_LOGO_PREVIEW);
                      if (e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                  />
                </div>
                <div className="space-y-2 flex-1 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {setting.Logo_Sekolah_URL?.trim()
                      ? 'Logo kustom aktif dan otomatis tampil di Dashboard & Kop Surat Laporan PDF.'
                      : 'Menggunakan Logo Tarakanita bawaan STAR.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Unggah Logo</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        void persistSettingsPatch(
                          { Logo_Sekolah_URL: '' },
                          'Logo dikembalikan ke default & langsung disimpan ke database.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Default</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Banner Halaman Dashboard Sekolah
                </p>
                <div className="h-28 w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
                  <img
                    src={resolveAssetImageUrl(setting.Banner_Sekolah_URL, DEFAULT_BANNER_PREVIEW)}
                    alt="Preview Banner Sekolah"
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const fallback = resolveAssetImageUrl(undefined, DEFAULT_BANNER_PREVIEW);
                      if (e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {setting.Banner_Sekolah_URL?.trim()
                    ? 'Banner kustom tersimpan aman di aplikasi.'
                    : 'Menggunakan Banner kampus bawaan STAR.'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Unggah Banner Sekolah</span>
                    <input type="file" accept="image/*" onChange={handleBannerUpload} className="hidden" />
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      void persistSettingsPatch(
                        { Banner_Sekolah_URL: '' },
                        'Banner dikembalikan ke default & langsung disimpan ke database.'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Default</span>
                  </button>
                </div>
              </div>
            </div>

            {/* 3 Official Signatures & TTD Barcode */}
            <div className={`lg:col-span-6 ${cardCls} space-y-4`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Pejabat Pengesahan &amp; TTD Barcode Laporan Resmi
                  </h4>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setting.TTD_Barcode_Aktif !== false}
                    onChange={(e) =>
                      void persistSettingsPatch(
                        { TTD_Barcode_Aktif: e.target.checked },
                        `TTD Barcode ${e.target.checked ? 'diaktifkan' : 'dinonaktifkan'} & langsung disimpan ke database.`
                      )
                    }
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                  />
                  <span>Aktifkan TTD Barcode</span>
                </label>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Identitas Kepala Sekolah dan Wakil Kepala Sekolah terisi <strong>otomatis dari Data Guru</strong> yang menjabat sebagai <code>Kepsek</code> atau <code>WKS</code> (termasuk saat memuat Data Percobaan) dan menghasilkan QR Barcode tanda tangan digital pada PDF halaman <strong>Laporan</strong>.
              </p>

              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">1. Kepala Sekolah</p>
                    <div className="flex items-center gap-1.5">
                      {guruList.some((g) => g.Role_Guru === 'Kepsek') && (
                        <span className="rounded-md bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Otomatis dari Data Guru
                        </span>
                      )}
                      <span className="rounded-md bg-blue-100 dark:bg-blue-950/60 px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                        {setting.TTD_Kepsek_Mode === 'image' && setting.TTD_Kepsek_Image_URL ? 'Gambar TTD' : 'Barcode QR'}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      value={setting.Nama_Kepsek}
                      onChange={(e) => setSetting({ ...setting, Nama_Kepsek: e.target.value })}
                      placeholder="Nama Kepala Sekolah"
                      className={inputCls}
                    />
                    <input
                      value={setting.NIP_Kepsek}
                      onChange={(e) => setSetting({ ...setting, NIP_Kepsek: e.target.value })}
                      placeholder="NIP Kepala Sekolah (opsional)"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {setting.TTD_Kepsek_Mode === 'image' && setting.TTD_Kepsek_Image_URL ? (
                        <img
                          src={setting.TTD_Kepsek_Image_URL}
                          alt="Preview TTD Kepsek"
                          className="h-8 max-w-[110px] rounded border border-slate-200 bg-white object-contain px-1"
                        />
                      ) : (
                        <QrCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      )}
                      <span>
                        {setting.TTD_Kepsek_Mode === 'image' && setting.TTD_Kepsek_Image_URL
                          ? 'Menggunakan Gambar TTD Kepala Sekolah'
                          : 'Menggunakan TTD Barcode QR Kepala Sekolah'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSignatureModalTarget({
                          kind: 'kepsek',
                          roleLabel: 'Kepala Sekolah',
                          nama: setting.Nama_Kepsek || 'Kepala Sekolah',
                          nip: setting.NIP_Kepsek || '',
                          mode:
                            setting.TTD_Kepsek_Mode === 'image' && setting.TTD_Kepsek_Image_URL ? 'image' : 'barcode',
                          imageUrl: setting.TTD_Kepsek_Image_URL || '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#172e6e]"
                    >
                      <PenTool className="h-3.5 w-3.5 text-[#D4AF37]" />
                      <span>Atur TTD Barcode / Gambar &amp; Pratinjau</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">2. Wakil Kepala Sekolah</p>
                    <div className="flex items-center gap-1.5">
                      {guruList.some((g) => g.Role_Guru === 'WKS') && (
                        <span className="rounded-md bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Otomatis dari Data Guru
                        </span>
                      )}
                      <span className="rounded-md bg-blue-100 dark:bg-blue-950/60 px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                        {setting.TTD_WKS_Mode === 'image' && setting.TTD_WKS_Image_URL ? 'Gambar TTD' : 'Barcode QR'}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      value={setting.Nama_WKS || ''}
                      onChange={(e) => setSetting({ ...setting, Nama_WKS: e.target.value })}
                      placeholder="Nama Wakil Kepala Sekolah"
                      className={inputCls}
                    />
                    <input
                      value={setting.NIP_WKS || ''}
                      onChange={(e) => setSetting({ ...setting, NIP_WKS: e.target.value })}
                      placeholder="NIP Wakil Kepala Sekolah (opsional)"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700/80">
                    <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                      {setting.TTD_WKS_Mode === 'image' && setting.TTD_WKS_Image_URL ? (
                        <img
                          src={setting.TTD_WKS_Image_URL}
                          alt="Preview TTD WKS"
                          className="h-8 max-w-[110px] rounded border border-slate-200 bg-white object-contain px-1"
                        />
                      ) : (
                        <QrCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      )}
                      <span>
                        {setting.TTD_WKS_Mode === 'image' && setting.TTD_WKS_Image_URL
                          ? 'Menggunakan Gambar TTD Wakil Kepala Sekolah'
                          : 'Menggunakan TTD Barcode QR Wakil Kepala Sekolah'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSignatureModalTarget({
                          kind: 'wks',
                          roleLabel: 'Wakil Kepala Sekolah',
                          nama: setting.Nama_WKS || 'Wakil Kepala Sekolah',
                          nip: setting.NIP_WKS || '',
                          mode: setting.TTD_WKS_Mode === 'image' && setting.TTD_WKS_Image_URL ? 'image' : 'barcode',
                          imageUrl: setting.TTD_WKS_Image_URL || '',
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#172e6e]"
                    >
                      <PenTool className="h-3.5 w-3.5 text-[#D4AF37]" />
                      <span>Atur TTD Barcode / Gambar &amp; Pratinjau</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Tombol Simpan Menyeluruh di Bagian Paling Bawah */}
          <div className={`${cardCls} flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-2 border-[#1E3A8A]/20 dark:border-[#D4AF37]/30 bg-slate-50/80 dark:bg-slate-900`}>
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Simpan Seluruh Perubahan Halaman Ini
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Menerapkan Identitas Sekolah, Titik Koordinat &amp; Radius Peta, Logo/Banner Sekolah, serta Pejabat &amp; TTD Barcode ke server &amp; Google Spreadsheet.
              </p>
            </div>
            <button
              type="submit"
              disabled={saveSettingsBusy}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] dark:bg-[#D4AF37] px-6 py-3 text-xs font-extrabold text-white dark:text-[#11295B] hover:opacity-95 disabled:opacity-50 transition shadow-sm"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {saveSettingsBusy ? 'Menyimpan Pengaturan...' : 'Simpan Seluruh Pengaturan Sekolah, Logo & TTD'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* ROUTE 2: SINKRONISASI DATABASE, GOOGLE SPREADSHEET & FONNTE */}
      {activeTab === 'pengaturan-sheet' && setting && (
        <div className="space-y-6">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
            {[
              { id: 'koneksi' as const, label: 'Database & Auto-Sync', icon: Database },
              { id: 'aktivitas' as const, label: 'Log Aktivitas Aplikasi', icon: History },
              { id: 'fonnte' as const, label: 'Fonnte WhatsApp API', icon: MessageSquare },
            ].map((item) => {
              const Icon = item.icon;
              const active = sheetSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSheetSection(item.id)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap ${
                    active
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {sheetSection === 'koneksi' && (
            <div className="space-y-6">
              {/* Card Manajemen Tahun Ajaran & Semester (Database & Sheet Terpisah) */}
              <div className={`${cardCls} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <span>Manajemen Tahun Ajaran &amp; Semester (Database &amp; Sheet Terpisah)</span>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Setiap Tahun Ajaran &amp; Semester memisahkan database lokal (<code>.json</code>) dan 13 tab Google Spreadsheet (<code>NamaSheet_{academicYearsInfo?.active?.periodKey || `${(setting.Tahun_Ajaran || '2025/2026').replace(/[^\w]+/g, '-')}_${setting.Semester || 'Gasal'}`}</code>). Seluruh akun <strong>Admin tetap aktif</strong> di setiap tahun ajaran.
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/10 px-3 py-1.5 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    Aktif: TP {setting.Tahun_Ajaran || '2025/2026'} · Semester {setting.Semester || 'Gasal'}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Daftar Tahun Ajaran Tersedia */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-slate-50 dark:bg-slate-900/50">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Daftar Tahun Ajaran &amp; Semester Tersedia
                    </h5>
                    {academicYearsInfo?.list && academicYearsInfo.list.length > 0 ? (
                      <div className="space-y-2 max-h-56 overflow-y-auto">
                        {academicYearsInfo.list.map((item, idx) => {
                          const pKey =
                            item.periodKey ||
                            `${item.tahunAjaran.replace(/[^\w]+/g, '-')}_${item.semester}`;
                          return (
                            <div
                              key={idx}
                              className={`flex items-center justify-between gap-2 rounded-xl p-3 border text-xs ${
                                item.active
                                  ? 'border-[#1E3A8A] bg-[#1E3A8A]/10 dark:border-[#D4AF37] dark:bg-[#D4AF37]/10 font-bold'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="text-slate-900 dark:text-white font-display">
                                  TP {item.tahunAjaran} — Sem. {item.semester}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                  File: {item.file} · Sheet: *_{pKey}
                                </p>
                              </div>
                              {item.active ? (
                                <span className="shrink-0 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 text-[10px] font-extrabold">
                                  Aktif
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleSwitchAcademicYear(item.tahunAjaran, item.semester)}
                                  className="shrink-0 rounded-lg bg-[#1E3A8A] dark:bg-[#D4AF37] text-white dark:text-[#11295B] px-3 py-1.5 text-[11px] font-bold hover:opacity-90 transition"
                                >
                                  Aktifkan
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic">Memuat daftar tahun ajaran...</p>
                    )}
                  </div>

                  {/* Buat Tahun Ajaran Baru */}
                  <form onSubmit={handleCreateAcademicYear} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3 bg-slate-50 dark:bg-slate-900/50">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                      Buat Tahun Ajaran &amp; Semester Baru
                    </h5>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tahun Ajaran Baru (Misal: 2026/2027)
                      </label>
                      <input
                        value={newTaInput}
                        onChange={(e) => setNewTaInput(e.target.value)}
                        placeholder="2026/2027"
                        className={`w-full ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Semester
                      </label>
                      <select
                        value={newSemInput}
                        onChange={(e) => setNewSemInput(e.target.value as 'Gasal' | 'Genap')}
                        className={`w-full ${inputCls}`}
                      >
                        <option value="Gasal">Gasal</option>
                        <option value="Genap">Genap</option>
                      </select>
                    </div>
                    <div className="flex items-start gap-2 pt-1">
                      <input
                        type="checkbox"
                        id="cloneCurrent"
                        checked={cloneCurrentTa}
                        onChange={(e) => setCloneCurrentTa(e.target.checked)}
                        className="mt-0.5 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                      <label htmlFor="cloneCurrent" className="text-xs text-slate-600 dark:text-slate-300">
                        Salin data Master (Siswa, Guru, Kelas, Akun) dari tahun aktif{' '}
                        <span className="text-slate-500 dark:text-slate-400">
                          (jika tidak dicentang, periode dimulai kosong namun seluruh akun <strong>Admin tetap disalin &amp; aktif</strong>)
                        </span>
                      </label>
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-xl bg-[#1E3A8A] dark:bg-[#D4AF37] text-white dark:text-[#11295B] px-4 py-2.5 text-xs font-extrabold hover:opacity-95 transition shadow-sm mt-2"
                    >
                      Buat &amp; Aktifkan Tahun Ajaran Baru
                    </button>
                  </form>
                </div>
              </div>

              {/* Banner Utama Google Spreadsheet */}
              <div className="relative overflow-hidden rounded-2xl border border-emerald-700/40 bg-gradient-to-br from-[#11295B] via-[#1E3A8A] to-emerald-800 p-6 sm:p-7 text-white shadow-lg">
                <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2.5 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/20 px-3 py-1 text-[11px] font-bold tracking-wide text-emerald-200">
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>BASIS DATA GOOGLE SPREADSHEET · VERSI {setting.App_Script_Version || '1.3.0'}</span>
                      </div>
                      <div
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold ${
                          setting.Spreadsheet_Online === false
                            ? 'border-rose-300/40 bg-rose-500/25 text-rose-100'
                            : 'border-emerald-300/40 bg-emerald-500/25 text-emerald-100'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            setting.Spreadsheet_Online === false ? 'bg-rose-400' : 'bg-emerald-400 animate-pulse'
                          }`}
                        />
                        <span>
                          {setting.Spreadsheet_Online === false ? 'Offline (Tidak Terjangkau)' : 'Online · Terhubung'}
                        </span>
                      </div>
                    </div>
                    <h3 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                      Basis Data Spreadsheet — {setting.Nama_Sekolah || 'SMA Tarakanita Citra Raya'} (TP{' '}
                      {setting.Tahun_Ajaran || '2025/2026'} · {setting.Semester || 'Gasal'})
                    </h3>
                    <p className="text-xs sm:text-sm text-blue-100/90 leading-relaxed">
                      Seluruh 13 tab sheet (Users, Users_Siswa, Users_Ortu, Users_Guru, Siswa, Guru, Kelas, Presensi, Izin, Setting_Sekolah, Pelanggaran, Log_WA, Log_Aktivitas) tersimpan terpisah per Tahun Ajaran &amp; Semester dengan akhiran periode aktif, sementara akun Admin tetap disinkronkan di semua tahun ajaran.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1 text-[11px] font-semibold">
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 tabular-nums">
                        {siswaList.length} Siswa
                      </span>
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 tabular-nums">
                        {guruList.length} Guru
                      </span>
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 tabular-nums">
                        {kelasList.length} Kelas
                      </span>
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 tabular-nums">
                        {userList.length} Akun
                      </span>
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 tabular-nums">
                        {presensiList.length} Presensi
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2.5 shrink-0 sm:min-w-[250px]">
                    {setting.Spreadsheet_URL ? (
                      <a
                        href={setting.Spreadsheet_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-xs font-extrabold text-slate-950 hover:bg-emerald-400 transition shadow-md"
                      >
                        <ExternalLink className="h-4 w-4 shrink-0" />
                        <span>Buka Google Spreadsheet</span>
                      </a>
                    ) : (
                      <div className="rounded-xl border border-amber-300/40 bg-amber-500/20 px-4 py-2.5 text-xs font-semibold text-amber-100">
                        Tautan Spreadsheet belum diatur di server.
                      </div>
                    )}

                    {setting.Spreadsheet_URL && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(setting.Spreadsheet_URL);
                            setCopiedSheetUrl(true);
                            setTimeout(() => setCopiedSheetUrl(false), 2000);
                          } catch {
                            setNotice({ type: 'err', text: 'Gagal menyalin tautan spreadsheet.' });
                          }
                        }}
                        className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
                      >
                        {copiedSheetUrl ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedSheetUrl ? 'Tautan Tersalin!' : 'Salin Tautan Spreadsheet'}</span>
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={syncBusy}
                        onClick={() => void handleSyncSheets('push')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#D4AF37] px-3 py-2 text-[11px] font-bold text-[#11295B] hover:brightness-105 disabled:opacity-50 transition"
                      >
                        <CloudUpload className="h-3.5 w-3.5" />
                        <span>Kirim Data</span>
                      </button>
                      <button
                        type="button"
                        disabled={syncBusy}
                        onClick={() => void handleSyncSheets('pull')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-50 transition"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        <span>Tarik Data</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <form onSubmit={handleSaveSettings} className={`${cardCls} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Koneksi Basis Data Otomatis &amp; Status Real-Time (Cek Tiap 1 Menit)
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        setting.Spreadsheet_Online === false
                          ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                          : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {setting.Spreadsheet_Online === false ? (
                        <WifiOff className="h-3.5 w-3.5" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {setting.Spreadsheet_Online === false
                          ? 'Offline · Gagal Terhubung'
                          : 'Online · Terhubung ke Spreadsheet'}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={connectivityChecking}
                      onClick={() => void handleCheckConnectivityNow()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${connectivityChecking ? 'animate-spin' : ''}`} />
                      <span>{connectivityChecking ? 'Memeriksa...' : 'Cek Koneksi'}</span>
                    </button>
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Basis data Google Spreadsheet tertanam terpusat di server lokal: setiap perangkat/komputer lain yang mengakses aplikasi otomatis memakai basis data yang sama, langsung menarik data saat login, dan langsung mengirim setiap perubahan data secara real-time.
                </p>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
                  <div className="lg:col-span-5 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Interval Auto-Kirim Data ke Spreadsheet (Menit)
                      </label>
                      <select
                        value={setting.Auto_Sync_Interval_Min ?? 5}
                        onChange={(e) => {
                          const nextInterval = Number(e.target.value);
                          void persistSettingsPatch(
                            { Auto_Sync_Interval_Min: nextInterval },
                            `Interval Auto-Sync (${nextInterval === 0 ? 'Nonaktif' : `${nextInterval} menit`}) langsung disimpan ke database.`
                          );
                        }}
                        className={`w-full ${inputCls}`}
                      >
                        <option value={0}>Nonaktif (Kirim &amp; Tarik Manual)</option>
                        <option value={1}>Setiap 1 Menit</option>
                        <option value={3}>Setiap 3 Menit</option>
                        <option value={5}>Setiap 5 Menit (Direkomendasikan)</option>
                        <option value={10}>Setiap 10 Menit</option>
                        <option value={15}>Setiap 15 Menit</option>
                        <option value={30}>Setiap 30 Menit</option>
                        <option value={60}>Setiap 60 Menit</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e] transition"
                    >
                      Simpan Interval Auto-Sync
                    </button>
                  </div>

                  <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Konektivitas Spreadsheet</span>
                      <span
                        className={`font-bold ${
                          setting.Spreadsheet_Online === false
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {setting.Spreadsheet_Online === false ? 'Offline' : 'Online'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Cek Koneksi Terakhir:{' '}
                      {setting.Last_Connectivity_Check_At
                        ? setting.Last_Connectivity_Check_At.replace('T', ' ').slice(0, 19)
                        : 'Dicek otomatis tiap 1 menit'}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">Status Sinkron Terakhir</span>
                      <span
                        className={`font-bold ${
                          setting.Last_Sync_Status === 'Sukses'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : setting.Last_Sync_Status === 'Gagal'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {setting.Last_Sync_Status || 'Belum'}
                        {(setting.Pending_Sheets_Sync ?? 0) > 0 ? ` (${setting.Pending_Sheets_Sync} antrean)` : ''}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Waktu Sinkron: {setting.Last_Sync_At ? setting.Last_Sync_At.replace('T', ' ').slice(0, 19) : 'Belum pernah sinkron'}
                    </p>
                    {setting.Last_Sync_Message && (
                      <p className="text-slate-600 dark:text-slate-300">{setting.Last_Sync_Message}</p>
                    )}
                  </div>
                </div>
              </form>

              <div className={`${cardCls} space-y-3`}>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Struktur 13 Sheet Tersinkronisasi Periode{' '}
                    {academicYearsInfo?.active?.periodKey ||
                      `${(setting.Tahun_Ajaran || '2025/2026').replace(/[^\w]+/g, '-')}_${setting.Semester || 'Gasal'}`}{' '}
                    (Google Apps Script v1.3.0)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Setiap Tahun Ajaran &amp; Semester memiliki 13 tab sheet terpisah (akhiran <code>_{academicYearsInfo?.active?.periodKey || `${(setting.Tahun_Ajaran || '2025/2026').replace(/[^\w]+/g, '-')}_${setting.Semester || 'Gasal'}`}</code>). Kolom identitas (<code>NISN</code>, <code>NIP</code>, <code>Username</code>, <code>Fingerprint_ID</code>, <code>No_HP</code>, dan <code>Jam</code>) diformat sebagai teks murni (<code>@</code>).
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 text-xs">
                  {[
                    'Users',
                    'Users_Siswa',
                    'Users_Ortu',
                    'Users_Guru',
                    'Siswa',
                    'Guru',
                    'Kelas',
                    'Presensi',
                    'Izin',
                    'Setting_Sekolah',
                    'Pelanggaran',
                    'Log_WA',
                    'Log_Aktivitas',
                  ].map((sheetName) => {
                    const activePeriodSuffix =
                      academicYearsInfo?.active?.periodKey ||
                      `${(setting.Tahun_Ajaran || '2025/2026').replace(/[^\w]+/g, '-')}_${setting.Semester || 'Gasal'}`;
                    return (
                      <div
                        key={sheetName}
                        title={`${sheetName}_${activePeriodSuffix}`}
                        className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 font-mono font-semibold text-slate-800 dark:text-slate-200"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="truncate">{`${sheetName}_${activePeriodSuffix}`}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Script Google Apps Script (Code.gs) — terintegrasi di Tab Database & Auto-Sync */}
              <div className={`${cardCls} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 dark:bg-blue-950/60 text-[#1E3A8A] dark:text-[#D4AF37]">
                      <Code2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        Script Google Apps Script (Database Spreadsheet v1.3.0)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Kode <code>Code.gs</code> v1.3.0 mendukung pemisahan 13 tab sheet per Tahun Ajaran &amp; Semester (<code>periodKey</code>), pelestarian akun Admin lintas tahun ajaran, port lokal/publik <code>7410</code>, serta <code>cekVersiUpdate</code> &amp; cek Alpa 08:00.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowBackupScript((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      {showBackupScript ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      <span>{showBackupScript ? 'Sembunyikan Script' : 'Tampilkan Script'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyGoogleScript()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] dark:bg-[#D4AF37] dark:text-[#11295B] transition whitespace-nowrap"
                    >
                      {copiedScript ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      <span>{copiedScript ? 'Script Berhasil Disalin!' : 'Salin Semua Script Google'}</span>
                    </button>
                  </div>
                </div>

                <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <li>
                    Buka Google Spreadsheet Anda &rarr; menu <strong>Extensions &rarr; Apps Script</strong>.
                  </li>
                  <li>
                    Tempel script di bawah ke editor <code>Code.gs</code>, simpan, lalu jalankan fungsi{' '}
                    <code>setupSheets</code> untuk memperbarui header kolom &amp; format teks <code>@</code> secara otomatis.
                  </li>
                  <li>
                    Pilih <strong>Deploy &rarr; Manage deployments / New deployment &rarr; Web app</strong> (Execute as:{' '}
                    <em>Me</em>, Who has access: <em>Anyone</em>).
                  </li>
                </ol>

                {showBackupScript && (
                  <pre className="max-h-[420px] overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-300 font-mono leading-relaxed">
                    {FULL_GOOGLE_APPS_SCRIPT}
                  </pre>
                )}
              </div>
            </div>
          )}

          {sheetSection === 'aktivitas' && (
            <div className="space-y-4">
              <div className={`${cardCls} space-y-4`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      Log Aktivitas Aplikasi (Audit Trail 13-Sheet)
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Mencatat seluruh aktivitas penting pengguna (login, data master, presensi, alasan keterlambatan, izin, pelanggaran, WhatsApp, pengaturan, hingga sinkronisasi &amp; backup) dan tersinkronisasi ke sheet <code>Log_Aktivitas</code>.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void loadAll()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Muat Ulang Log</span>
                    </button>
                    <button
                      type="button"
                      disabled={activityLogs.length === 0}
                      onClick={handleClearActivityLogs}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Bersihkan Log Aktivitas</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="relative sm:col-span-8">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={activityQuery}
                      onChange={(e) => {
                        setActivityQuery(e.target.value);
                        setActivityPage(1);
                      }}
                      placeholder="Cari pelaku, username, aksi, atau detail aktivitas..."
                      className={`w-full pl-9 ${inputCls}`}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <select
                      value={activityCategoryFilter}
                      onChange={(e) => {
                        setActivityCategoryFilter(e.target.value as 'ALL' | ActivityCategory);
                        setActivityPage(1);
                      }}
                      className={`w-full ${inputCls}`}
                    >
                      <option value="ALL">Semua Kategori ({activityLogs.length})</option>
                      <option value="Auth">Auth (Login/Password)</option>
                      <option value="Master">Master (Siswa/Guru/Kelas/User)</option>
                      <option value="Presensi">Presensi &amp; Scan</option>
                      <option value="Izin">Izin &amp; Sakit</option>
                      <option value="Pelanggaran">Pelanggaran</option>
                      <option value="WhatsApp">WhatsApp Fonnte</option>
                      <option value="Pengaturan">Pengaturan &amp; Role</option>
                      <option value="Database">Database &amp; Sinkronisasi</option>
                    </select>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold whitespace-nowrap">Waktu</th>
                        <th className="px-4 py-2.5 font-semibold">Pelaku</th>
                        <th className="px-4 py-2.5 font-semibold">Kategori</th>
                        <th className="px-4 py-2.5 font-semibold">Aksi</th>
                        <th className="px-4 py-2.5 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginatedActivityLogs.map((log, idx) => (
                        <tr key={`${log.ID}-${idx}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {log.Timestamp.replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <p className="font-semibold text-slate-800 dark:text-slate-100">{log.Nama}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {log.Username} · {log.Role}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                              {log.Kategori}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                            {log.Aksi}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300 min-w-[240px]">
                            {log.Detail}
                          </td>
                        </tr>
                      ))}
                      {paginatedActivityLogs.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                            Belum ada log aktivitas yang sesuai filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  totalItems={filteredActivityLogs.length}
                  totalPages={activityTotalPages}
                  currentPage={safeActivityPage}
                  pageSize={activityPageSize}
                  onPageChange={setActivityPage}
                  onPageSizeChange={(size) => {
                    setActivityPageSize(size);
                    setActivityPage(1);
                  }}
                />
              </div>
            </div>
          )}

          {sheetSection === 'fonnte' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <form onSubmit={handleSaveFonnte} className={`${cardCls} space-y-4`}>
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">Konfigurasi Fonnte WhatsApp API</h4>
                    <span
                      className={`text-xs font-semibold ${
                        setting?.Fonnte_Configured
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {setting?.Fonnte_Configured ? 'Token Aktif di Server' : 'Belum Diatur'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Token disimpan secara aman di sisi server (tidak pernah dikirim ke browser). Digunakan untuk
                    notifikasi otomatis saat siswa hadir/terlambat, cek alpa 08:00, dan pengiriman rekap wali kelas.
                  </p>
                  <div className="relative">
                    <input
                      type={showFonnteToken ? 'text' : 'password'}
                      required
                      value={fonnteTokenInput}
                      onChange={(e) => setFonnteTokenInput(e.target.value)}
                      placeholder="Masukkan API Token Fonnte Anda"
                      className={`w-full pr-10 ${inputCls} font-mono`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowFonnteToken((v) => !v)}
                      aria-label={showFonnteToken ? 'Sembunyikan token' : 'Lihat token'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showFonnteToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={securityBusy}
                      className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50"
                    >
                      Simpan Token Fonnte
                    </button>
                    {setting?.Fonnte_Configured && (
                      <button
                        type="button"
                        disabled={securityBusy}
                        onClick={() => void handleClearFonnte()}
                        className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 disabled:opacity-50"
                      >
                        Hapus Token
                      </button>
                    )}
                  </div>
                </form>

                <div className={`${cardCls} space-y-4`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        Kirim WA Otomatis ke Orang Tua (Opsional)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Jika dinonaktifkan, presensi siswa tetap selesai secara instan dan orang tua menerima notifikasi instan di aplikasi PWA (serta Wali Kelas dapat mengirim WA manual menggunakan nomor pribadi).
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={setting?.Auto_WA_Presensi_Ortu === true}
                        onChange={async (e) => {
                          const val = e.target.checked;
                          try {
                            const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
                              method: 'PUT',
                              body: JSON.stringify({ Auto_WA_Presensi_Ortu: val }),
                            });
                            setSetting(updated);
                            setNotice({
                              type: 'ok',
                              text: val
                                ? 'Kirim WA otomatis ke orang tua diaktifkan.'
                                : 'Kirim WA otomatis ke orang tua dinonaktifkan (notifikasi via aplikasi PWA diutamakan).',
                            });
                          } catch (err) {
                            setNotice({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Gagal memperbarui pengaturan Auto WA.',
                            });
                          }
                        }}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-slate-600 peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>
                </div>

                <form onSubmit={handleTestWa} className={`${cardCls} space-y-3`}>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">Uji Kirim Pesan WhatsApp</h4>
                  <input
                    required
                    value={testWaHp}
                    onChange={(e) => setTestWaHp(e.target.value)}
                    placeholder="Nomor Tujuan (misal: 6281234567890)"
                    className={`w-full ${inputCls} font-mono`}
                  />
                  <textarea
                    rows={3}
                    required
                    value={testWaMsg}
                    onChange={(e) => setTestWaMsg(e.target.value)}
                    className={`w-full ${inputCls}`}
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <Send className="h-3.5 w-3.5" /> Kirim Tes WhatsApp
                  </button>
                </form>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Riwayat Pengiriman WhatsApp Fonnte
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Waktu</th>
                        <th className="px-4 py-2.5 font-semibold">Penerima</th>
                        <th className="px-4 py-2.5 font-semibold">Jenis</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 font-semibold">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {paginatedWaLogs.map((l, idx) => (
                        <tr key={`${l.ID}-${idx}`}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {l.Timestamp.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-100">
                            {l.Nama_Penerima} ({l.Target_HP})
                          </td>
                          <td className="px-4 py-2.5">{l.Jenis}</td>
                          <td className="px-4 py-2.5 font-semibold">{l.Status}</td>
                          <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-xs truncate">{l.Detail}</td>
                        </tr>
                      ))}
                      {waLogs.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                            Belum ada log notifikasi WhatsApp.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={safeWaLogsPage}
                  totalPages={waLogsTotalPages}
                  pageSize={syncLogPageSize}
                  totalItems={waLogs.length}
                  onPageChange={setSyncLogPage}
                  onPageSizeChange={(size) => {
                    setSyncLogPageSize(size);
                    setSyncLogPage(1);
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ROUTE 3: DEDICATED BACKUP, RESTORE, DATA PERCOBAAN & RESET DATA */}
      {activeTab === 'pengaturan-backup' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className={`${cardCls} space-y-4`}>
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Backup / Cadangkan Database Lengkap (13 Sheet)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unduh seluruh data Users, Users_Siswa, Users_Ortu, Users_Guru, Siswa, Guru, Kelas, Presensi, Izin, Setting Sekolah, Pelanggaran, Log_WA, dan Log_Aktivitas.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
                <p>
                  <strong>Ringkasan Data Saat Ini:</strong>
                </p>
                <p className="tabular-nums">
                  Users: <strong>{userList.length}</strong> &middot; Siswa: <strong>{siswaList.length}</strong> &middot; Guru:{' '}
                  <strong>{guruList.length}</strong> &middot; Kelas: <strong>{kelasList.length}</strong> &middot; Presensi:{' '}
                  <strong>{presensiList.length}</strong> &middot; Log WA: <strong>{waLogs.length}</strong> &middot; Log Aktivitas:{' '}
                  <strong>{activityLogs.length}</strong>
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={handleBackupDownload}
                  className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e] transition"
                >
                  <Download className="h-4 w-4 shrink-0" />
                  <span>Backup JSON Lengkap (.json)</span>
                </button>
                <button
                  type="button"
                  disabled={backupExcelBusy}
                  onClick={() => void handleBackupExcelDownload()}
                  className="inline-flex flex-1 min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition"
                >
                  <FileSpreadsheet className="h-4 w-4 shrink-0" />
                  <span>{backupExcelBusy ? 'Menyiapkan Excel...' : 'Backup Excel 13-Sheet (.xlsx)'}</span>
                </button>
              </div>
            </div>

            <div className={`${cardCls} space-y-4`}>
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Restore / Pulihkan Database dari File
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unggah file <code>.json</code> hasil Backup STAR atau file <code>.xlsx</code> 13-Sheet untuk memulihkan database.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Password Default Akun Baru (Opsional, min. 6 karakter untuk user baru dari Excel)
                </label>
                <div className="relative">
                  <input
                    type={showRestorePass ? 'text' : 'password'}
                    value={restoreDefaultPass}
                    onChange={(e) => setRestoreDefaultPass(e.target.value)}
                    placeholder="Kosongkan jika menggunakan hash bawaan / akun sudah ada"
                    className={`w-full pr-10 ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePass((v) => !v)}
                    aria-label={showRestorePass ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showRestorePass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-6 text-center hover:border-[#1E3A8A] dark:hover:border-[#D4AF37] transition">
                <FolderArchive className="h-8 w-8 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <span className="text-xs font-bold text-slate-800 dark:text-white">
                  {restoreBusy ? 'Memproses Restore Database...' : 'Pilih File Backup (.json atau .xlsx)'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Password Admin yang sudah ada tetap dilindungi aman saat restore.
                </span>
                <input
                  type="file"
                  accept=".json,.xlsx,.xls"
                  disabled={restoreBusy}
                  onChange={(e) => void handleRestoreFileUpload(e)}
                  className="hidden"
                />
              </label>

              {restoreResult && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 p-3 text-xs space-y-1">
                  <p className="font-bold text-emerald-800 dark:text-emerald-300">Ringkasan Data Terpulihkan:</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(restoreResult).map(([sheet, count]) => (
                      <span
                        key={sheet}
                        className="rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-200 tabular-nums"
                      >
                        {sheet}: {count}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <form onSubmit={handleSeedSample} className={`${cardCls} space-y-3`}>
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Data Percobaan (Data Sekolah Lengkap)
                </h4>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Membuat contoh data lengkap untuk <strong>Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, dan Log Notifikasi WA</strong> tanpa membuat akun pengguna. Gunakan tombol <strong>Generate Akun Massal</strong> di halaman Data Siswa / Data Guru untuk membuat akun login.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={sampleBusy}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition whitespace-nowrap"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{sampleBusy ? 'Memuat Data...' : 'Muat Data Percobaan'}</span>
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                <h4 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                  Reset Seluruh Data ke 0 / Default (Hanya Akun Admin Dipertahankan)
                </h4>
              </div>
              <p className="text-xs text-rose-800/80 dark:text-rose-200/80 leading-relaxed">
                Menghapus seluruh data Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, Log WA, serta{' '}
                <strong>seluruh akun pengguna selain Admin</strong> (Siswa, Ortu, Walas, Guru Mapel, WKS &amp; Kepsek ikut terhapus), lalu mengembalikan Pengaturan Sekolah ke awal dan menyinkronkannya ke Google Spreadsheet.
              </p>
              {!resetConfirmOpen ? (
                <button
                  type="button"
                  onClick={() => setResetConfirmOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Reset Seluruh Data ke 0 / Default</span>
                </button>
              ) : (
                <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                    Yakin ingin mereset seluruh data sekolah ke 0/default? Semua akun pengguna selain Admin (Siswa, Ortu, Walas, Guru Mapel, WKS, Kepsek) juga akan dihapus, hanya akun Admin yang dipertahankan.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={resetBusy}
                      onClick={() => void handleResetSchoolData()}
                      className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {resetBusy ? 'Mereset Data...' : 'Ya, Reset Sekarang'}
                    </button>
                    <button
                      type="button"
                      disabled={resetBusy}
                      onClick={() => setResetConfirmOpen(false)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ROUTE 4: DEDICATED MANAJEMEN USER & PENGATURAN HAK AKSES ROLE */}
      {activeTab === 'pengaturan-users' && (
        <div className="space-y-6">
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`}>
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Manajemen User (Tambah, Edit, Reset) &amp; Pengaturan Hak Akses 7 Role
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Kelola seluruh akun pengguna, edit peran/identitas, dan atur apa saja yang boleh dilakukan tiap role.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={generateUsersBusy}
                onClick={() => void handleBulkGenerateAllUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition"
              >
                <Users className="h-4 w-4" />
                <span>
                  {generateUsersBusy
                    ? 'Memproses Akun...'
                    : 'Generate Massal Akun (Siswa, Ortu, Walas, Mapel)'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('pengaturan-backup')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
              >
                <FolderArchive className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <span>Buka Backup &amp; Restore</span>
              </button>
            </div>
          </div>

          {/* Create New User */}
          <form onSubmit={handleAddUser} className={`${cardCls} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Buat Akun Pengguna Baru</h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Angka 0 di depan NISN dijaga otomatis (contoh: <code className="font-mono">0012345678</code> / <code className="font-mono">ortu_0012345678</code>). Password = Username memicu anjuran ganti sandi saat login awal.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6 items-stretch">
              <input
                required
                value={newUser.Username}
                onChange={(e) => setNewUser({ ...newUser, Username: e.target.value })}
                placeholder="Username (mis. 0012345678)"
                className={`w-full min-w-0 h-[38px] ${inputCls}`}
              />
              <div className="relative w-full min-w-0">
                <input
                  required
                  minLength={6}
                  type={showNewUserPass ? 'text' : 'password'}
                  value={newUser.Password}
                  onChange={(e) => setNewUser({ ...newUser, Password: e.target.value })}
                  placeholder="Password (min 6)"
                  className={`w-full min-w-0 h-[38px] pr-9 ${inputCls}`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewUserPass((v) => !v)}
                  aria-label={showNewUserPass ? 'Sembunyikan password' : 'Lihat password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showNewUserPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <select
                value={newUser.Role}
                onChange={(e) => setNewUser({ ...newUser, Role: e.target.value as UserRole })}
                className={`w-full min-w-0 h-[38px] ${inputCls}`}
              >
                <option value="Admin">Admin (TU/Operator)</option>
                <option value="Kepsek">Kepala Sekolah</option>
                <option value="WKS">WKS Kesiswaan</option>
                <option value="Walas">Wali Kelas</option>
                <option value="Guru_Mapel">Guru Mapel</option>
                <option value="Siswa">Siswa</option>
                <option value="Ortu">Orang Tua</option>
              </select>
              <input
                value={newUser.NISN_NIP_Terkait}
                onChange={(e) => setNewUser({ ...newUser, NISN_NIP_Terkait: e.target.value })}
                placeholder="NISN / NIP (mis. 0012345678)"
                className={`w-full min-w-0 h-[38px] ${inputCls}`}
              />
              <input
                required
                value={newUser.Nama_Lengkap}
                onChange={(e) => setNewUser({ ...newUser, Nama_Lengkap: e.target.value })}
                placeholder="Nama Lengkap"
                className={`w-full min-w-0 h-[38px] ${inputCls}`}
              />
              <button
                type="submit"
                className="w-full min-w-0 h-[38px] inline-flex items-center justify-center rounded-xl bg-[#1E3A8A] px-4 text-xs font-semibold text-white hover:bg-[#172e6e] transition"
              >
                Tambah User
              </button>
            </div>
          </form>

          {/* Global Edit User & Reset Password rendered as overlay modals below */}

          {/* Category Tabs: Pisahkan Admin & Guru, User Siswa, dan User Orang Tua */}
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
            {[
              {
                id: 'staff' as const,
                label: 'Admin, Guru & Pimpinan',
                count: userCategoryCounts.staff,
                icon: ShieldCheck,
              },
              {
                id: 'siswa' as const,
                label: 'User Siswa',
                count: userCategoryCounts.siswa,
                icon: GraduationCap,
              },
              {
                id: 'ortu' as const,
                label: 'User Orang Tua',
                count: userCategoryCounts.ortu,
                icon: Users,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = userTableCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setUserTableCategory(tab.id);
                    setUserRoleFilter('ALL');
                    setUserKelasFilter('ALL');
                    setSelectedUserIds([]);
                    setUsersPage(1);
                  }}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap ${
                    active
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex items-center justify-center rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white dark:bg-[#11295B]/15 dark:text-[#11295B]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* User Search, Filter, Sort & Table */}
          <div className={`${cardCls} space-y-3`}>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12 items-center">
              <div className="relative lg:col-span-4 min-w-0">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder={
                    userTableCategory === 'staff'
                      ? 'Cari Username, Nama Guru/Staf, atau NIP...'
                      : userTableCategory === 'siswa'
                      ? 'Cari Username, Nama Siswa, NISN, atau Kelas...'
                      : 'Cari Username, Nama Orang Tua, NISN Anak, atau Kelas...'
                  }
                  className={`w-full h-[38px] pl-9 ${inputCls}`}
                />
              </div>
              <div className="lg:col-span-3 min-w-0">
                {userTableCategory === 'staff' ? (
                  <select
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value as 'ALL' | UserRole)}
                    aria-label="Filter Role Akun"
                    className={`w-full h-[38px] ${inputCls}`}
                  >
                    <option value="ALL">Semua Role Staf ({userCategoryCounts.staff})</option>
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>
                        Role: {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={userKelasFilter}
                    onChange={(e) => setUserKelasFilter(e.target.value)}
                    aria-label="Filter Kelas"
                    className={`w-full h-[38px] ${inputCls}`}
                  >
                    <option value="ALL">Semua Kelas</option>
                    {userKelasOptions.map((kls) => (
                      <option key={kls} value={kls}>
                        Kelas: {kls}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="lg:col-span-2 min-w-0">
                <select
                  value={userPassStatusFilter}
                  onChange={(e) => setUserPassStatusFilter(e.target.value as 'ALL' | 'INITIAL' | 'CUSTOM')}
                  aria-label="Filter Status Password"
                  className={`w-full h-[38px] ${inputCls}`}
                >
                  <option value="ALL">Semua Status Sandi</option>
                  <option value="INITIAL">Password Awal (Belum Ubah)</option>
                  <option value="CUSTOM">Sandi Sudah Diubah</option>
                </select>
              </div>
              <div className="lg:col-span-3 flex flex-wrap items-center gap-2">
                <select
                  value={userSort.field}
                  onChange={(e) =>
                    setUserSort((prev) => ({
                      ...prev,
                      field: e.target.value as 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait',
                    }))
                  }
                  aria-label="Urutkan Akun"
                  className={`flex-1 min-w-0 h-[38px] ${inputCls}`}
                >
                  <option value="Role">Urut: Role</option>
                  <option value="Username">Urut: Username</option>
                  <option value="Nama_Lengkap">Urut: Nama</option>
                  <option value="NISN_NIP_Terkait">Urut: NISN/NIP</option>
                </select>
                <button
                  type="button"
                  onClick={() =>
                    setUserSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                  }
                  className="inline-flex h-[38px] items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {userSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                  <span>{userSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
                </button>
                {(userQuery || userRoleFilter !== 'ALL' || userKelasFilter !== 'ALL' || userPassStatusFilter !== 'ALL') && (
                  <button
                    type="button"
                    onClick={() => {
                      setUserQuery('');
                      setUserRoleFilter('ALL');
                      setUserKelasFilter('ALL');
                      setUserPassStatusFilter('ALL');
                    }}
                    className="inline-flex h-[38px] items-center rounded-xl border border-slate-300 dark:border-slate-700 px-3 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              Menampilkan {sortedFilteredUsers.length} dari{' '}
              {userTableCategory === 'staff'
                ? `${userCategoryCounts.staff} akun Admin & Guru`
                : userTableCategory === 'siswa'
                ? `${userCategoryCounts.siswa} akun Siswa`
                : `${userCategoryCounts.ortu} akun Orang Tua`}{' '}
              (Total seluruh user: {userList.length}).
            </p>
          </div>

          {/* Bulk Action Toolbar for Master Users */}
          {selectedUserIds.length > 0 && (
            <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center rounded-lg bg-[#1E3A8A] px-2 py-1 text-xs font-bold text-white">
                  {selectedUserIds.length} Terpilih
                </span>
                <span className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                  Aksi massal untuk akun terpilih:
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {userTableCategory === 'staff' && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={bulkUserRole}
                      onChange={(e) => setBulkUserRole(e.target.value as UserRole)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="">-- Ubah Role --</option>
                      {STAFF_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!bulkUserRole}
                      onClick={() =>
                        void handleBulkUpdateUsers(
                          selectedUserIds,
                          { Role: bulkUserRole as UserRole },
                          () => {
                            setSelectedUserIds([]);
                            setBulkUserRole('');
                          }
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
                    >
                      <span>Ubah Role</span>
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-1.5">
                  <input
                    type="password"
                    placeholder="Password baru (min 6)..."
                    value={bulkUserPass}
                    onChange={(e) => setBulkUserPass(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={bulkUserPass.length < 6}
                    onClick={() =>
                      void handleBulkUpdateUsers(
                        selectedUserIds,
                        { newPassword: bulkUserPass },
                        () => {
                          setSelectedUserIds([]);
                          setBulkUserPass('');
                        }
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>Reset Password</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetIds = [...selectedUserIds];
                    setConfirmDialog({
                      title: 'Hapus Massal Akun Pengguna',
                      message: `Yakin ingin menghapus ${targetIds.length} akun pengguna terpilih?`,
                      confirmLabel: `Ya, Hapus ${targetIds.length} Akun`,
                      onConfirm: () => handleBulkDeleteUsers(targetIds, () => setSelectedUserIds([])),
                    });
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 transition"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Massal</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUserIds([])}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                >
                  Batal
                </button>
              </div>
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-3 w-10">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua pengguna"
                        checked={
                          sortedFilteredUsers.length > 0 &&
                          sortedFilteredUsers.every((u) => selectedUserIds.includes(u.Username))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedUserIds(sortedFilteredUsers.map((u) => u.Username));
                          } else {
                            setSelectedUserIds([]);
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                    </th>
                    {[
                      { key: 'Username' as const, label: 'Username' },
                      { key: 'Nama_Lengkap' as const, label: 'Nama Lengkap' },
                      { key: 'Role' as const, label: 'Role' },
                      {
                        key: 'NISN_NIP_Terkait' as const,
                        label: userTableCategory === 'staff' ? 'NIP / ID' : 'NISN Terkait',
                      },
                    ].map((col) => (
                      <th key={col.key} className="px-4 py-3 font-semibold whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setUserSort((prev) => ({
                              field: col.key,
                              dir: prev.field === col.key && prev.dir === 'asc' ? 'desc' : 'asc',
                            }))
                          }
                          className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                        >
                          <span>{col.label}</span>
                          <ArrowUpDown className="h-3 w-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                    {userTableCategory !== 'staff' && (
                      <th className="px-4 py-3 font-semibold whitespace-nowrap">Kelas</th>
                    )}
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">No. HP</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Status Sandi</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedUsers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={userTableCategory === 'staff' ? 8 : 9}
                        className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        Tidak ada akun{' '}
                        {userTableCategory === 'staff'
                          ? 'Admin & Guru'
                          : userTableCategory === 'siswa'
                          ? 'Siswa'
                          : 'Orang Tua'}{' '}
                        yang sesuai dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    paginatedUsers.map((u, idx) => {
                      const checked = selectedUserIds.includes(u.Username);
                      const linkedKey = String(u.NISN_NIP_Terkait || '').trim();
                      const linkedSiswa =
                        userTableCategory !== 'staff'
                          ? siswaByNisnMap.get(formatNisn(linkedKey) || linkedKey)
                          : undefined;
                      return (
                        <tr
                          key={`${u.Username}-${idx}`}
                          className={`transition ${checked ? 'bg-blue-50/50 dark:bg-blue-950/30' : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'}`}
                        >
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedUserIds((prev) => [...prev, u.Username]);
                                } else {
                                  setSelectedUserIds((prev) => prev.filter((id) => id !== u.Username));
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                            />
                          </td>
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {u.Username}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{u.Nama_Lengkap}</td>
                          <td className="px-4 py-3 font-semibold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">
                            {u.Role}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.NISN_NIP_Terkait || '-'}</td>
                          {userTableCategory !== 'staff' && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                {linkedSiswa?.Kelas || '-'}
                              </span>
                            </td>
                          )}
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.No_HP || '-'}</td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {u.Must_Change_Password ? (
                              <span className="inline-flex rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                Password Awal
                              </span>
                            ) : (
                              <span className="inline-flex rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                Sudah Diubah
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                            {user?.Role === 'Admin' && (
                              <button
                                type="button"
                                disabled={
                                  impersonatingUsername === u.Username ||
                                  u.Username.toLowerCase() === user.Username.toLowerCase()
                                }
                                onClick={() => void handleImpersonateUser(u)}
                                title={`Masuk langsung ke akun ${u.Username}`}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <LogIn className="h-3.5 w-3.5" />
                                <span>{impersonatingUsername === u.Username ? 'Masuk...' : 'Login'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEditUserTarget({
                                  Username: u.Username,
                                  Nama_Lengkap: u.Nama_Lengkap,
                                  Role: u.Role,
                                  NISN_NIP_Terkait: u.NISN_NIP_Terkait || '',
                                  No_HP: u.No_HP || '',
                                  NewPassword: '',
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" /> Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setResetTarget({ username: u.Username, password: '' })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="h-3.5 w-3.5" /> Reset
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDialog({
                                  title: 'Hapus Akun Pengguna',
                                  message: `Yakin ingin menghapus akun "${u.Username}" (${u.Nama_Lengkap})?`,
                                  confirmLabel: 'Ya, Hapus Akun',
                                  onConfirm: async () => {
                                    await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                                    setSelectedUserIds((prev) => prev.filter((id) => id !== u.Username));
                                    setNotice({ type: 'ok', text: `Akun ${u.Username} berhasil dihapus.` });
                                    await loadAll();
                                  },
                                })
                              }
                              className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              aria-label={`Hapus ${u.Username}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeUsersPage}
              totalPages={usersTotalPages}
              pageSize={usersPageSize}
              totalItems={sortedFilteredUsers.length}
              onPageChange={setUsersPage}
              onPageSizeChange={setUsersPageSize}
            />
          </div>

          {/* Pengaturan Hak Akses Per Role (Matriks RBAC) */}
          <div className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pengaturan Hak Akses Setiap Role (Bisa Melakukan Apa Saja)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih Role di bawah lalu centang kapabilitas fitur yang diizinkan untuk peran tersebut.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleResetRolePermissionsDefault}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Reset Default
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveRolePermissions()}
                  className="rounded-xl bg-[#1E3A8A] dark:bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-white dark:text-[#11295B] hover:bg-[#172e6e] transition"
                >
                  Simpan Hak Akses Role
                </button>
              </div>
            </div>

            {/* Role Pills Selector */}
            <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
              {ALL_ROLES.map((r) => {
                const count = (rolePermsDraft[r] || []).length;
                const active = selectedPermRole === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setSelectedPermRole(r)}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap ${
                      active
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{r}</span>
                    <span className="font-mono text-[11px] opacity-80 tabular-nums">({count})</span>
                  </button>
                );
              })}
            </div>

            {/* Permission Checkboxes Grid for Selected Role */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {PERMISSION_CATALOG.map((perm) => {
                const checked = (rolePermsDraft[selectedPermRole] || []).includes(perm.key);
                const locked =
                  selectedPermRole === 'Admin' &&
                  (perm.key === 'manage_users' || perm.key === 'manage_settings');
                return (
                  <label
                    key={perm.key}
                    className={`flex items-start gap-3 rounded-xl border p-3 text-xs cursor-pointer transition ${
                      checked
                        ? 'border-[#1E3A8A]/40 dark:border-[#D4AF37]/50 bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40'
                    } ${locked ? 'opacity-75 cursor-not-allowed' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={locked}
                      onChange={() => handleToggleRolePermission(selectedPermRole, perm.key)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white">{perm.label}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                        {perm.description}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {editPresensiTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditKehadiran}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Kehadiran Siswa (Admin)</h3>
                <p className="text-[11px] text-[#FCD34D]">
                  {editPresensiTarget.Nama} ({editPresensiTarget.Kelas}) · {editPresensiTarget.Tanggal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditPresensiTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status Kehadiran
                </label>
                <select
                  value={editPresensiTarget.Status}
                  onChange={(e) =>
                    setEditPresensiTarget({
                      ...editPresensiTarget,
                      Status: e.target.value as AttendanceStatus,
                    })
                  }
                  className={`w-full ${inputCls}`}
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Masuk (HH:MM / -)
                  </label>
                  <input
                    value={editPresensiTarget.Jam_Masuk}
                    onChange={(e) =>
                      setEditPresensiTarget({ ...editPresensiTarget, Jam_Masuk: e.target.value })
                    }
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Pulang (HH:MM / -)
                  </label>
                  <input
                    value={editPresensiTarget.Jam_Pulang}
                    onChange={(e) =>
                      setEditPresensiTarget({ ...editPresensiTarget, Jam_Pulang: e.target.value })
                    }
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Metode / Keterangan
                </label>
                <input
                  value={editPresensiTarget.Metode}
                  onChange={(e) =>
                    setEditPresensiTarget({ ...editPresensiTarget, Metode: e.target.value })
                  }
                  className={`w-full ${inputCls}`}
                />
              </div>
              {editPresensiTarget.Status === 'Terlambat' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Keterlambatan
                  </label>
                  <input
                    value={editPresensiTarget.Alasan_Terlambat || ''}
                    onChange={(e) =>
                      setEditPresensiTarget({
                        ...editPresensiTarget,
                        Alasan_Terlambat: e.target.value,
                      })
                    }
                    placeholder="Contoh: Macet, hujan, kendala transportasi..."
                    className={`w-full ${inputCls}`}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditPresensiTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editPresensiBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editPresensiBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT SISWA */}
      {editSiswaTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditSiswa}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Data Siswa</h3>
                <p className="text-[11px] text-[#FCD34D] font-mono">NISN Awal: {editSiswaTarget.originalNisn}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditSiswaTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">NISN (10 digit)</label>
                <input
                  required
                  maxLength={10}
                  value={editSiswaTarget.NISN}
                  onChange={(e) =>
                    setEditSiswaTarget({
                      ...editSiswaTarget,
                      NISN: e.target.value.replace(/\D/g, '').slice(0, 10),
                    })
                  }
                  className={`w-full ${inputCls} font-mono`}
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  required
                  value={editSiswaTarget.Nama}
                  onChange={(e) => setEditSiswaTarget({ ...editSiswaTarget, Nama: e.target.value })}
                  className={`w-full ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Kelas</label>
                  <input
                    required
                    value={editSiswaTarget.Kelas}
                    onChange={(e) => setEditSiswaTarget({ ...editSiswaTarget, Kelas: e.target.value })}
                    className={`w-full ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">WA Orang Tua</label>
                  <input
                    value={editSiswaTarget.No_HP_Ortu}
                    onChange={(e) => setEditSiswaTarget({ ...editSiswaTarget, No_HP_Ortu: e.target.value })}
                    placeholder="628..."
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditSiswaTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editSiswaBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editSiswaBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT GURU */}
      {editGuruTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditGuru}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Data Guru &amp; Wali Kelas</h3>
                <p className="text-[11px] text-[#FCD34D]">{editGuruTarget.Nama_Guru}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditGuruTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">NIP (Opsional)</label>
                  <input
                    value={editGuruTarget.NIP}
                    onChange={(e) => setEditGuruTarget({ ...editGuruTarget, NIP: e.target.value })}
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Jabatan</label>
                  <select
                    value={editGuruTarget.Role_Guru}
                    onChange={(e) =>
                      setEditGuruTarget({ ...editGuruTarget, Role_Guru: e.target.value as GuruRole })
                    }
                    className={`w-full ${inputCls}`}
                  >
                    <option value="Walas">Wali Kelas</option>
                    <option value="WKS">WKS Kesiswaan</option>
                    <option value="Kepsek">Kepala Sekolah</option>
                    <option value="Mapel">Guru Mapel</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Nama Guru &amp; Gelar
                </label>
                <input
                  required
                  value={editGuruTarget.Nama_Guru}
                  onChange={(e) => setEditGuruTarget({ ...editGuruTarget, Nama_Guru: e.target.value })}
                  className={`w-full ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Kelas Wali</label>
                  <input
                    value={editGuruTarget.Kelas_Wali}
                    onChange={(e) => setEditGuruTarget({ ...editGuruTarget, Kelas_Wali: e.target.value })}
                    placeholder="Mis. X.A"
                    className={`w-full ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Mata Pelajaran</label>
                  <input
                    value={editGuruTarget.Mata_Pelajaran}
                    onChange={(e) =>
                      setEditGuruTarget({ ...editGuruTarget, Mata_Pelajaran: e.target.value })
                    }
                    className={`w-full ${inputCls}`}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  No. HP / WhatsApp Guru
                </label>
                <input
                  value={editGuruTarget.No_HP_Guru}
                  onChange={(e) => setEditGuruTarget({ ...editGuruTarget, No_HP_Guru: e.target.value })}
                  placeholder="628..."
                  className={`w-full ${inputCls} font-mono`}
                />
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <SignatureBuilder
                  compact
                  roleLabel={
                    editGuruTarget.Role_Guru === 'Kepsek'
                      ? 'Kepala Sekolah'
                      : editGuruTarget.Role_Guru === 'WKS'
                        ? 'Wakil Kepala Sekolah'
                        : editGuruTarget.Role_Guru === 'Walas'
                          ? `Wali Kelas (${editGuruTarget.Kelas_Wali || '-'})`
                          : 'Guru Mapel'
                  }
                  nama={editGuruTarget.Nama_Guru}
                  nip={editGuruTarget.NIP}
                  ttdMode={editGuruTarget.TTD_Mode}
                  ttdImageUrl={editGuruTarget.TTD_Image_URL}
                  onChange={(next) =>
                    setEditGuruTarget({
                      ...editGuruTarget,
                      TTD_Mode: next.TTD_Mode,
                      TTD_Image_URL: next.TTD_Image_URL,
                    })
                  }
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditGuruTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editGuruBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editGuruBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ATUR TTD BARCODE / GAMBAR TTD & PRATINJAU */}
      <SignatureModal
        open={Boolean(signatureModalTarget)}
        title={`Tanda Tangan Digital: ${signatureModalTarget?.nama || ''}`}
        subtitle={signatureModalTarget?.roleLabel}
        roleLabel={signatureModalTarget?.roleLabel || 'Pejabat Sekolah'}
        nama={signatureModalTarget?.nama || ''}
        nip={signatureModalTarget?.nip || ''}
        initialMode={signatureModalTarget?.mode || 'barcode'}
        initialImageUrl={signatureModalTarget?.imageUrl || ''}
        saving={signatureSaving}
        onClose={() => setSignatureModalTarget(null)}
        onSave={handleSaveSignatureModal}
      />

      {/* MODAL: EDIT KELAS */}
      {editKelasTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditKelas}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Data Kelas</h3>
                <p className="text-[11px] text-[#FCD34D]">Kelas Awal: {editKelasTarget.originalName}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditKelasTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Nama Kelas</label>
                  <input
                    required
                    value={editKelasTarget.Nama_Kelas}
                    onChange={(e) => setEditKelasTarget({ ...editKelasTarget, Nama_Kelas: e.target.value })}
                    className={`w-full ${inputCls}`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Tingkat</label>
                  <select
                    value={editKelasTarget.Tingkat}
                    onChange={(e) => setEditKelasTarget({ ...editKelasTarget, Tingkat: e.target.value })}
                    className={`w-full ${inputCls}`}
                  >
                    <option value="X">Tingkat X</option>
                    <option value="XI">Tingkat XI</option>
                    <option value="XII">Tingkat XII</option>
                    <option value="Umum">Umum</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Wali Kelas</label>
                <select
                  value={editKelasTarget.Wali_Kelas_NIP}
                  onChange={(e) =>
                    setEditKelasTarget({ ...editKelasTarget, Wali_Kelas_NIP: e.target.value })
                  }
                  className={`w-full ${inputCls}`}
                >
                  <option value="">-- Belum ditetapkan --</option>
                  {guruList.map((g, idx) => {
                    const val = g.NIP?.trim() || g.Nama_Guru.trim();
                    return (
                      <option key={`${getGuruId(g)}-${idx}`} value={val}>
                        {g.NIP?.trim() ? `${g.Nama_Guru} (${g.NIP})` : g.Nama_Guru}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Kapasitas Siswa</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={editKelasTarget.Kapasitas}
                  onChange={(e) =>
                    setEditKelasTarget({
                      ...editKelasTarget,
                      Kapasitas: Number(e.target.value) || 36,
                    })
                  }
                  className={`w-full ${inputCls} font-mono tabular-nums`}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditKelasTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editKelasBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editKelasBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT USER GLOBAL (Berfungsi dari tab Siswa, Guru & Pengaturan User) */}
      {editUserTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditUser}
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Data Akun Pengguna</h3>
                <p className="text-[11px] text-[#FCD34D] font-mono">Username: {editUserTarget.Username}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditUserTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Nama Lengkap</label>
                <input
                  required
                  value={editUserTarget.Nama_Lengkap}
                  onChange={(e) => setEditUserTarget({ ...editUserTarget, Nama_Lengkap: e.target.value })}
                  className={`w-full ${inputCls}`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Role</label>
                  <select
                    value={editUserTarget.Role}
                    onChange={(e) => setEditUserTarget({ ...editUserTarget, Role: e.target.value as UserRole })}
                    className={`w-full ${inputCls}`}
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    NISN / NIP Terkait
                  </label>
                  <input
                    value={editUserTarget.NISN_NIP_Terkait}
                    onChange={(e) =>
                      setEditUserTarget({ ...editUserTarget, NISN_NIP_Terkait: e.target.value })
                    }
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    No. HP / WhatsApp
                  </label>
                  <input
                    value={editUserTarget.No_HP}
                    onChange={(e) => setEditUserTarget({ ...editUserTarget, No_HP: e.target.value })}
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Password Baru (Opsional, min 6)
                  </label>
                  <div className="relative">
                    <input
                      type={showEditUserPass ? 'text' : 'password'}
                      value={editUserTarget.NewPassword}
                      onChange={(e) => setEditUserTarget({ ...editUserTarget, NewPassword: e.target.value })}
                      placeholder="Kosongkan jika tetap"
                      className={`w-full pr-9 ${inputCls}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditUserPass((v) => !v)}
                      aria-label={showEditUserPass ? 'Sembunyikan password' : 'Lihat password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showEditUserPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditUserTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e]"
                >
                  Simpan Perubahan User
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: RESET PASSWORD GLOBAL */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Reset Password Akun</h3>
                <p className="text-[11px] text-[#FCD34D] font-mono">Username: {resetTarget.username}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setShowResetPassword(false);
                }}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Password Baru (Minimal 6 karakter)
                </label>
                <div className="relative">
                  <input
                    type={showResetPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={resetTarget.password}
                    onChange={(e) => setResetTarget({ ...resetTarget, password: e.target.value })}
                    placeholder="Masukkan password baru..."
                    className={`w-full pr-10 ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetPassword((v) => !v)}
                    aria-label={showResetPassword ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetTarget(null);
                    setShowResetPassword(false);
                  }}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e]"
                >
                  Simpan Password
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: KONFIRMASI HAPUS (Pengganti window.confirm) */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between bg-rose-700 px-5 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <Trash2 className="h-4 w-4" />
                <h3 className="text-sm font-bold">{confirmDialog.title}</h3>
              </div>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmDialog(null)}
                className="rounded-lg p-1 text-rose-100 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{confirmDialog.message}</p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={confirmBusy}
                  onClick={() => setConfirmDialog(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={confirmBusy}
                  onClick={async () => {
                    setConfirmBusy(true);
                    try {
                      await confirmDialog.onConfirm();
                      setConfirmDialog(null);
                    } catch (err) {
                      setNotice({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Gagal menjalankan tindakan hapus.',
                      });
                      setConfirmDialog(null);
                    } finally {
                      setConfirmBusy(false);
                    }
                  }}
                  className="rounded-xl bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  {confirmBusy ? 'Menghapus...' : confirmDialog.confirmLabel || 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

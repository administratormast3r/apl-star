import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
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
  FolderArchive,
  Image as ImageIcon,
  KeyRound,
  MessageSquare,
  Plus,
  QrCode,
  RotateCcw,
  ScanFace,
  School,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FULL_GOOGLE_APPS_SCRIPT } from '../../lib/apps-script-source';
import {
  exportGuruTemplateExcel,
  exportKartuSiswaMassalPDF,
  exportKelasTemplateExcel,
  parseDatabaseExcelWorkbook,
} from '../../lib/export-utils';
import { averageFaceDescriptors, getFaceDescriptor, loadFaceModels } from '../../lib/face-recognition';
import { sendWhatsAppViaServer } from '../../lib/fonnte';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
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
  type UserRole,
  type WeeklyChartDay,
  type WhatsAppLog,
} from '../../types/star';
import { SchoolBanner } from '../ui/SchoolBanner';
import { SchoolGeofenceMap } from '../ui/SchoolGeofenceMap';
import { WeeklyAttendanceChart } from '../ui/WeeklyAttendanceChart';

interface AdminDashboardProps {
  activeTab: string;
  onOpenDocs: () => void;
  onNavigate?: (tabId: string) => void;
}

type SheetSectionTab = 'koneksi' | 'fonnte';

const ALL_ROLES: UserRole[] = ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'];

const DEFAULT_LOGO_PREVIEW = '/assets/aistudio/Gemini_Generated_Image_grui3grui3grui3g_b56b68ad.jpg';
const DEFAULT_BANNER_PREVIEW = '/src/assets/images/school_banner_tarakanita_1796395716030.jpg';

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
  const { apiFetch, token, user, refreshMe, refreshAuthStatus, triggerSync, syncBusy } = useAuth();

  const sheetSectionKey = `star_sheet_section_${user?.Username || 'admin'}`;
  const [sheetSection, setSheetSection] = useState<SheetSectionTab>(() => {
    try {
      const saved = localStorage.getItem(sheetSectionKey) as SheetSectionTab | null;
      if (saved && ['koneksi', 'fonnte'].includes(saved)) {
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
  const [setting, setSetting] = useState<SheetSettingSekolah | null>(null);
  const [rolePermsDraft, setRolePermsDraft] = useState<Record<UserRole, PermissionKey[]>>(DEFAULT_ROLE_PERMISSIONS);
  const [selectedPermRole, setSelectedPermRole] = useState<UserRole>('Walas');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Forms state
  const [samplePass, setSamplePass] = useState('');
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
  });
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
    field: 'NISN' | 'Nama' | 'Kelas' | 'Face';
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

  const [userQuery, setUserQuery] = useState('');
  const [userSort, setUserSort] = useState<{
    field: 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait';
    dir: 'asc' | 'desc';
  }>({ field: 'Role', dir: 'asc' });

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
  const [showSamplePass, setShowSamplePass] = useState(false);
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

  // 3-Angle Face Enrollment Modal State
  const [enrollSiswa, setEnrollSiswa] = useState<SheetSiswa | null>(null);
  const [angleDescriptors, setAngleDescriptors] = useState<Array<number[] | null>>([null, null, null]);
  const [anglePreviews, setAnglePreviews] = useState<Array<string>>(['', '', '']);
  const [enrollingBusy, setEnrollingBusy] = useState(false);

  // Fonnte & Server Security Settings State
  const [fonnteTokenInput, setFonnteTokenInput] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);
  const [testWaHp, setTestWaHp] = useState('');
  const [testWaMsg, setTestWaMsg] = useState(
    'Uji koneksi WhatsApp STAR - Kedisiplinan yang Terdata dengan Presisi.'
  );

  // Dashboard Attendance Table Filters & Edit Modal State
  const todayISO = new Date().toISOString().slice(0, 10);
  const [presensiQuery, setPresensiQuery] = useState('');
  const [presensiKelasFilter, setPresensiKelasFilter] = useState('ALL');
  const [presensiStatusFilter, setPresensiStatusFilter] = useState('ALL');
  const [presensiDateFilter, setPresensiDateFilter] = useState('');
  const [editPresensiTarget, setEditPresensiTarget] = useState<{
    ID: string;
    Nama: string;
    Kelas: string;
    Tanggal: string;
    Status: AttendanceStatus;
    Jam_Masuk: string;
    Jam_Pulang: string;
    Metode: string;
  } | null>(null);
  const [editPresensiBusy, setEditPresensiBusy] = useState(false);

  // Backup & Restore + Google Apps Script Viewer State
  const [restoreDefaultPass, setRestoreDefaultPass] = useState('');
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [restoreResult, setRestoreResult] = useState<Record<string, number> | null>(null);
  const [showBackupScript, setShowBackupScript] = useState(true);
  const [copiedScript, setCopiedScript] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [sum, sis, gur, kls, pres, usr, setg, logs] = await Promise.all([
        apiFetch<typeof summary>('/api/dashboard/summary'),
        apiFetch<SheetSiswa[]>('/api/siswa'),
        apiFetch<SheetGuru[]>('/api/guru'),
        apiFetch<SheetKelas[]>('/api/kelas'),
        apiFetch<SheetPresensi[]>('/api/presensi'),
        apiFetch<PublicUser[]>('/api/users'),
        apiFetch<SheetSettingSekolah>('/api/settings'),
        apiFetch<WhatsAppLog[]>('/api/notifications/logs'),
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
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data.' });
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSeedSample = async (e: React.FormEvent) => {
    e.preventDefault();
    setSampleBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/admin/seed-sample', {
        method: 'POST',
        body: JSON.stringify({ samplePassword: samplePass }),
      });
      setNotice({ type: 'ok', text: res.message });
      setSamplePass('');
      await loadAll();
      await refreshMe();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data percobaan.' });
    } finally {
      setSampleBusy(false);
    }
  };

  const handleResetSchoolData = async () => {
    setResetBusy(true);
    try {
      const res = await apiFetch<{ message: string; settings?: SheetSettingSekolah }>('/api/admin/reset-data', {
        method: 'POST',
        body: JSON.stringify({ confirmReset: true }),
      });
      if (res.settings) setSetting(res.settings);
      setResetConfirmOpen(false);
      setNotice({ type: 'ok', text: res.message });
      await loadAll();
      await refreshMe();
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
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      const mapped = rows.map((r) => ({
        NISN: String(r.NISN ?? r.nisn ?? '').trim(),
        Nama: String(r.Nama ?? r.nama ?? '').trim(),
        Kelas: String(r.Kelas ?? r.kelas ?? '').trim(),
        No_HP_Ortu: String(r.No_HP_Ortu ?? r.no_hp_ortu ?? '').trim(),
      }));
      const res = await apiFetch<{ added: number; updated: number }>('/api/siswa/bulk', {
        method: 'POST',
        body: JSON.stringify({ rows: mapped }),
      });
      setNotice({
        type: 'ok',
        text: `Import Excel selesai: ${res.added} siswa baru, ${res.updated} diperbarui.`,
      });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membaca file Excel.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleDownloadSiswaTemplate = () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['NISN', 'Nama', 'Kelas', 'No_HP_Ortu'],
      ['0079990001', 'Contoh Siswa Satu', 'X.A', '6281234567890'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
    XLSX.writeFile(wb, 'Template_Import_Siswa_STAR.xlsx');
  };

  const handleAngleUpload = async (angleIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEnrollingBusy(true);
    try {
      await loadFaceModels();
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Gambar gagal dimuat.'));
        img.src = objectUrl;
      });
      const det = await getFaceDescriptor(img);
      if (!det) {
        setNotice({ type: 'err', text: `Wajah tidak terdeteksi pada foto sudut ${angleIdx + 1}.` });
        return;
      }
      const cvs = document.createElement('canvas');
      cvs.width = 240;
      cvs.height = 240;
      const ctx = cvs.getContext('2d');
      ctx?.drawImage(img, 0, 0, 240, 240);
      const dataUrl = cvs.toDataURL('image/jpeg', 0.75);

      setAngleDescriptors((prev) => {
        const next = [...prev];
        next[angleIdx] = det.descriptor;
        return next;
      });
      setAnglePreviews((prev) => {
        const next = [...prev];
        next[angleIdx] = dataUrl;
        return next;
      });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memproses foto wajah.' });
    } finally {
      setEnrollingBusy(false);
      e.target.value = '';
    }
  };

  const handleSaveFaceEnrollment = async () => {
    if (!enrollSiswa) return;
    const valid = angleDescriptors.filter((d): d is number[] => Array.isArray(d));
    if (valid.length === 0) {
      setNotice({ type: 'err', text: 'Unggah minimal 1 foto wajah (disarankan 3 sudut berbeda).' });
      return;
    }
    const averaged = averageFaceDescriptors(valid);
    try {
      await apiFetch(`/api/siswa/${enrollSiswa.NISN}/face`, {
        method: 'PUT',
        body: JSON.stringify({
          descriptorJson: JSON.stringify(averaged),
          fotoWajahUrl: anglePreviews.find(Boolean) || '',
        }),
      });
      setNotice({
        type: 'ok',
        text: `Enrollment wajah ${enrollSiswa.Nama} berhasil disimpan (${valid.length} sudut).`,
      });
      setEnrollSiswa(null);
      setAngleDescriptors([null, null, null]);
      setAnglePreviews(['', '', '']);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan deskriptor wajah.' });
    }
  };

  const handleAddGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/guru', { method: 'POST', body: JSON.stringify(newGuru) });
      setNotice({ type: 'ok', text: `Guru ${newGuru.Nama_Guru} berhasil disimpan.` });
      setNewGuru({ NIP: '', Nama_Guru: '', Role_Guru: 'Walas', Kelas_Wali: '', Mata_Pelajaran: '', No_HP_Guru: '' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan guru.' });
    }
  };

  const handleImportGuruExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
      const mapped = rows.map((r) => ({
        NIP: String(r.NIP ?? r.nip ?? '').trim(),
        Nama_Guru: String(r.Nama_Guru ?? r.nama_guru ?? r.Nama ?? '').trim(),
        Role_Guru: String(r.Role_Guru ?? r.role_guru ?? r.Jabatan ?? 'Mapel').trim(),
        Kelas_Wali: String(r.Kelas_Wali ?? r.kelas_wali ?? '').trim(),
        Mata_Pelajaran: String(r.Mata_Pelajaran ?? r.mata_pelajaran ?? r.Mapel ?? '').trim(),
        No_HP_Guru: String(r.No_HP_Guru ?? r.no_hp_guru ?? r.No_HP ?? '').trim(),
      }));
      const res = await apiFetch<{ added: number; updated: number }>('/api/guru/bulk', {
        method: 'POST',
        body: JSON.stringify({ rows: mapped }),
      });
      setNotice({
        type: 'ok',
        text: `Import Excel Guru selesai: ${res.added} guru baru, ${res.updated} diperbarui.`,
      });
      await loadAll();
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
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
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

  const handleBulkDeleteSiswa = async () => {
    if (selectedSiswaIds.length === 0) return;
    try {
      const res = await apiFetch<{ deleted: number }>('/api/siswa/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ nisnList: selectedSiswaIds }),
      });
      setNotice({ type: 'ok', text: `${res.deleted} siswa terpilih berhasil dihapus.` });
      setSelectedSiswaIds([]);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus siswa terpilih.' });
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
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal edit massal guru.' });
    }
  };

  const handleBulkDeleteGuru = async () => {
    if (selectedGuruIds.length === 0) return;
    try {
      const res = await apiFetch<{ deleted: number }>('/api/guru/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ nipList: selectedGuruIds }),
      });
      setNotice({ type: 'ok', text: `${res.deleted} guru terpilih berhasil dihapus.` });
      setSelectedGuruIds([]);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus guru terpilih.' });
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

  const handleBulkDeleteKelas = async () => {
    if (selectedKelasIds.length === 0) return;
    try {
      const res = await apiFetch<{ deleted: number }>('/api/kelas/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ namaList: selectedKelasIds }),
      });
      setNotice({ type: 'ok', text: `${res.deleted} kelas terpilih berhasil dihapus.` });
      setSelectedKelasIds([]);
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus kelas terpilih.' });
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setting) return;
    try {
      const updated = await apiFetch<SheetSettingSekolah>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(setting),
      });
      setSetting(updated);
      await Promise.all([refreshMe(), refreshAuthStatus()]);
      setNotice({ type: 'ok', text: 'Pengaturan sekolah, geofencing & auto-sync berhasil disimpan.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan setting.' });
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
      await apiFetch('/api/users', { method: 'POST', body: JSON.stringify(newUser) });
      setNotice({ type: 'ok', text: `User ${newUser.Username} (${newUser.Role}) berhasil dibuat.` });
      setNewUser({ Username: '', Password: '', Role: 'Siswa', NISN_NIP_Terkait: '', No_HP: '', Nama_Lengkap: '' });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat user.' });
    }
  };

  const handleBulkGenerateAllUsers = async () => {
    try {
      const res = await apiFetch<{ message: string; createdCount: number }>('/api/users/bulk-generate-all', {
        method: 'POST',
      });
      setNotice({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun pengguna.' });
    }
  };

  const handleBulkGenerateSiswaUsers = async () => {
    try {
      const res = await apiFetch<{ message: string; createdCount: number }>('/api/users/bulk-generate-siswa', {
        method: 'POST',
      });
      setNotice({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun Siswa & Ortu.' });
    }
  };

  const handleBulkGenerateGuruUsers = async () => {
    try {
      const res = await apiFetch<{ message: string; createdCount: number }>('/api/users/bulk-generate-guru', {
        method: 'POST',
      });
      setNotice({ type: 'ok', text: res.message });
      await loadAll();
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal generate massal akun Guru & Walas.' });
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
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal reset password.' });
    }
  };

  const handleToggleRolePermission = (role: UserRole, perm: PermissionKey) => {
    if (role === 'Admin' && (perm === 'manage_users' || perm === 'manage_settings')) {
      return; // safety lock so Admin cannot lock themselves out
    }
    setRolePermsDraft((prev) => {
      const current = prev[role] || [];
      const exists = current.includes(perm);
      return {
        ...prev,
        [role]: exists ? current.filter((p) => p !== perm) : [...current, perm],
      };
    });
  };

  const handleSaveRolePermissions = async () => {
    try {
      const updated = await apiFetch<Record<UserRole, PermissionKey[]>>('/api/role-permissions', {
        method: 'PUT',
        body: JSON.stringify({ permissions: rolePermsDraft }),
      });
      setRolePermsDraft(updated);
      await refreshMe();
      setNotice({ type: 'ok', text: 'Pengaturan hak akses 7 Role berhasil disimpan & diterapkan.' });
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan hak akses role.' });
    }
  };

  const handleBackupDownload = async () => {
    try {
      const data = await apiFetch<Record<string, unknown>>('/api/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `STAR_Backup_7Sheets_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setNotice({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat backup JSON.' });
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

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !setting) return;
    try {
      const dataUrl = await resizeImageToDataUrl(file, 256, 256, 'image/png');
      setSetting({ ...setting, Logo_Sekolah_URL: dataUrl });
      setNotice({
        type: 'ok',
        text: 'Logo sekolah dimuat. Klik "Simpan Setting Sekolah, Logo & TTD" untuk menerapkan.',
      });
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
      setSetting({ ...setting, Banner_Sekolah_URL: dataUrl });
      setNotice({
        type: 'ok',
        text: 'Banner sekolah dimuat. Klik "Simpan Setting Sekolah, Logo & TTD" untuk menerapkan.',
      });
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
      let payload: Record<string, unknown>;
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const text = await file.text();
        payload = JSON.parse(text) as Record<string, unknown>;
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buf = await file.arrayBuffer();
        payload = parseDatabaseExcelWorkbook(buf);
      } else {
        throw new Error('Gunakan file cadangan berformat .json atau .xlsx (7-Sheet STAR).');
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
      if (siswaSort.field === 'Face') {
        va = a.Face_Descriptor_JSON ? '1' : '0';
        vb = b.Face_Descriptor_JSON ? '1' : '0';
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

  const sortedFilteredUsers = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    const list = userList.filter(
      (u) =>
        !q ||
        u.Username.toLowerCase().includes(q) ||
        u.Nama_Lengkap.toLowerCase().includes(q) ||
        u.Role.toLowerCase().includes(q) ||
        (u.NISN_NIP_Terkait || '').toLowerCase().includes(q)
    );
    return [...list].sort((a, b) => {
      const va = (a[userSort.field] || '').toLowerCase();
      const vb = (b[userSort.field] || '').toLowerCase();
      const cmp = va.localeCompare(vb, 'id', { numeric: true });
      return userSort.dir === 'asc' ? cmp : -cmp;
    });
  }, [userList, userQuery, userSort]);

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
                      Menampilkan {Math.min(filteredDashboardPresensi.length, 100)} dari{' '}
                      {filteredDashboardPresensi.length} catatan{' '}
                      {presensiDateFilter ? `(Tanggal ${presensiDateFilter})` : '(Semua Tanggal)'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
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
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Tanggal</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">NISN</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Nama Siswa</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Kelas</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Masuk / Pulang</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Status</th>
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Metode</th>
                    <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredDashboardPresensi.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada catatan kehadiran siswa yang cocok dengan filter.
                      </td>
                    </tr>
                  ) : (
                    filteredDashboardPresensi.slice(0, 100).map((p, idx) => {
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
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadge}`}>
                              {p.Status}
                            </span>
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
                Import massal Excel, cetak kartu QR massal, dan enrollment wajah 3 sudut.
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
                  onClick={() => void exportKartuSiswaMassalPDF(setting, siswaList)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
                >
                  <QrCode className="h-4 w-4 text-[#D4AF37]" />
                  Cetak QR Kartu Massal (PDF)
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleBulkGenerateSiswaUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
              >
                <Users className="h-4 w-4" />
                Generate Akun Siswa &amp; Ortu
              </button>
            </div>
          </div>

          <form onSubmit={handleAddSiswa} className={cardCls}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Tambah / Perbarui Siswa</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                required
                maxLength={10}
                value={newSiswa.NISN}
                onChange={(e) => setNewSiswa({ ...newSiswa, NISN: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                placeholder="NISN (10 digit)"
                className={inputCls}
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
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Enrollment Wajah 3 Sudut — {enrollSiswa.Nama} ({enrollSiswa.NISN})
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Unggah 3 foto dengan sudut berbeda (Depan, Serong Kiri, Serong Kanan) untuk akurasi
                    ekstraksi deskriptor face-api.js.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEnrollSiswa(null)}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900"
                >
                  Batal
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {['Sudut 1: Depan Lurus', 'Sudut 2: Serong Kiri', 'Sudut 3: Serong Kanan'].map((label, idx) => (
                  <div
                    key={label}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-center"
                  >
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</p>
                    <div className="mt-2 h-28 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                      {anglePreviews[idx] ? (
                        <img src={anglePreviews[idx]} alt={label} className="h-full w-full object-cover" />
                      ) : (
                        <ScanFace className="h-8 w-8 text-slate-400" />
                      )}
                    </div>
                    <label className="mt-2 inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{angleDescriptors[idx] ? 'Terdeteksi ✓' : 'Pilih Foto'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={enrollingBusy}
                        onChange={(e) => void handleAngleUpload(idx, e)}
                        className="hidden"
                      />
                    </label>
                  </div>
                ))}
              </div>

              <button
                type="button"
                disabled={enrollingBusy}
                onClick={handleSaveFaceEnrollment}
                className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e]"
              >
                {enrollingBusy ? 'Mengekstrak Fitur Wajah...' : 'Simpan Deskriptor Wajah ke Sheet Siswa'}
              </button>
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
                      field: e.target.value as 'NISN' | 'Nama' | 'Kelas' | 'Face',
                    }))
                  }
                  className={inputCls}
                >
                  <option value="Nama">Nama Siswa</option>
                  <option value="NISN">NISN</option>
                  <option value="Kelas">Kelas</option>
                  <option value="Face">Status Biometrik</option>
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
                          field: 'Face',
                          dir: prev.field === 'Face' && prev.dir === 'asc' ? 'desc' : 'asc',
                        }))
                      }
                      className="inline-flex items-center gap-1 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37]"
                    >
                      <span>Biometrik Wajah</span>
                      <ArrowUpDown className="h-3 w-3 opacity-60" />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedFilteredSiswa.map((s, idx) => {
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
                        <span
                          className={
                            s.Face_Descriptor_JSON
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {s.Face_Descriptor_JSON ? 'Terdaftar' : 'Belum Enroll'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setNewSiswa({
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
                          onClick={() => {
                            setEnrollSiswa(s);
                            setAngleDescriptors([null, null, null]);
                            setAnglePreviews(['', '', '']);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <ScanFace className="h-3.5 w-3.5" /> Wajah
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/siswa/${s.NISN}`, { method: 'DELETE' });
                            await loadAll();
                          }}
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
                    Akun login aplikasi untuk Siswa (NISN) dan Orang Tua (ortu_NISN). Tersimpan terpisah di spreadsheet sheet <span className="font-semibold text-emerald-600">Users_Siswa</span> dan bisa diedit / reset massal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleBulkGenerateSiswaUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition shadow-sm"
              >
                <Sparkles className="h-4 w-4" />
                <span>Generate Massal Akun Siswa &amp; Ortu</span>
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
                      if (window.confirm(`Yakin ingin menghapus ${selectedSiswaUserIds.length} akun siswa/ortu terpilih?`)) {
                        void handleBulkDeleteUsers(selectedSiswaUserIds, () => setSelectedSiswaUserIds([]));
                      }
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
                  {sortedFilteredSiswaUsers.map((u) => {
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
                            onClick={async () => {
                              if (window.confirm(`Hapus akun ${u.Username}?`)) {
                                await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                                await loadAll();
                              }
                            }}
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
                onClick={exportGuruTemplateExcel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Template Excel Guru
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                <Upload className="h-4 w-4" />
                Import Excel (.xlsx)
                <input type="file" accept=".xlsx,.xls" onChange={handleImportGuruExcel} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => void handleBulkGenerateGuruUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-700 transition"
              >
                <Users className="h-4 w-4" />
                Generate Akun Guru &amp; Walas
              </button>
            </div>
          </div>

          <form onSubmit={handleAddGuru} className={`${cardCls} space-y-3`}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tambah / Perbarui Data Guru</h4>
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
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedFilteredGuru.map((g, idx) => {
                  const guruId = getGuruId(g);
                  const checked = selectedGuruIds.includes(guruId);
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
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setNewGuru({
                              NIP: g.NIP || '',
                              Nama_Guru: g.Nama_Guru,
                              Role_Guru: g.Role_Guru,
                              Kelas_Wali: g.Kelas_Wali || '',
                              Mata_Pelajaran: g.Mata_Pelajaran || '',
                              No_HP_Guru: g.No_HP_Guru || '',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/guru/${encodeURIComponent(guruId)}`, { method: 'DELETE' });
                            await loadAll();
                          }}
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
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      Belum ada data guru yang sesuai. Gunakan Template &amp; Import Excel di atas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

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
                    Akun login aplikasi untuk Guru Mapel, Walas, WKS, dan Kepsek. Tersimpan terpisah di spreadsheet sheet <span className="font-semibold text-emerald-600">Users_Guru</span> dan bisa diedit peran / reset password massal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleBulkGenerateGuruUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition shadow-sm"
              >
                <Sparkles className="h-4 w-4" />
                <span>Generate Massal Akun Guru &amp; Walas</span>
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
                      if (window.confirm(`Yakin ingin menghapus ${selectedGuruUserIds.length} akun guru terpilih?`)) {
                        void handleBulkDeleteUsers(selectedGuruUserIds, () => setSelectedGuruUserIds([]));
                      }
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
                  {sortedFilteredGuruUsers.map((u) => {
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
                            onClick={async () => {
                              if (window.confirm(`Hapus akun ${u.Username}?`)) {
                                await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                                await loadAll();
                              }
                            }}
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
                onClick={exportKelasTemplateExcel}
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
                {sortedFilteredKelas.map((k, idx) => {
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
                            setNewKelas({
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
                          onClick={async () => {
                            await apiFetch(`/api/kelas/${encodeURIComponent(k.Nama_Kelas)}`, {
                              method: 'DELETE',
                            });
                            await loadAll();
                          }}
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
        </div>
      )}

      {/* ROUTE 1: SETTING SEKOLAH, LOGO, BANNER, GEOFENCE & 3 TTD BARCODE */}
      {activeTab === 'pengaturan' && setting && (
        <form onSubmit={handleSaveSettings} className="space-y-6">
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
                    step="0.000001"
                    value={setting.Latitude_Sekolah}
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
                    step="0.000001"
                    value={setting.Longitude_Sekolah}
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
                  setSetting({ ...setting, Latitude_Sekolah: lat, Longitude_Sekolah: lng })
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
                <div className="h-20 w-20 shrink-0 rounded-full bg-white p-[2px] shadow-xs overflow-hidden">
                  <img
                    src={setting.Logo_Sekolah_URL?.trim() || DEFAULT_LOGO_PREVIEW}
                    alt="Preview Logo Sekolah"
                    className="h-full w-full rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="space-y-2 flex-1 min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {setting.Logo_Sekolah_URL?.trim()
                      ? 'Logo kustom aktif dan otomatis tampil di Kop Surat Laporan PDF.'
                      : 'Menggunakan Logo bawaan STAR.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Unggah Logo</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() => setSetting({ ...setting, Logo_Sekolah_URL: '' })}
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
                    src={setting.Banner_Sekolah_URL?.trim() || DEFAULT_BANNER_PREVIEW}
                    alt="Preview Banner Sekolah"
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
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
                    onClick={() => setSetting({ ...setting, Banner_Sekolah_URL: '' })}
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
                    onChange={(e) => setSetting({ ...setting, TTD_Barcode_Aktif: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                  />
                  <span>Aktifkan TTD Barcode</span>
                </label>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Identitas Kepala Sekolah dan Wakil Kepala Sekolah di bawah otomatis menghasilkan QR Barcode tanda tangan digital pada dokumen PDF di halaman <strong>Laporan</strong>, sedangkan Wali Kelas mengikuti data wali masing-masing kelas. Kolom NIP bersifat opsional.
              </p>

              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2">
                  <p className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">1. Kepala Sekolah</p>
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
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2">
                  <p className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">2. Wakil Kepala Sekolah</p>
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
                </div>
              </div>

              <button
                type="submit"
                className="w-full sm:w-auto rounded-xl bg-[#1E3A8A] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e] transition"
              >
                Simpan Setting Sekolah, Logo &amp; TTD Barcode
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ROUTE 2: SINKRONISASI DATABASE, AUTO-SYNC & FONNTE */}
      {activeTab === 'pengaturan-sheet' && setting && (
        <div className="space-y-6">
          <div className="flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
            {[
              { id: 'koneksi' as const, label: 'Database & Auto-Sync', icon: Database },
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
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form onSubmit={handleSaveSettings} className={`lg:col-span-6 ${cardCls} space-y-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Koneksi Database Otomatis &amp; Auto-Sync
                  </h4>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Terhubung Otomatis</span>
                  </span>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Database Google Spreadsheet dan layanan sinkronisasi sudah tertanam di server dan aktif otomatis sejak aplikasi dibuka tanpa perlu pengaturan tautan manual.
                </p>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Interval Auto-Kirim Data ke Spreadsheet Database (Menit)
                  </label>
                  <select
                    value={setting.Auto_Sync_Interval_Min ?? 5}
                    onChange={(e) =>
                      setSetting({ ...setting, Auto_Sync_Interval_Min: Number(e.target.value) })
                    }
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

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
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
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Waktu: {setting.Last_Sync_At ? setting.Last_Sync_At.replace('T', ' ').slice(0, 19) : 'Belum pernah sinkron'}
                  </p>
                  {setting.Last_Sync_Message && (
                    <p className="text-slate-600 dark:text-slate-300">{setting.Last_Sync_Message}</p>
                  )}
                </div>
              </form>

              <div className={`lg:col-span-6 ${cardCls} space-y-4`}>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Sinkronisasi Database 7 Sheet
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Gunakan tombol di bawah untuk mengirim data lokal ke Google Spreadsheet atau menarik data terbaru dari Spreadsheet.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {setting.Spreadsheet_URL && (
                    <a
                      href={setting.Spreadsheet_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition sm:col-span-2"
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" />
                      <span>Buka Google Spreadsheet Database</span>
                    </a>
                  )}

                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => void handleSyncSheets('push')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                  >
                    <CloudUpload className="h-4 w-4 shrink-0" />
                    <span>Kirim Data ke Spreadsheet</span>
                  </button>

                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => void handleSyncSheets('pull')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition"
                  >
                    <CloudDownload className="h-4 w-4 shrink-0" />
                    <span>Tarik Data dari Spreadsheet</span>
                  </button>
                </div>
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
                      {waLogs.map((l, idx) => (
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
                    Backup / Cadangkan Database Lengkap (7 Sheet)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Unduh seluruh data Users, Siswa, Guru, Presensi, Izin, Setting Sekolah, dan Pelanggaran.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
                <p>
                  <strong>Ringkasan Data Saat Ini:</strong>
                </p>
                <p className="tabular-nums">
                  Users: <strong>{userList.length}</strong> &middot; Siswa: <strong>{siswaList.length}</strong> &middot; Guru:{' '}
                  <strong>{guruList.length}</strong> &middot; Kelas: <strong>{kelasList.length}</strong> &middot; Log WA:{' '}
                  <strong>{waLogs.length}</strong>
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
                    Unggah file <code>.json</code> hasil Backup STAR atau file <code>.xlsx</code> 7-Sheet untuk memulihkan database.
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
                  Data Percobaan (Seluruh Halaman &amp; 7 Role)
                </h4>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Membuat contoh data lengkap untuk <strong>semua halaman</strong> (Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, Log Notifikasi WA, dan 7 role pengguna).
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <div className="relative flex-1 min-w-[210px]">
                  <input
                    type={showSamplePass ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={samplePass}
                    onChange={(e) => setSamplePass(e.target.value)}
                    placeholder="Password sementara akun percobaan (min 6 char)"
                    className={`w-full pr-10 ${inputCls}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowSamplePass((v) => !v)}
                    aria-label={showSamplePass ? 'Sembunyikan password' : 'Lihat password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showSamplePass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={sampleBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition whitespace-nowrap"
                >
                  {sampleBusy ? 'Memuat Data...' : 'Muat Data Percobaan'}
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <RotateCcw className="h-5 w-5 text-rose-600 dark:text-rose-400" />
                <h4 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                  Reset Seluruh Data ke 0 / Default (Kecuali Akun Pengguna)
                </h4>
              </div>
              <p className="text-xs text-rose-800/80 dark:text-rose-200/80 leading-relaxed">
                Menghapus Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran &amp; Log WA lalu mengembalikan Pengaturan Sekolah ke awal tanpa menghapus akun login <code>Users</code>.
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
                    Yakin ingin mereset seluruh data sekolah kembali ke 0/default? Akun pengguna tetap dipertahankan.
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

          {/* Script Google Apps Script (Code.gs) di Menu Backup & Restore */}
          <div className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 dark:bg-blue-950/60 text-[#1E3A8A] dark:text-[#D4AF37]">
                  <Code2 className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Script Google Apps Script (Database Spreadsheet)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Kode <code>Code.gs</code> lengkap untuk Google Spreadsheet (setup sheet, sinkronisasi REST API, JWT_Secret &amp; cek Alpa 08:00).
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
                <code>setupSheets</code> untuk membuat atau memperbarui header kolom sheet secara otomatis.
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
                onClick={() => void handleBulkGenerateAllUsers()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition"
              >
                <Users className="h-4 w-4" />
                <span>Generate Massal Akun (Siswa, Ortu, Walas, Mapel)</span>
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
          <form onSubmit={handleAddUser} className={cardCls}>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-3">Buat Akun Pengguna Baru</h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <input
                required
                value={newUser.Username}
                onChange={(e) => setNewUser({ ...newUser, Username: e.target.value })}
                placeholder="Username"
                className={inputCls}
              />
              <div className="relative">
                <input
                  required
                  minLength={6}
                  type={showNewUserPass ? 'text' : 'password'}
                  value={newUser.Password}
                  onChange={(e) => setNewUser({ ...newUser, Password: e.target.value })}
                  placeholder="Password (min 6)"
                  className={`w-full pr-9 ${inputCls}`}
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
                className={inputCls}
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
                placeholder="NISN / NIP Terkait"
                className={inputCls}
              />
              <input
                required
                value={newUser.Nama_Lengkap}
                onChange={(e) => setNewUser({ ...newUser, Nama_Lengkap: e.target.value })}
                placeholder="Nama Lengkap"
                className={inputCls}
              />
              <button
                type="submit"
                className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
              >
                Tambah User
              </button>
            </div>
          </form>

          {/* Edit User Modal/Card */}
          {editUserTarget && (
            <form
              onSubmit={handleSaveEditUser}
              className="rounded-2xl border border-[#D4AF37] bg-amber-50/40 dark:bg-amber-950/20 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  Edit Data Akun: <span className="font-mono">{editUserTarget.Username}</span>
                </h4>
                <button
                  type="button"
                  onClick={() => setEditUserTarget(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <input
                  required
                  value={editUserTarget.Nama_Lengkap}
                  onChange={(e) => setEditUserTarget({ ...editUserTarget, Nama_Lengkap: e.target.value })}
                  placeholder="Nama Lengkap"
                  className={inputCls}
                />
                <select
                  value={editUserTarget.Role}
                  onChange={(e) => setEditUserTarget({ ...editUserTarget, Role: e.target.value as UserRole })}
                  className={inputCls}
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  value={editUserTarget.NISN_NIP_Terkait}
                  onChange={(e) =>
                    setEditUserTarget({ ...editUserTarget, NISN_NIP_Terkait: e.target.value })
                  }
                  placeholder="NISN / NIP Terkait"
                  className={inputCls}
                />
                <input
                  value={editUserTarget.No_HP}
                  onChange={(e) => setEditUserTarget({ ...editUserTarget, No_HP: e.target.value })}
                  placeholder="No. HP / WhatsApp"
                  className={inputCls}
                />
                <div className="relative">
                  <input
                    type={showEditUserPass ? 'text' : 'password'}
                    value={editUserTarget.NewPassword}
                    onChange={(e) => setEditUserTarget({ ...editUserTarget, NewPassword: e.target.value })}
                    placeholder="Password Baru (opsional)"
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
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-xl bg-[#1E3A8A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
                >
                  Simpan Perubahan User
                </button>
                <button
                  type="button"
                  onClick={() => setEditUserTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          {resetTarget && (
            <form
              onSubmit={handleResetPassword}
              className="rounded-2xl border border-[#D4AF37] bg-amber-50/40 dark:bg-amber-950/20 p-4 flex flex-wrap items-center gap-3"
            >
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Reset Password untuk {resetTarget.username}:
              </span>
              <input
                type={showResetPassword ? 'text' : 'password'}
                required
                minLength={6}
                value={resetTarget.password}
                onChange={(e) => setResetTarget({ ...resetTarget, password: e.target.value })}
                placeholder="Password baru (min 6 karakter)"
                className={inputCls}
              />
              <button
                type="button"
                onClick={() => setShowResetPassword((v) => !v)}
                aria-label={showResetPassword ? 'Sembunyikan password' : 'Lihat password'}
                title={showResetPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
              >
                {showResetPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showResetPassword ? 'Sembunyikan' : 'Lihat'}</span>
              </button>
              <button type="submit" className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white">
                Simpan Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setShowResetPassword(false);
                }}
                className="text-xs text-slate-600 dark:text-slate-300"
              >
                Batal
              </button>
            </form>
          )}

          {/* User Search, Sort & Table */}
          <div className={`${cardCls} flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                value={userQuery}
                onChange={(e) => setUserQuery(e.target.value)}
                placeholder="Cari Username, Nama Lengkap, Role, atau NISN/NIP..."
                className={`w-full pl-9 ${inputCls}`}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Urutkan:</span>
              <select
                value={userSort.field}
                onChange={(e) =>
                  setUserSort((prev) => ({
                    ...prev,
                    field: e.target.value as 'Username' | 'Nama_Lengkap' | 'Role' | 'NISN_NIP_Terkait',
                  }))
                }
                className={inputCls}
              >
                <option value="Role">Role</option>
                <option value="Username">Username</option>
                <option value="Nama_Lengkap">Nama Lengkap</option>
                <option value="NISN_NIP_Terkait">NISN / NIP</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  setUserSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {userSort.dir === 'asc' ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
                <span>{userSort.dir === 'asc' ? 'A-Z' : 'Z-A'}</span>
              </button>
            </div>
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
                <div className="flex items-center gap-1.5">
                  <select
                    value={bulkUserRole}
                    onChange={(e) => setBulkUserRole(e.target.value as UserRole)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="">-- Ubah Role --</option>
                    {ALL_ROLES.map((r) => (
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
                    if (window.confirm(`Yakin ingin menghapus ${selectedUserIds.length} akun terpilih?`)) {
                      void handleBulkDeleteUsers(selectedUserIds, () => setSelectedUserIds([]));
                    }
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

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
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
                    { key: 'NISN_NIP_Terkait' as const, label: 'NISN / NIP' },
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
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">No. HP</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedFilteredUsers.map((u, idx) => {
                  const checked = selectedUserIds.includes(u.Username);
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
                      <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{u.No_HP || '-'}</td>
                      <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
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
                          onClick={async () => {
                            if (window.confirm(`Hapus akun ${u.Username}?`)) {
                              await apiFetch(`/api/users/${encodeURIComponent(u.Username)}`, { method: 'DELETE' });
                              await loadAll();
                            }
                          }}
                          className="inline-flex items-center rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          aria-label={`Hapus ${u.Username}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
                  onClick={() => setRolePermsDraft(DEFAULT_ROLE_PERMISSIONS)}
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
    </div>
  );
};

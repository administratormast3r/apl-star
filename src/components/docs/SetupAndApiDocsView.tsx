import React, { useEffect, useState } from 'react';
import { Check, Code2, Copy, FileSpreadsheet, KeyRound, Rocket } from 'lucide-react';
import { withBasePath } from '../../lib/base-path';
import { TablePagination } from '../ui/TablePagination';

const APPS_SCRIPT_SNIPPET = `// Salin kode lengkap dari file /docs/google-apps-script/Code.gs (v1.3.0)
// 1. Google Spreadsheet membentuk 13 Sheet per Tahun Ajaran & Semester (*_<TA>_<Sem>):
//    Users | Users_Siswa | Users_Ortu | Users_Guru | Siswa | Guru | Kelas | Presensi | Izin | Setting_Sekolah | Pelanggaran | Log_WA | Log_Aktivitas
// 2. Buka Extensions -> Apps Script -> Tempel kode Code.gs (fast-path ping, periodKey, & cekVersiUpdate)
// 3. Jalankan fungsi setupSheets() / cekVersiUpdate() untuk membuat/memperbarui header & format teks '@' otomatis
// 4. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone)
// 5. URL Web App (/exec) tersimpan terpusat di server (atau lewat Pengaturan Database tersembunyi di Login)`;

const SHEET_HEADERS = [
  { name: 'Users', cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password' },
  { name: 'Users_Siswa', cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password' },
  { name: 'Users_Ortu', cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password' },
  { name: 'Users_Guru', cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password' },
  { name: 'Siswa', cols: 'NISN | Nama | Kelas | No_HP_Ortu | NISN_Ortu_Login | Fingerprint_ID | Fingerprint_Template_JSON | QR_Code_Data' },
  { name: 'Guru', cols: 'NIP | Nama_Guru | Role_Guru | Kelas_Wali | Mata_Pelajaran | No_HP_Guru | TTD_Mode | TTD_Image_URL' },
  { name: 'Kelas', cols: 'Nama_Kelas | Tingkat | Wali_Kelas_NIP | Kapasitas' },
  { name: 'Presensi', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jam_Masuk | Jam_Pulang | Status | Foto_Bukti_URL | Latitude | Longitude | Jarak_Meter | Metode | Mata_Pelajaran | Dicatat_Oleh | Alasan_Terlambat' },
  { name: 'Izin', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis | Alasan | Bukti_Foto_URL | Status_Approve | Diapprove_Oleh | Durasi_Hari | Tipe_Pemohon' },
  { name: 'Setting_Sekolah', cols: 'Nama_Sekolah | Tahun_Ajaran | Semester | Alamat_Sekolah | Latitude_Sekolah | Longitude_Sekolah | Radius_Meter | Jam_Batas_Terlambat | Jam_Pulang_Min | Auto_WA_Presensi_Ortu | Auto_Sync_Interval_Min | Spreadsheet_URL | Logo_Sekolah_URL | Banner_Sekolah_URL | Nama_Kepsek | NIP_Kepsek | TTD_Kepsek_Mode | TTD_Kepsek_Image_URL | Nama_WKS | NIP_WKS | TTD_WKS_Mode | TTD_WKS_Image_URL | TTD_Barcode_Aktif | Role_Permissions | JWT_Secret' },
  { name: 'Pelanggaran', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis_Pelanggaran | Keterangan | Tindak_Lanjut' },
  { name: 'Log_WA', cols: 'ID | Timestamp | Target_HP | Nama_Penerima | Jenis | Pesan | Status | Detail' },
  { name: 'Log_Aktivitas', cols: 'ID | Timestamp | Username | Nama | Role | Kategori | Aksi | Detail' },
];

export const SetupAndApiDocsView: React.FC = () => {
  const [tab, setTab] = useState<'sheets' | 'gas' | 'fonnte' | 'api'>('sheets');
  const [apiDocs, setApiDocs] = useState<{
    title: string;
    authScheme: string;
    endpoints: Array<{ method: string; path: string; auth: string; desc: string }>;
  } | null>(null);
  const [copied, setCopied] = useState('');
  const [apiPage, setApiPage] = useState(1);
  const [apiPageSize, setApiPageSize] = useState(10);

  useEffect(() => {
    fetch(withBasePath('/api/docs'))
      .then((r) => r.json())
      .then(setApiDocs)
      .catch(() => {});
  }, []);

  const copyText = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(''), 2000);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Panduan Integrasi Google Sheets, Fonnte, &amp; Dokumentasi REST API (JWT)
          </h3>
          <p className="text-xs text-slate-500">
            Referensi setup produksi, struktur 13 Sheet terpisah per Tahun Ajaran &amp; Semester, Apps Script v1.3.0 (ping konektivitas 1 menit, periodKey, cekVersiUpdate skema, trigger 08:00), port lokal &amp; IP publik <code>7410</code> (<code>/star/</code>), dan endpoint REST API.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: 'sheets', label: '13 Google Sheets', icon: FileSpreadsheet },
            { id: 'gas', label: 'Apps Script', icon: Code2 },
            { id: 'fonnte', label: 'Fonnte & Deploy', icon: Rocket },
            { id: 'api', label: 'API & JWT Docs', icon: KeyRound },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  tab === item.id
                    ? 'bg-white text-[#1E3A8A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {tab === 'sheets' && (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
          {SHEET_HEADERS.map((s) => (
            <div key={s.name} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-[#1E3A8A]">Sheet: {s.name}</p>
                <p className="mt-1 font-mono text-xs text-slate-600">{s.cols}</p>
              </div>
              <button
                type="button"
                onClick={() => void copyText(s.name, s.cols.replace(/\s*\|\s*/g, '\t'))}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copied === s.name ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied === s.name ? 'Tersalin' : 'Salin Header'}</span>
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'gas' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <h4 className="text-sm font-bold text-slate-900">Integrasi Google Apps Script (Real-Time Sync Bawaan)</h4>
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <li>Aplikasi STAR menyimpan koneksi Spreadsheet &amp; Apps Script terpusat dan memisahkan 13 tab sheet secara otomatis per <strong>Tahun Ajaran &amp; Semester</strong> (contoh: <code>Siswa_2025-2026_Gasal</code>), sementara akun <code>Admin</code> tetap dipertahankan dan disinkronkan di setiap tahun ajaran.</li>
            <li>Status konektivitas Google Spreadsheet (<code>Online</code> / <code>Offline</code>) diperiksa otomatis setiap 1 menit melalui endpoint ringan <code>ping</code> di <code>Code.gs v1.3.0</code> dan disiarkan real-time ke seluruh pengguna via SSE (<code>/api/system/events</code>).</li>
            <li>Struktur 13 Sheet dibuat dan diperbarui otomatis melalui fungsi <code>setupSheets</code> atau <code>cekVersiUpdate</code>, sementara penghapusan riwayat log aktivitas tersedia lewat tombol <strong>Bersihkan Log Aktivitas</strong> (<code>DELETE /api/activity-logs</code>) dan pengecekan Alpa pukul 08:00 via trigger <code>cekAlpaOtomatis</code>.</li>
          </ol>
          <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs text-slate-100 font-mono">
            {APPS_SCRIPT_SNIPPET}
          </pre>
        </div>
      )}

      {tab === 'fonnte' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 text-xs text-slate-700 leading-relaxed">
          <div>
            <h4 className="text-sm font-bold text-slate-900">1. Menghubungkan Fonnte WhatsApp API</h4>
            <ol className="mt-2 list-decimal pl-5 space-y-1">
              <li>Daftar / masuk di dashboard Fonnte dan hubungkan perangkat WhatsApp resmi sekolah via Scan QR.</li>
              <li>Salin <strong>API Token</strong> device Anda dari dashboard Fonnte.</li>
              <li>
                Pengiriman WA presensi harian otomatis dapat diaktifkan/dinonaktifkan melalui toggle <strong>Kirim Notifikasi WA Otomatis</strong> di Pengaturan Sekolah. Wali Kelas juga dapat melakukan broadcast presensi harian &amp; rekap bulanan ke orang tua (via Gateway Fonnte Server atau Peluncur Antrean WA Pribadi tanpa gateway).
              </li>
            </ol>
          </div>
          <div className="pt-3 border-t border-slate-100">
            <h4 className="text-sm font-bold text-slate-900">2. Panduan Deployment Server Lokal &amp; IP Publik Port 7410 (/star/)</h4>
            <ol className="mt-2 list-decimal pl-5 space-y-1">
              <li>Pastikan variabel lingkungan berikut terpasang aman di server/hosting: <code>APPS_SCRIPT_URL</code>, <code>FONNTE_TOKEN</code>, dan opsional <code>ADMIN_PASSCODE</code> serta <code>PORT=7410</code>.</li>
              <li>Untuk server lokal maupun IP Publik sekolah: jalankan <code>npm run server:local</code> (development) atau <code>npm run build &amp;&amp; npm run start:local</code> pada port <strong>7410</strong> (server mendengar di <code>0.0.0.0:7410</code>).</li>
              <li>Akses langsung lokal: <code>http://localhost:7410/star/</code> / <code>http://&lt;IP-Lokal&gt;:7410/star/</code>. Akses IP Publik / DDNS: <code>http://&lt;IP-Publik&gt;:7410/star/</code> atau <code>http://tarakanita.ddns.net:7410/star/</code> (teruskan port <code>7410/TCP</code> di router/firewall, atau gunakan Reverse Proxy ke <code>127.0.0.1:7410/star/</code>).</li>
              <li>Di lingkungan preview cloud, server berjalan otomatis pada port standar <code>3000</code>.</li>
            </ol>
          </div>
          <div className="pt-3 border-t border-slate-100">
            <h4 className="text-sm font-bold text-slate-900">3. Pembuatan APK Android Otomatis di GitHub</h4>
            <ol className="mt-2 list-decimal pl-5 space-y-1">
              <li>Workflow GitHub Actions <code>.github/workflows/build-apk.yml</code> menggunakan Node.js 24 &amp; Java 21 (Temurin) untuk Capacitor Android.</li>
              <li>Setiap kali Anda melakukan <code>git push</code> ke repository GitHub, GitHub Actions langsung mengompilasi dan memaketkan Android APK resmi (<strong>STAR-Attendance-v1.3.0.apk</strong>).</li>
              <li>Unduh file APK langsung dari tab <strong>Actions &rarr; Artifacts: STAR-Attendance-APK</strong> di repository GitHub Anda untuk langsung dipasang di HP Android.</li>
            </ol>
          </div>
        </div>
      )}

      {tab === 'api' && apiDocs && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="border-b border-slate-200 px-5 py-4">
            <h4 className="text-sm font-bold text-slate-900">{apiDocs.title}</h4>
            <p className="text-xs text-slate-500 font-mono mt-0.5">{apiDocs.authScheme}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Method</th>
                  <th className="px-4 py-2.5 font-semibold">Endpoint</th>
                  <th className="px-4 py-2.5 font-semibold">Proteksi</th>
                  <th className="px-4 py-2.5 font-semibold">Deskripsi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apiDocs.endpoints
                  .slice(
                    (Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))) - 1) * apiPageSize,
                    Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))) * apiPageSize
                  )
                  .map((ep) => (
                  <tr key={ep.path}>
                    <td className="px-4 py-2.5 font-mono font-bold text-[#1E3A8A]">{ep.method}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-900">{ep.path}</td>
                    <td className="px-4 py-2.5 text-slate-700">{ep.auth}</td>
                    <td className="px-4 py-2.5 text-slate-600">{ep.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            currentPage={Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize)))}
            totalPages={Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))}
            pageSize={apiPageSize}
            totalItems={apiDocs.endpoints.length}
            onPageChange={setApiPage}
            onPageSizeChange={setApiPageSize}
          />
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Check, Code2, Copy, FileSpreadsheet, KeyRound, Rocket } from 'lucide-react';

const APPS_SCRIPT_SNIPPET = `// Salin kode lengkap dari file /docs/google-apps-script/Code.gs
// 1. Buat Google Spreadsheet baru dengan 7 Sheet:
//    Users | Siswa | Guru | Presensi | Izin | Setting_Sekolah | Pelanggaran
// 2. Buka Extensions -> Apps Script -> Tempel kode Code.gs
// 3. Jalankan fungsi setupSheets() sekali untuk membuat header otomatis
// 4. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone)
// 5. Salin URL Web App (/exec) ke menu Setting Sekolah di STAR`;

const SHEET_HEADERS = [
  { name: 'Users', cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap' },
  { name: 'Siswa', cols: 'NISN | Nama | Kelas | No_HP_Ortu | NISN_Ortu_Login | Foto_Wajah_URL | Face_Descriptor_JSON | QR_Code_Data' },
  { name: 'Guru', cols: 'NIP | Nama_Guru | Role_Guru | Kelas_Wali | Mata_Pelajaran | No_HP_Guru' },
  { name: 'Kelas', cols: 'Nama_Kelas | Tingkat | Wali_Kelas_NIP | Kapasitas' },
  { name: 'Presensi', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jam_Masuk | Jam_Pulang | Status | Foto_Bukti_URL | Latitude | Longitude | Jarak_Meter | Metode' },
  { name: 'Izin', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis | Alasan | Bukti_Foto_URL | Status_Approve | Diapprove_Oleh | Durasi_Hari' },
  { name: 'Setting_Sekolah', cols: 'Nama_Sekolah | Latitude_Sekolah | Longitude_Sekolah | Radius_Meter | Jam_Batas_Terlambat | Jam_Pulang_Min | Fonnte_Token' },
  { name: 'Pelanggaran', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis_Pelanggaran | Keterangan | Tindak_Lanjut' },
];

export const SetupAndApiDocsView: React.FC = () => {
  const [tab, setTab] = useState<'sheets' | 'gas' | 'fonnte' | 'api'>('sheets');
  const [apiDocs, setApiDocs] = useState<{
    title: string;
    authScheme: string;
    endpoints: Array<{ method: string; path: string; auth: string; desc: string }>;
  } | null>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    fetch('/api/docs')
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
            Referensi setup produksi, struktur 7 Sheet, Apps Script trigger 08:00, dan endpoint pihak ketiga.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {[
            { id: 'sheets', label: '7 Google Sheets', icon: FileSpreadsheet },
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
          <h4 className="text-sm font-bold text-slate-900">Langkah Hubungkan Google Apps Script (Real-Time Sync)</h4>
          <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-700 leading-relaxed">
            <li>Buat Google Spreadsheet baru dan buka menu <strong>Extensions &rarr; Apps Script</strong>.</li>
            <li>Salin seluruh isi berkas <code>docs/google-apps-script/Code.gs</code> dari repositori ini.</li>
            <li>Pilih fungsi <code>setupSheets</code> lalu klik <strong>Run</strong> untuk membuat ke-7 tab Sheet beserta header secara otomatis.</li>
            <li>Klik <strong>Deploy &rarr; New deployment &rarr; Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>).</li>
            <li>Salin URL <code>https://script.google.com/macros/s/.../exec</code> ke halaman <strong>Setting Sekolah</strong> di dashboard Admin.</li>
            <li>Untuk pengecekan Alpa pukul 08:00 otomatis di Google Sheet, buka menu <strong>Triggers</strong> di Apps Script dan jadwalkan fungsi <code>cekAlpaOtomatis</code> setiap hari pukul 08:00–09:00.</li>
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
              <li>Masukkan token di menu <strong>Setting Fonnte Token</strong> pada Dashboard Admin (atau set variabel server <code>FONNTE_TOKEN</code>).</li>
              <li>Setiap absen berhasil akan otomatis mengirim <code>POST https://api.fonnte.com/send</code> ke <code>No_HP_Ortu</code>.</li>
            </ol>
          </div>
          <div className="pt-3 border-t border-slate-100">
            <h4 className="text-sm font-bold text-slate-900">2. Panduan Deployment Produksi</h4>
            <ol className="mt-2 list-decimal pl-5 space-y-1">
              <li>Pastikan variabel lingkungan berikut terpasang aman di server/hosting: <code>APPS_SCRIPT_URL</code>, <code>FONNTE_TOKEN</code>, dan opsional <code>ADMIN_PASSCODE</code>.</li>
              <li>Jalankan <code>npm run build</code> untuk menghasilkan aset PWA (Service Worker + Manifest + Model Face-API offline).</li>
              <li>Jalankan server dengan <code>npm start</code> (Express + Vite static dist pada port 3000) dengan HTTPS aktif agar Geolocation &amp; Camera API berjalan di Android &amp; iOS.</li>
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
                {apiDocs.endpoints.map((ep) => (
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
        </div>
      )}
    </div>
  );
};

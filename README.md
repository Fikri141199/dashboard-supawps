# Dashboard Operasional & Meeting Intelligence (Encrypted Edition)

Aplikasi web *Dual-Mode* layar penuh (`100vh`) dengan pembaruan waktu *real-time* (`HH:MM:SS`), sinkronisasi otomatis **Google Spreadsheet (3 Tab)**, pencatatan **Riwayat & Resume Rapat**, **Knowledge Linkage Graph**, serta proteksi data terenkripsi **Web Crypto `AES-256-GCM` (`PBKDF2-HMAC-SHA256`, 250.000 iterasi)**.

## Arsitektur Keamanan Data
- **Zero-Plaintext Repository:** Tidak ada nama pegawai, NIP, foto pribadi, isi laporan rapat internal, maupun URL/ID Google Spreadsheet yang disimpan dalam bentuk teks terbuka (*plaintext*) di dalam kode sumber repositori ini.
- **Envelope Encryption (`AES-256-GCM` + 2 Key Slots):**
  - **`index.html` (Layar Publik / TV Wallboard — Read-Only):** Dibuka menggunakan *Viewer Passphrase* (atau *Admin Passphrase*).
  - **`admin.html` (Halaman Administrator — Full CRUD & Konfigurasi Sync):** Hanya dapat dibuka menggunakan *Admin Passphrase*.
- **Penyimpanan Lokal Terenkripsi:** Perubahan lokal di peramban disimpan dalam bentuk terenkripsi (`AES-256-GCM`) dan dapat dikunci kapan saja melalui tombol **`🔒 Kunci`** pada bilah atas.

## Modul Utama
1. **Wallboard Operasional (`Bulan`, `Minggu`, `Hari Ini`):** Daftar Hadir Pegawai, Agenda Pimpinan, Lini Masa Kegiatan Harian, dan Agenda Hari Ini.
2. **Direktori Pegawai (`Daftar Pegawai`):** Manajemen profil & avatar pegawai dengan filter jabatan dan pencarian cepat.
3. **Riwayat & Pencatatan Resume Rapat (`Riwayat Rapat`):** Pencatatan ringkasan rapat terstruktur yang terhubung langsung ke agenda kegiatan.
4. **Peta Keterkaitan Pengetahuan (`Linkage Graph`):** Visualisasi graf interaktif relasi isu antarrapat dan pemetaan tema strategis.
5. **Otomatisasi Google Spreadsheet:** Sinkronisasi otomatis 3 tab (*Agenda Hari Ini*, *Agenda Pimpinan*, *Daftar Hadir Pegawai*).

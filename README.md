# DualVision v0.2.0-alpha.2

DualVision merupakan proof of concept laboratorium forensik digital lokal untuk mengemas dua gambar dalam satu container, memeriksa integritas file, memantau request HTTP, dan menguji klasifikasi User-Agent.

## Menjalankan aplikasi

Persyaratan: Node.js 22 atau lebih baru. Sharp digunakan untuk encoding gambar standar.

```bash
git clone https://github.com/arfajhf/DualVision.git
cd DualVision
npm install
npm test
npm start
```

Buka http://127.0.0.1:8080. Port dapat diubah dengan `PORT=8081 npm start`. Server hanya mendengarkan pada loopback dan menolak host serta origin luar. Jangan mengeksposnya ke internet melalui reverse proxy.

## Integrasi Keitaro 11 Expert (opsional)

Versi alpha menambahkan menu **Integrations** untuk menguji akses laporan dan menyinkronkan statistik bot agregat dari Keitaro. Dashboard lokal dapat berjalan tanpa Keitaro.

1. Salin template konfigurasi: `cp .env.example .env`.
2. Isi `KEITARO_BASE_URL` dengan origin HTTPS tracker, tanpa path, dan `KEITARO_API_KEY` dengan kunci Admin API yang memiliki izin laporan. Gunakan akses minimum yang diperlukan.
3. Simpan `.env` secara lokal (`chmod 600 .env`). Jangan commit atau bagikan kunci.
4. Jalankan ulang `npm start`, buka Integrations, klik **Test connection**, pilih periode, lalu **Sync report**.

Integrasi hanya membangun laporan agregat `clicks` dan `bots`, melalui `POST /admin_api/v1/report/build` dengan `dimensions` dan `measures` sesuai dokumentasi API saat pengembangan. Angka "Not flagged" merupakan selisih total klik dan bot yang terdeteksi, bukan jumlah manusia terverifikasi.

Statistik Keitaro tetap terpisah dari log gambar DualVision. Tidak ada upload gambar, data request, alamat IP, User-Agent, atau routing konten melalui Keitaro. Permintaan laporan dipicu manual, menggunakan HTTPS, timeout 8 detik, cache 30 detik untuk setiap periode, dan tidak mengikuti redirect upstream.

Pengujian integrasi menggunakan respons API mock. Koneksi dan skema respons server Expert milik pengguna masih harus divalidasi dengan **Test connection**. Jika tracker mengembalikan format tak dikenal, dashboard menunjukkan error, bukan statistik nol yang menyesatkan.

Referensi resmi: [Keitaro Admin API](https://docs.keitaro.io/en/development/admin-api.html), [API Reference](https://admin-api.docs.keitaro.io/).

## Alur penggunaan

1. Upload dua gambar PNG/JPEG masing-masing maksimal 6 MiB pada Image Generator.
2. Generate master container. Pilih PNG, JPG, atau WebP di Image Library dan klik **Download A** untuk mengunduh gambar utama. Inspector juga menyediakan ekspor eksplisit gambar B.
3. Inspect untuk melihat tipe file, ukuran, hash SHA-256, dan status integritas.
4. Pilih skenario Browser/Bot lab/Unknown pada Detection Lab. Uji User-Agent dan lihat gambar A/B yang dipilih dalam simulasi.
5. Buka **Open monitor image** untuk membuat request aktual. Dashboard dan Request Logs menampilkan klasifikasi dengan alasan, waktu, dan mode.
6. Jalankan `npm test` untuk menguji container, klasifikasi, dan alur HTTP.

## Ekspor gambar standar

Image Library menyediakan PNG, JPG, dan WebP. Ekspor menggunakan Sharp untuk mendekode dan mengenkode ulang gambar yang dipilih, bukan hanya mengganti ekstensi. PNG dan WebP mempertahankan transparansi jika ada; JPG menggunakan latar putih untuk piksel transparan. Metadata asli tidak ikut disalin.

- `.dvs` tetap disimpan sebagai master privat di direktori data lokal. Tidak ada lagi endpoint untuk mengunduh master container; rute lama `/download` sekarang mengekspor gambar A sebagai PNG.
- Ekspor dari Image Library selalu gambar A. Inspector menyediakan pilihan eksplisit untuk ekspor A dan B secara terpisah.
- File hasil ekspor dapat dibuka di galeri standar. File tidak mengandung dua payload, kode deteksi User-Agent, maupun callback monitoring. Konversi eksternal tidak otomatis terhubung kembali ke DualVision.
- Input gambar PNG/JPEG maksimal 6 MiB; ekspor maksimal 16 megapiksel dan 32 MiB. JPG/WebP memakai kualitas 90.

Untuk memperbarui instalasi lama, jalankan `git pull origin main`, `npm install`, lalu restart aplikasi. Semua master DVS1 lama tetap dapat digunakan tanpa migrasi data.

## Format container DVS1

| Bagian | Isi |
| --- | --- |
| 4 byte | Signature ASCII `DVS1` |
| 4 byte | Panjang JSON header, unsigned big-endian |
| Header | Versi dan metadata dua gambar: MIME, ukuran, SHA-256 |
| Payload A | Byte asli gambar utama |
| Payload B | Byte asli gambar alternatif |

DVS1 bukan format gambar standar atau PNG polyglot. File membutuhkan aplikasi ini untuk inspeksi dan ekstraksi. Hash menguji integritas, bukan enkripsi atau autentikasi.

## Klasifikasi dan privasi

- **Browser-shaped:** terdapat penanda browser.
- **Automated:** terdapat penanda otomatisasi umum.
- **Unknown:** User-Agent absen atau tidak dikenali.
- User-Agent mudah diubah; hasil bukan bukti bahwa pengakses manusia atau bot.
- Pemilihan A/B hanya dilakukan dalam simulator yang eksplisit. Endpoint pemantauan aktual menyajikan gambar A secara konsisten bagi semua klien agar tidak mengelabui peninjauan atau pengguna.
- Log aktual dan lab dipisahkan, tidak menyimpan IP, dan terbatas pada 500 event terakhir dalam memori (100 terbaru ditampilkan). Penghitungan statistik dan log direset saat aplikasi dimatikan.
- Container disimpan dalam direktori lokal `data/`, yang diabaikan Git. Ukuran dan signature gambar diperiksa; ini belum merupakan decoder/validator gambar lengkap.
- Aplikasi untuk lingkungan riset milik sendiri, bukan deployment produksi atau pengumpulan data personal tanpa persetujuan.

## Struktur

```
src/container.mjs   Penyimpanan dan pemeriksaan DVS1
src/export.mjs      Ekspor PNG, JPG, dan WebP
src/classify.mjs    Klasifikasi User-Agent
src/keitaro.mjs     Adapter laporan agregat Keitaro (opsional)
src/server.mjs      Server HTTP lokal dan API
public/             Dashboard responsif
test/               Unit dan integration tests
```

## Roadmap

PoC memakai Node.js, frontend JavaScript tanpa framework, dan Sharp untuk ekspor gambar. Migrasi Go, React/TypeScript, PostgreSQL, Redis, autentikasi, dan WebSocket belum termasuk versi ini; monitoring saat ini menggunakan polling setiap dua detik.

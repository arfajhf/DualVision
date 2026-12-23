# DualVision v0.1.0

DualVision merupakan proof of concept laboratorium forensik digital lokal untuk mengemas dua gambar dalam satu container, memeriksa integritas file, memantau request HTTP, dan menguji klasifikasi User-Agent.

## Menjalankan aplikasi

Persyaratan: Node.js 22 atau lebih baru. Tidak ada dependensi pihak ketiga.

```bash
git clone https://github.com/arfajhf/DualVision.git
cd DualVision
npm test
npm start
```

Buka http://127.0.0.1:8080. Port dapat diubah dengan `PORT=8081 npm start`. Server hanya mendengarkan pada loopback dan menolak host serta origin luar. Jangan mengeksposnya ke internet melalui reverse proxy.

## Alur penggunaan

1. Upload dua gambar PNG/JPEG masing-masing maksimal 6 MiB pada Image Generator.
2. Generate file `.dvs` dan unduh dari Image Library.
3. Inspect untuk melihat tipe file, ukuran, hash SHA-256, dan status integritas.
4. Pilih skenario Browser/Bot lab/Unknown pada Detection Lab. Uji User-Agent dan lihat gambar A/B yang dipilih dalam simulasi.
5. Buka **Open monitor image** untuk membuat request aktual. Dashboard dan Request Logs menampilkan klasifikasi dengan alasan, waktu, dan mode.
6. Jalankan `npm test` untuk menguji container, klasifikasi, dan alur HTTP.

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
src/classify.mjs    Klasifikasi User-Agent
src/server.mjs      Server HTTP lokal dan API
public/             Dashboard responsif
test/               Unit dan integration tests
```

## Roadmap

PoC memakai Node.js dan frontend JavaScript tanpa dependensi agar mudah dijalankan dan diuji. Migrasi Go, React/TypeScript, PostgreSQL, Redis, autentikasi, dan WebSocket belum termasuk versi ini; monitoring saat ini menggunakan polling setiap dua detik.

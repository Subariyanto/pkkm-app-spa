# PKKM App SPA

Aplikasi web Penilaian Kinerja Kepala Madrasah (PKKM) untuk Pengawas Madrasah / Pokjawas Kemenag.

**Live:** _belum di-deploy_

**Repo:** _belum di-init_

## Stack

- Vanilla JS SPA, hash routing
- Bootstrap 5 + Bootstrap Icons (CDN)
- ExcelJS (CDN) untuk export rekap
- localStorage (key prefix `pkkm_v1_`)
- PWA: manifest.json, sw.js (network-first untuk app shell)

## Struktur Data

5 komponen penilaian, masing-masing punya beberapa aspek (skor 1-4):

1. **Pengembangan Madrasah** (PM) - 6 aspek
2. **Pelaksanaan Tugas Manajerial** (MJ) - 8 aspek
3. **Pengembangan Kewirausahaan** (KW) - 5 aspek
4. **Supervisi Guru & Tendik** (SP) - 5 aspek
5. **Hasil Kinerja Kepala Madrasah** (HK) - 6 aspek

**Skor:** 1 (Kurang), 2 (Cukup), 3 (Baik), 4 (Amat Baik).

**Rumus:**
- Nilai komponen = (Σskor / Σmaks) × 100
- Nilai akhir = Σ(nilai komponen × bobot) / Σbobot

**Sebutan akhir:**
- > 90 Amat Baik
- > 75 Baik
- > 60 Cukup
- > 50 Sedang
- ≤ 50 Kurang

Bobot komponen default 20% × 5; bisa diubah di menu **Pengaturan**.

## Modul

- Beranda - dashboard ringkas
- Kepala Madrasah - CRUD data kamad binaan
- Penilaian - pilih periode + kamad → form skoring per aspek
- Rekap - tabel nilai per kamad per periode + Export Excel
- Cetak - laporan A4 siap TTD pengawas + ketua pokjawas
- Instrumen - viewer instrumen lengkap
- Backup - export/import JSON, wipe data
- Pengaturan - bobot komponen + identitas TTD

## Cara Pakai Lokal

```powershell
cd C:\Users\subar\.openclaw\workspace\pkkm-app-spa
node generate-icons.js          # buat icon-192/512.png (sekali saja)
# Buka index.html via server lokal (mis: vscode Live Server) atau:
python -m http.server 8080
# lalu buka http://localhost:8080
```

Service worker hanya aktif via `http(s)://`, tidak via `file://`.

## Catatan

- Data per-device. Pindah device → Backup → Restore manual.
- Sprint 1: CRUD + skoring + rekap + cetak (selesai).
- Sprint 2 (todo): upload bukti dukung, import xlsm, integrasi rata-rata PKG.
- Sprint 3 (todo): multi-periode lintas tahun, rekap KKMA.

## PKB per Madrasah

Menu **PKB** membuka `#/pkb`: pilih madrasah/kepala madrasah, lalu **Isi PKB**
atau **Lanjutkan / Edit PKB** pada periode yang sesuai. Periode milik madrasah
lain tidak ditampilkan; periode lama bersama tetap tersedia. Riwayat kepala
madrasah tetap terpisah, sesuai relasi `kamad_id` + `periode_id` yang sudah ada.

- Jika nilai sudah tersedia, lima sub-aspek terendah menjadi prioritas awal.
- Jika belum ada nilai, tambah prioritas manual dari sub-aspek instrumen jenjang
  terkait. Komponen HK tersedia untuk periode 4 tahunan saja.
- Isi unsur, jenis, kegiatan, dan catatan/target. Perubahan langsung disimpan di
  perangkat; status pengiriman server tetap mengikuti ikon awan aplikasi.
- **Refresh Prioritas** menambahkan/memperbarui prioritas hasil penilaian tanpa
  menghapus rencana manual atau rencana lama. **Isi Otomatis** tetap meminta
  konfirmasi sebelum menimpa kolom yang sudah terisi.
- Cetak dan kedua menu rekap PKB tetap menggunakan data yang sama.

Tidak ada migrasi atau tabel baru: data tetap pada `pkkm_v2_pkb`, masuk backup
JSON dan scope cloud `pkb` melalui mekanisme akun/pemilik data yang sudah ada.

### Verifikasi PKB

```sh
node --check app.js
node --check db.js
# Dengan Playwright + Chromium yang sudah terpasang:
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node tests/pkb-browser.cjs
```

Tes memakai server lokal sementara dan profil browser terisolasi, tanpa auth
atau request API eksternal. Mencakup menu, periode per madrasah dan periode
bersama, tambah manual, pemisahan data, penyimpanan langsung, hook cloud,
perlindungan rencana saat refresh, periode tidak sesuai, empty state, serta
penolakan upsert pada data read-only. Pengiriman/hydrate server nyata harus
smoke-test pada akun uji setelah publikasi; tes tidak membuktikan koneksi VPS.

### Publikasi perubahan PKB

Publikasikan `index.html`, `app.js`, dan `db.js` bersama-sama lewat mekanisme
hosting statis yang biasa digunakan. Parameter versi script sudah diperbarui.
Tidak perlu migrasi SQL, reset localStorage, atau import ulang data. Setelah
publikasi, refresh aplikasi (Ctrl+Shift+R bila perlu), buka menu PKB, isi satu
kegiatan pada akun uji, periksa indikator awan, lalu buka kembali setelah
refresh. Jangan hapus data browser sebagai langkah pembaruan.

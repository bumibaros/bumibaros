# Buku Kontrakan

Aplikasi web untuk arus kas, sewa kontrakan, dan hutang rumah. Tanpa proses build.

## 1. Buat database
1. Daftar di https://supabase.com lalu **New project**.
2. Buka **SQL Editor**, tempel seluruh isi `supabase.sql`, klik **Run**.

## 2. Sambungkan web ke database
Di Supabase: **Project Settings** salin **Project URL** (Data API) dan **Publishable key** (API Keys).
Tempel ke `config.js`. **Jangan pernah** memasukkan *secret key* / *service_role*.

## 3. Pasang di GitHub Pages
1. Buat repository baru di GitHub (akun gratis: pilih **Public**).
2. Ekstrak zip dulu. Lalu **Add file > Upload files**, unggah **semua file** berikut (langsung, bukan di dalam folder), **Commit**:
   `index.html`, `style.css`, `app.js`, `logic.js`, `config.js`, `supabase-lib.js` (`supabase.sql` dan `README.md` boleh ikut).
3. **Settings > Pages > Deploy from a branch > main / (root) > Save**.
4. Tunggu 1-2 menit, alamat web muncul di halaman itu. Di HP: menu browser > **Tambahkan ke layar utama**.

## 4. Buat akun di web
Buka web-nya, isi username dan PIN, klik **Buat akun**. Lakukan **segera** setelah web online,
karena akun pertama menjadi pemilik. Pengguna lain ditambahkan dari **Atur > + Pengguna**.
Tidak perlu email dan tidak perlu mengatur Authentication di Supabase.

## Cara pakai
1. **Atur > Ubah saldo awal**: isi uang kas dan bank saat ini.
2. **Kontrakan > + Kontrakan**, lalu **+ Penyewa**.
3. Sewa yang belum lunas saat bulan berganti **otomatis jadi hutang** (sejak penyewa dicatat, paling awal Des 2026).
   Lewat **Isi hutang** Anda bisa menambah bulan lama, mengubah, atau menghapusnya.
4. Tombol **Bayar** otomatis menambah saldo kas/bank. Jangan diinput lagi di Arus Kas.
   Uang mengisi sewa bulan saat bayar dulu, sisanya mengurangi hutang dari bulan terbaru, lalu jadi bayar di muka.
5. **Hapus** kontrakan, penyewa, atau pembeli ikut menghapus pembayarannya dari Arus Kas.
   Kalau penyewa hanya pindah dan riwayatnya mau disimpan, pakai **Penyewa keluar**.
6. **Hutang Rumah**: data pembeli, cicilan, dan status sertifikat.
7. **Arus Kas**: isi *Untuk siapa* agar muncul rekap per orang.

## Pembaruan dari versi sebelumnya
Jalankan `update.sql` di SQL Editor **dulu**, baru unggah file yang baru ke GitHub.

## Keamanan & catatan
- Data hanya bisa dibuka setelah login, walaupun kode web-nya publik.
- PIN diacak (hash) di database. 5 kali salah = terkunci 15 menit. Sesi login berlaku 30 hari.
- Pakai PIN yang panjang (8 angka atau lebih), jangan tanggal lahir.
- Lupa PIN pemilik: di SQL Editor jalankan `delete from public.accounts;` lalu buat akun lagi (data keuangan tetap ada).
- Paket gratis Supabase bisa menjeda project yang lama tidak dipakai; aktifkan lagi dari dashboard Supabase.
- Sesekali klik **Atur > Unduh cadangan data**.

## Kalau web tidak terbuka
- Halaman akan menuliskan penyebabnya. Perbaiki file yang disebut, unggah ulang, tunggu 1-2 menit.
- Muat ulang tanpa cache: di komputer Ctrl+Shift+R; di HP buka di tab penyamaran.
- Jangan membuka `index.html` langsung dari dalam zip; pakai alamat GitHub Pages.
- Isi `config.js` yang benar bentuknya seperti ini (tanda kutip lurus `"`):
  ```js
  window.CONFIG = {
    SUPABASE_URL: "https://abcdefgh.supabase.co",
    SUPABASE_KEY: "sb_publishable_xxxxxxxx"
  };
  ```

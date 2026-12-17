# Prompt untuk Claude Code: Aplikasi Denah 2D/3D Rumah Tanjungsari (Versi 1)

Salin seluruh isi di bawah garis ini ke Claude Code, di folder proyek kosong.

---

## Peran dan tujuan

Kamu membangun web app kecil untuk **satu rumah saja** (rumahku di Tanjungsari, Sumedang). Cara kerjanya meniru **Home.by.me**: aku menggambar tembok di denah 2D, ruangan terbentuk otomatis, pintu dan jendela dipasang di tembok, lalu hasilnya langsung terlihat dalam 3D. Tujuan utamanya adalah **mencatat ukuran asli rumah saat aku mengukur dengan meteran laser**, memeriksa apakah ukurannya konsisten, lalu mengekspor datanya supaya bisa dibangun ulang di Blender.

Ini **versi 1**: struktur saja (tembok, ruangan, pintu, jendela, tinggi, level lantai). Belum ada perabot, material, lantai 2, atau atap.

Bahasa antarmuka: **Bahasa Indonesia**. Satuan input dan tampilan: **cm**. Satuan ekspor: **meter** (supaya cocok dengan Blender).

## Teknologi

- Vite + TypeScript + three.js. Boleh React kalau membantu, tapi jaga tetap ringan.
- Tanpa backend. Simpan otomatis ke `localStorage`, plus ekspor/impor file JSON.
- Harus bisa di-build jadi situs statis (`npm run build`) dan di-deploy ke GitHub Pages, supaya bisa dibuka di HP saat mengukur.
- Tes unit untuk geometri pakai Vitest.

Sebelum menulis kode, buat rencana singkat (struktur folder, model data, urutan fitur) dan tunjukkan ke aku. Setelah aku setujui, kerjakan bertahap dan jalankan tes di setiap tahap.

## Sistem koordinat (WAJIB sama dengan model Blender)

- **x** = dari depan rumah (barat, menghadap jalan dan gunung) ke belakang (timur). Arah x+ = timur.
- **y** = dari selatan ke utara. Arah y+ = utara.
- **z** = tinggi, 0 = lantai dalam rumah (lantai 1).
- Di layar 2D: barat di kiri, utara di atas. Tampilkan mata angin kecil (U/S/B/T).
- Kavling: lebar 768 cm (y 0 sampai 768), dalam sekitar 1290 cm. **Garis depan kavling miring** mengikuti `x = y / 7.5` (dalam meter). **Tembok timur juga miring**, besar kemiringannya belum diketahui (akan diukur).

## Fitur versi 1

### 1. Editor tembok 2D (gaya Home.by.me)
- Alat **Tembok**: klik/tap titik ke titik. Tembok tersambung di ujung (node bersama). Klik dua kali atau Enter untuk selesai. Esc untuk batal.
- Saat menggambar, aku bisa **langsung mengetik panjang** (cm) lalu Enter. Arah mengikuti kursor.
- Snap sudut: 90° (default), 45°, atau bebas. Snap ke ujung/tengah tembok lain, dan ke garis depan kavling yang miring.
- Tebal tembok per tembok (default 10 cm, bisa diubah). Tembok batas kavling default 10 cm.
- **Garis ukuran** di setiap tembok, menampilkan panjang **sisi dalam ruangan** (plester ke plester). Klik angka untuk mengetik panjang baru. Pilih ujung mana yang diam (anchor), dan tembok tersambung ikut menyesuaikan.
- Pilih tembok/node: geser node, hapus tembok, pecah tembok (tambah node di tengah).
- Undo/redo (Ctrl+Z / Ctrl+Y, dan tombol di layar).
- Zoom, pan, grid 10 cm dan 1 m. Di HP: pinch zoom dan geser dua jari.

### 2. Ruangan otomatis
- Deteksi ruangan dari area tertutup yang dibentuk tembok (siklus minimal pada graf tembok).
- Tiap ruangan punya: nama, jenis (kamar, ruang bersama, dapur/servis, kamar mandi/WC, tangga, luar/teras/carport, sumur cahaya), **luas bersih**, **tinggi plafon** (cm), **level lantai** (cm, relatif terhadap lantai dalam), dan status **"Sudah diukur"**.
- Ruangan yang sudah diukur diberi tanda visual (misalnya garis hijau). Tampilkan progres "X dari Y ruangan sudah diukur".

### 3. Mode ukur "jalan keliling"
Ini input utama saat mengukur di lapangan, terutama di HP:
- Pilih titik awal (misalnya sudut barat daya ruangan).
- Masukkan berurutan: panjang tembok (cm), lalu belok (default kanan 90°, bisa diganti kiri, atau sudut lain untuk tembok miring), dan seterusnya sampai kembali ke titik awal.
- App menghitung **selisih penutupan** (jarak titik akhir ke titik awal). Kalau lebih dari 2 cm, beri peringatan.
- Masukkan **diagonal hasil ukur** (dua diagonal). App membandingkan dengan diagonal hitungan dan menyarankan koreksi sudut kalau ruangan ternyata tidak siku.
- Hasilnya menjadi tembok/ruangan di denah, dan bisa disambungkan ke ruangan sebelah (tebal tembok di antaranya).

### 4. Pintu, jendela, dan bukaan
- Jenis: pintu, jendela, ventilasi/roster, glass block, bukaan tanpa daun, pintu lipat.
- Pasang dengan seret ke tembok, lalu atur di panel:
  - tembok mana dan **jarak dari sudut/ujung tembok** (cm, pilih ujung acuan),
  - lebar, **ambang bawah**, **ambang atas** (cm dari lantai),
  - jumlah daun, arah buka (dalam/luar, engsel kiri/kanan), catatan bebas.
- Di 2D tampilkan simbol standar denah (busur pintu, garis jendela).
- Validasi: bukaan tidak boleh melewati ujung tembok atau bertumpuk.

### 5. Tampilan 3D
- Tombol **2D / 3D / Berdampingan** (berdampingan default di layar lebar, tab di HP).
- Tembok diekstrusi setinggi plafon ruangan, dengan lubang untuk bukaan (cukup susun potongan tembok di bawah ambang, di atas ambang, dan di kiri-kanan bukaan, tanpa CSG berat). Kusen dan kaca sederhana.
- Lantai per ruangan sesuai level lantainya. Dak opsional (tebal default 12 cm, bisa disembunyikan).
- Kamera: orbit, tampak atas, dan **mode jalan orang pertama** (WASD di laptop, joystick virtual di HP).
- **Potong tembok** seperti The Sims: tembok penuh, setengah tinggi, atau rendah.
- Klik objek di 3D untuk memilihnya di panel (sinkron dengan 2D).

### 6. Data, simpan, ekspor
- Autosave ke `localStorage`. Data versi lama harus tetap bisa dimuat (sertakan `schemaVersion` dan migrasi).
- Tombol **Ekspor JSON** (unduh file, dan juga salin ke clipboard karena di HP unduhan kadang sulit) dan **Impor JSON**.
- Dokumentasikan skema JSON di `docs/schema.md`. Minimal berisi: nodes (id, x, y), walls (id, nodeA, nodeB, thickness, height opsional), rooms (id, name, type, polygon, floorLevel, ceilingHeight, measured, measuredDiagonals, notes), openings (id, wallId, type, offsetFrom: "A"|"B", offset, width, sill, head, leaves, swing, notes), lot (polygon), meta (tanggal, catatan).
- Ekspor dalam meter dengan sistem koordinat di atas.

### 7. Skrip impor Blender
- Buat `tools/blender_import.py`: membaca JSON ekspor dan membangun tembok (dengan lubang bukaan), lantai, dan kusen sederhana di Blender 5.x lewat `bpy`.
- Fungsi utama: `build_from_json(path, prefix="DE_", offset=(0,0,0))`, supaya aku bisa menempatkan hasilnya di kavling mana pun.
- Objek dikelompokkan ke koleksi per jenis (Struktur, Lantai, Pintu_Jendela).

### 8. Data awal (perkiraan, untuk diganti hasil ukur)
Sediakan tombol **"Muat denah lama (perkiraan)"** dengan data berikut (meter, sistem koordinat di atas, ukuran dalam ruangan):

| Ruangan | x | y | Catatan |
|---|---|---|---|
| Teras depan | garis kavling sampai 1,60 | 0,10 sampai 3,14 | ada roster putih di atas benteng batu kali, tanpa pintu pagar |
| Room 2 (kamar depan) | 1,60 sampai 4,52 | 0,10 sampai 3,04 | sudah diukur meteran: 285 (U/S) × 270 (B/T); ada penopang permanen di tembok selatan, tebal sekitar 10 cm di atas dan 12 cm di bawah |
| Carport | garis kavling sampai 4,52 | 3,14 sampai 7,58 | |
| Patio (samping carport) | 4,52 sampai 5,50 | 3,93 sampai 7,58 | |
| Ruang tengah | 4,62 sampai 9,69 | 0,10 sampai 3,83 | tangga lurus di sepanjang tembok selatan, 18 anak tangga, injakan sekitar 28 cm |
| Room 7 (kamar utama) | 9,79 sampai 12,79 | 0,10 sampai 3,83 | glass block di tembok belakang |
| Room 4 | 5,60 sampai 8,07 | 3,93 sampai 7,58 | |
| Dapur | 8,17 sampai 11,17 | 3,93 sampai 6,56 | |
| Room 9 (sumur cahaya, jemuran) | 8,17 sampai 11,17 | 6,66 sampai 7,58 | terbuka ke atas, kanopi bening |
| KM/WC selatan | 11,27 sampai 12,79 | 3,93 sampai 5,70 | |
| KM/WC utara | 11,27 sampai 12,79 | 5,80 sampai 7,58 | toren di atasnya |

Tinggi lantai ke bawah dak sekitar 320 cm, tebal dak sekitar 12 cm. Keramik lantai 40 × 40 cm (berguna untuk cek ukuran).

## Kriteria selesai (harus lulus)

- Tes unit: persegi panjang 285 × 270 cm menghasilkan luas 7,70 m² dan diagonal 392,6 cm. Mode jalan keliling dengan 4 tembok 90° menutup dengan selisih 0. Mengubah panjang tembok dengan anchor di satu ujung menggeser node yang benar dan tembok tersambung ikut menyesuaikan. Deteksi ruangan menemukan 2 ruangan dari dua persegi panjang yang berbagi satu tembok. Bukaan yang melewati ujung tembok ditolak.
- Aku bisa menggambar room 2 dengan mengetik angka saja (tanpa menyeret), memasang 1 pintu dan 3 jendela, dan melihatnya benar di 3D.
- Ekspor → impor menghasilkan denah yang identik.
- `tools/blender_import.py` membangun ulang denah contoh di Blender tanpa error.
- Bisa dipakai nyaman di HP (layar sekitar 390 px): tombol minimal 44 px, input angka memunculkan keyboard angka.
- `npm run build` berhasil, dan ada petunjuk deploy ke GitHub Pages di README.

## Di luar cakupan versi 1
Perabot, material dan warna, lantai 2, atap, profil jalan yang menanjak, render realistis, sinkron antarperangkat, dan akun pengguna. Rancang model datanya supaya fitur-fitur ini bisa ditambahkan nanti tanpa mengubah format secara besar.

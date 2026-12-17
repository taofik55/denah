# Denah Rumah Tanjungsari — versi 1

Web app kecil untuk mencatat ukuran asli rumah di Tanjungsari (Sumedang) saat mengukur dengan meteran laser, memeriksa konsistensinya, melihatnya dalam 3D, lalu mengekspor ke Blender. Cara kerjanya mirip Home.by.me: gambar tembok di denah 2D, ruangan terbentuk otomatis, pasang pintu/jendela, hasilnya langsung terlihat di 3D.

Versi 1 = **struktur saja**: tembok, ruangan, pintu/jendela/bukaan, tinggi plafon, level lantai. Belum ada perabot, material, lantai 2, atau atap.

- Antarmuka Bahasa Indonesia, input & tampilan dalam **cm**, ekspor dalam **meter**.
- Koordinat: **x** = barat→timur (depan→belakang), **y** = selatan→utara, **z** = atas; 0 = lantai dalam lantai 1. Sama dengan Blender.
- Tanpa server: tersimpan otomatis di browser (`localStorage`), plus ekspor/impor JSON.

## Menjalankan

Butuh Node.js 18 atau lebih baru.

```bash
npm install
npm run dev        # buka alamat yang muncul (juga bisa dari HP di Wi-Fi yang sama)
npm test           # tes unit geometri (Vitest)
npm run build      # situs statis di folder dist/
npm run preview    # coba hasil build
npm run sample     # tulis ulang docs/contoh_denah.json dan docs/contoh_room2.json
```

## Cara pakai singkat

| Alat | Fungsi |
|---|---|
| **Pilih** (V) | Ketuk tembok/ruangan/bukaan/titik. Seret titik untuk menggeser. Ketuk **angka ukuran** untuk mengetik panjang baru dan memilih ujung yang ditahan. |
| **Tembok** (T) | Ketuk titik ke titik. Ketik panjang (cm) + Enter, atau isi *Panjang* lalu tombol arah ↑→↓←. Ketuk dua kali / **Selesai** untuk berhenti. Snap 90°/45°/bebas, ke ujung/tengah tembok, dan ke garis kavling miring. Centang *Pemisah ruang* untuk batas tanpa tembok (teras/carport). |
| **Bukaan** (B) | Pilih jenis, ketuk tembok. Atur jarak dari sudut, lebar, ambang bawah/atas, daun, arah buka di panel. |
| **Ukur keliling** (U) | Input utama di lapangan, lihat di bawah. |

**Mode ukur jalan keliling** (paling nyaman di HP):

1. Ketuk sudut dalam ruangan sebagai titik awal (titik menempel ke sudut dalam ruangan yang ada, atau ke sudut **di seberang tembok** untuk ruangan sebelah), atau ketik x, y.
2. Pilih arah tembok pertama (default utara), lalu isi panjang sisi dalam berurutan. Default belok **kanan 90°**; ganti ke kiri atau sudut lain untuk tembok miring.
3. App menghitung **selisih penutupan**. Lebih dari 2 cm = peringatan.
4. Untuk ruangan 4 sisi, isi **dua diagonal** hasil ukur. App membandingkan dengan diagonal hitungan dan menyarankan sudut dalam; tombol **Terapkan koreksi sudut** memperbarui sudut belok.
5. **Buat ruangan**: tembok dibuat di luar sisi dalam (setengah tebal), lalu dilas ke denah. Tembok yang berimpit dengan ruangan sebelah otomatis menyatu. Ruangan langsung ditandai *Sudah diukur* (garis hijau).

Contoh Room 2 (285 U/S × 270 B/T) hanya dengan angka: Ukur keliling → x = 160, y = 10 → arah Utara → 285, 270, 285, 270 → Buat ruangan. Hasil: 7,70 m², diagonal 392,6 cm. Lalu pilih tiap tembok dan ketuk **+ Pintu** / **+ Jendela** di panel.

**3D**: tombol 2D / 3D / Berdampingan (di HP jadi tab). Kamera Orbit, Atas, dan **Jalan** (WASD/panah, Shift cepat, Q/E putar, seret untuk melihat; joystick di HP). Potong tembok: Penuh / ½ / Rendah. Centang *Dak* untuk menampilkan pelat dak. Klik objek 3D untuk memilihnya di panel.

**Data** (menu ☰): Ekspor JSON (unduh), Salin JSON (untuk HP yang susah mengunduh), Impor file / Tempel JSON, **Muat denah lama (perkiraan)**, Denah baru. Undo/redo: Ctrl+Z / Ctrl+Y atau tombol ↶ ↷.

> Data hanya tersimpan di browser yang dipakai. Ekspor JSON secara berkala sebagai cadangan, terutama sebelum membersihkan data browser.

## Ke Blender

1. Ekspor JSON dari app.
2. Di Blender 5.x: **Scripting** → buka `tools/blender_import.py` → isi `JSON_PATH` → **Run Script**. Atau dari konsol Python:

   ```python
   import sys; sys.path.append(r"C:\path\ke\proyek\tools")
   import blender_import as bi
   bi.build_from_json(r"C:\path\denah.json", prefix="DE_", offset=(0, 0, 0))
   ```

   Atau baris perintah: `blender --python tools/blender_import.py -- denah.json DE_ 0 0 0`
3. Hasil: koleksi `DE_Denah` berisi `DE_Struktur` (tembok berlubang, dak), `DE_Lantai`, `DE_Pintu_Jendela` (kusen, kaca, daun). `offset` menggeser seluruh hasil supaya bisa ditempatkan di kavling mana pun. Menjalankan ulang dengan prefix sama mengganti objek lama.

Tes skrip tanpa Blender: `python tools/test_blender_import.py` (memakai `bpy` tiruan).

## Deploy ke GitHub Pages

1. Buat repo GitHub, lalu dorong proyek ini ke branch `main`:
   ```bash
   git init && git add . && git commit -m "Denah 3D v1"
   git branch -M main
   git remote add origin https://github.com/<akun>/<repo>.git
   git push -u origin main
   ```
2. Di GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Workflow `.github/workflows/deploy.yml` menjalankan tes, build, lalu deploy otomatis setiap push ke `main`. Alamatnya `https://<akun>.github.io/<repo>/`.
4. Buka alamat itu di HP. Untuk akses cepat: menu browser → *Tambahkan ke layar utama*.

`vite.config.ts` memakai `base: './'`, jadi build juga jalan dari subfolder repo mana pun tanpa diubah.

## Dokumen

- [docs/schema.md](docs/schema.md) — skema JSON, satuan, field turunan, migrasi.
- [docs/rencana.md](docs/rencana.md) — struktur folder, model data, urutan pengerjaan.
- [docs/contoh_denah.json](docs/contoh_denah.json) — denah lama (perkiraan) dalam format ekspor.
- [docs/contoh_room2.json](docs/contoh_room2.json) — Room 2 hasil ukur keliling + 1 pintu + 3 jendela.

## Di luar cakupan versi 1

Perabot, material & warna, lantai 2, atap, profil jalan menanjak, render realistis, sinkron antarperangkat, akun pengguna. Model data sudah disiapkan agar bisa ditambah sebagai field opsional (lihat skema).

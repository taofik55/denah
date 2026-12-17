# Rencana versi 1

## Struktur folder

```
index.html               kerangka halaman + toolbar
src/
  main.ts                penghubung: toolbar, menu data, keyboard, tampilan 2D/3D
  styles.css             tema terang/gelap, tata letak HP & laptop
  model/
    types.ts             model data (cm)
    plan.ts              konstanta, plan kosong, format angka
    store.ts             state, undo/redo, simpan otomatis localStorage
    serialize.ts         ekspor/impor JSON (meter), migrasi schemaVersion
    sample.ts            "Muat denah lama (perkiraan)"
  geometry/              logika murni, dites Vitest
    vec.ts, polygon.ts   vektor, luas, offset poligon
    walls.ts             tembok, node, pecah/gabung/las, posisi bukaan
    rooms.ts             deteksi ruangan (siklus minimal), poligon dalam, luas
    openings.ts          validasi bukaan, potongan tembok (2D/3D/Blender)
    edit.ts              ubah panjang dengan anchor, ruangan dari poligon dalam
    walk.ts              mode ukur jalan keliling, penutupan, diagonal
    snap.ts              snap sudut / ujung / tengah / garis kavling / grid
  ui/
    editor2d.ts          editor SVG: gambar, pilih, seret, garis ukuran, pinch
    view3d.ts            three.js: orbit, atas, jalan, potong tembok, klik pilih
    panel.ts             panel properti
    walkPanel.ts         panel mode ukur keliling
    dialogs.ts           dialog angka/teks, notifikasi
tests/                   Vitest
tools/blender_import.py  skrip Blender (+ test_blender_import.py dengan bpy tiruan)
scripts/export-sample.ts buat docs/contoh_*.json
docs/                    skema JSON, contoh, rencana
```

## Model data

Satu sumber kebenaran: **node + tembok** (garis as). Ruangan tidak digambar langsung, tapi dideteksi dari siklus tembok tertutup; data ruangan (nama, jenis, plafon, status ukur) menempel lewat `nodeIds` dan dicocokkan ulang setiap kali tembok berubah. Bukaan menempel ke tembok dengan jarak dari sudut plester. Semua panjang internal dalam cm (dibulatkan 0,01 cm), ekspor dalam meter.

## Urutan pengerjaan

1. Geometri inti + tes (luas, diagonal, deteksi ruangan, anchor, bukaan, jalan keliling).
2. Ekspor/impor + migrasi + data awal + tes identik.
3. Editor 2D: tembok, snap, garis ukuran, pilih/seret, undo/redo, zoom/pan/pinch.
4. Panel properti + mode ukur keliling.
5. Tampilan 3D: tembok berlubang, lantai, dak, kamera orbit/atas/jalan, potong tembok, klik pilih.
6. Skrip Blender + tes tanpa Blender.
7. README, petunjuk deploy GitHub Pages.

## Keputusan

- **Tanpa React**: DOM + SVG biasa supaya ringan di HP.
- **SVG untuk 2D**: label ukuran bisa diklik, teks tajam, mudah diuji.
- **Las otomatis** setelah menggambar: node berdekatan (≤1 cm) digabung, sambungan-T dan persilangan dipecah, tembok dobel dibuang. Ini yang membuat ruangan hasil "ukur keliling" menyatu dengan ruangan sebelahnya.
- **Ubah panjang**: ujung yang tidak ditahan bergeser sepanjang tembok; tembok yang tersambung di ujung itu (dan tidak segaris) ikut bergeser sejajar, sehingga ruangan persegi tetap persegi.
- **3D tanpa CSG**: tembok disusun dari balok (bawah ambang, atas ambang, kiri-kanan bukaan). Data potongan yang sama diekspor untuk Blender.

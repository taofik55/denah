# Skema JSON denah (schemaVersion 3)

File ekspor (**Data → Ekspor JSON**) memakai **meter**. Data simpanan otomatis di `localStorage` memakai **cm** dengan struktur yang sama (tanpa field turunan). Impor menerima keduanya; field `unit` menentukan satuannya.

## Sistem koordinat

| Sumbu | Arah | Catatan |
|---|---|---|
| x | barat → timur | depan rumah (menghadap jalan & gunung) ke belakang |
| y | selatan → utara | |
| z | ke atas | 0 = lantai dalam lantai 1 |

Sama dengan Blender (z ke atas), jadi koordinat bisa dipakai langsung. Proyek Rumah Tanjungsari: garis depan kavling miring `x = y / 7.5`. Proyek sandbox: kavling bebas atau kosong.

## Struktur tingkat atas

```jsonc
{
  "schemaVersion": 3,
  "unit": "m",                 // "m" (ekspor) atau "cm" (simpanan)
  "coordinateSystem": "…",     // teks penjelasan, diabaikan saat impor
  "meta": { "name": "Rumah Tanjungsari", "created": "ISO-8601", "updated": "ISO-8601", "notes": "" },
  "settings": { "defaultCeilingHeight": 3.2, "slabThickness": 0.12, "defaultWallThickness": 0.1 },
  "lot": { "polygon": [[0, 0], [12.9, 0], [12.9, 7.68], [1.024, 7.68]] },
  "nodes": [],
  "walls": [],
  "rooms": [],
  "openings": [],
  "furniture": []
}
```

`lot.polygon` boleh kosong (`[]`) = tanpa batas kavling (mode sandbox).

## nodes — titik sambungan tembok

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | id unik (`n_…`) |
| `x`, `y` | number | posisi di garis as tembok |

## walls — tembok

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `w_…` |
| `nodeA`, `nodeB` | string | id node ujung. Arah A→B menentukan "kiri/kanan" |
| `thickness` | number | tebal tembok termasuk plester (0 untuk pemisah) |
| `height` | number \| null | tinggi dari dasar tembok; `null` = ikut tinggi plafon ruangan di sebelahnya |
| `kind` | `"wall"` \| `"separator"` | `separator` = garis pemisah ruang tanpa tembok (teras/carport terbuka) |
| `notes` | string | catatan |
| `derived` | object | **hanya di ekspor**, lihat di bawah |

Garis as tembok = garis antara dua node. Muka plester = as ± `thickness/2`.

## rooms — ruangan

Ruangan dibentuk otomatis dari siklus tembok tertutup. Data ruangan (nama, jenis, dll.) disimpan dan dicocokkan kembali dengan `nodeIds`.

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `r_…` |
| `name` | string | |
| `type` | string | `kamar`, `ruang_bersama`, `dapur_servis`, `km_wc`, `tangga`, `luar`, `sumur_cahaya` |
| `nodeIds` | string[] | siklus node di garis as, berlawanan jarum jam |
| `floorLevel` | number | level lantai relatif lantai dalam (0) |
| `ceilingHeight` | number | tinggi lantai ke plafon/bawah dak (untuk kanopi: tinggi pasang kanopi) |
| `roof` | `"dak"` \| `"terbuka"` \| `"kanopi"` | penutup atas: dak/plafon, terbuka ke langit, atau kanopi bening (polikarbonat/kaca, dengan rangka gording ±1 m) |
| `measured` | boolean | "Sudah diukur" |
| `measuredDiagonals` | [number\|null, number\|null] \| null | diagonal hasil ukur: [barat daya→timur laut, tenggara→barat laut] |
| `notes` | string | |
| `polygon` | [x, y][] | **hanya di ekspor**: sisi dalam (plester ke plester), berlawanan jarum jam |
| `area` | number | **hanya di ekspor**: luas bersih (m²) |
| `derived.centerPolygon` | [x, y][] | **hanya di ekspor**: poligon garis as (untuk dak) |

## openings — pintu, jendela, bukaan

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `o_…` |
| `wallId` | string | tembok tempat bukaan |
| `type` | string | `pintu`, `jendela`, `ventilasi`, `glass_block`, `bukaan`, `pintu_lipat`, `pintu_geser` (pintu geser kaca, kusen aluminium) |
| `offsetFrom` | `"A"` \| `"B"` | ujung acuan jarak |
| `offset` | number | jarak dari **sudut plester** di ujung acuan sampai tepi bukaan terdekat |
| `width` | number | lebar bukaan |
| `sill` | number | ambang bawah, dari lantai (dasar tembok) |
| `head` | number | ambang atas, dari lantai |
| `leaves` | number | jumlah daun (0 untuk bukaan tanpa daun); `pintu_geser`: jumlah panel kaca 2–4 |
| `swing.side` | `"left"` \| `"right"` | sisi tembok tempat daun membuka, relatif arah A→B; `pintu_geser`: sisi tempat rel |
| `swing.hinge` | `"A"` \| `"B"` | engsel di sisi bukaan yang dekat ujung A atau B |
| `notes` | string | |
| `derived` | object | **hanya di ekspor**: `{ startFromA, endFromA }` = posisi bukaan di garis as, diukur dari node A |

"Sudut plester" di sebuah ujung = titik tempat muka plester tembok lain (yang tidak segaris) memotong tembok ini, yaitu `setengah tebal tembok lain` dari node. Bila tidak ada tembok lain di ujung itu, jaraknya diukur dari node.

## furniture — perabot

Bingkai lokal perabot: **x lokal = lebar**, **y lokal = dalam** (sisi belakang di +y, yang biasanya menempel tembok; sisi depan di −y), z = tinggi dari dasar perabot. Rotasi 0 = depan menghadap selatan.

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `f_…` |
| `type` | string | `kasur`, `sofa`, `sofa_l`, `kursi`, `meja`, `meja_tv`, `rak`, `drawer`, `lemari`, `meja_dapur`, `kulkas`, `mesin_cuci`, `wastafel`, `closet_duduk`, `closet_jongkok`, `bak_mandi`, `shower`, `zona_lantai`, `kotak` |
| `name` | string | nama bebas |
| `x`, `y` | number | titik tengah tapak |
| `rotation` | number | derajat, berlawanan jarum jam, 0–360 |
| `width`, `depth`, `height` | number | lebar, dalam, tinggi |
| `elevation` | number | tinggi dasar dari lantai ruangan (mis. lemari gantung) |
| `mirror` | boolean | cermin kiri-kanan (sisi L sofa, letak bak cuci, engsel kulkas) |
| `params` | object | parameter per jenis, lihat tabel di bawah |
| `notes` | string | |
| `derived` | object | **hanya di ekspor**: `{ base, parts }` |

Parameter (`params`). Yang bersatuan panjang ikut dikonversi cm↔m; jumlah & pilihan tidak.

| Jenis | Parameter |
|---|---|
| `kasur` | `sandaran` (tinggi sandaran kepala, panjang), `bantal` (jumlah) |
| `sofa` | `dudukan` (jumlah), `lengan` (lebar lengan), `tinggiDuduk` |
| `sofa_l` | `dalamDuduk`, `lengan`, `tinggiDuduk` (panjang) |
| `kursi` | `tinggiDuduk` |
| `meja_tv` | `tv` (lebar TV, 0 = tanpa TV) |
| `rak` | `susun` (jumlah) |
| `drawer` | `laci` (baris), `kolom` |
| `lemari` | `pintu` (jumlah) |
| `meja_dapur` | `bakCuci` (0/1), `tungku` (jumlah, 0 = tanpa kompor) |
| `kulkas` | `pintu`: 1 = satu pintu, 2 = atas-bawah, 3 = dua pintu samping |
| `mesin_cuci` | `bukaan`: 0 = depan, 1 = atas, 2 = dua tabung |
| `closet_duduk` | `tinggiDuduk` |
| `bak_mandi` | `tebal` (tebal dinding bak) |
| `shower` | `kaca` (0/1 sekat kaca) |
| `zona_lantai` | `bahan`: 0 = rumput sintetis, 1 = batu koral/sikat, 2 = kerikil, 3 = deck kayu, 4 = keramik/granit, 5 = karpet, 6 = batu alam. Lapisan tipis di lantai (tinggi bawaan 2 cm), mis. strip rumput 1 m di dapur |

`derived` (ekspor saja):

| Field | Arti |
|---|---|
| `base` | z dasar perabot = level lantai ruangan di titik tengahnya + `elevation` |
| `parts` | potongan 3D di bingkai lokal: `{ shape: "box" \| "cyl", axis: "z" \| "y", min: [x,y,z], max: [x,y,z], material }`. `cyl` = silinder elips yang mengisi kotak min–max. Tampilan 3D app dan skrip Blender memakai potongan yang sama |

Posisi dunia sebuah titik lokal (lx, ly, lz): `x + lx·cos r − ly·sin r`, `y + lx·sin r + ly·cos r`, `base + lz` dengan r = rotasi.

## Field turunan `walls[].derived` (ekspor saja)

| Field | Arti |
|---|---|
| `length` | panjang as A→B |
| `extA`, `extB` | perpanjangan balok tembok di ujung A/B supaya sudut tertutup (= setengah tebal tembok yang menyambung) |
| `base` | dasar tembok (level lantai terendah ruangan di sebelahnya) |
| `height` | tinggi tembok efektif |
| `pieces` | balok tembok `[u0, u1, z0, z1]`: u sepanjang as dari node A (boleh negatif karena `extA`), z dari `base`. Lubang bukaan sudah dikurangkan |

Skrip Blender (`tools/blender_import.py`) membangun tembok langsung dari `pieces`, jadi hasilnya sama persis dengan tampilan 3D app.

## Versi & migrasi

- `schemaVersion` dinaikkan setiap ada perubahan format yang tidak kompatibel.
- Saat impor, data versi lama dimigrasi bertahap (`MIGRATIONS[v]` di `src/model/serialize.ts`). Versi 0 = prototipe tanpa `schemaVersion`, tanpa `kind`, dan `swing` berupa teks. Versi 1 = tanpa `furniture`. Versi 2 = tanpa `rooms[].roof` (diisi `terbuka` untuk `luar`/`sumur_cahaya`, selain itu `dak`).
- Data yang memakai versi lebih baru dari app ditolak dengan pesan jelas.
- Field yang tidak dikenal diabaikan; field yang hilang diisi nilai bawaan.

## Rencana perluasan (tanpa mengubah format besar-besaran)

Fitur berikut akan ditambahkan sebagai **field/array baru yang opsional**, sehingga file v1 tetap terbaca:

- `materials` dan `room.finish` / `wall.finishLeft|Right` — material & warna.
- `storeys: []` + `storey` di node/wall/room — lantai 2 (default lantai 1 bila tidak ada).
- `roof: {}` — atap miring/genteng (penutup atas per ruangan sudah ada: `rooms[].roof`).
- `lot.terrain` — profil jalan yang menanjak.

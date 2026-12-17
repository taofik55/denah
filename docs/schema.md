# Skema JSON denah (schemaVersion 1)

File ekspor (**Data → Ekspor JSON**) memakai **meter**. Data simpanan otomatis di `localStorage` memakai **cm** dengan struktur yang sama (tanpa field turunan). Impor menerima keduanya; field `unit` menentukan satuannya.

## Sistem koordinat

| Sumbu | Arah | Catatan |
|---|---|---|
| x | barat → timur | depan rumah (menghadap jalan & gunung) ke belakang |
| y | selatan → utara | |
| z | ke atas | 0 = lantai dalam lantai 1 |

Sama dengan Blender (z ke atas), jadi koordinat bisa dipakai langsung. Garis depan kavling miring: `x = y / 7.5`.

## Struktur tingkat atas

```jsonc
{
  "schemaVersion": 1,
  "unit": "m",                 // "m" (ekspor) atau "cm" (simpanan)
  "coordinateSystem": "…",     // teks penjelasan, diabaikan saat impor
  "meta": { "name": "Rumah Tanjungsari", "created": "ISO-8601", "updated": "ISO-8601", "notes": "" },
  "settings": { "defaultCeilingHeight": 3.2, "slabThickness": 0.12, "defaultWallThickness": 0.1 },
  "lot": { "polygon": [[0, 0], [12.9, 0], [12.9, 7.68], [1.024, 7.68]] },
  "nodes": [],
  "walls": [],
  "rooms": [],
  "openings": []
}
```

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
| `ceilingHeight` | number | tinggi lantai ke plafon/bawah dak |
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
| `type` | string | `pintu`, `jendela`, `ventilasi`, `glass_block`, `bukaan`, `pintu_lipat` |
| `offsetFrom` | `"A"` \| `"B"` | ujung acuan jarak |
| `offset` | number | jarak dari **sudut plester** di ujung acuan sampai tepi bukaan terdekat |
| `width` | number | lebar bukaan |
| `sill` | number | ambang bawah, dari lantai (dasar tembok) |
| `head` | number | ambang atas, dari lantai |
| `leaves` | number | jumlah daun (0 untuk bukaan tanpa daun) |
| `swing.side` | `"left"` \| `"right"` | sisi tembok tempat daun membuka, relatif arah A→B |
| `swing.hinge` | `"A"` \| `"B"` | engsel di sisi bukaan yang dekat ujung A atau B |
| `notes` | string | |
| `derived` | object | **hanya di ekspor**: `{ startFromA, endFromA }` = posisi bukaan di garis as, diukur dari node A |

"Sudut plester" di sebuah ujung = titik tempat muka plester tembok lain (yang tidak segaris) memotong tembok ini, yaitu `setengah tebal tembok lain` dari node. Bila tidak ada tembok lain di ujung itu, jaraknya diukur dari node.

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
- Saat impor, data versi lama dimigrasi bertahap (`MIGRATIONS[v]` di `src/model/serialize.ts`). Versi 0 = prototipe tanpa `schemaVersion`, tanpa `kind`, dan `swing` berupa teks.
- Data yang memakai versi lebih baru dari app ditolak dengan pesan jelas.
- Field yang tidak dikenal diabaikan; field yang hilang diisi nilai bawaan.

## Rencana perluasan (tanpa mengubah format besar-besaran)

Fitur berikut akan ditambahkan sebagai **field/array baru yang opsional**, sehingga file v1 tetap terbaca:

- `furniture: []` — perabot (posisi, rotasi, ukuran, ruangan).
- `materials` dan `room.finish` / `wall.finishLeft|Right` — material & warna.
- `storeys: []` + `storey` di node/wall/room — lantai 2 (default lantai 1 bila tidak ada).
- `roof: {}` — atap.
- `lot.terrain` — profil jalan yang menanjak.

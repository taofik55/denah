# Skema JSON denah (schemaVersion 4)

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
  "schemaVersion": 4,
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

`settings.exteriorColor` (opsional, `#rrggbb`) = cat dinding luar. `lot.polygon` boleh kosong (`[]`) = tanpa batas kavling (mode sandbox). `lot.follow` (opsional) `{ margin }`: kavling otomatis = garis luar bangunan (muka luar tembok terluar semua ruangan) + margin, dihitung ulang tiap denah berubah.

## storeys — lantai bertingkat

`storeys`: daftar lantai urut dari bawah, `activeStorey`: id lantai yang terakhir diedit. Di **file ekspor**, isi lantai 1 ada di field atas (`nodes`, `walls`, `rooms`, `openings`, `furniture`) dan setiap lantai berikutnya membawa isinya sendiri dengan bentuk yang sama:

```json
"storeys": [
  { "id": "lt1", "name": "Lantai 1", "elevation": 0 },
  { "id": "lt_x", "name": "Lantai 2", "elevation": 3.32, "nodes": [...], "walls": [...], "rooms": [...], "openings": [...], "furniture": [...] }
]
```

`elevation` = permukaan lantai itu relatif lantai 1 (m di ekspor). Semua koordinat z di dalam satu lantai (base tembok, ambang, `furniture.derived.base`, `floorLevel`) relatif lantai itu. Simpanan internal app (cm) menyimpan lantai aktif di field atas dan lantai lain di `storeys[i].data`; keduanya terbaca saat impor. Versi 3 = satu lantai tanpa `storeys`.

## road — jalan di depan kavling (opsional, simulasi)

`null` bila tidak ditampilkan.

| Field | Tipe | Keterangan |
|---|---|---|
| `side` | `"utara"` \| `"selatan"` \| `"timur"` \| `"barat"` | sisi kavling; jalan sejajar sisi kavling yang paling menghadap arah ini (ikut miring bila sisinya miring). Tanpa kavling: kotak sekitar rumah (+1 m) |
| `width` | number | lebar aspal |
| `gap` | number | bahu/selokan antara batas kavling dan aspal |
| `slope` | number | kemiringan memanjang dalam **derajat** (tidak dikonversi m/cm) |
| `downTo` | compass | arah jalan menurun (sepanjang jalan) |
| `level` | number | tinggi jalan di depan titik tengah sisi kavling, relatif lantai dalam (minus = lebih rendah) |
| `derived` | object | **hanya di ekspor**: `surface`, `shoulder`, `talud` (4 titik [x,y,z] meter), `center` (2 titik), `edgeLevels` (tinggi jalan di depan kedua ujung sisi) |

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
| `kind` | `"wall"` \| `"separator"` \| `"fence"` | tembok bata; pemisah ruang (tanpa tembok, tebal 0, tidak dibangun); **pagar** (tetap membatasi ruangan, tinggi bawaan 150 cm bila `height` null, boleh diberi bukaan/gerbang) |
| `fence` | `{ style: "besi" \| "bata_besi" \| "kayu", plinth }` | hanya pagar: gaya (jeruji besi, tembok bawah setinggi `plinth` + jeruji, bilah kayu); tiang tiap ±2 m |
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
| `splitSides` | boolean | `false` (bawaan) = sisi segaris yang terpotong sambungan tembok (T) diukur sebagai satu sisi; `true` = per tembok. Hanya tampilan/pengeditan ukuran |
| `floor` | `{ material, color, tile }` (opsional) | lantai: `keramik`, `granit`, `kayu`, `vinyl`, `beton`, `rumput`, `koral`, `paving`, `batu_alam`, `karpet`, `tanah`; warna `#rrggbb`; `tile` = ukuran ubin/papan |
| `wallColor` | `#rrggbb` (opsional) | cat dinding sisi dalam ruangan |
| `measured` | boolean | "Sudah diukur" |
| `measuredDiagonals` | [number\|null, number\|null] \| null | diagonal hasil ukur: [barat daya→timur laut, tenggara→barat laut] |
| `notes` | string | |
| `polygon` | [x, y][] | **hanya di ekspor**: sisi dalam (plester ke plester), berlawanan jarum jam |
| `area` | number | **hanya di ekspor**: luas bersih (m²) |
| `derived.centerPolygon` | [x, y][] | **hanya di ekspor**: poligon garis as (untuk dak) |
| `derived.slabHoles` | [x, y][][] | **hanya di ekspor**, opsional: void tangga di dak (tapak tangga lantai ini, bila ada lantai di atasnya) |
| `derived.floorHoles` | [x, y][][] | **hanya di ekspor**, opsional: void di lantai ruangan (tapak tangga lantai di bawahnya) |

## openings — pintu, jendela, bukaan

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `o_…` |
| `wallId` | string | tembok tempat bukaan |
| `type` | string | `pintu`, `jendela`, `ventilasi` (jalusi berbingkai), `roster` (kisi blok berlubang ±20 cm), `glass_block`, `bukaan`, `pintu_lipat`, `pintu_geser` (pintu geser kaca, kusen aluminium), `pintu_geser_biasa` (pintu geser daun kayu penuh: `leaves` 1 = daun menggantung di muka tembok sisi `swing.side`, digeser ke ujung `swing.hinge`; 2–4 = dua rel), `lekukan` (ceruk/tonjolan di muka tembok, lihat `recess`), `exhaust` (exhaust fan) |
| `offsetFrom` | `"A"` \| `"B"` | ujung acuan jarak |
| `offset` | number | jarak dari **sudut plester** di ujung acuan sampai tepi bukaan terdekat Bila tembok tersambung segaris lewat titik yang hanya berisi pemisah (satu "bentang"), bukaan boleh melewati titik itu, jadi offset bisa negatif atau lebih dari panjang temboknya sendiri |
| `width` | number | lebar bukaan |
| `sill` | number | ambang bawah, dari lantai (dasar tembok) |
| `head` | number | ambang atas, dari lantai |
| `leaves` | number | jumlah daun (0 untuk bukaan tanpa daun); `pintu_geser`: jumlah panel kaca 2–4 |
| `swing.side` | `"left"` \| `"right"` | sisi tembok tempat daun membuka, relatif arah A→B; `pintu_geser`: sisi tempat rel |
| `swing.hinge` | `"A"` \| `"B"` | engsel di sisi bukaan yang dekat ujung A atau B |
| `recess` | `{ depth, mode: "masuk" \| "menonjol" }` | hanya `lekukan`: kedalaman dari muka plester; `masuk` = ceruk (tembok tersisa tebal − depth), `menonjol` = tonjolan keluar. Muka = `swing.side`. Untuk `masuk`, `walls[].derived.pieces` tetap berlubang penuh; sisa tebalnya diisi saat menggambar |
| `transom` | `{ height, kind: "jalusi" \| "kaca" }` | hanya pintu (`pintu`, `pintu_lipat`, `pintu_geser`): ventilasi atas menyatu di kusen. Daun pintu = `sill` … `head − height`, ventilasi = `head − height` … `head`. Daun minimal 60 cm |
| `notes` | string | |
| `derived` | object | **hanya di ekspor**: `{ startFromA, endFromA }` = posisi bukaan di garis as, diukur dari node A |

"Sudut plester" di sebuah ujung = titik tempat muka plester tembok lain (yang tidak segaris) memotong tembok ini, yaitu `setengah tebal tembok lain` dari node. Bila tidak ada tembok lain di ujung itu, jaraknya diukur dari node.

## furniture — perabot

Bingkai lokal perabot: **x lokal = lebar**, **y lokal = dalam** (sisi belakang di +y, yang biasanya menempel tembok; sisi depan di −y), z = tinggi dari dasar perabot. Rotasi 0 = depan menghadap selatan.

| Field | Tipe | Arti |
|---|---|---|
| `id` | string | `f_…` |
| `type` | string | `kasur`, `sofa`, `sofa_l`, `kursi`, `meja`, `meja_tv`, `rak`, `drawer`, `lemari`, `meja_dapur`, `kulkas`, `mesin_cuci`, `wastafel`, `closet_duduk`, `closet_jongkok`, `bak_mandi`, `shower`, `zona_lantai`, `tangga`, `mobil`, `motor`, `sepeda`, `tanaman`, `pohon`, `ac`, `rak_sepatu`, `meja_rias`, `lemari_gantung`, `tandon`, `jemuran`, `meja_makan`, `kotak` |
| `name` | string | nama bebas |
| `x`, `y` | number | titik tengah tapak |
| `rotation` | number | derajat, berlawanan jarum jam, 0–360 |
| `width`, `depth`, `height` | number | lebar, dalam, tinggi |
| `elevation` | number | tinggi dasar dari lantai ruangan (mis. lemari gantung) |
| `mirror` | boolean | cermin kiri-kanan (sisi L sofa, letak bak cuci, engsel kulkas) |
| `params` | object | parameter per jenis, lihat tabel di bawah |
| `color` | `#rrggbb` (opsional) | warna bagian utama (cat mobil, kain sofa, kayu lemari…); di ekspor, `derived.parts[].color` menandai potongan yang diwarnai |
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
| `tangga` | `bentuk`: 0 = lurus, 1 = L (bordes di sudut, belok kanan; `mirror` = belok kiri), 2 = U, 3 = spiral (diameter = min(width, depth), searah jarum jam; `mirror` = berlawanan); `putaran` (spiral: sudut putar total, derajat, bawaan 360); `tiang` (spiral: diameter tiang tengah, cm); `lebarTangga` (lebar jalur L/U, panjang); `bordes` (anak tangga sebelum bordes, 0 = otomatis); `massif`: 1 = beton di bawah, 2 = melayang beton (kantilever: injakan beton ±14 cm tanpa penopang, masuk 5 cm ke dinding di sisi tembok), 0 = melayang (rangka besi); `bahan` injakan: 0 = keramik, 1 = kayu; `pegangan`: 0 / 1 = sisi terbuka / 2 = dua sisi; `kolong`: 0 = tertutup, 1 = kolong terbuka (bagian kedua L/U atau separuh atas tangga lurus jadi pelat bertingkat 15 cm, bordes jadi pelat), 2 = kolong jadi WC (dinding pembatas setinggi sisi bawah tangga, pintu, lantai keramik, kloset); `kloset`: 0 = duduk, 1 = jongkok. `width × depth` = tapak, `height` = tinggi naik. Jumlah anak tangga = round(height / 17,5), naik mulai dari sisi depan (−y) |
| `zona_lantai` | `bahan`: 0 = rumput sintetis, 1 = batu koral/sikat, 2 = kerikil, 3 = deck kayu, 4 = keramik/granit, 5 = karpet, 6 = batu alam. Lapisan tipis di lantai (tinggi bawaan 2 cm), mis. strip rumput 1 m di dapur |

`derived` (ekspor saja):

| Field | Arti |
|---|---|
| `base` | z dasar perabot = level lantai ruangan di titik tengahnya + `elevation` |
| `parts` | potongan 3D di bingkai lokal: `{ shape: "box" \| "cyl" \| "prism", axis: "z" \| "y", min: [x,y,z], max: [x,y,z], material, pts? }`. `cyl` = silinder elips yang mengisi kotak min–max. `prism` = poligon cembung `pts: [[x,y], …]` (berlawanan jarum jam) diekstrusi dari `min[2]` ke `max[2]` (injakan tangga spiral). Tampilan 3D app dan skrip Blender memakai potongan yang sama |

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
- `roof: {}` — atap miring/genteng (penutup atas per ruangan sudah ada: `rooms[].roof`).
- `lot.terrain` — profil jalan yang menanjak.

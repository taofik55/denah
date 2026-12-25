# Denah 3D

Web app untuk merancang denah rumah dengan ukuran asli, menata perabot, melihatnya dalam 3D, mencetak gambar kerja PDF untuk tukang, lalu (bila perlu) melanjutkan di Blender atau dengan bantuan AI. Cara kerjanya mirip Home.by.me: gambar tembok di denah 2D (atau ketik ukuran ruangan), ruangan terbentuk otomatis, pasang pintu/jendela dan perabot, hasilnya langsung terlihat di 3D.

- **Halaman awal** (`index.html`): penjelasan fitur, cara impor ke Blender / pakai AI, FAQ, dan daftar proyek tersimpan. Tombol *Mulai desain baru*, *Coba rumah contoh*, *Buka editor*.
- **Editor** (`app.html`): proyek **Rumah saya** (selalu ada, bisa diganti nama) + **sandbox** sebanyak apa pun untuk rumah lain atau coba-coba.
- **Dua bahasa**: Indonesia & English (Menu → Bahasa, atau tombol ID/EN di halaman awal).

Cakupan: tembok, ruangan, pintu/jendela/bukaan, bertingkat & tangga, tinggi plafon, level lantai, cat & penutup lantai, kavling & jalan, **perabot yang ukurannya bisa diatur**, ekspor PDF gambar kerja.

- Antarmuka Bahasa Indonesia atau Inggris, input & tampilan dalam **cm**, ekspor dalam **meter**.
- Koordinat: **x** = barat→timur (depan→belakang), **y** = selatan→utara, **z** = atas; 0 = lantai dalam lantai 1. Sama dengan Blender.
- Tanpa server: tiap proyek tersimpan otomatis di browser (`localStorage`), plus ekspor/impor JSON.

## Menjalankan

Butuh Node.js 18 atau lebih baru.

```bash
npm install
npm run dev        # buka alamat yang muncul (juga bisa dari HP di Wi-Fi yang sama)
npm test           # tes unit geometri (Vitest)
npm run build      # situs statis di folder dist/
npm run preview    # coba hasil build
npm run fixtures   # tulis ulang tools/fixtures/*.json (denah uji untuk tes impor Blender)
```

Alamat dev: `/` = halaman awal, `/app.html` = editor. Parameter editor: `?new=1` (langsung formulir proyek baru), `?sample=1` (buka rumah contoh), `?project=<id>` (buka proyek), `?mcp=1` (sambungkan ke Claude). Skrip impor Blender juga ikut tersaji di `/blender_import.py` (dan disalin ke `dist/` saat build).

**Bahasa**: teks UI ditulis dalam Bahasa Indonesia di kode; terjemahan Inggris ada di [src/i18n/en.ts](src/i18n/en.ts) (kunci = teks Indonesia, `{x}` = bagian yang berubah). Penerjemah otomatis memasang terjemahan ke halaman (termasuk panel & dialog yang digambar ulang). Teks yang belum ada di kamus tetap tampil dalam Bahasa Indonesia dan tercatat di `window.__i18nMissing` (buka konsol browser dalam mode English) supaya mudah dilengkapi.

## Cara pakai singkat

**Tata letak**: bilah alat di kiri (di HP pindah ke bawah), opsi alat aktif di bawah toolbar, denah 2D/3D di tengah, panel detail di kanan (di HP di bawah denah, bisa dilipat). Toolbar atas: proyek, tab lantai, urungkan/ulangi, 2D/3D/berdampingan, petunjuk (?), dan **Menu** (simpan/buka file, contoh, MCP). Zoom 2D: tombol + / − / paskan di kanan bawah denah.

**Paling mudah untuk pemula**: denah kosong menampilkan kartu sambutan. Pilih **Ruangan dari ukuran** (tombol *Ruangan* di bilah alat, atau tombol **N**): isi jenis, nama, lebar × panjang bagian dalam, tebal tembok, lalu pilih sisi tempel (utara/barat/timur/selatan) terhadap bangunan yang ada. Tembok bersama menyatu otomatis. Di lantai atas yang kosong ada juga **Salin tembok lantai bawah**. Petunjuk lengkap + tabel pintasan: tombol **?**.

| Alat | Fungsi |
|---|---|
| **Ruangan** (N) | Dialog *Ruangan dari ukuran* (lihat di atas). |
| **Pilih** (V) | Ketuk tembok/ruangan/bukaan/titik. Seret titik untuk menggeser. Titik (dan **bulatan di ujung** tembok terpilih) bisa diseret bebas x/y, tapi ada **magnet lurus** yang menahan di garis tembok dan sumbu x/y — tarik cukup jauh untuk lepas, Shift = kunci. **Badan tembok terpilih** bisa diseret untuk menggeser; dengan **Shift** hanya tegak lurus tembok (tembok di kedua ujung ikut memanjang/memendek). Ketuk **angka ukuran** untuk mengetik panjang baru dan memilih ujung yang ditahan. |
| **Tembok** (T) | Ketuk titik ke titik. Ketik panjang (cm) + Enter, atau isi *Panjang* lalu tombol arah ↑→↓←. **Selesai** / Esc / klik kanan = selesai menggambar dan kembali ke alat Pilih (kursor tidak lagi menggambar); begitu tembok menutup jadi ruangan (kembali ke titik awal atau tersambung ke tembok lain), otomatis kembali ke Pilih. Ketuk dua kali / Enter = putus rantai lalu mulai tembok baru di tempat lain. Snap 90°/45°/bebas, ke ujung/tengah tembok, dan ke garis kavling miring. Centang *Pemisah ruang* untuk batas tanpa tembok (teras/carport). |
| **Bukaan** (B) | Pilih jenis, isi lebar & tinggi (cm) bila beda dari bawaan, ketuk tembok. Di panel: jarak dari sudut, lebar, tinggi, ambang bawah/atas (ubah tinggi → ambang atas ikut; ubah ambang bawah → tinggi tetap), daun, arah buka. Bukaan boleh bertumpuk ke samping selama tingginya tidak beririsan, misalnya ventilasi di atas pintu/jendela (tombol **+ Ventilasi di atasnya** di panel pintu/jendela). Di denah, bukaan atas digambar putus-putus; ketuk pinggir luar temboknya untuk memilih. |
| **Ukur keliling** (U) | Input utama di lapangan, lihat di bawah. |
| **Perabot** (P) | Pilih jenis, ketuk denah. Perabot baru otomatis membelakangi tembok terdekat dan menempel (juga ke sudut). Seret untuk memindah, **R** putar 90° (Shift+R sebaliknya). Matikan *Nempel tembok* untuk menaruh bebas. |

**Proyek**: tombol nama proyek di kiri atas → buka proyek, **+ Sandbox baru** (nama, kavling persegi panjang lebar × dalam atau tanpa kavling, tinggi plafon, tebal tembok), **Salin denah ini jadi sandbox**, ganti nama, hapus. Kavling sandbox diubah di panel → *Kavling* (persegi panjang cepat, tambah/hapus titik, atau tanpa kavling). Proyek utama (*Rumah saya*) tidak bisa dihapus, tapi bisa diganti nama.

**Tanah tersimpan**: panel → *Kavling* → **Simpan tanah ini** menyimpan bentuk kavling + jalan (simulasi) dengan nama sendiri (nama sama = ditimpa), terpisah dari proyek. Saat **+ Sandbox baru**, pilih Kavling = **Ikuti tanah** lalu pilih tanah tersimpan atau kavling proyek mana pun (bawaan: kavling proyek yang sedang dibuka) — proyek baru mulai dengan kavling & jalan yang sama tetapi denah kosong, siap untuk mencoba rumah lain di tanah itu. Tombol **Proyek baru di tanah ini** langsung membuka formulir itu. Di daftar tanah tersimpan: **Pakai** (ganti kavling & jalan sandbox ini, bisa Undo), **Proyek baru**, atau hapus. Tersimpan di browser ini.

**Perabot**: kasur, sofa lurus, sofa L, kursi, meja (makan/kerja/kopi/nakas), bufet TV, rak terbuka, drawer/laci, lemari, kitchen set (bak cuci + kompor), kulkas, mesin cuci (depan/atas/2 tabung), wastafel, closet duduk, closet jongkok, bak mandi, area shower, **zona lantai** (rumput sintetis, batu koral, kerikil, deck kayu, keramik, karpet, batu alam — mis. strip rumput 1 m di dapur: pilih *Zona lantai*, ketuk dekat tembok, atur dalam 100 cm), dan kotak bebas. Di panel: lebar/dalam/tinggi, tombol ukuran cepat, tinggi dari lantai (lemari gantung), rotasi, cermin (sisi L sofa, letak bak cuci, engsel kulkas), dan detail per jenis (jumlah bantal, dudukan, susun rak, laci & kolom, pintu lemari/kulkas, tungku, lebar TV, …). Ubah ukuran/rotasi tidak akan menembus tembok selama *Nempel tembok* aktif. Tombol **Gandakan** untuk menyalin.

**Mode ukur jalan keliling** (paling nyaman di HP):

1. Ketuk sudut dalam ruangan sebagai titik awal (titik menempel ke sudut dalam ruangan yang ada, atau ke sudut **di seberang tembok** untuk ruangan sebelah), atau ketik x, y.
2. Pilih arah tembok pertama (default utara), lalu isi panjang sisi dalam berurutan. Default belok **kanan 90°**; ganti ke kiri atau sudut lain untuk tembok miring.
3. App menghitung **selisih penutupan**. Lebih dari 2 cm = peringatan.
4. Untuk ruangan 4 sisi, isi **dua diagonal** hasil ukur. App membandingkan dengan diagonal hitungan dan menyarankan sudut dalam; tombol **Terapkan koreksi sudut** memperbarui sudut belok.
5. **Buat ruangan**: tembok dibuat di luar sisi dalam (setengah tebal), lalu dilas ke denah. Tembok yang berimpit dengan ruangan sebelah otomatis menyatu. Ruangan langsung ditandai *Sudah diukur* (garis hijau).

Contoh Room 2 (285 U/S × 270 B/T) hanya dengan angka: Ukur keliling → x = 160, y = 10 → arah Utara → 285, 270, 285, 270 → Buat ruangan. Hasil: 7,70 m², diagonal 392,6 cm. Lalu pilih tiap tembok dan ketuk **+ Pintu** / **+ Jendela** di panel.

**Sisi segaris**: bila satu sisi ruangan terpotong sambungan tembok lain (huruf T), ukurannya otomatis digabung jadi satu sisi (mis. 106 + 203,1 = 309,1 cm) di label 2D dan panel. Ketuk untuk mengetik panjang total; potongan di ujung yang tidak ditahan yang berubah. Panel ruangan → *Sisi segaris: Gabung / Pisah per tembok*.

**Atap ruangan**: di panel ruangan pilih *Dak/plafon*, *Terbuka*, atau *Kanopi bening* (tinggi kanopi = tinggi plafon). Untuk sebagian ruangan saja, pisahkan dulu dengan alat Tembok → *Pemisah (tanpa tembok)*. Di 2D, ruangan berkanopi diarsir miring.

**Bukaan melewati garis pemisah**: garis pemisah yang menyambung ke tembok membuat titik di tembok itu (tembok terpecah dua). Selama di titik itu tidak ada tembok/pagar lain, kedua potongan dihitung **satu bentang** untuk bukaan: bukaan boleh melewati titiknya (jarak dari sudut boleh negatif), tembok sebelahnya ikut berlubang, dan tumpang tindih tetap dicek di seluruh bentang.

**Kavling ikut bangunan**: panel Denah → *Kavling* menampilkan luas kavling dan luas tapak bangunan (muka luar tembok). Tombol **Sesuaikan kavling dengan bangunan** mengganti batas kavling dengan garis luar semua ruangan (termasuk teras/carport), ditambah *jarak tambahan* bila perlu; bisa di-Undo. Centang **Ikuti bangunan otomatis** supaya kavling terus menyesuaikan saat hasil ukur ruangan diubah.

**Jalan (simulasi)**: panel Denah → *Jalan (simulasi)* → *+ Tampilkan jalan*. Pilih sisi kavling (barat/timur/utara/selatan; jalan ikut sejajar sisi yang miring), arah menurun, kemiringan dalam derajat atau persen, tinggi jalan di depan tengah kavling (relatif lantai), lebar jalan, dan bahu/selokan. Panel menghitung tinggi jalan di depan kedua ujung kavling. Di 2D: aspal, marka, panah turun, label beda tinggi; di 3D: aspal miring, marka, bahu, dan talud dari lantai kavling ke jalan. Ikut ekspor JSON & skrip Blender (koleksi *Lingkungan*).

**Lantai bertingkat**: tab **Lantai 1 / Lantai 2 / +** di toolbar. Semua alat (tembok, ukur, bukaan, perabot, tangga, lantai & cat) bekerja pada lantai yang sedang dipilih; pindah lantai bisa di-Undo. Tombol **+** menambah lantai di atas lantai teratas (ketinggian otomatis = plafon tertinggi + tebal dak) dan bisa langsung menyalin tembok lantai teratas sebagai awal. Di 2D tembok lantai di bawahnya tampil samar dan ujung-ujungnya jadi titik tempel. Di 3D lantai yang diedit dan semua lantai di bawahnya tampil bertumpuk (dak lantai bawah = lantai di atasnya); centang **Lantai atas** untuk ikut menampilkan lantai di atasnya. Nama, ketinggian, tambah/hapus lantai di panel Denah → *Lantai*. Kavling "ikuti bangunan" selalu memakai tapak lantai 1. Ekspor JSON & skrip Blender membawa semua lantai (objek lantai atas diberi awalan nama lantai).

**Perabot tambahan**: kendaraan (**mobil** sedan/MPV/SUV/pikap dengan ukuran cepat, **motor** matic/bebek/sport, **sepeda**), set **meja makan** (jumlah kursi), **meja rias**, **rak sepatu**, **lemari gantung** dapur, **AC split**, **tanaman pot**, **pohon**, **tandon air** (dengan menara), **jemuran**. Semua bisa diatur ukurannya. Panel perabot punya **Warna** untuk bagian utama (cat mobil/motor, kain sofa, kayu lemari, pot tanaman, …), tombol *Warna bawaan* untuk kembali.

**Lantai & cat**: di panel ruangan bagian *Lantai & cat* — pilih lantai **keramik, granit, kayu/parket, vinyl, acian/beton, rumput, batu koral, paving, batu alam, karpet, tanah**, atur warnanya dan ukuran ubin/papan (3D bertekstur: nat keramik, papan kayu, paving berselang, rumput, …; 2D diberi warna lantai). **Cat dinding dalam** per ruangan (sisi tembok yang menghadap ruangan itu), dan **cat dinding luar** di *Pengaturan*. Ekspor JSON membawa semuanya; skrip Blender memakai warna lantai & perabot (cat dinding per sisi belum).

**Tangga**: alat Perabot → grup *Tangga*. Bentuk **Lurus / L (bordes di sudut) / U / Spiral**, tapak (lebar × dalam), tinggi naik (lantai ke lantai atas), lebar jalur, jumlah anak tangga sebelum bordes (otomatis atau isi sendiri), badan **massif** / **melayang beton (kantilever, tertanam di dinding, tanpa penopang)** / **melayang rangka besi**, injakan keramik/kayu, pegangan tanpa/sisi terbuka/dua sisi, dan tombol cermin untuk belok kiri/kanan. Panel menghitung jumlah anak tangga, optrede, antrede, dan cek nyaman (2 × optrede + antrede ≈ 60–65 cm). Di denah: garis injakan, bordes, dan panah naik dari titik biru. Bawaan 240 × 340 cm untuk tinggi 300 cm (nyaman). **Spiral**: preset *Spiral Ø160* / *Ø200* (atau pilih Bentuk = Spiral; tapak jadi bujur sangkar, diameter = sisi terpendek), injakan juring mengelilingi tiang tengah, mulai di sisi kiri naik ke belakang lalu berputar ke kanan (cermin = ke kiri). Atur *Sudut putar total* (bawaan 360°) dan *Diameter tiang*. Antrede dihitung di garis jalan; void otomatis berupa juring/lingkaran. **Kolong tangga**: *tertutup*, *terbuka* (gudang), atau **jadi WC** — WC dibuat di bawah bagian yang tinggi (U: kolom kedua dengan pintu di depan; L: baris kedua dengan pintu di sisi terbuka dekat ujung tinggi; lurus: separuh atas), lengkap dengan dinding pembatas, pintu, dan kloset duduk/jongkok. Panel menampilkan ukuran WC dan tinggi bebas di pintu/titik terendah (pintu idealnya ≥ 190 cm). Tangga tidak didorong tonjolan/ceruk tembok (boleh menembus, karena menempel/tertanam di dinding); perabot lain tetap didorong. **Void**: bila ada lantai di atasnya, dak & lantai atas dilubangi di atas tangga. Pilihan *Void* di panel tangga: **Otomatis** (hanya bagian yang injakannya butuh ruang kepala; atur *Ruang kepala minimal*, bawaan 200 cm — makin kecil, makin kecil lubangnya), **Seluruh tangga** (mengikuti bentuk L/U, sudut kosong tidak ikut), **Atur sendiri** (persegi: lebar, panjang, geser; awalnya = kotak void otomatis), atau **Tanpa void**. Tangga terpilih menampilkan garis void biru putus-putus; di lantai atas void tampil bertanda VOID.

**Ukur jarak (Alt)**: pilih satu benda, tahan **Alt**, lalu arahkan kursor ke benda lain — garis jarak merah muncul (gaya aplikasi desain, dari kotak batas tiap benda): celah antar-benda per sumbu, atau jarak tepi ke tepi bila benda berada di dalam/menimpa benda lain (mis. perabot ke dinding ruangan, jendela ke sudut ruangan). Di 3D: dua bukaan di garis tembok yang sama diukur di bidang tembok (jarak mendatar & tegak, mis. jendela ke ventilasi di atasnya); benda lain diukur di denah, plus jarak tegak bila tingginya terpisah (mis. meja ke ambang jendela).

**Pilih banyak**: **Shift + klik** pintu/jendela/bukaan atau perabot (2D maupun 3D) untuk menambah/melepas dari pilihan. Seret salah satunya untuk menggeser semuanya bersama: bukaan bergeser sepanjang temboknya masing-masing (di 3D jendela/ventilasi juga naik-turun), perabot ikut bergeser; berhenti di posisi valid terakhir bila ada yang mentok ujung tembok/bertumpuk. Ketuk salah satu tanpa menggeser = pilih itu saja. Panel menampilkan daftar pilihan + *Hapus semua*; **Del** menghapus semuanya, **Esc** melepas.

**Salin & tempel**: pilih bukaan atau perabot lalu **Ctrl+C**, kemudian **Ctrl+V** dan ketuk tembok (bukaan) atau denah/lantai (perabot) tujuan — di 2D maupun 3D, bisa berkali-kali, Esc untuk selesai. Di 3D selama mode tempel, seret tetap memutar kamera. Di HP: tombol **Salin & tempel** di panel. Bukaan disalin beserta bukaan bertumpuk yang **menempel** tingginya (mis. ventilasi tepat di atas jendela, jarak ≤ 5 cm); lekukan tidak ikut dengan ukuran, ambang, dan jarak relatif yang sama; ditempel berpusat di titik ketuk dan otomatis digeser supaya tidak melewati ujung tembok. Salinan tersimpan di browser, jadi bisa ditempel di proyek lain.

**Pintu geser biasa**: jenis *Pintu geser (daun penuh)* — daun kayu, bukan kaca. 1 daun = menggantung di muka tembok dengan rel atas (pilih muka & arah geser di panel); 2–4 daun = dua rel di dalam kusen.

**Pagar**: jenis tembok ketiga selain Tembok dan Pemisah. Di alat Tembok pilih *Tembok / Pagar / Pemisah* sebelum menggambar, atau ubah tembok yang ada di panelnya. Gaya: **Besi (jeruji)**, **Bata + besi** (tembok bawah, tinggi bisa diatur, bawaan 60 cm), **Kayu (bilah)**. Tinggi bawaan 150 cm (isi *Tinggi* untuk mengubah). Pagar tetap membatasi ruangan (mis. halaman/teras) dan bisa diberi bukaan sebagai gerbang (mis. pintu geser setinggi pagar). Di denah: garis tipis dengan tiang tiap ±2 m.

**Pintu dengan ventilasi atas**: di panel pintu (juga pintu lipat & pintu geser) pilih *Ventilasi atas: Tanpa / Jalusi / Kaca mati*. Ventilasi menyatu di kusen yang sama (bovenlicht) dengan ambang tengah; bawaan 30 cm ditambahkan di atas daun, tinggi bisa diubah (daun tetap). Untuk jendela/ventilasi terpisah tetap ada tombol *+ Ventilasi di atasnya*.

**Exhaust fan**: jenis bukaan *Exhaust fan* (bawaan 25 × 25 cm, ambang 200 cm), bisa naik-turun di 3D.

**Lekukan**: di panel tembok tombol **+ Lekukan (ceruk/tonjolan)** (bawaan lebar 11 × tinggi 40 cm di lantai, dalam 5 cm). Di panel: lebar, tinggi, ambang bawah, jarak dari sudut, **Masuk (ceruk)** / **Menonjol**, kedalaman, dan muka tembok (ruangan mana). Di denah digambar putus-putus di muka tembok; di 3D bisa diseret & diubah ukurannya seperti bukaan. **Tonjolan jadi penghalang perabot** (saat *Nempel tembok* aktif): perabot yang menempel di depannya didorong keluar sejauh tonjolan, hanya bila rentang dan tingginya mengenai perabot (lemari gantung di atas tonjolan tetap menempel tembok). Mengubah/menyeret tonjolan otomatis mendorong perabot yang tertembus.

**Ventilasi vs roster**: *Ventilasi (jalusi)* = kusen tipis + bilah horizontal (bawaan 60 × 30 cm di atas pintu); *Roster (blok berlubang)* = kisi blok ±20 cm setebal tembok (bawaan 80 × 60 cm). Di denah: ventilasi bergaris miring, roster berderet kotak berlubang.

**Pintu geser kaca**: jenis bukaan *Pintu geser kaca* (bawaan 180 × 220 cm, 2 panel; bisa 2–4 panel, rel bisa dipilih lebih dekat ke ruangan mana).

**3D**: tombol 2D / 3D / Berdampingan (di HP jadi tab). Kamera Orbit, Atas, dan **Jalan** (WASD/panah, Shift cepat, Q/E putar, seret untuk melihat; joystick di HP). Potong tembok: Penuh / ½ / Rendah. Centang *Dak* untuk menampilkan pelat dak. Ruangan dengan atap **Kanopi bening** selalu tampil dengan lembar tembus cahaya + gording. Klik objek 3D untuk memilihnya di panel. **Geser bukaan di 3D**: ketuk bukaan untuk memilih, lalu seret. Pintu bergeser sepanjang tembok; jendela, ventilasi, roster, dan glass block juga bisa naik-turun. Seret melewati ujung tembok ke tembok lain untuk memindahkannya. Bukaan terpilih punya 4 titik biru: kiri/kanan untuk mengubah lebar (tepi seberang diam), atas/bawah untuk mengubah ambang atas/bawah. Posisi yang bertumpuk atau melewati ujung ditolak (bukaan berhenti di posisi valid terakhir). Satu seretan = satu Undo.

**Data** (menu ☰): Ekspor JSON (unduh), Salin JSON (untuk HP yang susah mengunduh), Impor file / Tempel JSON (ke proyek yang sedang dibuka), **Muat rumah contoh**, Kosongkan denah proyek ini, Proyek & sandbox. Undo/redo: Ctrl+Z / Ctrl+Y atau tombol ↶ ↷.

**Ekspor PDF (gambar kerja untuk tukang)** (menu ☰ → *Ekspor PDF…*): atur dulu isinya, pratinjau langsung per lembar, lalu *Unduh PDF*. Pilihan:

- Contoh cepat: *Untuk tukang* (hitam-putih, lengkap ukuran, tanpa perabot), *Denah saja*, *Presentasi* (berwarna, perabot, gambar 3D).
- Kertas A4–A1, orientasi, skala (otomatis memilih skala standar terbesar yang muat, 1:20 … 1:1000, atau tetap — muncul peringatan bila tidak muat), satuan ukuran mm / cm / m, warna atau hitam-putih.
- Lantai yang dicetak (satu lembar denah per lantai, skala & posisi sama supaya bisa ditumpuk).
- Isi denah: nama ruangan, ukuran P × L, luas, level & penutup lantai; garis ukur dalam ruangan, tiap tembok, rantai ukur luar + total, ukuran kavling; pintu/jendela + kodenya (P1, J1, …), arah bukaan; perabot + namanya, tangga & lubang dak; kavling, jalan, grid, arah utara, skala batang.
- Lembar tambahan: *Daftar ruangan* (luas, tapak, KDB/KLB), *Daftar kusen* (kode, jenis, lebar × tinggi, ambang, jumlah, letak, sketsa), *Gambar 3D* (tampilan 3D saat ini).
- Kop gambar: judul, pemilik, digambar oleh, tanggal, catatan untuk tukang. Pilihan disimpan untuk ekspor berikutnya.

PDF dibuat langsung di browser (tanpa server). Cetak dengan skala 100% / *ukuran sebenarnya* supaya skala gambar tepat.

> Data hanya tersimpan di browser yang dipakai. Ekspor JSON secara berkala sebagai cadangan, terutama sebelum membersihkan data browser.

## Edit lewat Claude (MCP)

Claude (Claude Code atau Claude Desktop) bisa membaca dan mengedit denah yang **sedang terbuka di browser**: membuat ruangan dari ukuran, mengubah panjang sisi, memasang bukaan/perabot/tangga, mengatur kavling & jalan, mengambil screenshot 2D/3D, dan Undo. Semua perubahan dijalankan oleh app (validasi sama, tampilan langsung berubah, bisa Ctrl+Z).

```
Claude ──stdio (MCP)──> mcp/server.mjs ──WebSocket ws://127.0.0.1:4180──> tab app Denah 3D
```

1. `npm install` (sekali).
2. **Claude Code**: file `.mcp.json` di folder ini sudah mendaftarkan server `denah3d`. Buka Claude Code di folder ini dan setujui server-nya saat ditanya (atau cek dengan `/mcp`).
   **Claude Desktop**: tambahkan ke `claude_desktop_config.json` (Windows: `%APPDATA%\Claude\claude_desktop_config.json`), lalu mulai ulang Claude Desktop:
   ```json
   { "mcpServers": { "denah3d": { "command": "node", "args": ["C:\\Kerja\\Pribadi\\denah\\mcp\\server.mjs"] } } }
   ```
3. Jalankan app (`npm run dev`) dan buka di browser, lalu menu **Data → Sambungkan ke Claude (MCP)** (atau buka dengan `?mcp=1`). Tanda **● Claude** muncul di toolbar saat tersambung; pilihan ini diingat di browser.
4. Minta Claude, misalnya: *"Buat kamar 3 × 4 m di sebelah timur ruang tengah, pasang jendela 120 cm di tembok utaranya, lalu tunjukkan 3D-nya."*

Tool yang tersedia: `status`, `get_plan`, `get_plan_json`, `get_catalog`, `screenshot`, `add_walls`, `add_room`, `update_wall`, `set_length`, `delete_wall`, `update_room`, `add_opening`, `update_opening`, `delete_opening`, `add_furniture`, `update_furniture`, `delete_furniture`, `set_lot`, `set_road`, `select`, `undo`, `redo`.

Catatan:
- Server hanya mendengar di `127.0.0.1` dan hanya menerima app dari `localhost`/`127.0.0.1`. Untuk app di GitHub Pages, izinkan origin-nya: set env `DENAH_MCP_ORIGINS=https://<user>.github.io` pada server (di `.mcp.json`/config Claude Desktop: `"env": { "DENAH_MCP_ORIGINS": "https://<user>.github.io" }`). Port bisa diganti dengan `DENAH_MCP_PORT`.
- Bila beberapa tab tersambung, yang dipakai tab yang terakhir tersambung.
- claude.ai versi web tidak bisa memakai server lokal ini; pakai Claude Code atau Claude Desktop.

## Ke Blender

1. Ekspor JSON dari app.
2. Di Blender 5.x: **Scripting** → buka `tools/blender_import.py` → isi `JSON_PATH` → **Run Script**. Atau dari konsol Python:

   ```python
   import sys; sys.path.append(r"C:\path\ke\proyek\tools")
   import blender_import as bi
   bi.build_from_json(r"C:\path\denah.json", prefix="DE_", offset=(0, 0, 0))
   ```

   Atau baris perintah: `blender --python tools/blender_import.py -- denah.json DE_ 0 0 0`
3. Hasil: koleksi `DE_Denah` berisi `DE_Struktur` (tembok berlubang, dak), `DE_Lantai`, `DE_Pintu_Jendela` (kusen, kaca, daun), `DE_Perabot` (satu objek per perabot, origin di titik tengah tapak dan sudah diputar, jadi mudah digeser/diganti model lain). `offset` menggeser seluruh hasil supaya bisa ditempatkan di kavling mana pun. Menjalankan ulang dengan prefix sama mengganti objek lama.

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
- [tools/fixtures/](tools/fixtures/) — denah uji kecil (1 kamar, rumah 4 ruangan) dalam format ekspor, dipakai tes impor Blender.

## Belum dikerjakan

Material & warna, atap, profil jalan menanjak, render realistis, sinkron antarperangkat, akun pengguna. Model data sudah disiapkan agar bisa ditambah sebagai field opsional (lihat skema).

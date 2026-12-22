"""
Impor denah JSON (hasil "Ekspor JSON" app Denah 3D — Rumah Tanjungsari atau sandbox) ke Blender 5.x.

Sistem koordinat sama dengan app dan Blender: x = barat→timur, y = selatan→utara,
z = atas, satuan meter, 0 = lantai dalam lantai 1.

Cara pakai
----------
1. Text Editor Blender: buka file ini, isi JSON_PATH di bawah, lalu Run Script.
2. Konsol Python Blender:
       import sys; sys.path.append(r"C:\\path\\ke\\tools")
       import blender_import as bi
       bi.build_from_json(r"C:\\path\\denah.json", prefix="DE_", offset=(0, 0, 0))
3. Baris perintah:
       blender --python tools/blender_import.py -- denah.json [PREFIX] [OX OY OZ]

Hasil: koleksi <prefix>Denah berisi <prefix>Struktur (tembok, dak), <prefix>Lantai,
<prefix>Pintu_Jendela (kusen, kaca, daun pintu), <prefix>Perabot (satu objek per perabot,
origin di titik tengah tapak supaya mudah digeser/diputar). Menjalankan ulang dengan prefix
yang sama akan mengganti objek lama (clear=True).
"""

import json
import math
import sys

# Isi bila menjalankan dari Text Editor Blender.
JSON_PATH = r""

COLORS = {
    "wall": (0.93, 0.92, 0.89, 1.0),
    "slab": (0.72, 0.71, 0.69, 1.0),
    "frame": (0.36, 0.25, 0.16, 1.0),
    "leaf": (0.55, 0.40, 0.27, 1.0),
    "glass": (0.65, 0.82, 0.94, 0.35),
    "glassblock": (0.80, 0.90, 0.96, 0.6),
    "vent": (0.85, 0.84, 0.81, 1.0),
    "roster": (0.85, 0.82, 0.77, 1.0),
    "exhaust": (0.94, 0.94, 0.93, 1.0),
    "fence_metal": (0.23, 0.24, 0.27, 1.0),
    "road": (0.33, 0.35, 0.36, 1.0),
    "shoulder": (0.55, 0.60, 0.48, 1.0),
    "talud": (0.71, 0.68, 0.63, 1.0),
    "marka": (0.95, 0.95, 0.95, 1.0),
    "exhaust_dark": (0.18, 0.20, 0.22, 1.0),
    "alu": (0.62, 0.64, 0.67, 1.0),
    "canopy": (0.87, 0.95, 0.98, 0.28),
    "canopy_frame": (0.44, 0.46, 0.49, 1.0),
    "floor_kamar": (0.85, 0.78, 0.65, 1.0),
    "floor_ruang_bersama": (0.89, 0.84, 0.72, 1.0),
    "floor_dapur_servis": (0.81, 0.85, 0.84, 1.0),
    "floor_km_wc": (0.75, 0.83, 0.88, 1.0),
    "floor_tangga": (0.82, 0.77, 0.71, 1.0),
    "floor_luar": (0.73, 0.71, 0.68, 1.0),
    "floor_sumur_cahaya": (0.78, 0.85, 0.75, 1.0),
}

# Warna perabot (sama dengan tampilan 3D app: src/ui/view3d.ts FURN_COLORS).
FURN_COLORS = {
    "kain": (0x8A9BB0, 1.0),
    "bantal": (0xB7C3D1, 1.0),
    "kasur": (0xF4F1EA, 1.0),
    "selimut": (0x7F9EC0, 1.0),
    "kayu": (0xA47C55, 1.0),
    "kayuMuda": (0xC9A57C, 1.0),
    "kayuGelap": (0x5D4330, 1.0),
    "putih": (0xF2F2F0, 1.0),
    "keramik": (0xF7F7F5, 1.0),
    "dalam": (0xB8C6CF, 1.0),
    "logam": (0xB5B9BD, 1.0),
    "gelap": (0x3A3B3F, 1.0),
    "batu": (0x55575C, 1.0),
    "kaca": (0xA9D4F0, 0.35),
    "air": (0x7FB8D8, 0.6),
    "layar": (0x15171A, 1.0),
    "cat": (0x2F5D8A, 1.0),
    "merah": (0xC0392B, 1.0),
    "daun": (0x4F8A3C, 1.0),
    "pot": (0xB5653D, 1.0),
    "rumput": (0x5F9E48, 1.0),
    "koral": (0xBDB6A6, 1.0),
    "kerikil": (0x9B978F, 1.0),
    "deck": (0x8B5E3C, 1.0),
    "karpet": (0x9A6F6A, 1.0),
    "batuAlam": (0x8C877C, 1.0),
}
for _k, (_h, _a) in FURN_COLORS.items():
    COLORS["furn_" + _k] = (((_h >> 16) & 255) / 255.0, ((_h >> 8) & 255) / 255.0, (_h & 255) / 255.0, _a)

FRAME = 0.05  # lebar kusen (m)
FLOOR_T = 0.02  # tebal pelat lantai visual (m)


# ---------------------------------------------------------------- geometri murni (tanpa bpy)


class MeshData:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.face_mats = []  # kunci material per muka (dipakai perabot)

    def add(self, pts, faces, mat=None):
        base = len(self.verts)
        self.verts.extend(pts)
        self.faces.extend(tuple(base + i for i in f) for f in faces)
        self.face_mats.extend([mat] * len(faces))

    def empty(self):
        return not self.faces


def box(a, d, u0, u1, v0, v1, z0, z1):
    """Balok: u sepanjang arah d dari titik a, v ke kiri arah d, z ke atas."""
    nx, ny = -d[1], d[0]
    pts = []
    for z in (z0, z1):
        for u, v in ((u0, v0), (u1, v0), (u1, v1), (u0, v1)):
            pts.append((a[0] + d[0] * u + nx * v, a[1] + d[1] * u + ny * v, z))
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return pts, faces


def local_box(mn, mx):
    """Balok sejajar sumbu dari titik min ke max (bingkai lokal perabot)."""
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    pts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
           (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return pts, faces


def local_cyl(mn, mx, axis="z", seg=24):
    """Silinder elips yang mengisi kotak [mn, mx]; sumbu 'z' (tegak), 'y' (ke arah dalam) atau 'x' (melintang, roda)."""
    cx, cy, cz = ((mn[i] + mx[i]) / 2.0 for i in range(3))
    rx = (mx[0] - mn[0]) / 2.0
    if axis == "x":
        ry = (mx[1] - mn[1]) / 2.0
        rz = (mx[2] - mn[2]) / 2.0
        ring = [(cy + ry * math.cos(2 * math.pi * i / seg), cz + rz * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
        pts = [(mn[0], y, z) for y, z in ring] + [(mx[0], y, z) for y, z in ring]
    elif axis == "y":
        rz = (mx[2] - mn[2]) / 2.0
        ring = [(cx + rx * math.cos(2 * math.pi * i / seg), cz + rz * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
        pts = [(x, mn[1], z) for x, z in ring] + [(x, mx[1], z) for x, z in ring]
    else:
        ry = (mx[1] - mn[1]) / 2.0
        ring = [(cx + rx * math.cos(2 * math.pi * i / seg), cy + ry * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
        pts = [(x, y, mn[2]) for x, y in ring] + [(x, y, mx[2]) for x, y in ring]
    faces = [tuple(reversed(range(seg))), tuple(range(seg, 2 * seg))]
    faces += [(i, (i + 1) % seg, seg + (i + 1) % seg, seg + i) for i in range(seg)]
    if axis == "y":  # arah normal dibalik supaya menghadap keluar
        faces = [tuple(reversed(f)) for f in faces]
    return pts, faces


def local_prism(pts, z0, z1):
    """Poligon cembung pts [(x, y)] berlawanan jarum jam diekstrusi tegak dari z0 ke z1 (mis. injakan spiral)."""
    n = len(pts)
    verts = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return verts, faces


def hex_rgba(key):
    """Kunci material "hex_rrggbb" (warna pilihan) -> RGBA 0..1; None bila bukan."""
    if not key.startswith("hex_") or len(key) != 10:
        return None
    try:
        n = int(key[4:], 16)
    except ValueError:
        return None
    return (((n >> 16) & 255) / 255.0, ((n >> 8) & 255) / 255.0, (n & 255) / 255.0, 1.0)


def color_key(color):
    return "hex_" + color.lstrip("#").lower()


def part_material(p):
    """Material potongan perabot: warna pilihan bila ada, selain itu bahan katalog."""
    return color_key(p["color"]) if p.get("color") else "furn_" + p.get("material", "kayu")


def floor_material(r):
    """Material lantai: warna bahan lantai pilihan, atau warna bawaan jenis ruangan."""
    fl = r.get("floor")
    return color_key(fl["color"]) if fl and fl.get("color") else "floor_" + r.get("type", "kamar")


def signed_area(poly):
    s = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        s += x1 * y2 - x2 * y1
    return s / 2.0


def prism(poly, z0, z1):
    """Prisma dari poligon (lantai / dak)."""
    if signed_area(poly) < 0:
        poly = list(reversed(poly))
    n = len(poly)
    pts = [(x, y, z0) for x, y in poly] + [(x, y, z1) for x, y in poly]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return pts, faces


def prism_holes(poly, holes, z0, z1):
    """
    Prisma berlubang (dak/lantai dengan void tangga). Tutup atas/bawah = satu ngon "keyhole": tiap lubang
    disambung ke titik luar terdekat lewat celah selebar nol. Sisi luar & sisi lubang dibuat terpisah.
    """
    holes = [h for h in (holes or []) if len(h) >= 3]
    if not holes:
        return prism(poly, z0, z1)
    ring = [tuple(p) for p in (poly if signed_area(poly) > 0 else list(reversed(poly)))]
    hs = [[tuple(p) for p in (h if signed_area(h) < 0 else list(reversed(h)))] for h in holes]
    for h in sorted(hs, key=lambda h: -max(p[0] for p in h)):
        best = None
        for j, hp in enumerate(h):
            for k, op in enumerate(ring):
                d = (hp[0] - op[0]) ** 2 + (hp[1] - op[1]) ** 2
                if best is None or d < best[0]:
                    best = (d, j, k)
        _, j, k = best
        ring = ring[:k + 1] + h[j:] + h[:j + 1] + ring[k:]
    n = len(ring)
    pts = [(x, y, z0) for x, y in ring] + [(x, y, z1) for x, y in ring]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    # Sisi: tepi luar + tepi lubang (lewati tepi celah, yaitu tepi yang muncul dua kali bolak-balik).
    edges = [(ring[i], ring[(i + 1) % n]) for i in range(n)]
    seen = set(edges)
    for i, (a, b) in enumerate(edges):
        if a == b or (b, a) in seen:
            continue
        i2 = (i + 1) % n
        faces.append((i, i2, n + i2, n + i))
    return pts, faces


def _unit(ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy)
    return (dx / L, dy / L, L) if L > 1e-9 else (1.0, 0.0, 0.0)


def fence_objects(w, a, d, der, base, pieces, gates):
    """Pagar: tiang tiap ±2 m + isi (jeruji besi / bata bawah + jeruji / bilah kayu). Satuan meter."""
    spec = w.get("fence") or {}
    style = spec.get("style", "besi")
    plinth = spec.get("plinth", 0.6) if style == "bata_besi" else 0.0
    t = max(0.04, w["thickness"])
    fill_mat = "leaf" if style == "kayu" else "fence_metal"
    post_mat = {"kayu": "frame", "bata_besi": "wall"}.get(style, "fence_metal")
    wall_md, fill_md, post_md = MeshData(), MeshData(), MeshData()

    def bx(md, u0, u1, depth, z0, z1):
        if u1 - u0 > 1e-3 and z1 - z0 > 1e-3:
            md.add(*box(a, d, u0, u1, -depth / 2.0, depth / 2.0, base + z0, base + z1))

    for u0, u1, z0, z1 in pieces:
        if plinth > z0:
            bx(wall_md, u0, u1, t, z0, min(z1, plinth))
        zr0 = max(z0, plinth)
        if z1 - zr0 < 0.01:
            continue
        if style == "kayu":
            z = zr0 + 0.02
            while z + 0.08 <= z1:
                bx(fill_md, u0, u1, 0.025, z, z + 0.08)
                z += 0.11
        else:
            bx(fill_md, u0, u1, 0.03, zr0, min(z1, zr0 + 0.04))
            bx(fill_md, u0, u1, 0.03, z1 - 0.04, z1)
            n = max(1, int(round((u1 - u0) / 0.12)))
            for i in range(1, n):
                u = u0 + (u1 - u0) * i / n
                bx(fill_md, u - 0.008, u + 0.008, 0.016, zr0 + 0.04, z1 - 0.04)
    start = -der.get("extA", 0.0)
    end = der.get("length", 0.0) + der.get("extB", 0.0)
    height = der.get("height", 1.5)
    pw = min(0.08, t) if style == "besi" else t
    n_post = max(1, int(round((end - start) / 2.0)))
    for i in range(n_post + 1):
        u = min(end - pw / 2, max(start + pw / 2, start + (end - start) * i / n_post))
        if any(u + pw / 2 > s and u - pw / 2 < e for s, e in gates):
            continue
        bx(post_md, u - pw / 2, u + pw / 2, t + (0 if style == "besi" else 0.02), 0.0, height + (0 if style == "besi" else 0.05))
    out = []
    props = {"denah_id": w["id"], "jenis": "pagar", "gaya": style}
    for md, part, mat in ((wall_md, "Tembok", "wall"), (fill_md, "Isi", fill_mat), (post_md, "Tiang", post_mat)):
        if not md.empty():
            out.append({"name": "Pagar_{}_{}".format(part, w["id"]), "collection": "Struktur", "material": mat,
                        "mesh": md, "props": props})
    return out


def canopy_bars(poly, z, spacing=1.0, size=(0.04, 0.06)):
    """Gording kanopi: batang sejajar sisi panjang bounding box, dipotong poligon."""
    md = MeshData()
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    along_x = (x1 - x0) >= (y1 - y0)
    lo, hi = (y0, y1) if along_x else (x0, x1)
    n = max(1, int(round((hi - lo) / spacing)))
    half = size[0] / 2.0
    for i in range(n + 1):
        c = min(max(lo + (hi - lo) * i / n, lo + 0.02), hi - 0.02)
        ts = []
        for k in range(len(poly)):
            a = poly[k]
            b = poly[(k + 1) % len(poly)]
            ca, cb = (a[1], b[1]) if along_x else (a[0], b[0])
            if (ca - c) * (cb - c) > 0 or ca == cb:
                continue
            t = (c - ca) / (cb - ca)
            ts.append(a[0] + (b[0] - a[0]) * t if along_x else a[1] + (b[1] - a[1]) * t)
        ts.sort()
        for k in range(0, len(ts) - 1, 2):
            if along_x:
                md.add(*box((ts[k], c), (1.0, 0.0), 0.0, ts[k + 1] - ts[k], -half, half, z, z + size[1]))
            else:
                md.add(*box((c, ts[k]), (0.0, 1.0), 0.0, ts[k + 1] - ts[k], -half, half, z, z + size[1]))
    return md


def plan_geometry(data, include_slab=True):
    """
    Ubah data JSON (meter) jadi daftar objek:
    [{"name", "collection", "material", "mesh": MeshData, "props": {...}}].
    Lantai 1 ada di field atas; lantai lain di data["storeys"][i] (nodes … furniture), dinaikkan setinggi
    elevation-nya dan namanya diberi awalan nama lantai. Tidak memakai bpy, jadi bisa dites di luar Blender.
    """
    if data.get("unit", "m") != "m":
        raise ValueError("JSON harus hasil 'Ekspor JSON' (satuan meter), bukan data simpanan cm.")
    objs = storey_geometry(data, include_slab, env=True)
    for st in (data.get("storeys") or [])[1:]:
        if not st.get("nodes"):
            continue
        sub = dict(data)
        for k in ("nodes", "walls", "rooms", "openings", "furniture"):
            sub[k] = st.get(k) or []
        dz = st.get("elevation", 0.0)
        prefix = "".join(ch if ch.isalnum() else "_" for ch in st.get("name", "Lantai")) + "_"
        for o in storey_geometry(sub, include_slab, env=False):
            o["name"] = prefix + o["name"]
            o.setdefault("props", {})["lantai"] = st.get("name", "")
            if "location" in o:
                x, y, z = o["location"]
                o["location"] = (x, y, z + dz)
            else:
                o["mesh"].verts = [(x, y, z + dz) for (x, y, z) in o["mesh"].verts]
            objs.append(o)
    return objs


def storey_geometry(data, include_slab=True, env=True):
    """Objek satu lantai (koordinat z relatif lantai itu). env=False: tanpa jalan/lingkungan."""
    nodes = {n["id"]: (n["x"], n["y"]) for n in data.get("nodes", [])}
    walls = {w["id"]: w for w in data.get("walls", [])}
    settings = data.get("settings", {})
    default_h = settings.get("defaultCeilingHeight", 3.2)
    slab_t = settings.get("slabThickness", 0.12)
    objs = []

    # Tembok
    gates = {}
    for o in data.get("openings", []):
        od = o.get("derived")
        if od and o.get("sill", 0) < 0.01:
            gates.setdefault(o["wallId"], []).append((od["startFromA"], od["endFromA"]))
    for w in walls.values():
        kind = w.get("kind", "wall")
        if kind not in ("wall", "fence"):
            continue
        a = nodes.get(w["nodeA"])
        b = nodes.get(w["nodeB"])
        if a is None or b is None:
            continue
        dx, dy, L = _unit(a[0], a[1], b[0], b[1])
        der = w.get("derived") or {}
        base = der.get("base", 0.0)
        pieces = der.get("pieces") or [[0.0, L, 0.0, w.get("height") or (1.5 if kind == "fence" else default_h)]]
        if kind == "fence":
            objs.extend(fence_objects(w, a, (dx, dy), der, base, pieces, gates.get(w["id"], [])))
            continue
        half = w["thickness"] / 2.0
        md = MeshData()
        for u0, u1, z0, z1 in pieces:
            if u1 - u0 > 1e-4 and z1 - z0 > 1e-4:
                md.add(*box(a, (dx, dy), u0, u1, -half, half, base + z0, base + z1))
        if not md.empty():
            objs.append({"name": "Tembok_" + w["id"], "collection": "Struktur", "material": "wall", "mesh": md,
                         "props": {"denah_id": w["id"], "tebal_m": w["thickness"]}})

    # Lantai & dak
    for r in data.get("rooms", []):
        poly = r.get("polygon") or []
        if len(poly) >= 3:
            z = r.get("floorLevel", 0.0)
            md = MeshData()
            md.add(*prism_holes([tuple(p) for p in poly], (r.get("derived") or {}).get("floorHoles"), z - FLOOR_T, z))
            objs.append({"name": "Lantai_" + r["name"], "collection": "Lantai",
                         "material": floor_material(r), "mesh": md,
                         "props": {"denah_id": r["id"], "nama": r["name"], "jenis": r.get("type", ""),
                                   "luas_m2": r.get("area", 0.0), "sudah_diukur": bool(r.get("measured"))}})
        center = (r.get("derived") or {}).get("centerPolygon") or []
        roof = r.get("roof") or ("terbuka" if r.get("type") in ("luar", "sumur_cahaya") else "dak")
        top = r.get("floorLevel", 0.0) + r.get("ceilingHeight", default_h)
        if include_slab and len(center) >= 3 and roof == "dak":
            md = MeshData()
            md.add(*prism_holes([tuple(p) for p in center], (r.get("derived") or {}).get("slabHoles"), top, top + slab_t))
            objs.append({"name": "Dak_" + r["name"], "collection": "Struktur", "material": "slab", "mesh": md,
                         "props": {"denah_id": r["id"]}})
        if len(center) >= 3 and roof == "kanopi":
            # Lembar kanopi bening di atas gording (gording tiap ±1 m searah sisi panjang).
            sheet = MeshData()
            sheet.add(*prism([tuple(p) for p in center], top + 0.06, top + 0.07))
            objs.append({"name": "Kanopi_" + r["name"], "collection": "Struktur", "material": "canopy", "mesh": sheet,
                         "props": {"denah_id": r["id"], "atap": "kanopi"}})
            bars = canopy_bars(center, top)
            if not bars.empty():
                objs.append({"name": "Rangka_kanopi_" + r["name"], "collection": "Struktur", "material": "canopy_frame",
                             "mesh": bars, "props": {"denah_id": r["id"]}})

    # Bukaan: kusen, kaca, daun pintu
    for o in data.get("openings", []):
        w = walls.get(o["wallId"])
        der = o.get("derived")
        if not w or not der:
            continue
        a = nodes.get(w["nodeA"])
        b = nodes.get(w["nodeB"])
        if a is None or b is None:
            continue
        dx, dy, _ = _unit(a[0], a[1], b[0], b[1])
        d = (dx, dy)
        wd = w.get("derived") or {}
        base = wd.get("base", 0.0)
        wall_h = wd.get("height", default_h)
        s, e = der["startFromA"], der["endFromA"]
        sill = max(0.0, o["sill"])
        head = min(wall_h, o["head"])
        half = w["thickness"] / 2.0 + 0.005
        t = o["type"]
        frame, glass, leaf, vent = MeshData(), MeshData(), MeshData(), MeshData()
        if t == "lekukan":
            # Ceruk: tembok sudah dilubangi penuh (derived.pieces) → isi lagi sisa tebalnya. Tonjolan: balok di luar muka.
            rc = o.get("recess") or {}
            depth = rc.get("depth", 0.05)
            th = w["thickness"] / 2.0
            sg = 1.0 if (o.get("swing") or {}).get("side", "left") == "left" else -1.0
            md = MeshData()
            if rc.get("mode", "masuk") == "masuk":
                lo, hi = sorted((-sg * th, sg * (th - depth)))
            else:
                lo, hi = sorted((sg * th, sg * (th + depth)))
            if hi - lo > 1e-4:
                md.add(*box(a, d, s, e, lo, hi, base + sill, base + head))
                objs.append({"name": "Lekukan_" + o["id"], "collection": "Struktur", "material": "wall", "mesh": md,
                             "props": {"denah_id": o["id"], "jenis": "lekukan", "bentuk": rc.get("mode", "masuk"),
                                       "kedalaman_m": depth, "lebar_m": o["width"], "tinggi_m": o["head"] - o["sill"]}})
            continue
        if t == "ventilasi":
            # Jalusi: kusen tipis + bilah horizontal tiap ±4 cm.
            vf = 0.04
            frame.add(*box(a, d, s, s + vf, -half, half, base + sill, base + head))
            frame.add(*box(a, d, e - vf, e, -half, half, base + sill, base + head))
            frame.add(*box(a, d, s, e, -half, half, base + sill, base + sill + vf))
            frame.add(*box(a, d, s, e, -half, half, base + head - vf, base + head))
            z = sill + vf + 0.03
            while z < head - vf - 0.01:
                glass.add(*box(a, d, s + vf, e - vf, -half * 0.55, half * 0.55, base + z, base + z + 0.012))
                z += 0.04
        elif t == "roster":
            # Kisi blok roster ±20 cm setebal tembok.
            wdt, hh = e - s, head - sill
            nx = max(1, int(round(wdt / 0.2)))
            ny = max(1, int(round(hh / 0.2)))
            r2 = 0.015
            for i in range(nx + 1):
                u = s + wdt * i / nx
                frame.add(*box(a, d, max(s, u - r2), min(e, u + r2), -half, half, base + sill, base + head))
            for j in range(ny + 1):
                zz = sill + hh * j / ny
                frame.add(*box(a, d, s, e, -half, half, base + max(sill, zz - r2), base + min(head, zz + r2)))
        elif t == "glass_block":
            gb = min(0.04, half)
            glass.add(*box(a, d, s, e, -gb, gb, base + sill, base + head))
        elif t == "exhaust":
            # Exhaust fan: bingkai putih + kisi gelap.
            bw = max(0.015, min(0.03, (e - s) / 8, (head - sill) / 8))
            frame.add(*box(a, d, s, s + bw, -half - 0.01, half + 0.01, base + sill, base + head))
            frame.add(*box(a, d, e - bw, e, -half - 0.01, half + 0.01, base + sill, base + head))
            frame.add(*box(a, d, s + bw, e - bw, -half - 0.01, half + 0.01, base + sill, base + sill + bw))
            frame.add(*box(a, d, s + bw, e - bw, -half - 0.01, half + 0.01, base + head - bw, base + head))
            glass.add(*box(a, d, s + bw, e - bw, -0.005, 0.005, base + sill + bw, base + head - bw))
        elif t != "bukaan":
            frame.add(*box(a, d, s, s + FRAME, -half, half, base + sill, base + head))
            frame.add(*box(a, d, e - FRAME, e, -half, half, base + sill, base + head))
            frame.add(*box(a, d, s, e, -half, half, base + head - FRAME, base + head))
            # Ventilasi atas menyatu di kusen pintu (bovenlicht): ambang tengah + jalusi/kaca.
            tr = o.get("transom") if t in ("pintu", "pintu_lipat", "pintu_geser", "pintu_geser_biasa") else None
            lh = head - tr["height"] if tr else head
            if tr and lh < head - 0.005:
                frame.add(*box(a, d, s + FRAME, e - FRAME, -half, half, base + lh - FRAME, base + lh))
                if tr.get("kind") == "kaca":
                    glass.add(*box(a, d, s + FRAME, e - FRAME, -0.005, 0.005, base + lh, base + head - FRAME))
                else:
                    z = lh + 0.03
                    while z < head - FRAME - 0.01:
                        vent.add(*box(a, d, s + FRAME, e - FRAME, -half * 0.55, half * 0.55, base + z, base + z + 0.012))
                        z += 0.04
            if t == "jendela":
                frame.add(*box(a, d, s, e, -half, half, base + sill, base + sill + FRAME))
                glass.add(*box(a, d, s + FRAME, e - FRAME, -0.005, 0.005, base + sill + FRAME, base + head - FRAME))
            elif t == "pintu_geser_biasa" and int(round(o.get("leaves", 1))) <= 1:
                # Model barn: satu daun di muka tembok + rel atas menjulur ke arah geser.
                sg = 1.0 if (o.get("swing") or {}).get("side", "left") == "left" else -1.0
                th = w["thickness"] / 2.0
                lo, hi = sorted((sg * (th + 0.0075), sg * (th + 0.0425)))
                leaf.add(*box(a, d, s - 0.03, e + 0.03, lo, hi, base + sill + 0.01, base + lh + 0.03))
                wd = e - s
                to_a = (o.get("swing") or {}).get("hinge", "A") == "A"
                r0, r1 = (s - wd, e + 0.05) if to_a else (s - 0.05, e + wd)
                lo2, hi2 = sorted((sg * (th + 0.01), sg * (th + 0.03)))
                frame.add(*box(a, d, r0, r1, lo2, hi2, base + lh + 0.04, base + lh + 0.08))
            elif t in ("pintu_geser", "pintu_geser_biasa"):
                # Rel bawah + panel di dua jalur (tertutup, saling tumpang sedikit). Kaca berbingkai / daun kayu penuh.
                solid = t == "pintu_geser_biasa"
                frame.add(*box(a, d, s + FRAME, e - FRAME, -half, half, base + sill, base + sill + 0.02))
                k = max(2, min(4, int(round(o.get("leaves", 2)))))
                inner0, inner1 = s + FRAME, e - FRAME
                ov = min(0.05, (inner1 - inner0) / k / 4)
                pw = (inner1 - inner0 + (k - 1) * ov) / k
                sg = 1.0 if (o.get("swing") or {}).get("side", "left") == "left" else -1.0
                mid = sg * min(w["thickness"] * 0.2, 0.03)
                z0, z1 = base + sill + 0.02, base + lh - FRAME
                st = 0.04
                for i in range(k):
                    u0 = inner0 + i * (pw - ov)
                    u1 = u0 + pw
                    off = mid + (0.022 if i % 2 else -0.022)
                    if solid:
                        leaf.add(*box(a, d, u0, u1, off - 0.0175, off + 0.0175, z0, z1))
                        continue
                    for (pa, pb, za, zb) in ((u0, u0 + st, z0, z1), (u1 - st, u1, z0, z1),
                                             (u0 + st, u1 - st, z0, z0 + 0.06), (u0 + st, u1 - st, z1 - st, z1)):
                        frame.add(*box(a, d, pa, pb, off - 0.015, off + 0.015, za, zb))
                    glass.add(*box(a, d, u0 + st, u1 - st, off - 0.005, off + 0.005, z0 + 0.06, z1 - st))
            else:
                # Daun pintu tertutup di tengah tebal tembok (mudah dirotasi di Blender).
                k = max(1, int(o.get("leaves", 1)))
                inner0, inner1 = s + FRAME, e - FRAME
                step = (inner1 - inner0) / k
                for i in range(k):
                    leaf.add(*box(a, d, inner0 + i * step + 0.002, inner0 + (i + 1) * step - 0.002,
                                  -0.02, 0.02, base + sill, base + lh - FRAME))
        mat_glass = {"ventilasi": "vent", "glass_block": "glassblock", "exhaust": "exhaust_dark"}.get(t, "glass")
        mat_frame = {"pintu_geser": "alu", "roster": "roster", "exhaust": "exhaust"}.get(t, "frame")
        label = "{}_{}".format(t, o["id"])
        props = {"denah_id": o["id"], "jenis": t, "lebar_m": o["width"], "ambang_bawah_m": o["sill"],
                 "ambang_atas_m": o["head"]}
        for md, part, mat in ((frame, "Kusen", mat_frame), (glass, "Kaca", mat_glass), (leaf, "Daun", "leaf"),
                              (vent, "Ventilasi", "vent")):
            if not md.empty():
                objs.append({"name": "{}_{}".format(part, label), "collection": "Pintu_Jendela",
                             "material": mat, "mesh": md, "props": props})

    # Jalan (simulasi): aspal, bahu, talud, marka putus-putus — dari road.derived (meter).
    rd = ((data.get("road") or {}).get("derived") or {}) if env else {}
    for key, mat in (("surface", "road"), ("shoulder", "shoulder"), ("talud", "talud")):
        pts = rd.get(key)
        if pts and len(pts) == 4:
            md = MeshData()
            md.add([tuple(p) for p in pts], [(0, 1, 2, 3)])
            objs.append({"name": "Jalan_" + key, "collection": "Lingkungan", "material": mat, "mesh": md,
                         "props": {"jenis": "jalan_" + key}})
    center = rd.get("center")
    surf = rd.get("surface")
    if center and surf:
        (x0, y0, z0), (x1, y1, z1) = center
        total = math.hypot(x1 - x0, y1 - y0)
        nx, ny = surf[3][0] - surf[0][0], surf[3][1] - surf[0][1]
        nl = math.hypot(nx, ny) or 1.0
        nx, ny = nx / nl * 0.06, ny / nl * 0.06
        md = MeshData()
        s = 0.0
        while total > 0 and s + 1.5 <= total:
            pts = []
            for k, o in ((s, -1), (s + 1.5, -1), (s + 1.5, 1), (s, 1)):
                f = k / total
                pts.append((x0 + (x1 - x0) * f + nx * o, y0 + (y1 - y0) * f + ny * o, z0 + (z1 - z0) * f + 0.006))
            md.add(pts, [(0, 1, 2, 3)])
            s += 3.0
        if not md.empty():
            objs.append({"name": "Jalan_marka", "collection": "Lingkungan", "material": "marka", "mesh": md,
                         "props": {"jenis": "marka"}})

    # Perabot: mesh dalam bingkai lokal, objek diletakkan & diputar di titik tengah tapaknya.
    for f in data.get("furniture", []):
        der = f.get("derived") or {}
        parts = der.get("parts") or []
        md = MeshData()
        for p in parts:
            mn, mx = p["min"], p["max"]
            if p.get("shape") == "cyl":
                md.add(*local_cyl(mn, mx, p.get("axis", "z")), mat=part_material(p))
            elif p.get("shape") == "prism" and p.get("pts"):
                md.add(*local_prism(p["pts"], mn[2], mx[2]), mat=part_material(p))
            else:
                md.add(*local_box(mn, mx), mat=part_material(p))
        if md.empty():
            continue
        objs.append({
            "name": "Perabot_{}_{}".format(f.get("name", f.get("type", "")), f["id"]),
            "collection": "Perabot",
            "material": md.face_mats[0],
            "mesh": md,
            "location": (f.get("x", 0.0), f.get("y", 0.0), der.get("base", 0.0)),
            "rotation": math.radians(f.get("rotation", 0.0)),
            "props": {"denah_id": f["id"], "jenis": f.get("type", ""), "lebar_m": f.get("width", 0.0),
                      "dalam_m": f.get("depth", 0.0), "tinggi_m": f.get("height", 0.0)},
        })
    return objs


# ---------------------------------------------------------------- Blender


def _collection(bpy, name, parent):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
    if parent.children.get(c.name) is None:
        parent.children.link(c)
    return c


def _material(bpy, prefix, key):
    name = prefix + key
    m = bpy.data.materials.get(name)
    if m is None:
        m = bpy.data.materials.new(name)
    rgba = COLORS.get(key) or hex_rgba(key) or (0.8, 0.8, 0.8, 1.0)
    m.diffuse_color = rgba
    try:  # warna render (Principled BSDF) bila material memakai node
        nt = getattr(m, "node_tree", None)
        bsdf = nt.nodes.get("Principled BSDF") if nt else None
        if bsdf is not None:
            bsdf.inputs["Base Color"].default_value = rgba
            if rgba[3] < 1.0 and "Alpha" in bsdf.inputs:
                bsdf.inputs["Alpha"].default_value = rgba[3]
    except Exception:  # noqa: BLE001 — warna viewport tetap terpasang
        pass
    return m


def _clear(bpy, coll):
    for child in list(coll.children):
        _clear(bpy, child)
    for obj in list(coll.objects):
        mesh = obj.data if obj.type == "MESH" else None
        bpy.data.objects.remove(obj, do_unlink=True)
        if mesh is not None and mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def build_from_json(path, prefix="DE_", offset=(0, 0, 0), clear=True, include_slab=True):
    """
    Bangun denah dari file JSON ekspor (meter) di scene aktif.
    offset: geser seluruh hasil (x, y, z) dalam meter, misalnya untuk menempatkan di kavling lain.
    Kembalikan ringkasan jumlah objek per koleksi.
    """
    import bpy  # hanya tersedia di dalam Blender

    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    objs = plan_geometry(data, include_slab=include_slab)

    root = _collection(bpy, prefix + "Denah", bpy.context.scene.collection)
    if clear:
        _clear(bpy, root)
    colls = {k: _collection(bpy, prefix + k, root) for k in ("Struktur", "Lantai", "Pintu_Jendela", "Perabot", "Lingkungan")}
    ox, oy, oz = (float(v) for v in offset)
    summary = {k: 0 for k in colls}
    for item in objs:
        md = item["mesh"]
        name = prefix + item["name"]
        mesh = bpy.data.meshes.new(name)
        loc = item.get("location")
        if loc is None:
            mesh.from_pydata([(x + ox, y + oy, z + oz) for x, y, z in md.verts], [], md.faces)
        else:
            mesh.from_pydata(md.verts, [], md.faces)
        mesh.validate()
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        keys = [k for k in dict.fromkeys(md.face_mats) if k] or [item["material"]]
        for k in keys:
            obj.data.materials.append(_material(bpy, prefix, k))
        polys = getattr(mesh, "polygons", None)
        if polys is not None and len(keys) > 1:
            index = {k: i for i, k in enumerate(keys)}
            for poly, k in zip(polys, md.face_mats):
                poly.material_index = index.get(k, 0)
        if loc is not None:
            obj.location = (loc[0] + ox, loc[1] + oy, loc[2] + oz)
            obj.rotation_euler = (0.0, 0.0, item.get("rotation", 0.0))
        for k, v in item["props"].items():
            obj[k] = v
        colls[item["collection"]].objects.link(obj)
        summary[item["collection"]] += 1
    print("[denah] {}: {}".format(path, summary))
    return summary


def _main(argv):
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    path = args[0] if args else JSON_PATH
    if not path:
        print("[denah] Isi JSON_PATH di skrip atau jalankan: blender --python blender_import.py -- denah.json")
        return
    prefix = args[1] if len(args) > 1 else "DE_"
    offset = tuple(float(v) for v in args[2:5]) if len(args) >= 5 else (0, 0, 0)
    build_from_json(path, prefix=prefix, offset=offset)


if __name__ == "__main__":
    _main(sys.argv)

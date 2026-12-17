"""
Impor denah JSON (hasil "Ekspor JSON" app Denah Rumah Tanjungsari) ke Blender 5.x.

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
<prefix>Pintu_Jendela (kusen, kaca, daun pintu). Menjalankan ulang dengan prefix yang sama
akan mengganti objek lama (clear=True).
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
    "vent": (0.85, 0.85, 0.85, 1.0),
    "floor_kamar": (0.85, 0.78, 0.65, 1.0),
    "floor_ruang_bersama": (0.89, 0.84, 0.72, 1.0),
    "floor_dapur_servis": (0.81, 0.85, 0.84, 1.0),
    "floor_km_wc": (0.75, 0.83, 0.88, 1.0),
    "floor_tangga": (0.82, 0.77, 0.71, 1.0),
    "floor_luar": (0.73, 0.71, 0.68, 1.0),
    "floor_sumur_cahaya": (0.78, 0.85, 0.75, 1.0),
}

FRAME = 0.05  # lebar kusen (m)
FLOOR_T = 0.02  # tebal pelat lantai visual (m)


# ---------------------------------------------------------------- geometri murni (tanpa bpy)


class MeshData:
    def __init__(self):
        self.verts = []
        self.faces = []

    def add(self, pts, faces):
        base = len(self.verts)
        self.verts.extend(pts)
        self.faces.extend(tuple(base + i for i in f) for f in faces)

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


def _unit(ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L = math.hypot(dx, dy)
    return (dx / L, dy / L, L) if L > 1e-9 else (1.0, 0.0, 0.0)


def plan_geometry(data, include_slab=True):
    """
    Ubah data JSON (meter) jadi daftar objek:
    [{"name", "collection", "material", "mesh": MeshData, "props": {...}}].
    Tidak memakai bpy, jadi bisa dites di luar Blender.
    """
    if data.get("unit", "m") != "m":
        raise ValueError("JSON harus hasil 'Ekspor JSON' (satuan meter), bukan data simpanan cm.")
    nodes = {n["id"]: (n["x"], n["y"]) for n in data.get("nodes", [])}
    walls = {w["id"]: w for w in data.get("walls", [])}
    settings = data.get("settings", {})
    default_h = settings.get("defaultCeilingHeight", 3.2)
    slab_t = settings.get("slabThickness", 0.12)
    objs = []

    # Tembok
    for w in walls.values():
        if w.get("kind", "wall") != "wall":
            continue
        a = nodes.get(w["nodeA"])
        b = nodes.get(w["nodeB"])
        if a is None or b is None:
            continue
        dx, dy, L = _unit(a[0], a[1], b[0], b[1])
        der = w.get("derived") or {}
        base = der.get("base", 0.0)
        pieces = der.get("pieces") or [[0.0, L, 0.0, w.get("height") or default_h]]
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
            md.add(*prism([tuple(p) for p in poly], z - FLOOR_T, z))
            objs.append({"name": "Lantai_" + r["name"], "collection": "Lantai",
                         "material": "floor_" + r.get("type", "kamar"), "mesh": md,
                         "props": {"denah_id": r["id"], "nama": r["name"], "jenis": r.get("type", ""),
                                   "luas_m2": r.get("area", 0.0), "sudah_diukur": bool(r.get("measured"))}})
        center = (r.get("derived") or {}).get("centerPolygon") or []
        if include_slab and len(center) >= 3 and r.get("type") not in ("luar", "sumur_cahaya"):
            top = r.get("floorLevel", 0.0) + r.get("ceilingHeight", default_h)
            md = MeshData()
            md.add(*prism([tuple(p) for p in center], top, top + slab_t))
            objs.append({"name": "Dak_" + r["name"], "collection": "Struktur", "material": "slab", "mesh": md,
                         "props": {"denah_id": r["id"]}})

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
        frame, glass, leaf = MeshData(), MeshData(), MeshData()
        if t == "ventilasi":
            glass.add(*box(a, d, s, e, -half * 0.6, half * 0.6, base + sill, base + head))
        elif t == "glass_block":
            gb = min(0.04, half)
            glass.add(*box(a, d, s, e, -gb, gb, base + sill, base + head))
        elif t != "bukaan":
            frame.add(*box(a, d, s, s + FRAME, -half, half, base + sill, base + head))
            frame.add(*box(a, d, e - FRAME, e, -half, half, base + sill, base + head))
            frame.add(*box(a, d, s, e, -half, half, base + head - FRAME, base + head))
            if t == "jendela":
                frame.add(*box(a, d, s, e, -half, half, base + sill, base + sill + FRAME))
                glass.add(*box(a, d, s + FRAME, e - FRAME, -0.005, 0.005, base + sill + FRAME, base + head - FRAME))
            else:
                # Daun pintu tertutup di tengah tebal tembok (mudah dirotasi di Blender).
                k = max(1, int(o.get("leaves", 1)))
                inner0, inner1 = s + FRAME, e - FRAME
                step = (inner1 - inner0) / k
                for i in range(k):
                    leaf.add(*box(a, d, inner0 + i * step + 0.002, inner0 + (i + 1) * step - 0.002,
                                  -0.02, 0.02, base + sill, base + head - FRAME))
        mat_glass = {"ventilasi": "vent", "glass_block": "glassblock"}.get(t, "glass")
        label = "{}_{}".format(t, o["id"])
        props = {"denah_id": o["id"], "jenis": t, "lebar_m": o["width"], "ambang_bawah_m": o["sill"],
                 "ambang_atas_m": o["head"]}
        for md, part, mat in ((frame, "Kusen", "frame"), (glass, "Kaca", mat_glass), (leaf, "Daun", "leaf")):
            if not md.empty():
                objs.append({"name": "{}_{}".format(part, label), "collection": "Pintu_Jendela",
                             "material": mat, "mesh": md, "props": props})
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
    rgba = COLORS.get(key, (0.8, 0.8, 0.8, 1.0))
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
    colls = {k: _collection(bpy, prefix + k, root) for k in ("Struktur", "Lantai", "Pintu_Jendela")}
    ox, oy, oz = (float(v) for v in offset)
    summary = {k: 0 for k in colls}
    for item in objs:
        md = item["mesh"]
        name = prefix + item["name"]
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([(x + ox, y + oy, z + oz) for x, y, z in md.verts], [], md.faces)
        mesh.validate()
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        obj.data.materials.append(_material(bpy, prefix, item["material"]))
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

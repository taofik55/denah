"""
Uji tools/blender_import.py tanpa Blender: bpy diganti tiruan yang memeriksa data mesh.
Jalankan dari folder proyek:  python tools/test_blender_import.py
"""

import json
import math
import os
import sys
import types
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)


class _Coll:
    def __init__(self, name=""):
        self.name = name
        self._items = {}

    def get(self, name):
        return self._items.get(name)

    def link(self, obj):
        self._items[obj.name] = obj

    def __iter__(self):
        return iter(list(self._items.values()))


class _Collection:
    def __init__(self, name):
        self.name = name
        self.children = _Coll()
        self.objects = _Coll()


class _Mesh:
    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.materials = []
        self.users = 1

    def from_pydata(self, verts, edges, faces):
        assert verts and faces, "mesh kosong"
        for v in verts:
            assert len(v) == 3 and all(math.isfinite(c) for c in v), v
        for f in faces:
            assert len(f) >= 3 and len(set(f)) == len(f), f
            assert all(0 <= i < len(verts) for i in f), f
        self.verts, self.faces = verts, faces

    def validate(self):
        return False

    def update(self):
        pass


class _Object(dict):
    def __init__(self, name, data):
        super().__init__()
        self.name = name
        self.data = data
        self.type = "MESH"


class _Store:
    def __init__(self, factory):
        self._d = {}
        self._f = factory

    def get(self, name):
        return self._d.get(name)

    def new(self, name, *args):
        obj = self._f(name, *args)
        self._d[name] = obj
        return obj

    def remove(self, obj, do_unlink=False):
        self._d.pop(obj.name, None)

    def values(self):
        return list(self._d.values())


def fake_bpy():
    bpy = types.ModuleType("bpy")
    data = types.SimpleNamespace()
    data.collections = _Store(lambda n: _Collection(n))
    data.meshes = _Store(lambda n: _Mesh(n))
    data.objects = _Store(lambda n, m: _Object(n, m))
    data.materials = _Store(lambda n: types.SimpleNamespace(name=n, diffuse_color=None, node_tree=None))
    bpy.data = data
    bpy.context = types.SimpleNamespace(scene=types.SimpleNamespace(collection=_Collection("Scene")))
    return bpy


class TestBlenderImport(unittest.TestCase):
    def setUp(self):
        self.bpy = fake_bpy()
        sys.modules["bpy"] = self.bpy
        import blender_import

        self.bi = blender_import

    def test_kamar_uji(self):
        path = os.path.join(ROOT, "tools", "fixtures", "kamar_uji.json")
        summary = self.bi.build_from_json(path, prefix="DE_", offset=(10, 0, 0))
        self.assertEqual(summary["Lantai"], 1)
        self.assertEqual(summary["Struktur"], 5)  # 4 tembok + dak
        self.assertGreaterEqual(summary["Pintu_Jendela"], 4 + 3 + 1)  # kusen ×4, kaca ×3, daun ×1
        self.assertEqual(summary["Perabot"], 2)  # kasur + lemari
        objs = [o for o in self.bpy.data.objects.values() if "Perabot_" not in o.name]
        xs = [v[0] for o in objs for v in o.data.verts]
        self.assertAlmostEqual(min(xs), 10 + 1.495, places=3)  # muka luar tembok barat 1,50 m (+ kusen 5 mm) + offset 10 m

    def test_rumah_uji_dan_ulang(self):
        path = os.path.join(ROOT, "tools", "fixtures", "rumah_uji.json")
        s1 = self.bi.build_from_json(path)
        n1 = len(self.bpy.data.objects.values())
        s2 = self.bi.build_from_json(path)  # dijalankan ulang → objek lama diganti
        self.assertEqual(s1, s2)
        self.assertEqual(len(self.bpy.data.objects.values()), n1)
        self.assertEqual(s1["Lantai"], 4)

    def test_void_tangga(self):
        sq = [(0, 0), (4, 0), (4, 4), (0, 4)]
        hole = [(1, 1), (2, 1), (2, 3), (1, 3)]
        pts, faces = self.bi.prism_holes(sq, [hole], 0.0, 0.12)
        # Tutup atas/bawah (ngon keyhole) + 4 sisi luar + 4 sisi lubang; celah tidak jadi sisi.
        self.assertEqual(len(faces), 2 + 4 + 4)
        self.assertEqual(len(faces[0]), 4 + 4 + 2)
        # Tanpa lubang = prisma biasa.
        self.assertEqual(self.bi.prism_holes(sq, [], 0.0, 0.12), self.bi.prism(sq, 0.0, 0.12))
        # Dari data ekspor: dak memakai slabHoles.
        data = {"unit": "m", "settings": {}, "nodes": [], "walls": [], "openings": [], "furniture": [],
                "rooms": [{"id": "r1", "name": "A", "type": "kamar", "floorLevel": 0, "ceilingHeight": 3,
                           "polygon": sq, "derived": {"centerPolygon": sq, "slabHoles": [hole]}}]}
        dak = [o for o in self.bi.plan_geometry(data) if o["name"].startswith("Dak_")][0]
        self.assertEqual(len(dak["mesh"].faces), 10)

    def test_prisma_perabot(self):
        pts = [(0, 0), (1, 0), (1, 1), (0, 1)]
        verts, faces = self.bi.local_prism(pts, 0.0, 0.05)
        self.assertEqual(len(verts), 8)
        self.assertEqual(len(faces), 2 + 4)
        data = {"unit": "m", "settings": {}, "nodes": [], "walls": [], "openings": [], "rooms": [],
                "furniture": [{"id": "f1", "type": "tangga", "name": "Tangga", "x": 0, "y": 0, "rotation": 0,
                               "derived": {"base": 0, "parts": [
                                   {"shape": "prism", "axis": "z", "min": [0, 0, 0], "max": [1, 1, 0.05], "material": "kayu", "pts": pts},
                                   {"shape": "box", "axis": "z", "min": [0, 0, 0], "max": [1, 1, 1], "material": "kayu"}]}}]}
        obj = [o for o in self.bi.plan_geometry(data) if o["name"].startswith("Perabot_")][0]
        self.assertEqual(len(obj["mesh"].faces), 12)

    def test_lubang_jendela(self):
        with open(os.path.join(ROOT, "tools", "fixtures", "kamar_uji.json"), encoding="utf-8") as f:
            data = json.load(f)
        objs = self.bi.plan_geometry(data)
        walls = [o for o in objs if o["name"].startswith("Tembok_")]
        # Tembok berjendela: 2 potongan penuh + bawah ambang + atas ambang = 4 balok × 6 muka
        self.assertTrue(any(len(o["mesh"].faces) == 24 for o in walls))

    def test_perabot(self):
        with open(os.path.join(ROOT, "tools", "fixtures", "kamar_uji.json"), encoding="utf-8") as f:
            data = json.load(f)
        self.bi.build_from_json(os.path.join(ROOT, "tools", "fixtures", "kamar_uji.json"), offset=(10, 0, 0))
        objs = {o.name: o for o in self.bpy.data.objects.values() if "Perabot_" in o.name}
        self.assertEqual(len(objs), 2)
        kasur = next(o for n, o in objs.items() if "Kasur" in n)
        src = next(f for f in data["furniture"] if f["type"] == "kasur")
        # Origin di titik tengah tapak (+ offset), mesh lokal di dalam kotak lebar × dalam.
        self.assertAlmostEqual(kasur.location[0], 10 + src["x"], places=6)
        self.assertAlmostEqual(kasur.location[1], src["y"], places=6)
        xs = [v[0] for v in kasur.data.verts]
        ys = [v[1] for v in kasur.data.verts]
        self.assertAlmostEqual(min(xs), -src["width"] / 2, places=4)
        self.assertAlmostEqual(max(ys), src["depth"] / 2, places=4)
        self.assertGreater(len(kasur.data.materials), 1)  # rangka, kasur, bantal, …
        lemari = next(o for n, o in objs.items() if "Lemari" in n)
        self.assertAlmostEqual(lemari.rotation_euler[2], math.pi, places=6)

    def test_silinder(self):
        pts, faces = self.bi.local_cyl((-1, -2, 0), (1, 2, 3), "z", seg=16)
        self.assertEqual(len(pts), 32)
        self.assertAlmostEqual(max(p[1] for p in pts), 2)
        pts, faces = self.bi.local_cyl((-1, 0, 0), (1, 0.5, 2), "y", seg=16)
        self.assertAlmostEqual(min(p[1] for p in pts), 0)
        self.assertAlmostEqual(max(p[2] for p in pts), 2)

    def test_tolak_cm(self):
        with self.assertRaises(ValueError):
            self.bi.plan_geometry({"unit": "cm"})


if __name__ == "__main__":
    unittest.main(verbosity=2)

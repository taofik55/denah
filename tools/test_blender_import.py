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

    def test_contoh_room2(self):
        path = os.path.join(ROOT, "docs", "contoh_room2.json")
        summary = self.bi.build_from_json(path, prefix="DE_", offset=(10, 0, 0))
        self.assertEqual(summary["Lantai"], 1)
        self.assertEqual(summary["Struktur"], 5)  # 4 tembok + dak
        self.assertGreaterEqual(summary["Pintu_Jendela"], 4 + 3 + 1)  # kusen ×4, kaca ×3, daun ×1
        objs = self.bpy.data.objects.values()
        xs = [v[0] for o in objs for v in o.data.verts]
        self.assertAlmostEqual(min(xs), 10 + 1.495, places=3)  # muka luar tembok barat 1,50 m (+ kusen 5 mm) + offset 10 m

    def test_contoh_denah_dan_ulang(self):
        path = os.path.join(ROOT, "docs", "contoh_denah.json")
        s1 = self.bi.build_from_json(path)
        n1 = len(self.bpy.data.objects.values())
        s2 = self.bi.build_from_json(path)  # dijalankan ulang → objek lama diganti
        self.assertEqual(s1, s2)
        self.assertEqual(len(self.bpy.data.objects.values()), n1)
        self.assertEqual(s1["Lantai"], 11)

    def test_lubang_jendela(self):
        with open(os.path.join(ROOT, "docs", "contoh_room2.json"), encoding="utf-8") as f:
            data = json.load(f)
        objs = self.bi.plan_geometry(data)
        walls = [o for o in objs if o["name"].startswith("Tembok_")]
        # Tembok berjendela: 2 potongan penuh + bawah ambang + atas ambang = 4 balok × 6 muka
        self.assertTrue(any(len(o["mesh"].faces) == 24 for o in walls))

    def test_tolak_cm(self):
        with self.assertRaises(ValueError):
            self.bi.plan_geometry({"unit": "cm"})


if __name__ == "__main__":
    unittest.main(verbosity=2)

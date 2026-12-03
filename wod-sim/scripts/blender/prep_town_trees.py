"""동네 가로수 GLB 를 굽는다 (Quaternius 로우폴리 나무, CC0, Poly Pizza 에서 받음).

실행:
  /opt/homebrew/bin/blender -b --factory-startup -P scripts/blender/prep_town_trees.py -- <원본 폴더> <출력 glb>
  원본 폴더에는 trees.glb(NormalTree_1..5), birch.glb(BirchTree_1..5), pine.glb(Pine_4)가 있어야 한다
  (받는 곳과 id 는 docs/assets/town-trees.md).

처리:
  - 종류 셋(zelkova 느티, ginkgo 은행, pine 소나무)마다 원본 나무를 골라 가까이(lod0) 두 변형, 중간(lod1), 멀리(lod2) 단계를 만든다.
  - 원본은 잎 카드만 천 장 넘고 줄기가 수천 면이라 그대로는 못 쓴다.
    줄기는 겹친 꼭짓점을 합치고 면 줄이기(collapse)로 줄이고, 잎은 카드 단위로 솎은 뒤 남은 카드를 키워 덮는 면적을 맞춘다.
  - 키를 7 m 로 맞춘다(렌더러가 높이에 따라 배율을 곱한다). 밑동 중심이 원점이고 y(위)가 높이다.
  - 질감은 한 장(1024 x 256, 칸 4개 x 256)으로 합친다: 느티 잎, 은행 잎, 소나무 잎, 한 가지 색(줄기).
    원본 잎 질감은 한 가지 색에 잎 모양 투명도만 있어서 모양(알파)만 줄여 쓰고 색은 이 스크립트의 LEAF_COLOR 로 칠한다.
  - 잎 카드의 법선은 수관 중심에서 바깥으로 향하게 바꾼다(한 장씩이 아니라 둥근 덩어리로 밝고 어둡다).
  - 잎은 꼭짓점 색으로 위가 밝고 아래가 어둡게 칠하고, 줄기는 종류별 줄기 색을 칠한다.
  - 잎인지 줄기인지는 uv 로 가른다: u 가 0.75 이상이면 줄기 칸(한 가지 색), 아니면 잎.
  - GLB 는 이미지를 WEBP 로 넣는다(EXT_texture_webp). 재질은 하나(tree_atlas).
"""
import math
import os
import random
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "lib"))
from common import export_glb, srgb_dec, verify_glb  # noqa: E402

TREE_HEIGHT = 7.0
CELL = 256
ATLAS_W, ATLAS_H = CELL * 4, CELL

# 칸 번호 0 느티 잎, 1 은행 잎, 2 소나무 잎, 3 한 가지 색(줄기)
LEAF_CELL = {"zelkova": 0, "ginkgo": 1, "pine": 2}
SOLID_CELL = 3
# 잎 칸의 색(sRGB). 위쪽(가장 밝은) 색이고 아래쪽은 꼭짓점 색으로 어둡게 한다.
LEAF_COLOR = {"zelkova": 0x8CC15E, "ginkgo": 0xF6D548, "pine": 0x6AA65C}
BARK_COLOR = {"zelkova": 0x6E5C4A, "ginkgo": 0x7A6A58, "pine": 0x8A5A40}
# 잎 아래쪽 밝기(위쪽은 1)
LEAF_BOTTOM = {"zelkova": 0.42, "ginkgo": 0.5, "pine": 0.5}

# 종류별로 쓸 원본: (파일, 개체 이름, 잎 재질 이름) 두 변형
SOURCES = {
    "zelkova": ("trees.glb", ["NormalTree_1", "NormalTree_3"]),
    "ginkgo": ("birch.glb", ["BirchTree_1", "BirchTree_3"]),
    "pine": ("pine.glb", ["Pine_4", "Pine_4"]),
}
LEAF_MAT_WORD = "Leaves"

# 단계별 목표 면 수: 줄기, 잎. 가까이 / 중간 / 멀리
BUDGET = {
    0: {"bark": 260, "leaf": 840},
    1: {"bark": 90, "leaf": 260},
    2: {"bark": 20, "leaf": 90},
}
# 솎은 잎 카드를 키우는 최대 배율(너무 키우면 덩어리처럼 보인다)
MAX_CARD_GROW = {0: 2.0, 1: 2.7, 2: 3.8}
WEBP_QUALITY = 88


def parse_args():
    argv = sys.argv
    if "--" not in argv or len(argv) < argv.index("--") + 3:
        raise SystemExit("사용법: blender -b --factory-startup -P prep_town_trees.py -- <원본 폴더> <출력 glb>")
    i = argv.index("--")
    return argv[i + 1], argv[i + 2]


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
        for item in list(coll):
            coll.remove(item)


def import_source(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return {o.name: o for o in bpy.data.objects if o not in before and o.type == "MESH"}


def leaf_alpha_mask(obj):
    """잎 재질의 이미지에서 알파만 가져온다(위가 첫 줄, 1024 기준 H x W)."""
    for slot in obj.material_slots:
        if LEAF_MAT_WORD in slot.material.name:
            img = next(n.image for n in slot.material.node_tree.nodes if n.type == "TEX_IMAGE")
            w, h = img.size
            px = np.empty(w * h * 4, np.float32)
            img.pixels.foreach_get(px)
            a = px.reshape(h, w, 4)[::-1, :, 3].copy()  # 위가 첫 줄
            return a
    raise SystemExit("잎 이미지를 못 찾았다: " + obj.name)


def box_down(a, size):
    k = a.shape[0] // size
    return a.reshape(size, k, size, k).mean(axis=(1, 3))


def build_atlas(alphas):
    """alphas: {종류: 알파(H x W)}. 칸 4개를 이어 붙인 RGBA(위가 첫 줄)를 돌려준다."""
    atlas = np.zeros((ATLAS_H, ATLAS_W, 4), np.float32)
    for kind, a in alphas.items():
        c = LEAF_CELL[kind]
        rgb = np.array([(LEAF_COLOR[kind] >> s & 255) / 255.0 for s in (16, 8, 0)], np.float32)
        small = box_down(a, CELL)
        cell = atlas[:, c * CELL:(c + 1) * CELL]
        cell[..., :3] = rgb  # 투명한 곳에도 같은 색을 채워 가장자리가 희게 번지지 않게 한다
        # 가장자리의 반투명 띠를 좁힌다(알파 투 커버리지가 띠에서 뒤 배경을 비치게 한다)
        cell[..., 3] = np.clip((small - 0.5) * 3.0 + 0.5, 0.0, 1.0)
    atlas[:, SOLID_CELL * CELL:] = 1.0
    return atlas


def make_atlas_image(atlas):
    img = bpy.data.images.new("tree_atlas", ATLAS_W, ATLAS_H, alpha=True)
    img.colorspace_settings.name = "sRGB"
    img.alpha_mode = "STRAIGHT"
    flat = np.ascontiguousarray(atlas[::-1]).reshape(-1)  # 블렌더는 아래가 첫 줄
    img.pixels.foreach_set(flat)
    img.pack()
    return img


def make_material(img):
    mat = bpy.data.materials.new("tree_atlas")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
    bsdf.inputs["Metallic"].default_value = 0.0
    bsdf.inputs["Roughness"].default_value = 1.0
    return mat


def split_by_material(obj):
    """월드 변환을 굽고 밑동 중심을 원점, 키를 TREE_HEIGHT 로 맞춘 줄기와 잎 bmesh 둘을 돌려준다."""
    me = obj.data
    mw = obj.matrix_world.copy()
    origin = mw.translation.copy()
    leaf_idx = {i for i, s in enumerate(obj.material_slots) if LEAF_MAT_WORD in s.material.name}
    parts = []
    for want_leaf in (False, True):
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.transform(mw)
        drop = [f for f in bm.faces if (f.material_index in leaf_idx) != want_leaf]
        bmesh.ops.delete(bm, geom=drop, context="FACES")
        bm.verts.ensure_lookup_table()
        parts.append(bm)
    bark, leaf = parts
    zmin = min(v.co.z for bm in parts for v in bm.verts)
    zmax = max(v.co.z for bm in parts for v in bm.verts)
    k = TREE_HEIGHT / (zmax - zmin)
    for bm in parts:
        for v in bm.verts:
            v.co = Vector(((v.co.x - origin.x) * k, (v.co.y - origin.y) * k, (v.co.z - zmin) * k))
    return bark, leaf


def tris_of(bm):
    return sum(len(f.verts) - 2 for f in bm.faces)


def decimate_bark(bark, target, name):
    """겹친 꼭짓점을 합치고 면 줄이기로 목표 면 수에 가깝게 줄인다."""
    bm = bark.copy()
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    for lay in list(bm.loops.layers.uv.keys()):
        bm.loops.layers.uv.remove(bm.loops.layers.uv[lay])
    me = bpy.data.meshes.new(name + "_bark_tmp")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name + "_bark_tmp", me)
    bpy.context.scene.collection.objects.link(ob)
    n = len(me.polygons)
    if n > target:
        mod = ob.modifiers.new("dec", "DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = max(0.01, target / n)
        mod.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me2 = bpy.data.meshes.new_from_object(ev)
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(me)
    out = bmesh.new()
    out.from_mesh(me2)
    bpy.data.meshes.remove(me2)
    return out


def card_islands(leaf):
    """잎 bmesh 를 꼭짓점이 이어진 덩어리(카드)로 나눈다. 면 목록을 돌려준다."""
    seen = set()
    islands = []
    for f in leaf.faces:
        if f.index in seen:
            continue
        stack, cur = [f], []
        seen.add(f.index)
        while stack:
            g = stack.pop()
            cur.append(g)
            for v in g.verts:
                for h in v.link_faces:
                    if h.index not in seen:
                        seen.add(h.index)
                        stack.append(h)
        islands.append(cur)
    return islands


def thin_leaves(leaf, target_tris, grow_max, seed):
    """카드를 솎고 남은 카드를 중심 기준으로 키운다. 새 bmesh 를 돌려준다."""
    leaf.faces.ensure_lookup_table()
    leaf.faces.index_update()
    islands = card_islands(leaf)
    rnd = random.Random(seed)
    rnd.shuffle(islands)
    total = sum(sum(len(f.verts) - 2 for f in isl) for isl in islands)
    frac = min(1.0, target_tris / max(1, total))
    keep, acc = [], 0
    for isl in islands:
        t = sum(len(f.verts) - 2 for f in isl)
        if acc + t > target_tris and keep:
            break
        keep.append(isl)
        acc += t
    grow = min(grow_max, (1.0 / frac) ** 0.5) if frac < 1 else 1.0
    out = bmesh.new()
    uvl_src = leaf.loops.layers.uv.active
    uvl = out.loops.layers.uv.new("UVMap")
    for isl in keep:
        verts = {v for f in isl for v in f.verts}
        c = sum((v.co for v in verts), Vector()) / len(verts)
        vmap = {}
        for v in verts:
            vmap[v] = out.verts.new(c + (v.co - c) * grow)
        for f in isl:
            nf = out.faces.new([vmap[v] for v in f.verts])
            for lo, ln in zip(f.loops, nf.loops):
                ln[uvl].uv = lo[uvl_src].uv
    out.verts.ensure_lookup_table()
    return out, len(keep), grow


def getv(cache, bm, v):
    if v not in cache:
        cache[v] = bm.verts.new(v.co)
    return cache[v]


def finish_object(name, bark, leaf, kind, mat):
    """줄기와 잎을 한 개체로 합치고 uv, 꼭짓점 색, 법선을 넣는다."""
    bm = bmesh.new()
    uvl = bm.loops.layers.uv.new("UVMap")
    col = bm.loops.layers.float_color.new("Col")
    bark_rgb = [srgb_dec(np.array([(BARK_COLOR[kind] >> s & 255) / 255.0 for s in (16, 8, 0)]))][0]
    sx = (SOLID_CELL + 0.5) / 4.0
    leaf_cell = LEAF_CELL[kind]
    # 잎 밝기: 높이(0 밑, 1 꼭대기)로 BOTTOM -> 1
    zs = [v.co.z for v in leaf.verts] or [0, TREE_HEIGHT]
    lo, hi = min(zs), max(zs)
    # 수관 중심(법선이 바깥으로 향하는 기준): 잎 꼭짓점 무게중심, 위로 약간
    cen = sum((v.co for v in leaf.verts), Vector()) / max(1, len(leaf.verts))
    leaf_info = []
    # 줄기
    bmap = {}
    for f in bark.faces:
        nf = bm.faces.new([getv(bmap, bm, v) for v in f.verts])
        for ln in nf.loops:
            ln[uvl].uv = (sx, 0.5)
            t = min(1.0, ln.vert.co.z / (TREE_HEIGHT * 0.7))
            k = 0.7 + 0.3 * t
            ln[col] = (bark_rgb[0] * k, bark_rgb[1] * k, bark_rgb[2] * k, 1.0)
        nf.smooth = True
    # 잎
    ul = leaf.loops.layers.uv.active
    rnd = random.Random(hash(name) & 0xFFFF)
    lmap = {}
    for f in leaf.faces:
        vs = [getv(lmap, bm, v) for v in f.verts]
        nf = bm.faces.new(vs)
        jitter = 0.92 + 0.16 * rnd.random()
        for lo_l, ln in zip(f.loops, nf.loops):
            u, v = lo_l[ul].uv
            ln[uvl].uv = ((leaf_cell + min(max(u, 0.0), 1.0)) / 4.0, min(max(v, 0.0), 1.0))
            t = (ln.vert.co.z - lo) / max(1e-6, hi - lo)
            b = (LEAF_BOTTOM[kind] + (1 - LEAF_BOTTOM[kind]) * t) * jitter
            ln[col] = (b, b, b, 1.0)
        leaf_info.append(nf)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    me.color_attributes.active_color = me.color_attributes["Col"]
    me.color_attributes.render_color_index = 0
    # 법선: 잎 꼭짓점은 수관 중심에서 바깥(위쪽으로 조금 치우침), 줄기는 면 법선 평균
    nb = len(me.vertices)
    me.update()
    normals = [None] * nb
    for p in me.polygons:
        for vi in p.vertices:
            normals[vi] = None
    # 꼭짓점이 uv 칸으로 가려진다: 칸 번호가 줄기(SOLID_CELL)면 줄기
    uvd = me.uv_layers.active.data
    is_leaf = [False] * nb
    for p in me.polygons:
        for li in p.loop_indices:
            if uvd[li].uv[0] < SOLID_CELL / 4.0:
                is_leaf[me.loops[li].vertex_index] = True
    vn = [Vector((0, 0, 0)) for _ in range(nb)]
    for p in me.polygons:
        for vi in p.vertices:
            vn[vi] += p.normal * p.area
    for i, v in enumerate(me.vertices):
        if is_leaf[i]:
            d = v.co - cen
            d.z = d.z * 0.7 + 0.25 * TREE_HEIGHT * 0.1
            n = d.normalized() if d.length > 1e-6 else Vector((0, 0, 1))
            n = (n + Vector((0, 0, 0.25))).normalized()
        else:
            n = vn[i].normalized() if vn[i].length > 1e-9 else Vector((0, 0, 1))
        normals[i] = n
    me.normals_split_custom_set_from_vertices(normals)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def main():
    src_dir, out = parse_args()
    clear_scene()
    sources = {}
    alphas = {}
    for kind, (fname, names) in SOURCES.items():
        objs = import_source(os.path.join(src_dir, fname))
        sources[kind] = [objs[n] for n in names]
        alphas[kind] = leaf_alpha_mask(sources[kind][0])
    atlas = build_atlas(alphas)
    img = make_atlas_image(atlas)
    mat = make_material(img)

    made = []
    report = []
    for kind, objs in sources.items():
        parts = [split_by_material(o) for o in objs]
        for variant, (bark, leaf) in enumerate(parts):
            for lod in range(3):
                if lod > 0 and variant > 0:
                    continue  # 중간과 멀리는 한 가지 모양
                b = decimate_bark(bark, BUDGET[lod]["bark"], f"{kind}{lod}{variant}")
                lf, ncards, grow = thin_leaves(
                    leaf, BUDGET[lod]["leaf"], MAX_CARD_GROW[lod], seed=100 * LEAF_CELL[kind] + 10 * lod + variant
                )
                name = f"{kind}_lod{lod}_v{variant}"
                ob = finish_object(name, b, lf, kind, mat)
                b.free()
                lf.free()
                made.append(ob)
                report.append((name, tris_of_mesh(ob), ncards, round(grow, 2)))
    for r in report:
        print("TREE", *r)
    # 원본 개체를 지우고 내보낸다
    for o in {o for objs in sources.values() for o in objs}:
        bpy.data.objects.remove(o, do_unlink=True)
    export_glb(made, out, quality=WEBP_QUALITY, export_vertex_color="ACTIVE", export_all_vertex_colors=False)
    rep = verify_glb(out)
    print("VERIFY", rep["file_bytes"], rep["tris"], rep["images"])


def tris_of_mesh(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


main()

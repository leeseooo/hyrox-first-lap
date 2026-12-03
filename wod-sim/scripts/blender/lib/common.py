"""장비 스크립트 공용: 이미지 쓰기, UV 펼치기, 베이크, 재질, 렌더, 내보내기, 검증."""
import json
import math
import os
import struct
import zlib

import bmesh
import bpy
import numpy as np
from mathutils import Vector


# ---------------------------------------------------------------- 이미지
def srgb_enc(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def srgb_dec(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, np.power((c + 0.055) / 1.055, 2.4))


def write_png(path, arr):
    """arr: float 0..1, H x W x 3, 위가 첫 줄. 값은 그대로 8비트로 쓴다."""
    a = (np.clip(arr, 0, 1) * 255 + 0.5).astype(np.uint8)
    h, w, _ = a.shape
    raw = b"".join(b"\x00" + a[y].tobytes() for y in range(h))

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    png = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(png)


def read_png_np(path):
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size
    px = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(h, w, 4)[::-1, :, :3].copy()
    bpy.data.images.remove(img)
    return px


def down2(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) * 0.25


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def box_blur(a, k):
    """가로세로 이동 평균(k 는 홀수). 가장자리는 복제."""
    p = k // 2
    for ax in (0, 1):
        pad = [(0, 0)] * a.ndim
        pad[ax] = (p, p)
        b = np.pad(a, pad, mode="edge")
        c = np.cumsum(b, axis=ax, dtype=np.float64)
        sl_hi = [slice(None)] * a.ndim
        sl_lo = [slice(None)] * a.ndim
        sl_hi[ax] = slice(k, None)
        sl_lo[ax] = slice(0, -k)
        head = [slice(None)] * a.ndim
        head[ax] = slice(k - 1, k)
        out = np.concatenate([c[tuple(head)], c[tuple(sl_hi)] - c[tuple(sl_lo)]], axis=ax) / k
        a = out.astype(np.float32)
    return a


# ---------------------------------------------------------------- 씬 도구
def tri_count(me):
    return sum(len(p.vertices) - 2 for p in me.polygons)


def get_coll(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def new_obj(name, data, coll, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, data)
    o.location = loc
    coll.objects.link(o)
    return o


def new_empty(name, coll, loc=(0, 0, 0), kind="PLAIN_AXES", size=0.08):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = kind
    e.empty_display_size = size
    e.location = loc
    coll.objects.link(e)
    return e


def mat_simple(name, color, rough, metal, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit is not None:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = emit_strength
    return m


def hi_material(name, color, rough, metal, var=0.0, scale=40.0, seed=0.0):
    """하이폴리용 재질. var 가 0 보다 크면 색에 잔 변화를 더한다(베이크 색에 들어간다)."""
    m = mat_simple(name, color, rough, metal)
    if var <= 0:
        return m
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 6.0
    nz.noise_dimensions = "4D"
    nz.inputs["W"].default_value = seed
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = var
    mix.inputs[6].default_value = (*color, 1)
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    return m


def join_objects(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    return o


def copy_obj(o, name, coll):
    c = o.copy()
    c.data = o.data.copy()
    c.name = name
    coll.objects.link(c)
    return c


# ---------------------------------------------------------------- UV
def unwrap_multi(objs, angle=66.0, margin=0.004):
    """여러 객체의 면을 한 번에 펼쳐 한 UV 칸에 묶는다."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name="UVMap")
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin,
                             scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=margin, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def uv_stats(objs):
    """UV 칸을 쓴 비율과 겹침 여부를 대략 잰다."""
    size = 1024
    cov = np.zeros((size, size), np.int16)
    for o in objs:
        me = o.data
        uv = me.uv_layers.active.data
        for lt in me.loop_triangles:
            p = np.array([uv[i].uv[:] for i in lt.loops])
            xs, ys = p[:, 0] * size, p[:, 1] * size
            x0, x1 = int(max(0, math.floor(xs.min()))), int(min(size - 1, math.ceil(xs.max())))
            y0, y1 = int(max(0, math.floor(ys.min()))), int(min(size - 1, math.ceil(ys.max())))
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            a = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])
            if abs(a) < 1e-9:
                continue
            w1 = ((gx - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (gy - ys[0])) / a
            w2 = ((xs[1] - xs[0]) * (gy - ys[0]) - (gx - xs[0]) * (ys[1] - ys[0])) / a
            inside = (w1 >= 0) & (w2 >= 0) & (w1 + w2 <= 1)
            cov[y0:y1 + 1, x0:x1 + 1][inside] += 1
    used = float((cov > 0).mean())
    overlap = float((cov > 1).sum() / max(1, (cov > 0).sum()))
    return used, overlap


def raster_mr(objs, mr_of, size):
    """면의 재질 번호별 (거칠기, 금속성)을 UV 칸에 칠하고 가장자리를 바깥으로 번지게 한다.
    mr_of[재질 번호] = (rough, metal). 반환: size x size x 3 (R=1, G=rough, B=metal)."""
    img = np.zeros((size, size, 3), np.float32)
    filled = np.zeros((size, size), bool)
    for o in objs:
        me = o.data
        uv = me.uv_layers.active.data
        for lt in me.loop_triangles:
            rough, metal = mr_of[me.polygons[lt.polygon_index].material_index]
            p = np.array([uv[i].uv[:] for i in lt.loops])
            xs, ys = p[:, 0] * size, (1 - p[:, 1]) * size
            x0, x1 = int(max(0, math.floor(xs.min()) - 1)), int(min(size - 1, math.ceil(xs.max()) + 1))
            y0, y1 = int(max(0, math.floor(ys.min()) - 1)), int(min(size - 1, math.ceil(ys.max()) + 1))
            if x1 < x0 or y1 < y0:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            a = (xs[1] - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (ys[1] - ys[0])
            if abs(a) < 1e-9:
                continue
            w1 = ((gx - xs[0]) * (ys[2] - ys[0]) - (xs[2] - xs[0]) * (gy - ys[0])) / a
            w2 = ((xs[1] - xs[0]) * (gy - ys[0]) - (gx - xs[0]) * (ys[1] - ys[0])) / a
            e = 0.04
            inside = (w1 >= -e) & (w2 >= -e) & (w1 + w2 <= 1 + e)
            sub = img[y0:y1 + 1, x0:x1 + 1]
            sub[inside] = (1.0, rough, metal)
            filled[y0:y1 + 1, x0:x1 + 1] |= inside
    # 번지기
    for _ in range(10):
        if filled.all():
            break
        newf = filled.copy()
        out = img.copy()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh_f = np.roll(filled, (dy, dx), axis=(0, 1))
            sh_i = np.roll(img, (dy, dx), axis=(0, 1))
            take = sh_f & ~newf
            out[take] = sh_i[take]
            newf |= take
        img, filled = out, newf
    img[~filled] = (1.0, 0.8, 0.0)
    return img


# ---------------------------------------------------------------- 베이크
def bake_pass(scene, low, hi_objs, kind, size, path, extrusion, ray, margin=6, samples=16,
              ao_dist=0.05, ao_samples=96):
    """하이폴리에서 로우폴리 UV 로 굽는다. kind: normal, ao, color."""
    mat = low.data.materials[0]
    img = bpy.data.images.new("bake_" + kind, size, size, alpha=False)
    img.colorspace_settings.name = "sRGB" if kind == "color" else "Non-Color"
    arr = np.zeros((size, size, 4), np.float32)
    arr[:] = (0.5, 0.5, 1.0, 1.0) if kind == "normal" else (1, 1, 1, 1)
    img.pixels.foreach_set(arr.ravel())
    nd = mat.node_tree.nodes.new("ShaderNodeTexImage")
    nd.image = img
    mat.node_tree.nodes.active = nd
    bpy.ops.object.select_all(action="DESELECT")
    for h in hi_objs:
        h.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    bk = scene.render.bake
    bk.use_selected_to_active = True
    bk.cage_extrusion = extrusion
    bk.max_ray_distance = ray
    bk.margin = margin
    bk.margin_type = "EXTEND"
    bk.normal_space = "TANGENT"
    bk.use_clear = False
    if kind == "normal":
        scene.cycles.samples = samples
        bpy.ops.object.bake(type="NORMAL")
    elif kind == "color":
        scene.cycles.samples = samples
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"})
    else:
        scene.cycles.samples = ao_samples
        if scene.world is None:
            scene.world = bpy.data.worlds.new("bakeW")
        scene.world.light_settings.distance = ao_dist
        # 하이폴리 표면에서 쏜 광선이 겹쳐 있는 로우폴리에 막혀 까맣게 나오는 것을 막는다
        flags = ("visible_diffuse", "visible_glossy", "visible_shadow", "visible_transmission",
                 "visible_volume_scatter")
        saved = {f: getattr(low, f) for f in flags}
        for f in flags:
            setattr(low, f, False)
        try:
            bpy.ops.object.bake(type="AO")
        finally:
            for f, v in saved.items():
                setattr(low, f, v)
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    mat.node_tree.nodes.remove(nd)
    bpy.data.images.remove(img)
    return path


def setup_cycles_cpu(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False


# ---------------------------------------------------------------- 재질
def tex_node(nt, path, cs, loc):
    n = nt.nodes.new("ShaderNodeTexImage")
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = cs
    n.image = img
    n.interpolation = "Linear"
    n.extension = "REPEAT"
    n.location = loc
    return n


def textured_material(name, tex, prefix, use_normal=True):
    """glTF 로 나가는 Principled 재질: 베이스 컬러, 거칠기/금속성(G/B), 노멀."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    bc = tex_node(nt, os.path.join(tex, prefix + "_basecolor.png"), "sRGB", (-700, 300))
    mr = tex_node(nt, os.path.join(tex, prefix + "_mr.png"), "Non-Color", (-700, 0))
    sp = nt.nodes.new("ShaderNodeSeparateColor")
    sp.location = (-400, 0)
    nt.links.new(bc.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(mr.outputs["Color"], sp.inputs["Color"])
    nt.links.new(sp.outputs["Green"], b.inputs["Roughness"])
    nt.links.new(sp.outputs["Blue"], b.inputs["Metallic"])
    if use_normal:
        nn = tex_node(nt, os.path.join(tex, prefix + "_normal.png"), "Non-Color", (-700, -300))
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.location = (-400, -300)
        nt.links.new(nn.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], b.inputs["Normal"])
    return m


def bake_bake_mat(obj):
    """베이크 대상용 임시 재질(이미지 노드를 꽂을 자리)."""
    m = bpy.data.materials.new("bake_tmp")
    m.use_nodes = True
    obj.data.materials.clear()
    obj.data.materials.append(m)


# ---------------------------------------------------------------- 렌더
def look_at(obj, target):
    d = Vector(target) - obj.location
    obj.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def add_light(name, loc, target, size, energy, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = size
    ld.energy = energy
    ld.color = color
    o = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    look_at(o, target)
    return o


def render_setup(args, lights):
    """장면 공통 설정. lights: [(이름, 위치(G), 목표(G), (w,h), 세기, 색)]"""
    from .geo import g2b
    scene = bpy.context.scene
    if args.engine == "EEVEE":
        scene.render.engine = "BLENDER_EEVEE"
    else:
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = args.samples
        scene.cycles.use_denoising = True
    scene.render.resolution_x = args.res
    scene.render.resolution_y = int(args.res * 9 / 16)
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = getattr(args, "exposure", -0.6)
    w = bpy.data.worlds.new("W")
    scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.05, 0.055, 0.065, 1)
    bg.inputs[1].default_value = 1.0
    for (n, pos, tgt, size, en, col) in lights:
        add_light(n, g2b(pos), g2b(tgt), size, en, col)
    cam_d = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cam_d)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam_d.sensor_fit = "VERTICAL"
    return scene, cam, cam_d


def shoot(scene, cam, cam_d, pos, tgt, fov, path):
    from .geo import g2b
    cam.location = g2b(pos)
    look_at(cam, g2b(tgt))
    cam_d.angle = math.radians(fov)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


# ---------------------------------------------------------------- 내보내기와 검증
def export_glb(blend_objs, out, quality=88, **extra):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in blend_objs:
        o.select_set(True)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=out, export_format="GLB", use_selection=True, export_apply=True,
              export_image_format="WEBP", export_yup=True, export_cameras=False, export_lights=False,
              export_materials="EXPORT", export_normals=True, export_tangents=False)
    kw.update({k: v for k, v in extra.items() if k in props})
    for q in ("export_image_quality", "export_jpeg_quality"):
        if q in props:
            kw[q] = quality
    if "export_image_webp_fallback" in props:
        kw["export_image_webp_fallback"] = False
    bpy.ops.export_scene.gltf(**kw)
    print("EXPORTED", out, os.path.getsize(out))


def read_glb_json(glb):
    with open(glb, "rb") as f:
        data = f.read()
    jl = struct.unpack("<I", data[12:16])[0]
    return len(data), json.loads(data[20:20 + jl])


def verify_glb(glb):
    size, js = read_glb_json(glb)
    nodes = js["nodes"]
    rep = {"file_bytes": size, "extensionsUsed": js.get("extensionsUsed"),
           "extensionsRequired": js.get("extensionsRequired")}
    tri_mesh = {}
    for mi, m in enumerate(js["meshes"]):
        tri_mesh[mi] = sum(js["accessors"][p["indices"]]["count"] // 3 for p in m["primitives"])
    rep["tris"] = sum(tri_mesh[n["mesh"]] for n in nodes if "mesh" in n)
    rep["tris_per_node"] = {n.get("name"): tri_mesh[n["mesh"]] for n in nodes if "mesh" in n}
    rep["nodes"] = [(n.get("name"), n.get("children"), n.get("translation"), n.get("rotation"),
                     n.get("scale")) for n in nodes]
    rep["materials"] = [m["name"] for m in js["materials"]]
    rep["images"] = []
    bv = js.get("bufferViews", [])
    for i in js.get("images", []):
        rep["images"].append((i.get("name"), i.get("mimeType"), bv[i["bufferView"]]["byteLength"]
                              if "bufferView" in i else None))
    mins = [1e9] * 3
    maxs = [-1e9] * 3
    for n_ in nodes:
        pass
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb)
    tris = 0
    ext = {}
    for o in bpy.data.objects:
        if o.type == "MESH":
            tris += tri_count(o.data)
            ws = [o.matrix_world @ v.co for v in o.data.vertices]
            ext[o.name] = [[round(min(w[i] for w in ws), 4) for i in range(3)],
                           [round(max(w[i] for w in ws), 4) for i in range(3)]]
    rep["import_tris"] = tris
    rep["import_extent_blender_axes"] = ext
    rep["import_images"] = [(i.name, tuple(i.size)) for i in bpy.data.images if i.name != "Render Result"]
    print("VERIFY", json.dumps(rep, ensure_ascii=False, default=str))
    return rep

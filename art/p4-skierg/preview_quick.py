import bpy, sys, math, os
from mathutils import Vector
# quick workbench preview of a collection: args: out.png collection az el dist
a = sys.argv[sys.argv.index('--')+1:]
out, col, az, el, dist = a[0], a[1], float(a[2]), float(a[3]), float(a[4])
for c in bpy.data.collections:
    c.hide_render = (c.name != col)
    c.hide_viewport = (c.name != col)
sc = bpy.context.scene
sc.render.engine = 'BLENDER_WORKBENCH'
sc.display.shading.light = 'STUDIO'
sc.display.shading.color_type = 'MATERIAL'
sc.render.resolution_x, sc.render.resolution_y = 900, 700
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam); sc.camera = cam
tgt = Vector((0, 0, float(a[5]) if len(a) > 5 else 1.2))  # blender coords (x, -z, y): skierg
azr, elr = math.radians(az), math.radians(el)
# game: az 0 = from +z (player side). blender y = -z
cam.location = tgt + Vector((math.sin(azr)*math.cos(elr), -math.cos(azr)*math.cos(elr), math.sin(elr))) * dist
d = tgt - cam.location
cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 40
sc.render.filepath = out
bpy.ops.render.render(write_still=True)

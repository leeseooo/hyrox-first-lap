import bpy, sys, math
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
sc.render.resolution_x, sc.render.resolution_y = 800, 800
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
sc.collection.objects.link(cam); sc.camera = cam
azr, elr = math.radians(az), math.radians(el)
cam.location = Vector((math.sin(azr)*math.cos(elr), -math.cos(azr)*math.cos(elr), math.sin(elr))) * dist
cam.rotation_euler = (-cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.lens = 60
sc.render.filepath = out
bpy.ops.render.render(write_still=True)

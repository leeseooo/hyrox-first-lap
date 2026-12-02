import sys
from PIL import Image
d, out = sys.argv[1], sys.argv[2]
names = [f'turntable_{a:03d}.png' for a in range(0, 360, 45)]
ims = [Image.open(f'{d}/{n}').crop((110, 60, 610, 660)).resize((375, 450)) for n in names]
m = Image.new('RGB', (1500, 900))
for i, im in enumerate(ims):
    m.paste(im, ((i % 4) * 375, (i // 4) * 450))
m.save(out)

"""Contact sheet of the 8 turntable PNGs: python3 contact.py turntable out.png"""
import sys
from PIL import Image
d, out = sys.argv[1], sys.argv[2]
ims = [Image.open(f'{d}/turntable_{a:03d}.png').convert('RGB').resize((480, 480)) for a in range(0, 360, 45)]
sheet = Image.new('RGB', (480 * 4, 480 * 2))
for i, im in enumerate(ims):
    sheet.paste(im, ((i % 4) * 480, (i // 4) * 480))
sheet.save(out)

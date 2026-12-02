"""Contact sheets of review renders: python3 sheets.py outdir"""
import sys
from PIL import Image


def sheet(d, names, out, h=500):
    ims = [Image.open(f'{d}/{n}.png').convert('RGB') for n in names]
    ims = [i.resize((int(i.width * h / i.height), h)) for i in ims]
    s = Image.new('RGB', (sum(i.width for i in ims), h))
    x = 0
    for i in ims:
        s.paste(i, (x, 0))
        x += i.width
    s.save(f'{d}/{out}')


d = sys.argv[1]
sheet(d, ['front', 'side', 'back', 'three_quarter'], 'sheetA.png')
sheet(d, ['head', 'head_side', 'compare_head'], 'sheetB.png', 420)
sheet(d, ['compare_full', 'coarse_three_quarter', 'clay_three_quarter'], 'sheetC.png')

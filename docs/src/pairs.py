import sys, glob, os
from PIL import Image
d=sys.argv[1]; per=int(sys.argv[2]) if len(sys.argv)>2 else 2
fs=sorted(f for f in glob.glob(d+'/*.png') if '_pair' not in f)
for f in glob.glob(d+'/pair_*.png'): os.remove(f)
for i in range(0,len(fs),per):
    ims=[Image.open(f) for f in fs[i:i+per]]
    w=sum(im.width for im in ims)+4*(len(ims)-1); h=max(im.height for im in ims)
    c=Image.new('RGB',(w,h),'#888'); x=0
    for im in ims: c.paste(im,(x,0)); x+=im.width+4
    c.save(f'{d}/pair_{i//per+1:02d}.png')

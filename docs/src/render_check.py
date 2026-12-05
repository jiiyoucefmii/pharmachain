import fitz, sys, os
pdf, outdir, zoom = sys.argv[1], sys.argv[2], float(sys.argv[3]) if len(sys.argv)>3 else 1.0
os.makedirs(outdir, exist_ok=True)
d = fitz.open(pdf)
print(pdf, "pages:", len(d), "size:", d[0].rect.width, "x", d[0].rect.height, "bytes:", os.path.getsize(pdf))
base = os.path.splitext(os.path.basename(pdf))[0][:6]
for i, p in enumerate(d):
    p.get_pixmap(matrix=fitz.Matrix(zoom, zoom)).save(os.path.join(outdir, f"{base}_{i+1:02d}.png"))

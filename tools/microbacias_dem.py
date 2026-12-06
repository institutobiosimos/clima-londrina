"""Microbacias de uma cidade nova a partir do modelo de terreno (/tmp/terreno/dem.tif, gerado por alagamento_hand.py).
Cada trecho de drenagem (entre confluências) recebe a área que escoa direto para ele; áreas pequenas são somadas
à microbacia de jusante. O nome vem do rio do OpenStreetMap que mais atravessa a microbacia (data/base/rios.geojson).
Saída: data/base/microbacias.geojson (nome, rio, area_km2). Uso em cidades sem base oficial de microbacias."""
import json, os, numpy as np, rasterio
from rasterio.features import shapes, geometry_mask
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
from pysheds.grid import Grid
from pysheds.sview import Raster, ViewFinder

MIN_KM2 = float(os.environ.get('MICROBACIA_MIN_KM2', '4'))
mun = shape(json.load(open(os.environ.get('MUNICIPIO', 'data/base/municipio.geojson')))['features'][0]['geometry']).buffer(0)
with rasterio.open('/tmp/terreno/dem.tif') as f: dem = f.read(1).astype('float64'); tr = f.transform; crs = f.crs
H, W = dem.shape
vf = ViewFinder(affine=tr, shape=dem.shape, crs=crs, nodata=np.nan)
grid = Grid(viewfinder=vf); r = Raster(dem, viewfinder=vf)
inf = grid.resolve_flats(grid.fill_depressions(grid.fill_pits(r)))
fdir = np.array(grid.flowdir(inf)); acc = np.array(grid.accumulation(grid.flowdir(inf)), dtype='float64')
lat0 = tr.f + tr.e * H / 2
km2 = abs(tr.a * tr.e) * 111.32 * 110.54 * np.cos(np.radians(lat0))      # área de uma célula em km²
LIM = int(1.5 / km2)                                                        # canal a partir de ~1,5 km²
print('grade', dem.shape, 'célula km²', round(km2, 5), 'limiar', LIM, flush=True)

D = {64: (-1, 0), 128: (-1, 1), 1: (0, 1), 2: (1, 1), 4: (1, 0), 8: (1, -1), 16: (0, -1), 32: (-1, -1)}
idx = np.arange(H * W).reshape(H, W)
down = np.full(H * W, -1, 'int64')
for v, (dy, dx) in D.items():
    yy, xx = np.nonzero(fdir == v)
    ty, tx = yy + dy, xx + dx
    ok = (ty >= 0) & (ty < H) & (tx >= 0) & (tx < W)
    down[idx[yy[ok], xx[ok]]] = idx[ty[ok], tx[ok]]
a = acc.ravel(); canal = a > LIM
up = np.zeros(H * W, 'int32')
c_idx = np.nonzero(canal)[0]; dd = down[c_idx]; okd = (dd >= 0)
np.add.at(up, dd[okd & canal[np.where(okd, dd, 0)]], 1)
# trechos de drenagem: novo trecho na nascente e após cada confluência
seg = np.zeros(H * W, 'int32'); nseg = 0
ordem = c_idx[np.argsort(a[c_idx], kind='stable')]
for c in ordem:
    if seg[c] == 0: nseg += 1; seg[c] = nseg
    d = down[c]
    if d >= 0 and canal[d] and up[d] == 1: seg[d] = seg[c]
print('trechos', nseg, flush=True)
# cada célula herda o trecho para onde escoa (de jusante para montante)
lab = seg.copy()
for c in np.argsort(-a, kind='stable'):
    if lab[c] == 0:
        d = down[c]
        if d >= 0: lab[c] = lab[d]
# saída de cada trecho e trecho de jusante
saida = {}
for c in ordem: saida[seg[c]] = c          # o último visitado (maior acumulação) é a saída
jus = {s: (seg[down[c]] if down[c] >= 0 and canal[down[c]] else 0) for s, c in saida.items()}
area = np.bincount(lab, minlength=nseg + 1) * km2
# soma áreas pequenas à microbacia de jusante
pai = list(range(nseg + 1))
def raiz(x):
    while pai[x] != x: pai[x] = pai[pai[x]]; x = pai[x]
    return x
tot = {s: area[s] for s in range(1, nseg + 1)}
for s in sorted(range(1, nseg + 1), key=lambda s: a[saida[s]] if s in saida else 0):
    rs = raiz(s)
    if tot.get(rs, 0) >= MIN_KM2: continue
    j = jus.get(s, 0)
    if j:
        rj = raiz(j)
        if rj != rs: pai[rs] = rj; tot[rj] = tot.get(rj, 0) + tot.pop(rs, 0)
final = np.array([raiz(int(x)) if x else 0 for x in range(nseg + 1)], 'int32')[lab].reshape(H, W)
fora = geometry_mask([mapping(mun.buffer(0.005))], (H, W), tr, invert=False)
final[fora] = 0
polys = {}
for geom, v in shapes(final, mask=final > 0, transform=tr):
    polys.setdefault(int(v), []).append(shape(geom))
rios = [(f['properties']['nome'], shape(f['geometry'])) for f in json.load(open('data/base/rios.geojson'))['features']] if os.path.exists('data/base/rios.geojson') else []
feats, usados = [], {}
for v, gs in polys.items():
    g = unary_union(gs).buffer(0).intersection(mun)
    if g.is_empty: continue
    akm = g.area * 111.32 * 110.54 * np.cos(np.radians(lat0))
    if akm < 0.5: continue
    rio = None; melhor = 0
    for nome, l in rios:
        c = l.intersection(g).length
        if c > melhor: melhor, rio = c, nome
    feats.append({'g': g, 'rio': rio, 'km2': akm})
feats.sort(key=lambda f: -f['km2'])
out = []; semnome = 0
for f in feats:
    if f['rio']:
        k = usados[f['rio']] = usados.get(f['rio'], 0) + 1
        nome = f"Microbacia do {f['rio']}" + (f' ({k})' if k > 1 else '')
    else:
        semnome += 1; nome = f'Microbacia sem nome {semnome}'
    out.append({'type': 'Feature', 'properties': {'nome': nome, 'rio': f['rio'], 'area_km2': round(f['km2'], 2), 'fonte': 'Modelo de terreno (Instituto Biosimos)'},
                'geometry': mapping(f['g'].simplify(0.0002, preserve_topology=True))})
json.dump({'type': 'FeatureCollection', 'features': out}, open('data/base/microbacias.geojson', 'w'), ensure_ascii=False, separators=(',', ':'))
print('microbacias', len(out), 'com nome', len(out) - semnome, 'área média km²', round(np.mean([f['properties']['area_km2'] for f in out]), 1), flush=True)

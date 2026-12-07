"""Exposição ao vento na zona rural de Londrina – modelo indicativo (Instituto Biosimos).
Dois ventos com efeitos diferentes no campo:
  * vento predominante (rosa dos ventos ERA5, faixas mais frequentes): resseca lavouras e pastagens, aumenta a evapotranspiração,
    a deriva de pulverização e a erosão eólica de solo descoberto;
  * vento de tempestade (dias com vento máximo ≥ 25 km/h): acamamento de lavouras, quebra de galhos, danos a estruturas.
Para cada direção: exposição topográfica (o ponto está mais alto que o terreno de onde o vento vem) e abrigo
(rugosidade a barlavento – mata, silvicultura e quebra-ventos protegem uma faixa de ~10–15 × a altura das árvores).
Saídas em data/vento/: rural_exposicao.png/json (mapa contínuo só na zona rural), rural_quebravento.geojson
(lavouras e pastagens grandes e muito expostas: onde um quebra-vento mais rende) e rural_resumo.json.
Requer /tmp/terreno/dem.tif (gerado por tools/alagamento_hand.py)."""
import json, os, math, numpy as np, rasterio
from rasterio.warp import reproject, Resampling
from rasterio.features import geometry_mask, shapes
from rasterio.transform import from_bounds as tfb
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
from scipy import ndimage
from PIL import Image
os.makedirs('data/vento', exist_ok=True)

with rasterio.open('/tmp/terreno/dem.tif') as f: dem = f.read(1).astype('float32'); tr = f.transform; crs = f.crs; H, W = dem.shape
lat0 = tr.f + tr.e * H / 2
px = abs(tr.a) * 111320 * math.cos(math.radians(lat0)); py = abs(tr.e) * 110540
dem = np.nan_to_num(dem, nan=float(np.nanmean(dem)))

# ---------- direções ----------
rosa = json.load(open('data/clima/clima_londrina.json'))['rosa_ventos']
ANG = {'N': 0, 'NE': 45, 'L': 90, 'SE': 135, 'S': 180, 'SO': 225, 'O': 270, 'NO': 315}
NOME = {'N': 'Norte', 'NE': 'Nordeste', 'L': 'Leste', 'SE': 'Sudeste', 'S': 'Sul', 'SO': 'Sudoeste', 'O': 'Oeste', 'NO': 'Noroeste'}
freq = {s: sum(v) for s, v in rosa['percentual'].items()}
forte = {s: sum(v[2:]) for s, v in rosa['percentual'].items()}           # dias com vento máximo ≥ 25 km/h
def pesos(d, n):
    top = [x for x in sorted(d.items(), key=lambda x: -x[1]) if x[1] > 0][:n]; t = sum(v for _, v in top)
    return [(s, ANG[s], v / t) for s, v in top]
PREV, TEMP = pesos(freq, 3), pesos(forte, 4)
print('predominante', PREV, 'tempestade', TEMP, flush=True)

# ---------- rugosidade (MapBiomas) ----------
mb = json.load(open('data/mapbiomas/cobertura_2023.json')); (w0, n0), _, (e0, s0), _ = mb['cantos']
rgb = np.array(Image.open(mb['imagem']).convert('RGBA'))
Z0COR = {(31, 141, 73): 1.0, (81, 151, 153): 0.05, (194, 123, 160): 0.06, (208, 130, 222): 0.06, (255, 239, 195): 0.08,
         (237, 222, 142): 0.03, (122, 89, 0): 0.9, (212, 39, 30): 0.7, (37, 50, 228): 0.0002, (219, 77, 79): 0.3}
LAV = [(194, 123, 160), (208, 130, 222), (255, 239, 195)]; PAS = [(237, 222, 142)]
def masc(cores): return np.any([(rgb[..., 0] == c[0]) & (rgb[..., 1] == c[1]) & (rgb[..., 2] == c[2]) for c in cores], axis=0).astype('float32')
z0mb = np.full(rgb.shape[:2], 0.1, 'float32')
for c, v in Z0COR.items(): z0mb[(rgb[..., 0] == c[0]) & (rgb[..., 1] == c[1]) & (rgb[..., 2] == c[2])] = v
src_tr = tfb(w0, s0, e0, n0, rgb.shape[1], rgb.shape[0])
def rep(a, res=Resampling.average):
    o = np.zeros((H, W), 'float32'); reproject(a, o, src_transform=src_tr, src_crs='EPSG:4326', dst_transform=tr, dst_crs=crs, resampling=res); return o
z0 = rep(z0mb); z0[z0 <= 0] = 0.1
lav, pas = rep(masc(LAV)), rep(masc(PAS))
lnz = np.log(np.clip(z0, 0.0002, 3.0))

def desloca(a, ang, d):
    th = math.radians(ang)   # de onde vem o vento
    return ndimage.shift(a, (d * math.cos(th) / py, -d * math.sin(th) / px), order=1, mode='nearest')
dems = ndimage.gaussian_filter(dem, 2)
tpi = dems - ndimage.uniform_filter(dems, size=max(3, int(600 / px)))           # posição na paisagem (topo +, vale −)
def exposicao(ang):
    # relevo: quanto o ponto está acima do terreno de onde o vento vem (200 m a 1,5 km)
    up = np.mean([desloca(dems, ang, d) for d in range(200, 1501, 260)], axis=0)
    topo = (dems - up) + 0.5 * tpi
    # abrigo: rugosidade nos ~300 m a barlavento (quebra-vento natural)
    ab = np.mean([desloca(lnz, ang, d) for d in range(30, 331, 60)], axis=0)
    t = np.clip((topo + 15) / 40, 0, 1)                                            # −15 m (abrigado) … +25 m (exposto)
    a = np.clip((math.log(1.0) - ab) / (math.log(1.0) - math.log(0.03)), 0, 1)     # 1 = nada segura o vento
    return 0.5 * t + 0.5 * a
EP = sum(w * exposicao(a) for _, a, w in PREV)
ET = sum(w * exposicao(a) for _, a, w in TEMP)
E = ndimage.gaussian_filter(0.5 * EP + 0.5 * ET, 1.0)

# ---------- zona rural ----------
mun = shape(json.load(open('data/base/municipio_londrina.geojson'))['features'][0]['geometry']).buffer(0)
per = unary_union([shape(f['geometry']).buffer(0) for f in json.load(open('data/base/perimetros_urbanos.geojson'))['features']])
rural = mun.difference(per)
dentro = geometry_mask([mapping(rural)], (H, W), tr, invert=True)
vals = E[dentro]; p30, p60, p85 = np.percentile(vals, [30, 60, 85])
q = np.interp(E, [np.percentile(vals, 2), p30, p60, p85, np.percentile(vals, 99)], [0, 0.3, 0.6, 0.85, 1])
def rampa(x):
    pts = [(0.0, (26, 152, 80)), (0.3, (166, 217, 106)), (0.6, (254, 224, 139)), (0.85, (244, 109, 67)), (1.0, (165, 0, 38))]
    out = np.zeros(x.shape + (3,), 'float32')
    for (a, ca), (b, cb) in zip(pts[:-1], pts[1:]):
        m = (x >= a) & (x <= b); t = ((x - a) / (b - a))[m][:, None]; out[m] = np.array(ca) * (1 - t) + np.array(cb) * t
    return out.astype('uint8')
img = np.zeros((H, W, 4), 'uint8'); img[..., :3] = rampa(np.clip(q, 0, 1)); img[..., 3] = np.where(dentro, 170, 0)
Image.fromarray(img, 'RGBA').quantize(64, method=Image.Quantize.FASTOCTREE).save('data/vento/rural_exposicao.png', optimize=True)   # paleta: arquivo leve no celular
w_, s_, e_, n_ = rasterio.transform.array_bounds(H, W, tr)
json.dump({'imagem': 'data/vento/rural_exposicao.png', 'cantos': [[w_, n_], [e_, n_], [e_, s_], [w_, s_]]}, open('data/vento/rural_exposicao.json', 'w'))

# ---------- onde um quebra-vento mais rende ----------
ha = px * py / 1e4
agro = (lav + pas) > 0.5
mask = ndimage.binary_opening((E >= p85) & agro & dentro, iterations=1)
lab, n = ndimage.label(mask)
tam = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1)) * ha
manter = np.isin(lab, [i + 1 for i, t in enumerate(tam) if t >= 15])
mbs = [(f['properties'].get('nome') or '', shape(f['geometry']).buffer(0)) for f in json.load(open('data/base/microbacias.geojson'))['features']]
def microbacia(g):
    m = max(((nm, b.intersection(g).area) for nm, b in mbs if nm and b.intersects(g)), key=lambda x: x[1], default=(None, 0))[0]
    return m.replace('Microbacia do ', '').replace('Microbacia da ', '') if m else None
def orient(ang):   # faixa de árvores perpendicular ao vento
    p = (ang + 90) % 180
    return {0: 'Norte–Sul', 45: 'Nordeste–Sudoeste', 90: 'Leste–Oeste', 135: 'Noroeste–Sudeste'}[int(round(p / 45) * 45) % 180]
feats = []
for geom, v in shapes(manter.astype('uint8'), mask=manter, transform=tr):
    g = shape(geom).buffer(0).simplify(0.0002)
    if g.is_empty: continue
    a = g.area * (111320 * math.cos(math.radians(lat0))) * 110540 / 1e4
    if a < 15: continue
    m = geometry_mask([mapping(g)], (H, W), tr, invert=True)
    ep, et = float(EP[m].mean()), float(ET[m].mean())
    uso = 'lavoura' if lav[m].mean() >= pas[m].mean() else 'pastagem'
    dom = PREV[0] if ep >= et else TEMP[0]
    p = {'Tipo': 'Área agrícola muito exposta ao vento', 'Uso predominante': uso.capitalize(), 'Área (ha)': round(a),
         'Exposição ao vento (0–100)': round(float(np.clip(q[m].mean(), 0, 1)) * 100),
         'Vento que mais pesa': (f'predominante de {NOME[dom[0]]} (ressecamento, deriva de pulverização)' if ep >= et
                                 else f'tempestades de {NOME[dom[0]]} (acamamento e quebra)'),
         'Quebra-vento sugerido': f'faixas de árvores no sentido {orient(dom[1])}, protegem ~10–15× a altura das árvores'}
    mb_ = microbacia(g)
    if mb_: p['Microbacia'] = mb_
    feats.append({'type': 'Feature', 'geometry': mapping(g), 'properties': p})
feats.sort(key=lambda f: -f['properties']['Área (ha)'])
for i, f in enumerate(feats): f['properties'] = {'Nome': f"Área exposta {i + 1}" + (f" – {f['properties']['Microbacia']}" if 'Microbacia' in f['properties'] else ''), **f['properties']}
json.dump({'type': 'FeatureCollection', 'features': feats}, open('data/vento/rural_quebravento.geojson', 'w'), ensure_ascii=False, separators=(',', ':'))

area_rural = dentro.sum() * ha; agro_r = (agro & dentro).sum() * ha
muito = ((E >= p85) & agro & dentro).sum() * ha
res = {'area_rural_ha': round(area_rural), 'area_agro_ha': round(agro_r), 'agro_muito_exposta_ha': round(muito),
       'agro_muito_exposta_pct': round(100 * muito / max(agro_r, 1), 1), 'areas_prioritarias_quebravento': len(feats),
       'area_prioritaria_ha': sum(f['properties']['Área (ha)'] for f in feats),
       'vento_predominante': [{'setor': NOME[s], 'peso_pct': round(100 * w)} for s, _, w in PREV],
       'vento_tempestade': [{'setor': NOME[s], 'peso_pct': round(100 * w)} for s, _, w in TEMP], 'periodo_rosa': rosa.get('periodo')}
json.dump(res, open('data/vento/rural_resumo.json', 'w'), ensure_ascii=False, indent=1)
print(res, flush=True)

"""Uso e cobertura do solo (MapBiomas Coleção 9, 2023) para uma cidade nova, via Google Earth Engine.
Gera data/mapbiomas/cobertura_2023.png/.json com as mesmas cores usadas na plataforma (lidas por rural_microbacias.py,
canais_vento.py e pela ficha do local). Autentica com a conta de serviço do segredo EE_CHAVE."""
import json, os, sys, numpy as np, ee
from PIL import Image
from shapely.geometry import shape
chave = os.environ.get('EE_CHAVE')
if not chave:
    print('EE_CHAVE ausente – pulando'); sys.exit(0)
info = json.loads(chave)
ee.Initialize(ee.ServiceAccountCredentials(info['client_email'], key_data=chave), project=info.get('project_id', 'biosimos-clima'))
mun = shape(json.load(open(os.environ.get('MUNICIPIO', 'data/base/municipio.geojson')))['features'][0]['geometry'])
w, s, e, n = mun.buffer(0.02).bounds
PX = 0.00018   # ~20 m
Wd, Hd = int(round((e - w) / PX)), int(round((n - s) / PX))
img = ee.Image('projects/mapbiomas-public/assets/brazil/lulc/collection9/mapbiomas_collection90_integration_v1').select('classification_2023')
cls = np.zeros((Hd, Wd), 'uint8'); T = 512
for r0 in range(0, Hd, T):
    for c0 in range(0, Wd, T):
        h, wd = min(T, Hd - r0), min(T, Wd - c0)
        req = {'expression': img, 'fileFormat': 'NUMPY_NDARRAY',
               'grid': {'dimensions': {'width': wd, 'height': h},
                        'affineTransform': {'scaleX': PX, 'shearX': 0, 'translateX': w + c0 * PX, 'shearY': 0, 'scaleY': -PX, 'translateY': n - r0 * PX},
                        'crsCode': 'EPSG:4326'}}
        for t in range(3):
            try:
                a = ee.data.computePixels(req); break
            except Exception as ex:
                print('tentativa', t, str(ex)[:200], flush=True)
                if t == 2: raise
        cls[r0:r0 + h, c0:c0 + wd] = a['classification_2023']
    print('linhas', r0, flush=True)
COR = {}
for c in (3, 4, 5, 6, 49, 12, 13, 50): COR[c] = (31, 141, 73)
COR[11] = (81, 151, 153)
for c in (18, 19, 39, 20, 40, 62, 41): COR[c] = (194, 123, 160)
for c in (36, 46, 47, 35, 48): COR[c] = (208, 130, 222)
COR[15] = (237, 222, 142); COR[21] = (255, 239, 195); COR[9] = (122, 89, 0); COR[24] = (212, 39, 30)
for c in (33, 31, 26): COR[c] = (37, 50, 228)
for c in (22, 23, 25, 29, 30, 32): COR[c] = (219, 77, 79)
rgba = np.zeros((Hd, Wd, 4), 'uint8')
for c, (rr, gg, bb) in COR.items():
    m = cls == c; rgba[m] = (rr, gg, bb, 255)
from rasterio.features import geometry_mask
from rasterio.transform import from_origin
from shapely.geometry import mapping
fora = geometry_mask([mapping(mun)], (Hd, Wd), from_origin(w, n, PX, PX), invert=False)
rgba[fora] = 0
os.makedirs('data/mapbiomas', exist_ok=True)
Image.fromarray(rgba, 'RGBA').save('data/mapbiomas/cobertura_2023.png', optimize=True)
json.dump({'imagem': 'data/mapbiomas/cobertura_2023.png', 'cantos': [[w, n], [e, n], [e, s], [w, s]], 'ano': '2023'}, open('data/mapbiomas/cobertura_2023.json', 'w'), indent=1)
u, k = np.unique(cls[~fora], return_counts=True)
print('classes', dict(zip(u.tolist(), (k * 100 / k.sum()).round(1).tolist())))

"""Curvas de nível (10 m; mestras a cada 50 m) do município a partir do modelo de terreno (/tmp/terreno/dem.tif,
gerado por alagamento_hand.py), em blocos vetoriais data/relevo/curvas/{z}/{x}/{y}.pbf (camada 'curvas', campos cota e mestra).
Precisa de gdal_contour e tippecanoe instalados. Precisão aproximada (modelo de 30 m)."""
import json, os, subprocess, shutil
from shapely.geometry import shape, mapping
mun = shape(json.load(open(os.environ.get('MUNICIPIO', 'data/base/municipio.geojson')))['features'][0]['geometry']).buffer(0)
os.makedirs('/tmp/curvas', exist_ok=True)
subprocess.run(['gdal_contour', '-q', '-a', 'cota', '-i', '10', '-f', 'GeoJSONSeq', '/tmp/terreno/dem.tif', '/tmp/curvas/bruto.geojsonl'], check=True)
n = 0
lim = mun.buffer(0.003)
with open('/tmp/curvas/bruto.geojsonl') as fi, open('/tmp/curvas/curvas.ndjson', 'w') as fo:
    for linha in fi:
        linha = linha.strip().lstrip('\x1e')
        if not linha: continue
        f = json.loads(linha); g = shape(f['geometry'])
        if not g.intersects(lim): continue
        g = g.intersection(lim)
        if g.is_empty or g.length < 0.0008: continue
        cota = int(round(f['properties']['cota']))
        fo.write(json.dumps({'type': 'Feature', 'properties': {'cota': cota, 'mestra': 1 if cota % 50 == 0 else 0},
                             'geometry': mapping(g.simplify(0.00005))}) + '\n'); n += 1
print('curvas', n, flush=True)
shutil.rmtree('data/relevo/curvas', ignore_errors=True); os.makedirs('data/relevo', exist_ok=True)
subprocess.run(['tippecanoe', '-q', '-e', 'data/relevo/curvas', '-l', 'curvas', '-Z10', '-z15', '--no-tile-compression',
                '--drop-densest-as-needed', '--simplification=2', '/tmp/curvas/curvas.ndjson'], check=True)
tot = sum(len(fs) for _, _, fs in os.walk('data/relevo/curvas'))
print('blocos', tot, flush=True)

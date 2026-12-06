"""Base territorial de uma cidade nova a partir de fontes públicas nacionais (para replicar a plataforma).
Roda na pasta da cidade (cwd) e grava em data/base/:
  municipio.geojson          – limite do município (união dos setores do Censo 2022, IBGE)
  perimetros_urbanos.geojson – áreas urbanas (setores urbanos do Censo 2022, por distrito)
  bairros.geojson            – bairros (nome do bairro nos setores do IBGE; se faltar, bairros do OpenStreetMap)
  rios.geojson               – rios e córregos com nome (OpenStreetMap)
Variáveis: COD_IBGE (7 dígitos), CIDADE_NOME."""
import io, json, os, sys, time, zipfile, urllib.request, urllib.parse
import shapefile  # pyshp
from shapely.geometry import shape, mapping, LineString, MultiLineString
from shapely.ops import unary_union, linemerge

COD = os.environ['COD_IBGE']; NOME = os.environ['CIDADE_NOME']
os.makedirs('data/base', exist_ok=True); os.makedirs('/tmp/social', exist_ok=True)
UA = {'User-Agent': 'Mozilla/5.0 (Instituto Biosimos - Clima)'}


import socket
_gai = socket.getaddrinfo
socket.getaddrinfo = lambda *a, **k: [r for r in _gai(*a, **k) if r[0] == socket.AF_INET] or _gai(*a, **k)   # força IPv4
ESPELHOS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
UA_OSM = {'User-Agent': 'InstitutoBiosimos-ClimaLondrina/1.0 (contato@institutobiosimos.org.br)', 'Accept': 'application/json,*/*', 'Content-Type': 'application/x-www-form-urlencoded'}


def overpass(q):
    erro = None
    for url in ESPELHOS:
        for tent in range(2):
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({'data': q}).encode(), headers=UA_OSM)
                return json.load(urllib.request.urlopen(req, timeout=240))
            except Exception as ex:
                erro = ex; print('Overpass', url, tent, ex, flush=True); time.sleep(10)
    raise erro


def baixar(url, nome):
    dest = '/tmp/social/' + nome
    if not os.path.exists(dest):
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=900) as r, open(dest + '.part', 'wb') as f:
            while True:
                b = r.read(1 << 20)
                if not b: break
                f.write(b)
        os.replace(dest + '.part', dest)
    return dest


def fc(feats, arq):
    json.dump({'type': 'FeatureCollection', 'features': feats}, open('data/base/' + arq, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(arq, len(feats), flush=True)


def limpa(g, tol=0.00008):
    return g.buffer(0).simplify(tol, preserve_topology=True)


# ---------------------------------------------------------------- setores do Censo 2022
shp = baixar('https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/setores/shp/UF/PR_setores_CD2022.zip', 'PR_setores_CD2022.zip')
zp = zipfile.ZipFile(shp); base = [n[:-4] for n in zp.namelist() if n.lower().endswith('.shp')][0]
sf = shapefile.Reader(shp=io.BytesIO(zp.read(base + '.shp')), dbf=io.BytesIO(zp.read(base + '.dbf')), shx=io.BytesIO(zp.read(base + '.shx')), encoding='utf-8')
campos = [f[0] for f in sf.fields[1:]]
print('campos', campos, flush=True)
setores = []
for sr in sf.iterShapeRecords():
    rec = dict(zip(campos, sr.record))
    if str(rec.get('CD_MUN')) != COD: continue
    setores.append((rec, shape(sr.shape.__geo_interface__).buffer(0)))
print('setores', len(setores), flush=True)
if not setores: sys.exit('nenhum setor para ' + COD)
from collections import Counter
print('situação', Counter(str(r.get('SITUACAO') or r.get('CD_SIT')) for r, _ in setores), flush=True)


def urbano(r):
    s = str(r.get('SITUACAO') or '').lower()
    if s: return s.startswith('urb')
    return str(r.get('CD_SIT') or '') in ('1', '2', '3')


mun = unary_union([g for _, g in setores])
if os.environ.get('SO_DISTRITOS'):   # só refaz os distritos, sem tocar em bairros e rios já revisados
    dist = {}
    for r, g in setores: dist.setdefault(r.get('NM_DIST') or NOME, []).append(g)
    fc([{'type': 'Feature', 'properties': {'nome': n_, 'fonte': 'IBGE (Censo 2022)'}, 'geometry': mapping(limpa(unary_union(gs)))} for n_, gs in dist.items()] if len(dist) > 1 else [], 'regioes.geojson')
    sys.exit(0)
fc([{'type': 'Feature', 'properties': {'nome': NOME, 'cod_ibge': COD}, 'geometry': mapping(limpa(mun))}], 'municipio.geojson')

# ---------------------------------------------------------------- perímetros urbanos por distrito
por_dist = {}
for r, g in setores:
    if urbano(r): por_dist.setdefault(r.get('NM_DIST') or NOME, []).append(g)
feats = []
for nome, gs in por_dist.items():
    u = unary_union(gs).buffer(0.0004).buffer(-0.0004)
    partes = list(u.geoms) if u.geom_type == 'MultiPolygon' else [u]
    for p in partes:
        if p.area < 2e-6: continue
        feats.append({'type': 'Feature', 'properties': {'nome': nome}, 'geometry': mapping(limpa(p))})
feats.sort(key=lambda f: -shape(f['geometry']).area)
if feats: feats[0]['properties']['nome'] = NOME
fc(feats, 'perimetros_urbanos.geojson')

# ---------------------------------------------------------------- bairros
urb = [(r, g) for r, g in setores if urbano(r)]
com_nome = [(str(r.get('NM_BAIRRO')).strip(), g) for r, g in urb if r.get('NM_BAIRRO') and str(r.get('NM_BAIRRO')).strip()]
print('setores urbanos com nome de bairro', len(com_nome), 'de', len(urb), flush=True)
bairros = []
grupos = {}
for n_, g in com_nome: grupos.setdefault(n_, []).append(g)
ibge = [{'type': 'Feature', 'properties': {'nome': n_, 'fonte': 'IBGE (Censo 2022)'}, 'geometry': mapping(limpa(unary_union(gs)))} for n_, gs in grupos.items()]
if urb and len(com_nome) >= 0.6 * len(urb):
    bairros = ibge
else:
    w, s, e, n = mun.bounds
    q = f'[out:json][timeout:180];(relation["boundary"="administrative"]["admin_level"~"^(9|10)$"]({s},{w},{n},{e});way["place"~"^(suburb|neighbourhood|quarter)$"]({s},{w},{n},{e});relation["place"~"^(suburb|neighbourhood|quarter)$"]({s},{w},{n},{e}););out geom;'
    try:
        j = overpass(q)
        from shapely.geometry import Polygon
        for el in j.get('elements', []):
            nome = el.get('tags', {}).get('name')
            if not nome: continue
            aneis = []
            if el['type'] == 'way' and el.get('geometry'):
                aneis = [[(p['lon'], p['lat']) for p in el['geometry']]]
            elif el['type'] == 'relation':
                linhas = [LineString([(p['lon'], p['lat']) for p in m['geometry']]) for m in el.get('members', []) if m.get('role') == 'outer' and m.get('geometry') and len(m['geometry']) > 1]
                mm = linemerge(linhas) if linhas else None
                if mm is not None: aneis = [list(l.coords) for l in (mm.geoms if hasattr(mm, 'geoms') else [mm])]
            polys = [Polygon(a) for a in aneis if len(a) >= 4 and a[0] == a[-1]]
            if not polys: continue
            g = unary_union(polys).buffer(0).intersection(mun)
            if g.is_empty or g.area < 1e-6: continue
            bairros.append({'type': 'Feature', 'properties': {'nome': nome, 'fonte': 'OpenStreetMap'}, 'geometry': mapping(limpa(g))})
    except Exception as ex:
        print('OSM bairros falhou', ex, flush=True)
    print('bairros OSM', len(bairros), '| IBGE com nome', len(ibge), flush=True)
    if len(bairros) < max(10, len(ibge) // 3): bairros = ibge
fc(bairros, 'bairros.geojson')
# distritos (IBGE) no lugar das regiões administrativas, que cada prefeitura define
dist = {}
for r, g in setores: dist.setdefault(r.get('NM_DIST') or NOME, []).append(g)
fc([{'type': 'Feature', 'properties': {'nome': n_, 'fonte': 'IBGE (Censo 2022)'}, 'geometry': mapping(limpa(unary_union(gs)))} for n_, gs in dist.items()] if len(dist) > 1 else [], 'regioes.geojson')

# ---------------------------------------------------------------- rios com nome (OpenStreetMap)
w, s, e, n = mun.buffer(0.02).bounds
q = f'[out:json][timeout:180];way["waterway"~"^(river|stream)$"]["name"]({s},{w},{n},{e});out geom;'
rios = []
try:
    j = overpass(q)
    grupos = {}
    for el in j.get('elements', []):
        if not el.get('geometry'): continue
        grupos.setdefault(el['tags']['name'], []).append(LineString([(p['lon'], p['lat']) for p in el['geometry']]))
    for nome, ls in grupos.items():
        g = linemerge(ls).intersection(mun.buffer(0.01))
        if g.is_empty: continue
        rios.append({'type': 'Feature', 'properties': {'nome': nome, 'comprimento_km': round(g.length * 105, 1)}, 'geometry': mapping(g.simplify(0.0001))})
except Exception as ex:
    print('OSM rios falhou', ex, flush=True)
rios.sort(key=lambda f: -f['properties']['comprimento_km'])
fc(rios, 'rios.geojson')

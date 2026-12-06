"""Gera data/fazendas.json de uma cidade nova a partir da configuração de Londrina (modelo).
Roda na pasta da cidade. Mantém só as camadas que a cidade tem e troca os textos de Londrina pelo nome da cidade.
Variáveis: CIDADE_NOME, LAT, LON; MODELO (padrão ../data/fazendas.json)."""
import json, os, copy
NOME = os.environ['CIDADE_NOME']; LAT, LON = float(os.environ['LAT']), float(os.environ['LON'])
m = json.load(open(os.environ.get('MODELO', '../data/fazendas.json')))
SEM = {'impactos'}
CID = json.load(open('../cidades.json')).get(os.path.basename(os.getcwd()), {}) if os.path.exists('../cidades.json') else {}


def troca(v):
    if isinstance(v, str): return v.replace('Londrina', NOME)
    if isinstance(v, list): return [troca(x) for x in v]
    if isinstance(v, dict): return {k: troca(x) for k, x in v.items()}
    return v


c = troca(copy.deepcopy(m))
c['cliente'] = {'nome': f'Clima {NOME}', 'subtitulo': 'Central de inteligência climática · Instituto Biosimos', 'selo': 'Teste interno',
                'centro': [LON, LAT], 'zoom': 11.3, 'cidade': NOME}
for cam in c['camadas']:
    if cam['id'] == 'municipio': cam['arquivo'] = 'data/base/municipio.geojson'
existe = lambda p: not p or os.path.exists(p.split('?')[0])
ops = []
for o in c['camadas_opcionais']:
    if o['id'] in SEM: continue
    arq = o.get('url') or o.get('arquivo') or (o.get('tiles') and 'data/relevo/curvas/metadata.json')
    if arq and not existe(arq): print('sem arquivo, fora:', o['id'], arq); continue
    if o['id'] == 'regioes':
        if not json.load(open(arq))['features']: continue
        o['nome'] = 'Distritos (IBGE)'
    ops.append(o)
c['camadas_opcionais'] = ops
c.pop('impactos', None)
if os.path.exists('data/ar/estacoes.geojson') and CID.get('ar_filtro'):
    c['painel_ar']['filtro'] = CID['ar_filtro']; c['painel_ar']['texto_estacoes'] = CID.get('ar_texto', '')
    c['painel_ar']['centro_estacoes'] = [LON, LAT]; c['painel_ar']['rotulo_rural'] = CID.get('ar_rotulo_rural', 'do município')
    if not os.path.exists('data/ar/no2_serie.json'): c['painel_ar'].pop('no2', None)
else:
    c.pop('painel_ar', None)
if not os.path.exists('data/zarc/zarc_londrina.json'): c.pop('painel_zarc', None)
if not os.path.exists('data/rural/microbacias_rurais.geojson'): c.pop('painel_rural', None)
c['programa']['texto'] = (f'Teste da plataforma Clima em {NOME}: as mesmas bases públicas usadas em Londrina, processadas para {NOME}. '
                          'Bairros e rios vêm do IBGE e do OpenStreetMap, e as microbacias, do modelo de terreno. Versão de teste interno, ainda sem validação local.')
json.dump(c, open('data/fazendas.json', 'w'), ensure_ascii=False, indent=1)
print('camadas', [o['id'] for o in ops])

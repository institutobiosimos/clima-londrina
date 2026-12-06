// ============================================================================
// Ficha do local – relatório padrão com indicadores de atenção e soluções
// indicadas para um ponto clicado no mapa (ou endereço buscado) em Londrina.
// Cruza as camadas já publicadas na plataforma: imagens (alagamento, relevo,
// calor, vegetação, edificações, uso do solo), grade de ventilação e vetores
// (bairro, região, microbacia, setor censitário, canais/barreiras de vento,
// impactos registrados, rede de drenagem). Caráter indicativo, não é laudo.
// Depende de: map, esc, fmt (app.js), turf, mapboxgl.
// ============================================================================
(function () {
    // Fase de teste interno: a ficha só aparece com ?ficha=interno no endereço
    // (fica lembrado neste navegador). ?ficha=off desliga.
    try {
        const q = new URLSearchParams(location.search).get('ficha');
        if (q === 'interno') localStorage.setItem('fichaInterno', '1');
        if (q === 'off') localStorage.removeItem('fichaInterno');
        if (localStorage.getItem('fichaInterno') !== '1' && q !== 'interno') return;
    } catch (e) { if (!/[?&]ficha=interno/.test(location.search)) return; }
    // Cidade da configuração da plataforma (padrão: Londrina)
    const CIDF = () => (typeof dadosGerais !== 'undefined' && dadosGerais.cliente && dadosGerais.cliente.cidade) || 'Londrina';
    const MUNF = () => ((typeof dadosGerais !== 'undefined' && (dadosGerais.camadas || []).find(c => c.id === 'municipio')) || {}).arquivo || 'data/base/municipio_londrina.geojson';
    const ehLondrina = () => CIDF() === 'Londrina';
    const ARQ = {
        img: {
            hand: 'data/alagamento/hand.json', decl: 'data/alagamento/declividade.json',
            lst: 'data/calor/lst.json', ndvi: 'data/calor/ndvi.json',
            predios: 'data/vento/predios.json', uso: 'data/mapbiomas/cobertura_2023.json'
        },
        vet: {
            municipio: 'data/base/municipio_londrina.geojson', perimetros: 'data/base/perimetros_urbanos.geojson',
            bairrosCalor: 'data/calor/bairros_calor.geojson', bairros: 'data/base/bairros.geojson', regioes: 'data/base/regioes.geojson',
            microbacias: 'data/base/microbacias.geojson', rural: 'data/rural/microbacias_rurais.geojson',
            setores: 'data/social/setores_prioridade.geojson', canais: 'data/vento/corredores.geojson',
            barreiras: 'data/vento/barreiras.geojson', impactos: 'data/impactos/registros.geojson',
            drenagem: 'data/alagamento/drenagem.geojson'
        },
        grade: 'data/vento/grade.json'
    };

    // ---------- paletas das imagens publicadas (mesmas dos scripts em tools/) ----------
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const PAL_LST = ['#313695', '#4575b4', '#74add1', '#abd9e9', '#e0f3f8', '#ffffbf', '#fee090', '#fdae61', '#f46d43', '#d73027', '#a50026'].map(hex);
    const PAL_NDVI = ['#a50026', '#d73027', '#f46d43', '#fdae61', '#fee08b', '#d9ef8b', '#a6d96a', '#66bd63', '#1a9850', '#006837'].map(hex);
    const CL_HAND = [[[8, 48, 107], 0], [[33, 113, 181], 1], [[107, 174, 214], 2], [[198, 219, 239], 3]];           // ≤1, 1–2, 2–3, 3–5 m
    const CL_DECL = [[[217, 240, 163], 1], [[254, 217, 118], 2], [[240, 59, 32], 3], [[128, 0, 38], 4]];             // 3–8, 8–20, 20–45, >45 %
    const CL_PRED = [[[254, 217, 118], 1], [[253, 141, 60], 2], [[227, 26, 28], 3], [[128, 0, 38], 4]];              // ≤8, 8–15, 15–30, >30 m
    const CL_USO = [[[31, 141, 73], 'Vegetação nativa'], [[194, 123, 160], 'Lavoura temporária'], [[233, 116, 237], 'Lavoura temporária'],
        [[208, 130, 222], 'Lavoura perene'], [[237, 222, 142], 'Pastagem'], [[255, 239, 195], 'Mosaico de usos'], [[122, 89, 0], 'Silvicultura'],
        [[212, 39, 30], 'Área urbanizada'], [[37, 50, 228], 'Água'], [[9, 16, 119], 'Água'], [[81, 151, 153], 'Área úmida'], [[219, 77, 79], 'Outras áreas sem vegetação']];
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    const maisProx = (rgb, lista) => { let m = null, dm = 1e9; for (const [c, v] of lista) { const d = d2(rgb, c); if (d < dm) { dm = d; m = v; } } return dm < 2500 ? m : null; };
    const idxPal = (rgb, pal) => { let m = -1, dm = 1e9; pal.forEach((c, i) => { const d = d2(rgb, c); if (d < dm) { dm = d; m = i; } }); return dm < 2500 ? m : -1; };

    // ---------- carregamento preguiçoso (só na primeira ficha) ----------
    const cache = {};
    const getJSON = (u) => cache[u] || (cache[u] = fetch(u, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(u); return r.json(); }));
    function getImg(chave) {
        const k = 'img:' + chave;
        return cache[k] || (cache[k] = getJSON(ARQ.img[chave]).then(meta => new Promise((ok, erro) => {
            const im = new Image(); im.crossOrigin = 'anonymous';
            im.onload = () => {
                const c = meta.cantos, oeste = Math.min(c[0][0], c[3][0]), leste = Math.max(c[1][0], c[2][0]);
                const norte = Math.max(c[0][1], c[1][1]), sul = Math.min(c[2][1], c[3][1]);
                ok({ im, meta, oeste, leste, norte, sul, w: im.naturalWidth, h: im.naturalHeight });
            };
            im.onerror = () => erro(new Error(meta.imagem)); im.src = meta.imagem;
        })));
    }
    // Lê os pixels de uma janela quadrada (raio em metros) em torno do ponto.
    // Devolve [{rgb, a}] (centro primeiro) ou null fora da imagem.
    const cv = document.createElement('canvas'); const cx = cv.getContext('2d', { willReadFrequently: true });
    function janela(R, lng, lat, raioM) {
        const x = (lng - R.oeste) / (R.leste - R.oeste) * R.w, y = (R.norte - lat) / (R.norte - R.sul) * R.h;
        if (x < 0 || y < 0 || x >= R.w || y >= R.h) return null;
        const pxM = (R.leste - R.oeste) / R.w * 111320 * Math.cos(lat * Math.PI / 180);
        const r = Math.max(0, Math.round(raioM / pxM)), lado = 2 * r + 1;
        const x0 = Math.floor(x) - r, y0 = Math.floor(y) - r;
        cv.width = lado; cv.height = lado; cx.clearRect(0, 0, lado, lado);
        cx.drawImage(R.im, x0, y0, lado, lado, 0, 0, lado, lado);
        const d = cx.getImageData(0, 0, lado, lado).data, out = [];
        const centro = (r * lado + r) * 4; out.push({ rgb: [d[centro], d[centro + 1], d[centro + 2]], a: d[centro + 3] });
        for (let j = 0; j < lado; j++) for (let i = 0; i < lado; i++) {
            if ((i - r) ** 2 + (j - r) ** 2 > r * r) continue;
            const k = (j * lado + i) * 4; out.push({ rgb: [d[k], d[k + 1], d[k + 2]], a: d[k + 3] });
        }
        return out;
    }
    // Amostra pixels dentro de um polígono (até ~6 mil amostras). Devolve [{rgb, a}].
    function noPoligono(R, feat) {
        const bb = turf.bbox(feat), W = R.leste - R.oeste, H = R.norte - R.sul;
        const x0 = Math.max(0, Math.floor((bb[0] - R.oeste) / W * R.w)), x1 = Math.min(R.w - 1, Math.ceil((bb[2] - R.oeste) / W * R.w));
        const y0 = Math.max(0, Math.floor((R.norte - bb[3]) / H * R.h)), y1 = Math.min(R.h - 1, Math.ceil((R.norte - bb[1]) / H * R.h));
        if (x1 < x0 || y1 < y0) return [];
        const w = x1 - x0 + 1, h = y1 - y0 + 1, passo = Math.max(1, Math.ceil(Math.sqrt(w * h / 6000)));
        cv.width = w; cv.height = h; cx.clearRect(0, 0, w, h); cx.drawImage(R.im, x0, y0, w, h, 0, 0, w, h);
        const d = cx.getImageData(0, 0, w, h).data, out = [];
        for (let j = 0; j < h; j += passo) for (let i = 0; i < w; i += passo) {
            const lng = R.oeste + (x0 + i + 0.5) / R.w * W, lat = R.norte - (y0 + j + 0.5) / R.h * H;
            if (!turf.booleanPointInPolygon([lng, lat], feat)) continue;
            const k = (j * w + i) * 4; out.push({ rgb: [d[k], d[k + 1], d[k + 2]], a: d[k + 3] });
        }
        return out;
    }
    const media = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const dentro = (pt, fc) => (fc.features || []).filter(f => f.geometry && /Polygon/.test(f.geometry.type) && turf.booleanPointInPolygon(pt, f));

    // ---------- cálculo dos indicadores ----------
    async function analisar(lng, lat) {
        const pt = turf.point([lng, lat]);
        const [mun, per] = await Promise.all([getJSON(MUNF()), getJSON(ARQ.vet.perimetros)]);
        if (!dentro(pt, mun).length) return { fora: true, lng, lat };
        const urb = dentro(pt, per)[0];
        const ok = p => p.catch(() => null);
        const [bc, bai, reg, mb, rur, set, can, bar, imp, dren, grade, iHand, iDecl, iLst, iNdvi, iPred, iUso] = await Promise.all([
            ...['bairrosCalor', 'bairros', 'regioes', 'microbacias', 'rural', 'setores', 'canais', 'barreiras', 'impactos', 'drenagem'].map(k => ok(getJSON(ARQ.vet[k]))),
            ok(getJSON(ARQ.grade)), ...['hand', 'decl', 'lst', 'ndvi', 'predios', 'uso'].map(k => ok(getImg(k)))]);
        const r = { lng, lat, urbano: !!urb, perimetro: urb ? urb.properties.nome : null, ind: [], sol: [] };
        const pri = (fc) => fc ? dentro(pt, fc)[0] : null;
        r.bairro = pri(bai); r.bairroCalor = pri(bc); r.regiao = pri(reg); r.microbacia = pri(mb); r.rural = pri(rur); r.setor = pri(set);
        r.canal = pri(can); r.barreira = pri(bar);

        // Água: altura acima do córrego (HAND) no ponto e no entorno de 150 m
        if (iHand) {
            const px = janela(iHand, lng, lat, 150);
            if (px) {
                const cls = p => p.a > 20 ? maisProx(p.rgb, CL_HAND) : null;
                r.handPonto = cls(px[0]);
                const viz = px.slice(1); r.pctBaixo = Math.round(100 * viz.filter(p => { const c = cls(p); return c === 0 || c === 1; }).length / viz.length);
            }
        }
        if (dren) {
            let dm = Infinity;
            for (const f of dren.features) {
                const bb = f.bbox || (f.bbox = turf.bbox(f));
                if (lng < bb[0] - 0.01 || lng > bb[2] + 0.01 || lat < bb[1] - 0.01 || lat > bb[3] + 0.01) continue;
                dm = Math.min(dm, turf.pointToLineDistance(pt, f, { units: 'meters' }));
            }
            r.distCorrego = isFinite(dm) ? Math.round(dm) : null;
        }
        // Relevo
        if (iDecl) { const px = janela(iDecl, lng, lat, 0); if (px) r.declClasse = px[0].a > 20 ? maisProx(px[0].rgb, CL_DECL) || 0 : 0; }
        // Calor (temperatura da superfície no verão) e vegetação, no entorno de 100 m
        if (iLst) {
            const px = janela(iLst, lng, lat, 100);
            if (px) {
                const m = iLst.meta, vals = px.slice(1).filter(p => p.a > 20).map(p => idxPal(p.rgb, PAL_LST)).filter(i => i >= 0).map(i => m.min + i / (PAL_LST.length - 1) * (m.max - m.min));
                r.lst = vals.length ? media(vals) : null;
            }
            if (bc) { const t = bc.features.map(f => f.properties['Temperatura média da superfície (°C)'] - f.properties['Diferença para a média urbana (°C)']); r.lstMediaUrbana = media(t); }
        }
        if (iNdvi) {
            const px = janela(iNdvi, lng, lat, 150);
            if (px) {
                const m = iNdvi.meta, vals = px.slice(1).filter(p => p.a > 20).map(p => idxPal(p.rgb, PAL_NDVI)).filter(i => i >= 0).map(i => m.min + i / (PAL_NDVI.length - 1) * (m.max - m.min));
                r.ndvi = vals.length ? media(vals) : null; r.pctVerde = vals.length ? Math.round(100 * vals.filter(v => v >= 0.6).length / vals.length) : null;
            }
        }
        // Ventilação (grade 0–99) e altura das edificações no entorno de 100 m
        if (grade) {
            const x = (lng - grade.oeste) / (grade.leste - grade.oeste) * (grade.colunas - 1), y = (grade.norte - lat) / (grade.norte - grade.sul) * (grade.linhas - 1);
            if (x >= 0 && y >= 0 && x <= grade.colunas - 1 && y <= grade.linhas - 1) { const v = grade.valores[Math.round(y) * grade.colunas + Math.round(x)]; r.vent = v >= 0 ? v : null; }
        }
        if (iPred) {
            const px = janela(iPred, lng, lat, 100);
            if (px) { const cl = px.slice(1).filter(p => p.a > 20).map(p => maisProx(p.rgb, CL_PRED)).filter(Boolean); r.predMax = cl.length ? Math.max(...cl) : 0; r.predPct = Math.round(100 * cl.length / Math.max(1, px.length - 1)); }
        }
        if (iUso) {
            const px = janela(iUso, lng, lat, 150);
            if (px) { if (px[0].a > 20) r.uso = maisProx(px[0].rgb, CL_USO); const viz = px.slice(1); r.pctAgua = Math.round(100 * viz.filter(p => p.a > 20 && maisProx(p.rgb, CL_USO) === 'Água').length / viz.length); }
        }
        // Impactos registrados num raio de 1 km
        if (imp) r.impactos = imp.features.map(f => ({ f, d: turf.distance(pt, f, { units: 'meters' }) })).filter(o => o.d <= 1000).sort((a, b) => a.d - b.d);
        // Raio-X do setor censitário (quadras ao redor): estatísticas das imagens dentro do polígono
        if (r.setor) {
            const S = r.rxSetor = {}, f = r.setor;
            try {
                if (iHand) { const px = noPoligono(iHand, f); if (px.length) S.pctBaixo = Math.round(100 * px.filter(p => { const c = p.a > 20 ? maisProx(p.rgb, CL_HAND) : null; return c === 0 || c === 1; }).length / px.length); }
                if (iLst) { const m = iLst.meta, v = noPoligono(iLst, f).filter(p => p.a > 20).map(p => idxPal(p.rgb, PAL_LST)).filter(i => i >= 0).map(i => m.min + i / (PAL_LST.length - 1) * (m.max - m.min)); if (v.length) S.lst = media(v); }
                if (iNdvi) { const m = iNdvi.meta, v = noPoligono(iNdvi, f).filter(p => p.a > 20).map(p => idxPal(p.rgb, PAL_NDVI)).filter(i => i >= 0).map(i => m.min + i / (PAL_NDVI.length - 1) * (m.max - m.min)); if (v.length) { S.ndvi = media(v); S.pctVerde = Math.round(100 * v.filter(x => x >= 0.6).length / v.length); } }
                if (iDecl) { const px = noPoligono(iDecl, f); if (px.length) S.pctIngreme = Math.round(100 * px.filter(p => p.a > 20 && (maisProx(p.rgb, CL_DECL) || 0) >= 3).length / px.length); }
                if (iUso) { const px = noPoligono(iUso, f).filter(p => p.a > 20).map(p => maisProx(p.rgb, CL_USO)); if (px.length) { const c = {}; px.forEach(u => { if (u) c[u] = (c[u] || 0) + 1; }); S.uso = Object.entries(c).map(([k, n]) => [k, Math.round(100 * n / px.length)]).filter(x => x[1] >= 3).sort((a, b) => b[1] - a[1]); } }
                S.areaHa = Math.round(turf.area(f) / 1e4 * 10) / 10;
            } catch (e) { console.warn('raio-X do setor', e); }
        }
        // composição do uso do solo no entorno de 150 m
        if (iUso) { const px = janela(iUso, lng, lat, 150); if (px) { const v = px.slice(1).filter(p => p.a > 20).map(p => maisProx(p.rgb, CL_USO)); const c = {}; v.forEach(u => { if (u) c[u] = (c[u] || 0) + 1; }); r.usoEntorno = Object.entries(c).map(([k, n]) => [k, Math.round(100 * n / Math.max(1, v.length))]).filter(x => x[1] >= 3).sort((a, b) => b[1] - a[1]); } }
        montarIndicadores(r); montarSolucoes(r);
        return r;
    }

    // ---------- indicadores em semáforo ----------
    // nível: 3 = atenção alta, 2 = atenção média, 1 = baixa, 0 = informativo / sem dado
    const HAND_TXT = ['até 1 m acima do córrego', '1 a 2 m acima do córrego', '2 a 3 m acima do córrego', '3 a 5 m acima do córrego'];
    const DECL_TXT = ['plano a suave (até 3%)', 'suave ondulado (3–8%)', 'ondulado (8–20%)', 'forte ondulado (20–45%)', 'montanhoso (acima de 45%)'];
    const PRED_TXT = ['sem edificações relevantes', 'até 8 m (1–2 pavimentos)', '8 a 15 m', '15 a 30 m', 'acima de 30 m'];
    function montarIndicadores(r) {
        const I = (tema, titulo, nivel, valor, texto) => r.ind.push({ tema, titulo, nivel, valor, texto });
        // Água
        if (r.handPonto !== undefined || r.distCorrego != null) {
            const hp = r.handPonto, baixo = hp === 0 || hp === 1;
            const nivel = baixo ? 3 : (hp != null || (r.pctBaixo || 0) >= 25 || (r.distCorrego != null && r.distCorrego < 60)) ? 2 : 1;
            const valor = hp != null ? `Área baixa: ${HAND_TXT[hp]}` : 'Fora das áreas baixas do modelo (mais de 5 m acima do córrego)';
            const partes = [];
            if (r.pctBaixo != null) partes.push(`${r.pctBaixo}% do entorno de 150 m está até 2 m acima do córrego`);
            if (r.distCorrego != null) partes.push(`córrego mais próximo a cerca de ${fmt(r.distCorrego)} m`);
            I('Água', 'Alagamento e enxurrada', nivel, valor, partes.join('; ') + '.');
        }
        // Relevo
        if (r.declClasse != null) {
            const c = r.declClasse, nivel = c >= 3 ? 3 : c === 2 ? 2 : 1;
            I('Relevo', r.urbano ? 'Encosta e erosão' : 'Erosão do solo', nivel, `Declividade: ${DECL_TXT[c]}`,
                c >= 3 ? 'Terreno íngreme: chuva forte arrasta solo e pode instabilizar cortes e aterros.' : c === 2 ? 'Terreno ondulado: a enxurrada ganha velocidade sem cobertura e contenção.' : c === 1 ? 'Terreno com pouca inclinação: risco baixo de erosão.' : 'Terreno plano: risco baixo de erosão.');
        }
        // Calor
        if (r.lst != null && r.lstMediaUrbana != null) {
            const dif = r.lst - r.lstMediaUrbana, nivel = dif >= 3 ? 3 : dif >= 1 ? 2 : 1;
            const rk = r.bairroCalor ? ` O bairro ${r.bairroCalor.properties.nome} é o ${r.bairroCalor.properties['Ranking de calor']} no ranking de calor.` : '';
            I('Calor', 'Ilha de calor', nivel, `≈ ${fmt(r.lst, 1)} °C na superfície (${dif >= 0 ? '+' : ''}${fmt(dif, 1)} °C em relação à média urbana)`,
                `Temperatura da superfície nas tardes de verão recentes, no entorno de 100 m.${rk}`);
        }
        // Vegetação
        if (r.ndvi != null) {
            const agua = (r.pctAgua || 0) >= 25;
            const nivel = agua ? 0 : r.ndvi < 0.3 ? 3 : r.ndvi < 0.45 ? 2 : 1;
            I('Verde', 'Cobertura vegetal', nivel, agua ? 'Entorno com lâmina d’água' : nivel === 3 ? 'Pouca vegetação' : nivel === 2 ? 'Vegetação moderada' : 'Boa cobertura vegetal',
                `Índice de vegetação médio de ${fmt(r.ndvi, 2)} no entorno de 150 m; ${r.pctVerde}% com vegetação densa.${agua ? ` Cerca de ${r.pctAgua}% do entorno é água (lago ou rio), o que reduz o índice; avalie a margem.` : ''}`);
        }
        // Ventilação
        if (r.vent != null || r.canal || r.barreira) {
            let nivel = r.vent == null ? 0 : r.vent < 30 ? 3 : r.vent < 55 ? 2 : 1, valor, texto;
            if (r.barreira) { nivel = 3; valor = `Área de ar estagnado: ${r.barreira.properties.Nome.replace(/^Ar estagnado – /, '')}`; }
            else if (r.canal) { nivel = Math.min(nivel || 1, 1); valor = `Dentro de canal de ventilação: ${r.canal.properties.Nome.replace(/^Canal – /, '')}`; }
            else valor = nivel === 3 ? 'Ar tende a ficar parado' : nivel === 2 ? 'Ventilação intermediária' : 'Ar circula bem';
            texto = `Potencial de ventilação ${r.vent != null ? fmt(r.vent) + ' de 100' : 'sem dado'}.`;
            if (r.predMax) texto += ` Edificações mais altas no entorno de 100 m: ${PRED_TXT[r.predMax]}.`;
            if (r.canal) texto += ' Faixa por onde o vento entra na cidade: vale proteger.';
            I('Vento e ar', 'Ventilação', nivel, valor, texto);
        }
        // Pessoas
        if (r.setor && r.setor.properties['Prioridade climática']) {
            const p = r.setor.properties, cl = p.classe, nivel = cl >= 4 ? 3 : cl === 3 ? 2 : 1;
            const mor = p['Moradores em áreas baixas sujeitas a alagamento (estimativa)'];
            I('Pessoas', 'Prioridade social', nivel, `Prioridade climática ${p['Prioridade climática'].toLowerCase()}`,
                `Setor do Censo 2022 com ${fmt(p['População (Censo 2022)'])} moradores, ${fmt(p['População sensível ao calor (%)'], 1)}% sensíveis ao calor (crianças pequenas e idosos)${mor ? `; cerca de ${fmt(mor)} moradores em áreas baixas` : ''}.`);
        }
        // Campo
        if (!r.urbano && r.rural) {
            const p = r.rural.properties, v = p['Vulnerabilidade climática'], nivel = v === 'Alta' ? 3 : v === 'Média' ? 2 : 1;
            I('Campo', 'Microbacia rural', nivel, `Vulnerabilidade ${v.toLowerCase()} entre as microbacias de ${CIDF()} (${p.Ranking})`,
                `Comparação entre as microbacias rurais do município, não uma medida absoluta de risco. ${fmt(p['Vegetação nativa (%)'], 1)}% de vegetação nativa, ${fmt(p['Uso agropecuário (%)'], 1)}% de uso agropecuário e ${fmt(p['Relevo ondulado ou mais (≥ 8%) (%)'], 1)}% de relevo ondulado ou mais.${r.uso ? ` Uso no ponto: ${r.uso.toLowerCase()}.` : ''}`);
        }
        // Histórico
        const n = (r.impactos || []).length;
        I('Histórico', 'Impactos registrados até 1 km', n >= 2 ? 3 : n === 1 ? 2 : 0, n ? `${n} registro${n > 1 ? 's' : ''}` : 'Nenhum registro na base atual',
            n ? r.impactos.map(o => `${o.f.properties.tipo} em ${o.f.properties.Data} (${fmt(o.d)} m)`).join('; ') + '.' : 'A base de impactos ainda é pequena; ausência de registro não significa ausência de risco.');
    }

    // ---------- soluções indicadas (regras da matriz "Soluções para cada dano") ----------
    function montarSolucoes(r) {
        const nv = t => (r.ind.find(i => i.tema === t) || {}).nivel || 0;
        const S = (tema, prio, acao, onde, prazo) => r.sol.push({ tema, prio, acao, onde, prazo });
        const agua = nv('Água'), relevo = nv('Relevo'), calor = nv('Calor'), verde = nv('Verde'), vento = nv('Vento e ar'), pessoas = nv('Pessoas'), campo = nv('Campo');
        const temImp = (t, raio = 500) => (r.impactos || []).some(o => o.f.properties.tipo === t && o.d <= raio);
        // Mata junto ao córrego dentro do perímetro urbano: a orientação é conservar, não fazer obra.
        const mataCiliar = r.ndvi != null && r.ndvi >= 0.6 && r.distCorrego != null && r.distCorrego <= 50;
        if (r.urbano && mataCiliar) {
            S('Água', 3, 'Conservar a mata da beira do córrego: não ocupar, não aterrar e não cortar a vegetação. Ela segura a enxurrada e protege as margens.', r.microbacia ? r.microbacia.properties.nome : 'Margens do córrego', 'Contínuo');
            if (relevo === 3) S('Relevo', 3, 'Não abrir cortes e aterros na encosta; manter o solo coberto.', 'Encosta do entorno', 'Contínuo');
            if (temImp('Queda de árvore') || temImp('Vendaval')) S('Vento e ar', 2, 'Árvores junto a casas e vias: pedir avaliação de risco à Prefeitura antes de qualquer poda ou corte.', 'Divisas com áreas ocupadas', 'Curto');
        } else if (r.urbano) {
            if (agua === 3) {
                S('Água', 3, 'Reter e infiltrar a chuva antes que ela chegue aqui: jardins de chuva, pavimento permeável e cisternas nos lotes; valas de infiltração e canteiros drenantes nas ruas a montante.', 'Lotes e ruas da microbacia', 'Curto a médio');
                S('Água', 3, 'Dar espaço ao córrego: manter a faixa marginal livre de ocupação e avaliar parque alagável ou bacia de detenção no fundo de vale.', r.microbacia ? r.microbacia.properties.nome : 'Fundo de vale', 'Médio a longo');
                S('Água', 2, 'Limpeza e desassoreamento da rede e das bocas de lobo antes da estação chuvosa; verificar a capacidade das galerias.', 'Rede de drenagem do entorno', 'Curto');
            } else if (agua === 2) {
                S('Água', 2, 'Aumentar a infiltração no próprio lote e na rua (jardins de chuva, calçadas permeáveis) e manter bocas de lobo limpas.', 'Lotes e ruas do entorno', 'Curto');
            }
            if (temImp('Alagamento') && agua < 3) S('Água', 2, 'Há alagamento registrado por perto: verificar ponto de estrangulamento da rede e escoamento superficial da rua.', 'Entorno do registro', 'Curto');
            if (relevo === 3) S('Relevo', 3, 'Evitar cortes e aterros sem contenção; proteger encostas com vegetação de raiz profunda e drenagem superficial (canaletas e escadas d’água).', 'Encosta do entorno', 'Curto a médio');
            if (calor === 3 || (calor === 2 && verde === 3)) S('Calor', calor, 'Arborização prioritária de ruas e praças, com espécie adequada à calçada e à rede elétrica; telhados claros ou verdes e pavimentos que esquentam menos.', r.bairroCalor ? `Bairro ${r.bairroCalor.properties.nome}` : 'Entorno', 'Médio');
            else if (verde >= 2) S('Verde', 2, 'Ampliar canteiros e plantar árvores de sombra nas ruas e espaços livres do entorno.', 'Ruas e praças do entorno', 'Médio');
            if ((pessoas === 3 && calor >= 2) || (pessoas === 3 && agua === 3)) S('Pessoas', 3, 'Proteger primeiro quem é mais sensível: sombra em pontos de ônibus, escolas e unidades de saúde; alerta de calor e plano de contingência com a Defesa Civil.', 'Equipamentos públicos do setor', 'Curto');
            if (r.barreira || vento === 3) S('Vento e ar', 3, 'Não adensar nem verticalizar sem estudo de ventilação; abrir e arborizar espaços livres que deixem o ar circular.', 'Quadras do entorno', 'Médio a longo');
            if (r.canal) S('Vento e ar', 2, 'Proteger o canal de ventilação: evitar barreiras contínuas (muros e prédios em linha) no sentido do vento e manter as áreas abertas e verdes.', r.canal.properties.Nome.replace(/^Canal – /, ''), 'Contínuo');
            if (temImp('Queda de árvore') || temImp('Vendaval')) S('Vento e ar', 3, 'Inventário das árvores com avaliação de risco, poda técnica antes da estação de temporais e substituição planejada das de alto risco; telhados ancorados.', 'Ruas do entorno', 'Curto a médio');
        } else {
            if (campo === 3 || relevo >= 2) S('Campo', relevo === 3 || campo === 3 ? 3 : 2, 'Terraços e curvas de nível, plantio direto e solo sempre coberto para segurar a enxurrada.', 'Lavouras e pastagens da microbacia', 'Curto a médio');
            if (agua >= 2) S('Campo', 2, 'Proteger nascentes e matas ciliares; recompor a vegetação nas áreas baixas junto ao córrego.', r.rural ? r.rural.properties.nome : 'Margens do córrego', 'Médio');
            if (campo >= 2) S('Campo', 2, 'Plantar na época de menor risco climático, manter reserva de água e avaliar seguro rural; quebra-ventos com árvores na paisagem.', 'Propriedades da microbacia', 'Curto');
        }
        if (!r.sol.length) S('Geral', 1, 'Nenhum ponto de atenção alto nas camadas atuais. Manter a manutenção preventiva (drenagem, arborização) e acompanhar os indicadores.', 'Entorno', 'Contínuo');
        r.sol.sort((a, b) => b.prio - a.prio);
    }

    // ---------- relatório ----------
    const COR = { 3: '#c62828', 2: '#ef8f00', 1: '#2e7d32', 0: '#90a4ae' };
    const NOME_NV = { 3: 'Atenção alta', 2: 'Atenção média', 1: 'Atenção baixa', 0: 'Informativo' };
    const hoje = () => new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    function html(r, foto, endereco) {
        if (r.fora) return `<p class="fl-aviso">Este ponto fica fora do município de ${esc(CIDF())}. A ficha cobre, por enquanto, só o território de ${esc(CIDF())}.</p>`;
        const loc = [
            ['Endereço aproximado', endereco], ['Bairro', r.bairro && r.bairro.properties.nome], ['Região', r.regiao && r.regiao.properties.nome],
            ['Microbacia', r.microbacia && r.microbacia.properties.nome], ['Área', r.urbano ? `Urbana (perímetro ${r.perimetro})` : 'Rural'],
            ['Coordenadas', `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`]].filter(x => x[1]);
        const sobreAgua = r.uso === 'Água' ? `<p class="fl-nota">O ponto escolhido fica sobre água (lago ou rio). Para avaliar ocupação e obras, escolha um ponto na margem.</p>` : '';
        const altos = r.ind.filter(i => i.nivel === 3).length, medios = r.ind.filter(i => i.nivel === 2).length;
        return `
        <div class="fl-cab"><img src="logo.png" alt="Instituto Biosimos"><div><h2>Ficha do local</h2><p>Plataforma Clima ${esc(CIDF())} · gerada em ${hoje()}</p></div></div>
        <div class="fl-topo">
            ${foto ? `<img class="fl-mapa" src="${foto}" alt="Mapa do local">` : ''}
            <div><dl class="fl-loc">${loc.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
            <p class="fl-resumo"><span style="background:${COR[3]}">${altos}</span> ${altos === 1 ? 'ponto' : 'pontos'} de atenção alta · <span style="background:${COR[2]}">${medios}</span> de atenção média</p></div>
        </div>
        ${sobreAgua}<h3>Indicadores de atenção</h3>
        <table class="fl-tab"><tbody>${r.ind.map(i => `<tr><td class="fl-nv"><span style="background:${COR[i.nivel]}" title="${NOME_NV[i.nivel]}"></span></td>
            <td><b>${esc(i.titulo)}</b><br><small>${esc(i.tema)}</small></td><td><b>${esc(i.valor)}</b><br><small>${esc(i.texto)}</small></td></tr>`).join('')}</tbody></table>
        <p class="fl-leg">${[3, 2, 1, 0].map(n => `<span><i style="background:${COR[n]}"></i>${NOME_NV[n]}</span>`).join('')}</p>
        <h3>O que tratar neste local</h3>
        <ol class="fl-sol">${r.sol.map(s => `<li><span class="fl-tag" style="background:${COR[s.prio]}">${esc(s.tema)}</span> ${esc(s.acao)}<br><small>Onde: ${esc(s.onde)} · Prazo indicativo: ${esc(s.prazo)}</small></li>`).join('')}</ol>
        <p class="fl-nota"><b>Caráter indicativo.</b> Esta ficha cruza bases públicas na escala do entorno (quadra, bairro e microbacia), não do lote. Ela aponta prioridades e não substitui vistoria, projeto com responsável técnico, os alertas da Defesa Civil nem o mapeamento oficial de áreas de risco. Em emergência, ligue 199 (Defesa Civil) ou 193 (Bombeiros).</p>
        <p class="fl-fontes">Bases: calor e vegetação por satélite Landsat (verões recentes), uso do solo MapBiomas 2023, relevo Copernicus (30 m), população do Censo 2022 e impactos registrados até a data da ficha. Fontes: Prefeitura de Londrina (IPPUL), IBGE, ANA, USGS/NASA, ESA/Copernicus, MapBiomas, ECMWF e registros do Instituto Biosimos. Processamento: Instituto Biosimos · institutobiosimos.org.br · (43) 99636-4826.</p>`;
    }

    // ---------- Raio-X do local: parecer indicativo completo (PDF) ----------
    // Medidas por tema em três frentes: projetos e obras, estudos aprofundados e monitoramento.
    // Cada item: [texto, prazo indicativo, quem pode conduzir]
    const PM = 'Prefeitura (obras e drenagem)', MA = 'Prefeitura (meio ambiente)', DC = 'Defesa Civil municipal', PL = 'Prefeitura (planejamento urbano)', SA = 'Saúde e assistência social', PR = 'Proprietários e produtores', EX = 'Instituições técnicas e de pesquisa';
    const MEDIDAS = [
        {
            tema: 'Água', titulo: 'Alagamento e enxurrada', quando: (r, nv) => r.urbano && nv('Água') >= 2,
            porque: r => `O local ${r.handPonto != null ? `fica em área baixa (${HAND_TXT[r.handPonto]})` : 'tem áreas baixas no entorno'}${r.pctBaixo != null ? `, com ${r.pctBaixo}% do entorno de 150 m até 2 m acima do córrego` : ''}${r.rxSetor && r.rxSetor.pctBaixo != null ? ` e ${r.rxSetor.pctBaixo}% do setor censitário nessa condição` : ''}. A água da microbacia converge para cá nas chuvas fortes.`,
            projetos: [['Microdrenagem complementar: bocas de lobo, sarjetas e ligações onde a água empoça', 'Curto', PM],
                ['Jardins de chuva, valas de infiltração e canteiros drenantes nas ruas a montante; pavimento permeável em calçadas e estacionamentos', 'Curto a médio', PM],
                ['Retenção no fundo de vale: parque linear alagável ou bacia de detenção, com a faixa do córrego livre de ocupação', 'Médio a longo', PM + ' e ' + MA],
                ['Incentivo a cisternas e áreas permeáveis nos lotes (reter a chuva na origem)', 'Médio', PL]],
            estudos: [['Levantamento planialtimétrico da quadra e do entorno, com pontos de empoçamento', 'Curto', PM],
                ['Cadastro e diagnóstico da rede pluvial existente: diâmetros, capacidade, assoreamento e lançamentos', 'Curto a médio', PM],
                ['Estudo hidrológico e hidráulico da microbacia, com mancha de inundação para os períodos de retorno de projeto', 'Médio', EX],
                ['Avaliação das edificações e acessos mais expostos (soleiras, garagens, muros)', 'Curto', DC]],
            monitoramento: [['Pluviômetro na microbacia e régua ou sensor de nível no córrego', 'Curto', DC],
                ['Registro de cada ocorrência com data, foto e altura da lâmina d’água', 'Contínuo', DC],
                ['Vistoria e limpeza da rede antes da estação chuvosa (setembro a outubro)', 'Anual', PM]]
        },
        {
            tema: 'Relevo', titulo: 'Encosta e erosão', quando: (r, nv) => r.urbano && nv('Relevo') >= 2,
            porque: r => `A declividade no local é ${DECL_TXT[r.declClasse]}${r.rxSetor && r.rxSetor.pctIngreme ? `, e ${r.rxSetor.pctIngreme}% do setor tem relevo forte ondulado ou mais` : ''}. Em chuva intensa, a enxurrada ganha velocidade e pode desestabilizar cortes e aterros.`,
            projetos: [['Drenagem superficial de encosta: canaletas, escadas d’água e dissipadores', 'Curto a médio', PM],
                ['Revegetação com espécies de raiz profunda e proteção de taludes expostos', 'Curto', MA],
                ['Contenções onde houver cortes ou aterros sem estabilidade comprovada', 'Médio', PM]],
            estudos: [['Investigação geotécnica dos taludes (sondagem e análise de estabilidade)', 'Médio', EX],
                ['Levantamento de cortes, aterros e lançamentos de água na encosta', 'Curto', PM]],
            monitoramento: [['Inspeção após chuvas fortes: trincas, erosões, inclinação de muros e postes', 'Contínuo', DC]]
        },
        {
            tema: 'Calor', titulo: 'Calor e cobertura vegetal', quando: (r, nv) => r.urbano && (nv('Calor') >= 2 || nv('Verde') >= 2),
            porque: r => `A superfície ${r.lst != null && r.lstMediaUrbana != null ? `chega a cerca de ${fmt(r.lst, 1)} °C nas tardes de verão (${r.lst - r.lstMediaUrbana >= 0 ? '+' : ''}${fmt(r.lst - r.lstMediaUrbana, 1)} °C em relação à média urbana)` : 'tende a aquecer'}${r.ndvi != null ? ` e o índice de vegetação do entorno é ${fmt(r.ndvi, 2)}` : ''}. Pouca sombra e superfícies escuras acumulam calor e afetam a saúde de quem mora e circula ali.`,
            projetos: [['Plano de arborização viária da quadra e do setor, com espécie adequada à calçada e à rede elétrica', 'Médio', MA],
                ['Sombreamento de praças, pontos de ônibus, escolas e unidades de saúde', 'Curto a médio', PM],
                ['Telhados claros ou verdes em prédios públicos; pavimentos e coberturas que esquentam menos', 'Médio', PM],
                ['Canteiros maiores e solo vivo nas calçadas para as árvores crescerem', 'Médio', MA]],
            estudos: [['Inventário arbóreo da quadra e do setor: espécies, porte, estado e espaço disponível para plantio', 'Curto a médio', MA],
                ['Mapeamento de áreas livres e lotes públicos aptos a praças e bosques', 'Curto', PL]],
            monitoramento: [['Sensores de temperatura e umidade em pontos representativos do setor', 'Médio', EX],
                ['Atualização anual do índice de vegetação e da temperatura de superfície na plataforma', 'Anual', 'Instituto Biosimos'],
                ['Alerta de calor para a população sensível nos dias extremos', 'Contínuo', SA]]
        },
        {
            tema: 'Vento e ar', titulo: 'Ventilação e ar estagnado', quando: (r, nv) => r.urbano && (r.barreira || nv('Vento e ar') >= 3),
            porque: r => `O potencial de ventilação no local é ${r.vent != null ? fmt(r.vent) + ' de 100' : 'baixo'}${r.barreira ? ', dentro de uma área de ar estagnado' : ''}${r.predMax ? `, com edificações de ${PRED_TXT[r.predMax]} no entorno` : ''}. O ar parado concentra calor e poluição.`,
            projetos: [['Preservar e abrir espaços livres no sentido dos ventos predominantes; arborizar sem fechar a circulação do ar', 'Médio a longo', PL]],
            estudos: [['Estudo de ventilação para novos empreendimentos e revisão de parâmetros urbanísticos (altura, recuos e afastamentos) no setor', 'Médio', PL]],
            monitoramento: [['Medição de temperatura e qualidade do ar em dias de calor e de ar parado', 'Médio', EX]]
        },
        {
            tema: 'Vento e ar', titulo: 'Canal de ventilação a proteger', quando: r => r.urbano && !!r.canal,
            porque: r => `O local está no canal de ventilação ${r.canal.properties.Nome.replace(/^Canal – /, '')}, uma das faixas por onde o vento entra e refresca a cidade.`,
            projetos: [['Manter áreas abertas e verdes ao longo do canal; evitar barreiras contínuas (muros e prédios em linha) no sentido do vento', 'Contínuo', PL]],
            estudos: [['Diretrizes urbanísticas específicas para o canal no planejamento da cidade', 'Médio', PL]],
            monitoramento: [['Acompanhar novas construções e a altura das edificações no canal', 'Anual', PL]]
        },
        {
            tema: 'Vento e ar', titulo: 'Vendaval e queda de árvores', quando: r => r.urbano,
            porque: r => `${ehLondrina() ? 'Vendaval é o desastre mais frequente em Londrina (56 dos 95 registrados de 2015 a 2025, segundo o MPC-PR)' : 'Vendaval é o desastre mais frequente no Paraná (46% das ocorrências de 2026, segundo a Defesa Civil do PR)'}${(r.impactos || []).some(o => /árvore|Vendaval/.test(o.f.properties.tipo)) ? ', e há registro de queda de árvore ou vendaval perto deste local' : ''}. Prevenir a queda custa menos que atender a ocorrência.`,
            projetos: [['Poda técnica e preventiva antes da estação de temporais; substituição planejada das árvores de alto risco', 'Curto', MA],
                ['Ancoragem de coberturas e contraventamento em escolas, unidades de saúde e galpões públicos do setor', 'Médio', PM],
                ['Proteção ou enterramento de redes nos trechos com mais queda de árvores', 'Longo', 'Concessionárias e Prefeitura']],
            estudos: [['Inventário com avaliação de risco árvore a árvore nas ruas do setor', 'Curto', MA],
                ['Vistoria das coberturas dos prédios públicos do setor', 'Curto', PM]],
            monitoramento: [['Registro georreferenciado de quedas de árvores, destelhamentos e falta de energia', 'Contínuo', DC]]
        },
        {
            tema: 'Pessoas', titulo: 'População sensível', quando: (r, nv) => nv('Pessoas') >= 3,
            porque: r => { const p = r.setor.properties; return `O setor tem ${fmt(p['População (Censo 2022)'])} moradores, ${fmt(p['População sensível ao calor (%)'], 1)}% deles crianças pequenas ou idosos${p['Moradores em áreas baixas sujeitas a alagamento (estimativa)'] ? `, e cerca de ${fmt(p['Moradores em áreas baixas sujeitas a alagamento (estimativa)'])} vivem em áreas baixas` : ''}. Os mesmos eventos causam mais dano a essas pessoas.`; },
            projetos: [['Pontos de acolhimento e refrigeração em equipamentos públicos nos dias de calor extremo', 'Curto', SA]],
            estudos: [['Cadastro das famílias mais vulneráveis em área de risco, com a assistência social e as unidades de saúde', 'Curto', SA],
                ['Plano de contingência do setor: rotas, abrigos e responsáveis', 'Curto', DC]],
            monitoramento: [['Alerta antecipado (calor, chuva forte e vento) por mensagem aos moradores e agentes de saúde', 'Contínuo', DC]]
        },
        {
            tema: 'Campo', titulo: 'Solo e água no campo', quando: (r, nv) => !r.urbano,
            porque: r => r.rural ? `A microbacia rural tem vulnerabilidade ${r.rural.properties['Vulnerabilidade climática'].toLowerCase()}, com ${fmt(r.rural.properties['Vegetação nativa (%)'], 1)}% de vegetação nativa e ${fmt(r.rural.properties['Relevo ondulado ou mais (≥ 8%) (%)'], 1)}% de relevo ondulado ou mais.` : 'Área rural com relevo e uso do solo que pedem conservação.',
            projetos: [['Terraços e curvas de nível dimensionados, plantio direto e solo sempre coberto', 'Curto a médio', PR],
                ['Recomposição de matas ciliares e proteção de nascentes', 'Médio', PR],
                ['Pequenos reservatórios e irrigação eficiente; quebra-ventos com árvores', 'Médio', PR]],
            estudos: [['Levantamento planialtimétrico e plano de conservação do solo da propriedade', 'Curto', PR],
                ['Diagnóstico das nascentes, das áreas de preservação e da regularidade ambiental', 'Curto', PR]],
            monitoramento: [['Pluviômetro na propriedade e registro de perdas por evento', 'Contínuo', PR],
                ['Calendário de plantio pelo zoneamento de risco climático', 'Anual', PR]]
        }
    ];
    function raioX(r, foto, endereco) {
        if (r.fora) return html(r, foto, endereco);
        const nv = t => Math.max(0, ...r.ind.filter(i => i.tema === t).map(i => i.nivel));
        const altos = r.ind.filter(i => i.nivel === 3), medios = r.ind.filter(i => i.nivel === 2);
        const prioGeral = altos.length >= 2 ? 3 : (altos.length === 1 || medios.length >= 2) ? 2 : 1;
        const S = r.rxSetor || {}, B = r.bairroCalor ? r.bairroCalor.properties : null, P = r.setor ? r.setor.properties : null;
        const num = (v, c = 0, suf = '') => v == null ? '–' : fmt(v, c) + suf;
        const dif = v => v == null || r.lstMediaUrbana == null ? '' : ` (${v - r.lstMediaUrbana >= 0 ? '+' : ''}${fmt(v - r.lstMediaUrbana, 1)})`;
        const usoTxt = u => u && u.length ? u.slice(0, 3).map(([k, n]) => `${k} ${n}%`).join(', ') : '–';
        const codigo = `RX-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.abs(Math.round(r.lat * 1e4))}${Math.abs(Math.round(r.lng * 1e4))}`;
        const linhas = [
            ['Áreas baixas (até 2 m acima do córrego)', num(r.pctBaixo, 0, '%'), num(S.pctBaixo, 0, '%'), '–'],
            ['Temperatura da superfície no verão (°C)', r.lst != null ? `≈ ${fmt(r.lst, 1)}${dif(r.lst)}` : '–', S.lst != null ? `≈ ${fmt(S.lst, 1)}${dif(S.lst)}` : '–', B ? `${fmt(B['Temperatura média da superfície (°C)'], 1)} (${B['Diferença para a média urbana (°C)'] >= 0 ? '+' : ''}${fmt(B['Diferença para a média urbana (°C)'], 1)})` : '–'],
            ['Índice de vegetação (0 a 1)', num(r.ndvi, 2), num(S.ndvi, 2), B ? fmt(B['Vegetação (NDVI médio)'], 2) : '–'],
            ['Vegetação densa', num(r.pctVerde, 0, '%'), num(S.pctVerde, 0, '%'), B ? fmt(B['Área com vegetação densa (%)']) + '%' : '–'],
            ['Relevo forte ondulado ou mais (≥ 20%)', r.declClasse != null ? DECL_TXT[r.declClasse] : '–', num(S.pctIngreme, 0, '%'), '–'],
            ['Uso do solo predominante', usoTxt(r.usoEntorno), usoTxt(S.uso), '–'],
            ['Potencial de ventilação (0 a 100)', num(r.vent), '–', '–'],
            ['Edificações mais altas', r.predMax != null ? PRED_TXT[r.predMax] : '–', '–', '–'],
            ['Ranking de calor', '–', '–', B ? B['Ranking de calor'] : '–']];
        const pessoas = P ? [['População (Censo 2022)', fmt(P['População (Censo 2022)'])], ['Crianças até 4 anos', fmt(P['Crianças até 4 anos'])], ['Pessoas com 60 anos ou mais', fmt(P['Pessoas com 60 anos ou mais'])],
            ['População sensível ao calor', fmt(P['População sensível ao calor (%)'], 1) + '%'], ['Densidade', fmt(P['Densidade (hab/ha)'], 1) + ' hab/ha'],
            ['Moradores em áreas baixas (estimativa)', P['Moradores em áreas baixas sujeitas a alagamento (estimativa)'] != null ? fmt(P['Moradores em áreas baixas sujeitas a alagamento (estimativa)']) : '–'],
            ['Prioridade climática do setor', P['Prioridade climática'] || '–']] : [];
        const temas = MEDIDAS.filter(m => { try { return m.quando(r, nv); } catch (e) { return false; } })
            .map(m => ({ ...m, nivel: m.titulo === 'Vendaval e queda de árvores' ? Math.max(2, (r.impactos || []).some(o => o.d <= 500 && /árvore|Vendaval/.test(o.f.properties.tipo)) ? 3 : 2) : m.titulo === 'Canal de ventilação a proteger' ? 1 : (nv(m.tema) || 2) }))
            .sort((a, b) => b.nivel - a.nivel);
        const plano = []; temas.forEach(m => [['projetos', 'Projeto e obra'], ['estudos', 'Estudo'], ['monitoramento', 'Monitoramento']].forEach(([k, tipo]) => m[k].forEach(([t, prazo, quem]) => plano.push({ t, tipo, prazo, quem, nivel: m.nivel, tema: m.tema }))));
        const ordPrazo = p => /^Curto/.test(p) ? 0 : /^Médio/.test(p) ? 1 : /^Longo/.test(p) ? 2 : 3;
        plano.sort((a, b) => b.nivel - a.nivel || ordPrazo(a.prazo) - ordPrazo(b.prazo));
        const loc = [['Endereço aproximado', endereco], ['Bairro', r.bairro && r.bairro.properties.nome], ['Região', r.regiao && r.regiao.properties.nome],
            ['Microbacia', r.microbacia && r.microbacia.properties.nome], ['Setor censitário', P ? `${P['Setor censitário']}${S.areaHa ? ` (${fmt(S.areaHa, 1)} ha)` : ''}` : null],
            ['Área', r.urbano ? `Urbana (perímetro ${r.perimetro})` : 'Rural'], ['Coordenadas', `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`]].filter(x => x[1]);
        const lista = (arr) => `<ul>${arr.map(([t, prazo]) => `<li>${esc(t)} <span class="rx-prazo">${esc(prazo)}</span></li>`).join('')}</ul>`;
        return `
        <header class="rx-cab"><img src="logo.png" alt=""><div><p class="rx-sup">Instituto Biosimos · Plataforma Clima ${esc(CIDF())}</p><h1>Raio-X climático do local</h1><p>Parecer indicativo de atenção e medidas · ${hoje()} · ${codigo}</p></div></header>
        <section class="rx-sec"><h2>1. Identificação da área</h2>
            <div class="rx-dois">${foto ? `<img class="rx-mapa" src="${foto}" alt="Mapa do local">` : ''}<dl class="rx-dl">${loc.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>
            <p class="rx-obs">Escalas analisadas: entorno de 150 m do ponto (quadra), setor censitário (conjunto de quadras do Censo 2022) e bairro.</p></section>
        <section class="rx-sec"><h2>2. Síntese</h2>
            <p class="rx-prio" style="border-color:${COR[prioGeral]}"><b style="color:${COR[prioGeral]}">Prioridade geral: ${['', 'baixa', 'média', 'alta'][prioGeral]}</b> · ${altos.length} ${altos.length === 1 ? 'ponto' : 'pontos'} de atenção alta e ${medios.length} de atenção média.</p>
            ${altos.length || medios.length ? `<ul class="rx-sint">${[...altos, ...medios].map(i => `<li><i style="background:${COR[i.nivel]}"></i><b>${esc(i.titulo)}:</b> ${esc(i.valor)}</li>`).join('')}</ul>` : '<p>Nenhum ponto de atenção alto ou médio nas camadas atuais.</p>'}
            ${r.uso === 'Água' ? '<p class="rx-obs">O ponto fica sobre água (lago ou rio). Para avaliar ocupação e obras, gere o raio-X de um ponto na margem.</p>' : ''}</section>
        <section class="rx-sec"><h2>3. Raio-X em três escalas</h2>
            <table class="rx-tab"><thead><tr><th>Indicador</th><th>Entorno (150 m)</th><th>Setor censitário</th><th>Bairro</th></tr></thead>
            <tbody>${linhas.map(l => `<tr>${l.map((c, i) => i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`).join('')}</tr>`).join('')}</tbody></table>
            <p class="rx-obs">Temperatura: diferença em °C em relação à média da área urbana. Valores aproximados, derivados das camadas da plataforma.</p>
            ${pessoas.length ? `<h3>Pessoas no setor censitário</h3><table class="rx-tab rx-tab2"><tbody>${pessoas.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>` : ''}
            ${!r.urbano && r.rural ? `<h3>Microbacia rural</h3><table class="rx-tab rx-tab2"><tbody>${['Vulnerabilidade climática', 'Ranking', 'Índice (0–100)', 'Área rural na microbacia (ha)', 'Vegetação nativa (%)', 'Uso agropecuário (%)', 'Relevo ondulado ou mais (≥ 8%) (%)', 'Relevo forte ondulado (≥ 20%) (%)', 'Várzeas – até 2 m acima do córrego (%)'].filter(k => r.rural.properties[k] != null).map(k => `<tr><th>${esc(k)}</th><td>${esc(typeof r.rural.properties[k] === 'number' ? fmt(r.rural.properties[k], 1) : r.rural.properties[k])}</td></tr>`).join('')}</tbody></table>` : ''}</section>
        <section class="rx-sec"><h2>4. Diagnóstico por tema</h2>
            <table class="rx-tab rx-diag"><tbody>${r.ind.map(i => `<tr><td class="rx-nv"><i style="background:${COR[i.nivel]}"></i></td><th>${esc(i.titulo)}<br><small>${NOME_NV[i.nivel]}</small></th><td><b>${esc(i.valor)}</b><br>${esc(i.texto)}</td></tr>`).join('')}</tbody></table></section>
        <section class="rx-sec"><h2>5. Medidas e correções sugeridas</h2>
            <p class="rx-obs">Cada tema traz três frentes: projetos e obras para corrigir, estudos aprofundados para dimensionar e monitoramento para acompanhar o resultado. Os prazos são indicativos.</p>
            ${temas.map((m, k) => `<div class="rx-tema"><h3><span style="background:${COR[m.nivel]}">${k + 1}</span>${esc(m.titulo)}</h3><p>${esc(m.porque(r))}</p>
                <div class="rx-tres"><div><h4>Projetos e obras</h4>${lista(m.projetos)}</div><div><h4>Estudos aprofundados</h4>${lista(m.estudos)}</div><div><h4>Monitoramento</h4>${lista(m.monitoramento)}</div></div></div>`).join('')}</section>
        <section class="rx-sec"><h2>6. Plano de ação consolidado</h2>
            <table class="rx-tab rx-plano"><thead><tr><th>#</th><th>Ação</th><th>Tipo</th><th>Prioridade</th><th>Prazo</th><th>Quem pode conduzir</th></tr></thead>
            <tbody>${plano.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.t)}</td><td>${esc(a.tipo)}</td><td><i style="background:${COR[a.nivel]}"></i>${['', 'Baixa', 'Média', 'Alta'][a.nivel]}</td><td>${esc(a.prazo)}</td><td>${esc(a.quem)}</td></tr>`).join('')}</tbody></table></section>
        <section class="rx-sec"><h2>7. Próximos passos recomendados</h2>
            <ol><li>Validar este raio-X em vistoria técnica de campo, com registro fotográfico.</li>
            <li>Priorizar os estudos indicados para dimensionar as obras com responsável técnico.</li>
            <li>Incluir as ações no planejamento e no orçamento (plano de ação climática, plano plurianual e captação de recursos).</li>
            <li>Instalar o monitoramento e gerar novo raio-X a cada ano para medir o resultado.</li></ol></section>
        <section class="rx-sec rx-fim"><h2>8. Natureza do documento, limitações e fontes</h2>
            <p><b>Parecer indicativo.</b> Este raio-X cruza bases públicas na escala do entorno, do setor censitário e do bairro, não do lote. Ele aponta prioridades e caminhos técnicos, mas não é laudo, não tem responsável técnico e não substitui vistoria, projeto, os alertas da Defesa Civil nem o mapeamento oficial de áreas de risco. Os valores são aproximados e dependem da resolução das bases. Em emergência, ligue 199 (Defesa Civil) ou 193 (Bombeiros).</p>
            <p>Fontes: ${ehLondrina() ? 'Prefeitura de Londrina (IPPUL), ' : 'OpenStreetMap (bairros e rios), '}IBGE (Censo 2022), ANA, USGS/NASA, ESA/Copernicus, MapBiomas, ECMWF, MPC-PR e registros do Instituto Biosimos. Processamento e análise: Instituto Biosimos · institutobiosimos.org.br · (43) 99636-4826.</p></section>`;
    }
    const RX_CSS = `
        body{font:11.5px/1.45 'IBM Plex Sans',Inter,Arial,sans-serif;color:#1d2a22;margin:0}
        @page{size:A4;margin:14mm 13mm}
        h1,h2,h3,h4{font-family:'Barlow Condensed',Arial,sans-serif;color:#133d30;margin:0}
        .rx-cab{display:flex;gap:14px;align-items:center;border-bottom:4px solid #215c4c;padding-bottom:10px;margin-bottom:14px}
        .rx-cab img{height:56px}.rx-cab h1{font-size:28px;line-height:1.05}.rx-cab p{margin:2px 0;color:#5d6b62}.rx-sup{text-transform:uppercase;letter-spacing:.08em;font-size:10px;color:#2f7d3a!important;font-weight:600}
        .rx-sec{margin-bottom:14px}.rx-sec h2{font-size:18px;border-bottom:1px solid #d8dfd9;padding-bottom:3px;margin-bottom:8px}.rx-sec h3{font-size:15px;margin:10px 0 5px}
        .rx-dois{display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:start}.rx-mapa{width:100%;border-radius:6px}
        .rx-dl{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin:0}.rx-dl dt{color:#5d6b62}.rx-dl dd{margin:0;font-weight:600}
        .rx-obs{color:#5d6b62;font-size:10.5px;margin:6px 0}
        .rx-prio{border-left:5px solid;padding:6px 10px;background:#f6f7f4;margin:0 0 6px;font-size:13px}
        .rx-sint{list-style:none;padding:0;margin:0}.rx-sint li{margin:2px 0}
        i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:-1px}
        .rx-tab{width:100%;border-collapse:collapse;font-size:11px}.rx-tab th,.rx-tab td{border-bottom:1px solid #e6ebe7;padding:4px 6px;text-align:left;vertical-align:top}
        .rx-tab thead th{background:#133d30;color:#fff;font-weight:600}.rx-tab tbody th{font-weight:600;width:30%}
        .rx-tab2{width:70%}.rx-diag th{width:24%}.rx-diag small{color:#5d6b62;font-weight:400}.rx-nv{width:14px}
        .rx-tema{border:1px solid #e1e6e2;border-radius:6px;padding:8px 10px;margin-bottom:8px;break-inside:avoid}
        .rx-tema h3{display:flex;align-items:center;gap:8px;margin:0 0 4px}.rx-tema h3 span{color:#fff;border-radius:4px;padding:0 7px;font-size:13px}
        .rx-tema>p{margin:0 0 6px}
        .rx-tres{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}.rx-tres h4{font-size:13px;color:#2f7d3a;margin-bottom:2px}
        .rx-tres ul{margin:0;padding-left:15px}.rx-tres li{margin-bottom:3px}
        .rx-prazo{display:inline-block;background:#eef2ee;color:#3d4d43;border-radius:3px;padding:0 4px;font-size:9.5px;white-space:nowrap}
        .rx-plano td:first-child{width:18px;color:#5d6b62}.rx-plano{font-size:10.5px}
        .rx-fim p{font-size:10.5px;color:#3d4d43}
        tr,li{break-inside:avoid}
        *{-webkit-print-color-adjust:exact;print-color-adjust:exact}`;

    // ---------- foto do mapa no ponto ----------
    function fotoMapa(lng, lat) {
        return new Promise(ok => {
            const tirar = () => {
                try {
                    const c = map.getCanvas(), o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
                    const g = o.getContext('2d'); g.drawImage(c, 0, 0);
                    const p = map.project([lng, lat]), dpr = c.width / c.clientWidth;
                    g.lineWidth = 4 * dpr; g.strokeStyle = '#fff'; g.fillStyle = '#c62828';
                    g.beginPath(); g.arc(p.x * dpr, p.y * dpr, 9 * dpr, 0, 2 * Math.PI); g.fill(); g.stroke();
                    g.beginPath(); g.arc(p.x * dpr, p.y * dpr, 150 / (78271.517 * Math.cos(lat * Math.PI / 180) / 2 ** map.getZoom()) * dpr, 0, 2 * Math.PI);
                    g.lineWidth = 2 * dpr; g.setLineDash([8 * dpr, 6 * dpr]); g.strokeStyle = '#ffffff'; g.stroke();
                    ok(o.toDataURL('image/jpeg', 0.82));
                } catch (e) { ok(null); }
            };
            map.once('idle', tirar);
            map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15.5), duration: 700 });
            setTimeout(() => ok(null), 9000);
        });
    }
    async function enderecoDe(lng, lat) {
        try {
            const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=17&accept-language=pt-BR`);
            const j = await r.json(), a = j.address || {};
            return [a.road, a.suburb || a.neighbourhood].filter(Boolean).join(', ') || null;
        } catch (e) { return null; }
    }

    // ---------- interface ----------
    let modo = false, marcador = null, ultimo = null;
    const dlg = document.createElement('dialog'); dlg.id = 'fichaDialog'; dlg.className = 'ficha-local-dialog';
    dlg.innerHTML = `<header><h2>Ficha do local</h2><button type="button" class="close" aria-label="Fechar">×</button></header>
        <div class="fl-corpo" id="flCorpo"></div>
        <footer><button type="button" class="btn" id="flNova">Escolher outro local</button><button type="button" class="btn btn-solid" id="flPdf">Raio-X completo em PDF</button></footer>`;
    document.body.appendChild(dlg);
    const corpo = dlg.querySelector('#flCorpo');
    dlg.querySelector('.close').onclick = () => dlg.close();
    dlg.querySelector('#flNova').onclick = () => { dlg.close(); ativar(true); };
    dlg.querySelector('#flPdf').onclick = imprimir;

    const barra = document.createElement('div'); barra.className = 'ficha-local-barra';
    barra.innerHTML = `<button type="button" id="flBotao" class="fl-botao" title="Gerar a ficha de atenção de um local">📍 Ficha do local</button>
        <div class="fl-busca" hidden><p>Clique no mapa ou busque um endereço</p>
        <form><input type="search" placeholder="Ex.: Rua Pernambuco, 500" aria-label="Endereço"><button type="submit" class="btn btn-mini">Buscar</button></form>
        <p class="fl-msg" aria-live="polite"></p><button type="button" class="fl-cancelar">Cancelar</button></div>`;
    document.querySelector('.map-wrap').appendChild(barra);
    const botao = barra.querySelector('#flBotao'), busca = barra.querySelector('.fl-busca'), msg = barra.querySelector('.fl-msg');
    botao.onclick = () => ativar(!modo);
    barra.querySelector('.fl-cancelar').onclick = () => ativar(false);
    barra.querySelector('form').onsubmit = async (ev) => {
        ev.preventDefault(); const q = barra.querySelector('input').value.trim(); if (!q) return;
        msg.textContent = 'Buscando…';
        try {
            const bb = turf.bbox(await getJSON(MUNF()));
            const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&viewbox=${bb[0]},${bb[3]},${bb[2]},${bb[1]}&bounded=1&accept-language=pt-BR&q=${encodeURIComponent(q + ', ' + CIDF() + ', PR')}`;
            const j = await (await fetch(u)).json();
            if (!j.length) { msg.textContent = 'Endereço não encontrado. Tente outro formato ou clique no mapa.'; return; }
            gerar(+j[0].lon, +j[0].lat, j[0].display_name.split(',').slice(0, 3).join(','));
        } catch (e) { msg.textContent = 'A busca de endereço não respondeu. Clique direto no mapa.'; }
    };
    function ativar(on) {
        modo = on; busca.hidden = !on; botao.classList.toggle('ativo', on); msg.textContent = '';
        map.getCanvas().style.cursor = on ? 'crosshair' : '';
    }
    async function gerar(lng, lat, endereco) {
        ativar(false);
        if (marcador) marcador.remove();
        marcador = new mapboxgl.Marker({ color: '#c62828' }).setLngLat([lng, lat]).addTo(map);
        corpo.innerHTML = '<p class="fl-carregando">Cruzando as camadas neste local…</p>'; dlg.showModal();
        try {
            const [r, end] = await Promise.all([analisar(lng, lat), endereco ? Promise.resolve(endereco) : enderecoDe(lng, lat)]);
            let foto = null;
            if (!r.fora) foto = await fotoMapa(lng, lat);
            ultimo = { r, foto, end };
            corpo.innerHTML = html(r, foto, end);
        } catch (e) {
            console.error(e); corpo.innerHTML = '<p class="fl-aviso">Não foi possível montar a ficha agora. Tente de novo em instantes.</p>';
        }
    }
    // ---------- PDF direto (html2pdf: html2canvas + jsPDF, carregado só quando usado) ----------
    let libPdf = null;
    const carregarPdf = () => libPdf || (libPdf = new Promise((ok, erro) => {
        if (!document.getElementById('rxFontes')) {   // tipografia do Raio-X
            const ln = document.createElement('link'); ln.id = 'rxFontes'; ln.rel = 'stylesheet';
            ln.href = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;600&display=swap';
            document.head.appendChild(ln);
        }
        if (window.html2pdf) return ok(window.html2pdf);
        const sc = document.createElement('script');
        sc.src = 'https://cdn.jsdelivr.net/npm/html2pdf.js@0.10.1/dist/html2pdf.bundle.min.js';
        sc.onload = () => ok(window.html2pdf); sc.onerror = () => { libPdf = null; erro(new Error('html2pdf')); };
        document.head.appendChild(sc);
    }));
    // O estilo do Raio-X, restrito ao documento (não afeta a página da plataforma)
    const cssRestrito = () => RX_CSS
        .replace(/@page\{[^}]*\}/, '')
        .replace(/body\{/, '.rx-doc{')
        .replace(/h1,h2,h3,h4\{/, '.rx-doc h1,.rx-doc h2,.rx-doc h3,.rx-doc h4{')
        .replace(/\n\s*i\{/, '\n.rx-doc i{')
        .replace(/tr,li\{/, '.rx-doc tr,.rx-doc li{')
        .replace(/\*\{-webkit/, '.rx-doc *{-webkit');
    const nomeArquivo = d => {
        const b = d.r.bairro ? d.r.bairro.properties.nome : (d.r.urbano ? CIDF() : 'Rural');
        return `RaioX_${b.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.pdf`;
    };
    async function gerarPdf(dados) {
        const lib = await carregarPdf();
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:-10000px;top:0;width:700px;background:#fff';
        box.innerHTML = `<style>${cssRestrito()} .rx-doc{box-sizing:border-box;overflow:hidden} .rx-doc td,.rx-doc th{overflow-wrap:anywhere} .rx-doc .rx-plano th:nth-child(2){width:40%} .rx-doc .rx-plano th:nth-child(6){width:20%}</style><div class="rx-doc" style="width:700px">${raioX(dados.r, dados.foto, dados.end)}</div>`;
        document.body.appendChild(box);
        try {
            await Promise.all([...box.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
            try { await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]); } catch (e) { /* segue com as fontes do sistema */ }
            return await lib().set({
                margin: [12, 11, 12, 11], filename: nomeArquivo(dados),
                image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
                jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
                pagebreak: { mode: ['css', 'legacy'], avoid: ['.rx-tema', 'tr', '.rx-prio', '.rx-dois', 'h2', 'h3'] }
            }).from(box.querySelector('.rx-doc')).outputPdf('blob');
        } finally { box.remove(); }
    }
    // Abre o PDF numa aba (já aberta no clique, para não ser bloqueada) e oferece o download
    async function entregarPdf(w, dados) {
        try {
            const blob = await gerarPdf(dados), url = URL.createObjectURL(new File([blob], nomeArquivo(dados), { type: 'application/pdf' }));
            if (w && !w.closed) w.location.href = url;
            else { const a = document.createElement('a'); a.href = url; a.download = nomeArquivo(dados); document.body.appendChild(a); a.click(); a.remove(); }
            setTimeout(() => URL.revokeObjectURL(url), 120000);
        } catch (e) {
            console.error(e);
            if (w && !w.closed) escreverRaioX(w, dados);   // sem a biblioteca: versão para imprimir
        }
    }
    function escreverRaioX(w, dados) {
        w.document.open();
        w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><base href="${document.baseURI}"><title>Raio-X climático do local – Clima ${CIDF()}</title>
            <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Sans:wght@400;600&display=swap">
            <style>${RX_CSS}</style></head><body>${raioX(dados.r, dados.foto, dados.end)}<script>window.onload=()=>setTimeout(()=>window.print(),600)<\/script></body></html>`);
        w.document.close();
    }
    const MSG_GERANDO = '<p style="font:16px Arial;padding:40px;color:#215c4c">Gerando o PDF do Raio-X climático… isso leva alguns segundos.</p>';
    function imprimir() {
        if (!ultimo) return;
        const w = window.open('', '_blank'); if (w) w.document.write(MSG_GERANDO);
        entregarPdf(w, ultimo);
    }
    // Raio-X direto, sem passar pela ficha: abre a janela já no clique (evita bloqueio de pop-up)
    async function raioXDireto(lng, lat) {
        const w = window.open('', '_blank');
        if (w) w.document.write(MSG_GERANDO);
        if (marcador) marcador.remove();
        marcador = new mapboxgl.Marker({ color: '#c62828' }).setLngLat([lng, lat]).addTo(map);
        try {
            const [r, end] = await Promise.all([analisar(lng, lat), enderecoDe(lng, lat)]);
            const foto = r.fora ? null : await fotoMapa(lng, lat);
            ultimo = { r, foto, end };
            if (r.fora) { if (w && !w.closed) w.close(); corpo.innerHTML = html(r, foto, end); dlg.showModal(); } else await entregarPdf(w, ultimo);
        } catch (e) {
            console.error(e);
            if (w && !w.closed) w.document.body.innerHTML = '<p style="font:16px Arial;padding:40px">Não foi possível gerar o Raio-X agora. Tente de novo em instantes.</p>';
        }
    }
    // Botões "Raio-X deste local" e "Ficha" em todos os balões do mapa
    const addToOrig = mapboxgl.Popup.prototype.addTo;
    mapboxgl.Popup.prototype.addTo = function (m) {
        const res = addToOrig.call(this, m);
        try {
            const el = this.getElement && this.getElement(), ll = this.getLngLat && this.getLngLat();
            const alvo = el && el.querySelector('.mapboxgl-popup-content');
            if (alvo && ll && !alvo.querySelector('.fl-pop')) {
                const d = document.createElement('div'); d.className = 'fl-pop';
                d.innerHTML = '<button type="button" class="btn btn-solid btn-mini fl-pop-rx">📄 Raio-X deste local (PDF)</button><button type="button" class="btn btn-mini fl-pop-ficha">Ficha</button>';
                d.querySelector('.fl-pop-rx').onclick = () => { this.remove(); raioXDireto(ll.lng, ll.lat); };
                d.querySelector('.fl-pop-ficha').onclick = () => { this.remove(); gerar(ll.lng, ll.lat); };
                alvo.appendChild(d);
            }
        } catch (e) { /* balão sem conteúdo */ }
        return res;
    };
    // Chamado pelo manipulador de clique do mapa (app.js) antes dos balões.
    window.fichaClique = (e) => { if (!modo) return false; gerar(e.lngLat.lng, e.lngLat.lat); return true; };
    window.fichaLocal = { analisar, gerar, html, raioX, RX_CSS, raioXDireto, gerarPdf };
})();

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
    const media = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const dentro = (pt, fc) => (fc.features || []).filter(f => f.geometry && /Polygon/.test(f.geometry.type) && turf.booleanPointInPolygon(pt, f));

    // ---------- cálculo dos indicadores ----------
    async function analisar(lng, lat) {
        const pt = turf.point([lng, lat]);
        const [mun, per] = await Promise.all([getJSON(ARQ.vet.municipio), getJSON(ARQ.vet.perimetros)]);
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
                c >= 3 ? 'Terreno íngreme: chuva forte arrasta solo e pode instabilizar cortes e aterros.' : c === 2 ? 'Terreno ondulado: a enxurrada ganha velocidade sem cobertura e contenção.' : 'Terreno plano ou suave: risco baixo de erosão pela declividade.');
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
            I('Campo', 'Microbacia rural', nivel, `Vulnerabilidade ${v.toLowerCase()} (${p.Ranking})`,
                `${fmt(p['Vegetação nativa (%)'], 1)}% de vegetação nativa, ${fmt(p['Uso agropecuário (%)'], 1)}% de uso agropecuário e ${fmt(p['Relevo ondulado ou mais (≥ 8%) (%)'], 1)}% de relevo ondulado ou mais.${r.uso ? ` Uso no ponto: ${r.uso.toLowerCase()}.` : ''}`);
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
        if (r.urbano) {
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
        if (r.fora) return `<p class="fl-aviso">Este ponto fica fora do município de Londrina. A ficha cobre, por enquanto, só o território de Londrina.</p>`;
        const loc = [
            ['Endereço aproximado', endereco], ['Bairro', r.bairro && r.bairro.properties.nome], ['Região', r.regiao && r.regiao.properties.nome],
            ['Microbacia', r.microbacia && r.microbacia.properties.nome], ['Área', r.urbano ? `Urbana (perímetro ${r.perimetro})` : 'Rural'],
            ['Coordenadas', `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`]].filter(x => x[1]);
        const sobreAgua = r.uso === 'Água' ? `<p class="fl-nota">O ponto escolhido fica sobre água (lago ou rio). Para avaliar ocupação e obras, escolha um ponto na margem.</p>` : '';
        const altos = r.ind.filter(i => i.nivel === 3).length, medios = r.ind.filter(i => i.nivel === 2).length;
        return `
        <div class="fl-cab"><img src="logo.png" alt="Instituto Biosimos"><div><h2>Ficha do local</h2><p>Plataforma Clima Londrina · gerada em ${hoje()}</p></div></div>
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
        <p class="fl-fontes">Fontes: Prefeitura de Londrina (IPPUL), IBGE (Censo 2022), ANA, USGS/NASA, ESA/Copernicus, MapBiomas, ECMWF e registros do Instituto Biosimos. Processamento: Instituto Biosimos · institutobiosimos.org.br · (43) 99636-4826.</p>`;
    }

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
        <footer><button type="button" class="btn" id="flNova">Escolher outro local</button><button type="button" class="btn btn-solid" id="flPdf">Imprimir ou salvar em PDF</button></footer>`;
    document.body.appendChild(dlg);
    const corpo = dlg.querySelector('#flCorpo');
    dlg.querySelector('.close').onclick = () => dlg.close();
    dlg.querySelector('#flNova').onclick = () => { dlg.close(); ativar(true); };
    dlg.querySelector('#flPdf').onclick = imprimir;

    const barra = document.createElement('div'); barra.className = 'ficha-local-barra';
    barra.innerHTML = `<button type="button" id="flBotao" class="fl-botao" title="Gerar a ficha de atenção de um local">📍 Ficha do local</button>
        <div class="fl-busca" hidden><p>Clique no mapa ou busque um endereço em Londrina</p>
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
            const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=br&viewbox=-51.36,-23.14,-50.84,-23.81&bounded=1&accept-language=pt-BR&q=${encodeURIComponent(q + ', Londrina, PR')}`;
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
    function imprimir() {
        const w = window.open('', '_blank'); if (!w) { window.print(); return; }
        const css = [...document.styleSheets].map(s => { try { return [...s.cssRules].filter(c => /(^|\s|,)\.?(fl-|ficha-local)/.test(c.selectorText || '')).map(c => c.cssText).join('\n'); } catch (e) { return ''; } }).join('\n');
        w.document.write(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><base href="${document.baseURI}"><title>Ficha do local – Clima Londrina</title>
            <style>body{font:13px/1.45 Inter,Arial,sans-serif;color:#1d2a22;margin:24px;} @page{size:A4;margin:14mm} ${css}</style></head>
            <body class="ficha-local-print">${corpo.innerHTML}<script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
        w.document.close();
    }
    // Chamado pelo manipulador de clique do mapa (app.js) antes dos balões.
    window.fichaClique = (e) => { if (!modo) return false; gerar(e.lngLat.lng, e.lngLat.lat); return true; };
    window.fichaLocal = { analisar, gerar, html };
})();

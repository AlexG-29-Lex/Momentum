/* Momentum : une seule application, dans un seul fichier.
   À coller tel quel dans un Worker Cloudflare (offre gratuite).
   - "/"               affiche l'application
   - "/api/cours?id="  va chercher un cours et le renvoie à l'application */

const YAHOO = {
  spx: '^GSPC', ixic: '^IXIC', ndx: '^NDX', stoxx: '^STOXX',
  cuivre: 'HG=F', brent: 'BZ=F', or: 'GC=F',
  us10: '^TNX', dxy: 'DX-Y.NYB', usdjpy: 'JPY=X', usdeur: 'EUR=X', vix: '^VIX',
};
// Rendement quotidien de l'obligation fédérale allemande à 10 ans la plus récente
const BUND = 'https://api.statistiken.bundesbank.de/rest/data/BBSSY/D.REN.EUR.A630.000000WT1010.A';

const DUREE_MEMOIRE = 5 * 60 * 1000; // 5 minutes
const JOURS_GARDES = 430;
const memoire = new Map();
const NAVIGATEUR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const iso = (secondes) => new Date(secondes * 1000).toISOString().slice(0, 10);
const debut = () => iso(Date.now() / 1000 - JOURS_GARDES * 86400);

async function yahoo(symbole) {
  let erreur;
  for (const hote of ['query1', 'query2']) {
    try {
      const r = await fetch(
        `https://${hote}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbole)}?range=2y&interval=1d`,
        { headers: { 'User-Agent': NAVIGATEUR, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error('Yahoo ' + r.status);
      return lireYahoo(await r.json());
    } catch (e) { erreur = e; }
  }
  throw erreur;
}

function lireYahoo(json) {
  const x = json.chart.result[0], m = x.meta, clotures = x.indicators.quote[0].close;
  const depuis = debut(), parJour = new Map();
  // +3 h : une séance datée de minuit garde son jour malgré le changement d'heure
  x.timestamp.forEach((t, i) => {
    if (clotures[i] == null) return;
    const jour = iso(t + m.gmtoffset + 10800);
    if (jour >= depuis) parJour.set(jour, clotures[i]);
  });
  // Dernier cours connu, éventuellement en séance
  if (m.regularMarketPrice != null && m.regularMarketTime) {
    const fin = iso(m.regularMarketTime + m.gmtoffset);
    for (const j of parJour.keys()) if (j > fin) parJour.delete(j);
    parJour.set(fin, m.regularMarketPrice);
  }
  return enSerie(parJour);
}

async function bund() {
  const r = await fetch(`${BUND}?lang=en&startPeriod=${debut()}`, {
    headers: { 'User-Agent': NAVIGATEUR, Accept: 'application/vnd.sdmx.data+csv;version=1.0.0' },
    signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error('Bundesbank ' + r.status);
  return lireBund(await r.text());
}

function champs(ligne, sep) {
  const out = []; let c = '', q = false;
  for (const k of ligne) {
    if (k === '"') q = !q; else if (k === sep && !q) { out.push(c); c = ''; } else c += k;
  }
  out.push(c); return out;
}

function lireBund(texte) {
  const lignes = texte.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const sep = lignes[0].split(';').length > lignes[0].split(',').length ? ';' : ',';
  const tete = champs(lignes[0], sep), iJour = tete.indexOf('TIME_PERIOD'), iVal = tete.indexOf('OBS_VALUE');
  const parJour = new Map();
  for (const l of lignes) {
    const c = champs(l, sep);
    const jour = c[iJour < 0 ? 0 : iJour], brut = c[iVal < 0 ? 1 : iVal];
    if (!/^\d{4}-\d\d-\d\d$/.test(jour || '') || !/^-?\d+([.,]\d+)?$/.test(brut || '')) continue;
    parJour.set(jour, Number(brut.replace(',', '.')));
  }
  return enSerie(parJour);
}

function enSerie(parJour) {
  const d = [...parJour.keys()].sort();
  if (d.length < 20) throw new Error('série vide');
  return { d, v: d.map((j) => +parJour.get(j).toPrecision(8)) };
}

const json = (corps, statut = 200) => new Response(JSON.stringify(corps), {
  status: statut, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function cours(id) {
  if (id !== 'de10' && !Object.hasOwn(YAHOO, id || '')) return json({ erreur: 'actif inconnu' }, 404);
  const garde = memoire.get(id);
  if (garde && Date.now() - garde.t < DUREE_MEMOIRE) return json(garde.serie);
  try {
    const serie = id === 'de10' ? await bund() : await yahoo(YAHOO[id]);
    memoire.set(id, { t: Date.now(), serie });
    return json(serie);
  } catch (e) {
    if (garde) return json({ ...garde.serie, ancien: true });
    return json({ erreur: String(e.message || e) }, 502);
  }
}

export default {
  async fetch(requete) {
    const url = new URL(requete.url);
    if (url.pathname === '/api/cours') return cours(url.searchParams.get('id'));
    if (url.pathname === '/icone.png') {
      return new Response(Uint8Array.from(atob(ICONE), (c) => c.charCodeAt(0)), {
        headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' } });
    }
    if (url.pathname === '/manifest.webmanifest') {
      return new Response(JSON.stringify({
        name: 'Momentum', short_name: 'Momentum', lang: 'fr', start_url: '/', display: 'standalone',
        background_color: '#ffffff', theme_color: '#ffffff',
        icons: [{ src: '/icone.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
      }), { headers: { 'Content-Type': 'application/manifest+json' } });
    }
    if (url.pathname !== '/') return Response.redirect(url.origin + '/', 302);
    return new Response(PAGE, { headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'",
    } });
  },
};

const ICONE = 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAMAAADDpiTIAAAAYFBMVEX+3F/401z301z201z10VvAzGtexYpbwIdbv4Zav4b5d2rvcmfucmZcvYS6hE9OonTob2SfUEozQjMaHB4TFxoTFhkRFhkSFRkQFRgRFBgQFBgPFBgNERcDDxMJCxQFBhJN405DAAATsElEQVR4Xu2d63ajOhJGSUywGxsD4mYUId7/LWdhp0+3DXZKqyTlzKlv/54ZTUeb2rIDJNFANInofz2AANLBBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBAOBBDODwnQtUy6kbRxl57NJdJCA2kd7/yEAEOr7czFdO23DvS9scyVrDV9/+1P3cdCRv+IA/EFGFs7a6VqHqqxs25f7kzfW9sqNq213yjQa2sb9jqNtoY4bnwSXYDWzKr+2CVc0rMa51cG9MaqstxnTPZlqax5NQR6q1VZMJfJskOpmtcLBSG2AK1t612SvKVc3pLkQ83j0wz0timXH2vB5JBlWdnYpwZcLlaVWbb/xVxnWeig2ucLBSKyAO2sPpL3NH1ns0vTJKmtfmJAb1WRFcXBA0WRFerZxly0VZmfhX4Vh5eqhSGuAO2s0sTD7t9I0+Rst2dAb1W297L9C8U+e2LA5WJLP9t/W+iFaoGIKkBnfe7/+/suTc5zt/GTWfb/4G3/D4fi8MSAftl/D1PmN0VWvMhNCGIKMJr2w9/1fxsCido4Cfa2Ofi7/m8z4LC1MYtoPvd/mQFl/0n76sEPMQVo59rz/r+nb2ljVseAwfi9Lm8bY1Zf1VxMU+w9Xv+3hZ6eN4IQUYDBNrv3Hfv0d88SgccPg/6vyycb4zsAXzQm4giIKECAAfD+vtsYAYPnMH9dmaV9GAEhBkD0ERBRgE/t+wSwfQoYTeN7Ll/ZP8YmyKQ5HLIyyKx/QjwBOqt2b54DcD0GPjYg0L6s4xyoAIdfzctvHv0SUYBZ+T4C3gT4eEhmoH0psvLh26CL/7Nm/GNgPAGCHAG2DgGxBAhzBLgeAubvfwHpCwhAZTUBIIAbmABEMAGcWH8ORAJcQAKoIAFMkAAiSIATSAAPJIAKEsAECSCCBDiBBPBAAqggAUyQACJIgBNIAA8kgAoSwAQJIIIEOIEE8EACqCABTJAAIkiAE0gADySAChLABAkgggQ4gQTwQAKoIAFMkAAiSIATSAAPJIAKEsAECSCCBDiBBPBAAqggAUyQACJIgBNIAA8kgAoSwAQJIIIEOIEE8EACqCABTJAAIkiAE0gADySAChLABAkgggQ4gQTwQAKoIAFMkAAiSIATSAAPJIAKEsAECSCCBDiBBPBAAqggAUyQACJIgBNIAA8kgAoSwAQJIIIEOIEE8EACqCABTJAAIkiAE0gADySAChLABAkgggQ4gQTwQAKoIAFMkAAiSIATSAAPJIAKEsAkVAKStDHj3//fov3pWN2WGVUfB4pMPfyd+pDEmwCdVUnqNN1JpMnZdnc/oX5WWeHwAyeyTnMw0/6bAoymSd92pE11IU3qub0XwIYS4OHCDGTavmjMJeRFf0e8CaA7ew4wAtJEPUyAi2nLPfGydmBftg/7spj2y+F/gcbqrBGWmALMARqQJh92ePgR9XPpvwFFVs79w0KDCbJQzALEFGDU44f3EZAmar4/Amh9MU3hfQRsDeYQsSmyMuwl/0DECaCvI8DvKSBNzqv91yHivP3tTIBjYNzPAFEngPb/STBdPgM+FkBr/7O5yMqtdZZZ47c2sfc/6gTQelzOgf5mQJqkjyfAG8s50OfGFNnqBHijt8qnAb+WE2C8TwALMROg9ajtOXnzpEC67P/DR8Df9IsBB0/fBhSHZf8fT4B/G+BroX1WWv1fFkCP46zS5C1N0x2PNE2T5NzY+68A/tAbU+6zQ1EwP6f9KopDti/Nk/1fZkBTZtnyH+NRFMU+K5S9xN3/yBNA67Gbm3OaJMkbiyRJkrOazeMHgD8M2qqyyLJszyLLsqJUVm8cNH7PAGNVmflZqLF95P2PLoDWrZkbdf5IeZxrZefu+bZcr03bqLIsWJSlauzrr+YvvTXKz0JP50w44p4BroytmWfT8JhnOz4b//9cm72xtuet01tr+u38/9Wbi7W25S1kloViX/7RD4FfjG07Gh5d+3z6/9WBvte8dXTfvxwzvzvQ97x1loV+YPt/IgG/JeBBn4kXFrHWcVjILz+QAPBvAgIIBwIIBwIIBwIIBwIIBwIIBwIIBwIIBwIIBwIIBwII52cEGNh0A+n3QV3bdixa0m8d9aXnQ/mto39+QoBhMBMf8/p2kOuNB9rOs2Uxz1a337k29MYy17HWmuG7+w5CEF+AYZhMo2ouqple3BC20JpZq/rMpFZ6Nq9vPenN3C63BPFQjbE/oEB0AbrJqPqY86nqZhpejM12buqP5d5BLh918+Te4yvDZW7K602BTPalMhGfC/8itgDd1NR5fjpVJx7V6ZhXtdl6WuPK7fbjZLl7mMkuWe4+H59loDdGFdmedePhjUOWLXeFhpjzL4gswDCpU87d/C+qY15vPhe07P+nPSdJ6uV9BNcb0O3ntgHXBxD23HvCbxRFdlCrJ1ADE1eAblL50dP+n06nKj+32zNgWB5B8rL9C+nyForN2gx+H0Eq9nEfDY59T+Cy/7zJ/0CV10ZvXJrt7PURtPfd8hDqxknwoj0/IF4cYhsQcwIMpqmOXgVYDJjWl2br/THk3fIY+toA/08HF8tj6DHPAVEFmGpf/f/DUa0MWF5G4/tFBNfnkB9nTW+V9/cQRH5BSEwBBt8BuB0D1iMgyPvI1u8iWp498voM8tdRMG4EIk6ALsQAOB2r1SeBzwBvIlneRTN+3p/IR9P4Of7fEXkExBNg/Gwrv0fAf0bA/UNCwd5H9/gughBviDkclmfRIz4iHk+AYVKeT4A38vpBgCAFWEbA+n10AQpwOPzax3xLVDwBls+A/r4C+ENeDfdf0lw/A7q8apDG6pPgRfd4U6gDYY4At0PA3fE8zPsI168kDfIysuULwSzm14ExJ0CAD4EQgAsEoLJ6KTEmgBtIABEkwA2cAVggAVSQACZIABEkwA0kgAUSQAUJYIIEEEEC3EACWCABVJAAJkgAESTADSSABRJABQlgggQQQQLcQAJYIAFUkAAmSAARJMANJIAFEkAFCWCCBBBBAtxAAlggAVSQACZIABEkwA0kgAUSQAUJYIIEEEEC3EACWCABVJAAJkgAESTADSSABRJABQlgggQQQQLcQAJYIAFUkAAmSAARJMANJIAFEkAFCWCCBBBBAtxAAlggAVSQACZIABEkwA0kgAUSQAUJYIIEEEEC3EACWCABVJAAJkgAESTADSSABRJABQlgggQQQQLcQAJYIAFUkAAmSAARJMANJIAFEkAFCWCCBBBBAtxAAlggAVSQACZIABEkwA0kgEXMBODPx5MoMmV71qa6EE+AYVJHt2ubRl5P3d2/uJ3rJKWWnU6a1HN7t1Bvy6wg7akTv/b/TQHGz7bKaXvqQrUSoLMqjADK3pvWWxVCgKxs9cXlImYRbwIEOgUuR4Dh/kfwOX74NyBNPsbP+3VG0wQYAEVWRixATAGGSfmfAMsAeNj/MA1YF0CHaUDcI0BMAfQw1XnlMt4pHNVKgNE0qe8RkCZpY8aHYdtbtXfKO4HIAyCuAKapPJ8DtwbAMgJUku7o57vv2aWJejgCLvg/Bhb7ojHxPgPEFUB3viNQ5bXRj9fl1YCzVwN2aXLe2H990cbvB4HiEPUzYGwBrgYc/VWgys/t4wnwxmDPSerts2C6fA38eNK4rWNanwYU+9j7HzUByw9sUidf54DqmNerTwBfjJ/2nHhSIE2T5Gw/NwbNEoHFgL2fDwNFkR3UHHP+R58Aywxo6jw/nbhjoDod86o229e/1nocZ5UmyS5ls0uSVM3j9v4vBhhVZPuCzyHLyibmJ8ArEb8HuNFNRtXHnE9VN9OwOZdvtHNTfyQe+Kibrf7/ZrjMTVlmfPalMtH3P74Aehgm06iai2omc//F3COtmbWqz0xqpWdz/xXwI72ZW6VKJqoxdog8/39iAiwHgcFMfEz34vK/MrbazrNlMc9Wt8/G/z9DoDeWuY611vzA9v/EBLgpwKUbvtuVW3DatmPRtq/HzBeXns93Poch+hkA/LuAAMKBAMKBAMKBAMKBAMKBAMKBAMKBAMKBAMKBAMKBAML5MQFGHuRt4y3z9D6QNcyFyP8gz/yIAOMwaMPic/j2l8ELQzd8stahLtS1HW8dM7bf/tY5CD8gwNiZaTINi3aapvG7359e7zsYWOs0wzSZV/cdXWlHO8+8dRozz+YnFIgvwGCmRtXnikddK/PyjjA9DtPU1DVvmaqq62aaXt58MHSzVfWZefPhx1k13916FILYAozD1NRVnudHHnl+PKvp6T2hWg96Uh4WyvO8qtWkn0+bzszqvNx6+MYiSZL03Mxd7MNAZAHGcVKVl0cDqlOe183Dk+F/GIypjzn75uPTcv9yfnxx+3Frm+sN6OmOR5qmby9vPw5EXAFGPdVetv9GXqknBgymrb1s/5cC9ZMHUJan0FJPzx+879K35Gy3nnQKSGQBptrnA8LVYsDWcB5Mc/b1/MlVgfy8/QhKZ5f9//7ZQiLLI2g2bgSiCuD9PVFVXq2f2b0+seX5OeTlIcQN0wbvzyFvPYUelJgCBHhBwPbTwd5FW2bA45toFrrlIVTi1U3j+hgy6UZkT0QUYNT67DMAX+eAdQQCPIZ+2noTie6Wx9BpG0tmeRNJzGNARAGWAcB9JHBNfl7N5gADYHsEDDbIu2iijoCoAng9Af5m9YqQ0f97KBZW7yMM9Daq1RtJwxJPgED7so5zgKPG7UPnY2zCvI9u97bxMppwxBMg2L48viUqSAG2GtAtb6Egx51MunofXUjiCRBoX0551d6/vWl5FxXl9VKuPJp2fReV1zcR3Yj7SfD/X4BVm2MK8AYByISaABCABSYAma0EYALQwQQggjOAG0gACySADBLAAwkgggS4gQSwQALIIAE8kAAiSIAbSAALJIAMEsADCSCCBLiBBLBAAsggATyQACJIgBtIAAskgAwSwAMJIIIEuIEEsEACyCABPJAAIkiAG0gACySADBLAAwkgggS4gQSwQALIIAE8kAAiSIAbSAALJIAMEsADCSCCBLiBBLBAAsggATyQACJIgBtIAAskgAwSwAMJIIIEuIEEsEACyCABPJAAIkiAG0gACySADBLAAwkgggS4gQSwQALIIAE8kAAiSIAbSAALJIAMEsADCSCCBLiBBLBAAsggATyQACJIgBtIAAskgAwSwAMJIIIEuIEEsEACyCABPJAAIkiAG0gACySADBLAAwkgggS4gQSwiJeAYVJh/qr72dz/BAKNmiqvp+5upYv5SFLiZe1Amqj5fqGQRBTANm6XNo31vnSTyivaf9mFKlcPArTzOYQAbztl/4sC6E9dBRgB630ZTHN02Vkqx8YMd9diO6sAAqTJh/4Mec3fE28CBBrNqyOA1oOpA5iW1w/7r0fTBPj78XHPgDEFGE2ABqwLsJgWoAHrSaODNGD3vmvs/aQJSsQJEGQEbAyA2wjwfAqo1gPgawR4PgZGHgBRBRg/u8r3xuRqWl8uw9ScPB8DjqdmYyH/p4A0+WjNGPSa/7EzgF42xq8BSwC2xuUSAerZjsbqI8CNbvkgsHP4jPcNaZLG/Aig406Aa529GpDX07h5uSwGHL1VoDo+2X89jvacpN4qsOz/3Ea8/mMLoLtlBpz87EyV5/Wkn4zLYVGNdnF/T15thebKqG2dJKmPKZCm78lH7P2Pega4zsypq095fjpVLE6nY56f1ZPr/7ZQU+f50ctCdfPwFdBfjOOsPpLkLeXyliS7urVxr//4Aujhc2rq6pRzqWqln2/LYoCZVF0duescq1pN5tU3c+08qnOacNl91Go2sfc/+gTQehzMpBtV81DNNOnXH5eHYZpaxVxIqXaahtcLtXq2/H+Q0rNtY57/b8T8HuA3w6DNxMUMw7c/rWH45C4zTZ/fbP/idNuZmYvVbcTvf/7hJwRYPhAOHY/vd/92RuMuRNDstlDXMon3+587fkgA8G8BAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAggHAgjnf8Px19TQVZelAAAAAElFTkSuQmCC';

const PAGE = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Momentum</title>
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" type="image/png" href="/icone.png">
<link rel="apple-touch-icon" href="/icone.png">
<meta name="apple-mobile-web-app-title" content="Momentum">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@75..100,400..700&display=swap">
<style>
:root{color-scheme:light dark;
--bg:light-dark(#fff,#0f1317);--ink:light-dark(#101418,#eef1f3);--mut:light-dark(#5a636b,#9aa5ae);
--line:light-dark(#dfe3e6,#2a323a);--soft:light-dark(#f1f3f4,#1a2026);
--haut:#5bbf86;--neutre:#f7d35c;--bas:#ee7266;--haut-t:#101418;--neutre-t:#101418;--bas-t:#101418}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.45 Archivo,"Helvetica Neue",Arial,sans-serif;font-variant-numeric:tabular-nums}
button,input,select{font:inherit;color:inherit}
:focus-visible{outline:3px solid light-dark(#2563c9,#8ab4ff);outline-offset:2px}
.page{max-width:1060px;margin:0 auto;padding:14px 20px 10px}
header{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin-bottom:8px}
header>div:first-child{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 14px}
h1{font-size:30px;line-height:1.05;margin:0;font-weight:700;letter-spacing:-.01em}
.etat{margin:0;color:var(--mut);font-size:15px}
.actions{margin-left:auto;display:flex;gap:8px}
.btn{min-height:44px;padding:0 16px;border:1px solid var(--line);border-radius:8px;background:var(--bg);font-weight:600;cursor:pointer}
.btn:hover{background:var(--soft)}
.btn.plein{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.btn[disabled]{opacity:.55;cursor:default}
.barre{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:2px 20px;margin-bottom:2px}
.taille{display:flex;align-items:center;gap:10px;font-size:14px;color:var(--mut)}
.taille input{width:150px;height:36px;margin:0;accent-color:var(--ink);cursor:pointer}
.taille .btn{min-height:36px;padding:0 12px;font-size:14px;color:var(--ink)}
.btn[aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}
.legende{display:flex;flex-wrap:wrap;gap:4px 18px;margin:0;padding:0;list-style:none;font-size:14px;color:var(--mut)}
.legende i,.pastille{display:inline-block;width:14px;height:14px;border-radius:3px;vertical-align:-2px;margin-right:7px}
.f-haut{background:var(--haut)}.f-neutre{background:var(--neutre)}.f-bas{background:var(--bas)}
.avis{margin:0 0 6px;padding:7px 12px;border-radius:8px;background:var(--soft);font-size:15px}
.avis[hidden]{display:none}

table{width:100%;border-collapse:separate;border-spacing:3px;table-layout:fixed;margin:0 -3px;width:calc(100% + 6px)}
col.nom{width:27%}col.der{width:17%}
thead th{font-size:14px;line-height:1.3;font-weight:600;color:var(--mut);text-align:center;padding:3px 6px}
thead th:first-child{text-align:left;padding-left:10px}
thead th.der{text-align:right;padding-right:14px}
tbody.fam::before{content:"";display:block;height:5px}
tbody.fam:first-of-type::before{height:0}
tr.l{cursor:pointer}
tr.l th{text-align:left;font-weight:400;padding:0;background:var(--soft);border-radius:5px}
/* --h : hauteur d'une ligne, réglée par le curseur ou calculée pour tenir à l'écran */
.nomb{display:flex;flex-direction:column;justify-content:center;width:100%;height:var(--h);overflow:hidden;text-align:left;background:none;border:0;padding:0 10px;cursor:pointer;line-height:1.2;border-radius:5px;white-space:nowrap}
.nomb b{font-weight:650;font-size:clamp(13px,var(--h)*.33,21px)}
.nomb span{font-size:clamp(12px,var(--h)*.24,15px);color:var(--mut)}
.serre .nomb{flex-direction:row;justify-content:flex-start;align-items:baseline;gap:8px;line-height:var(--h)}
.nomb .petit{display:none}
td.der{text-align:right;white-space:nowrap;font-size:clamp(13px,var(--h)*.3,19px);padding:0 14px 0 6px;background:var(--soft);border-radius:5px;line-height:1.25;font-weight:600}
td.der small{display:block;font-weight:400;font-size:clamp(12px,var(--h)*.24,15px);color:var(--mut)}
.serre td.der{line-height:1}.serre td.der small{display:inline;margin-left:8px}
td.c{text-align:center;font-weight:650;font-size:clamp(13px,var(--h)*.36,24px);line-height:1;border-radius:5px;white-space:nowrap;padding:0 2px}
td.c.haut{background:var(--haut);color:var(--haut-t)}td.c.neutre{background:var(--neutre);color:var(--neutre-t)}td.c.bas{background:var(--bas);color:var(--bas-t)}
td.c.vide{background:var(--soft);color:var(--mut);font-weight:400}
tr.l:hover th,tr.l:hover td.der{background:var(--line)}
tr.d td{padding:10px 10px 18px}
.lect{display:flex;flex-wrap:wrap;gap:2px 14px;align-items:baseline;font-size:14px;color:var(--mut);margin:0 0 4px}
.lect b{color:var(--ink);font-size:17px}
svg{display:block;width:100%;height:230px;touch-action:pan-y}
svg text{font:13px Archivo,Arial,sans-serif;fill:var(--mut)}
svg text.fort{fill:var(--ink);font-weight:650}
.methode{margin-top:4px;font-size:14px;color:var(--mut);max-width:70ch}
.methode summary{cursor:pointer;padding:4px 0;width:fit-content}
.methode p{margin:6px 0 8px}

dialog{margin:0 0 0 auto;height:100dvh;max-height:none;width:min(470px,100vw);max-width:none;border:0;border-left:1px solid var(--line);padding:0;background:var(--bg);color:var(--ink)}
dialog::backdrop{background:rgb(10 14 18/.28)}
.tete{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:8px;padding:14px 18px;background:var(--bg);border-bottom:1px solid var(--line)}
.tete h2{margin:0 auto 0 0;font-size:21px}
.corps{padding:18px 18px 40px}
.corps h3{font-size:17px;margin:26px 0 4px}.corps h3:first-child{margin-top:0}
.corps p{margin:0 0 12px;font-size:14px;color:var(--mut)}
.coul{display:flex;gap:12px}
.coul label{flex:1;font-size:14px}
.coul input{display:block;width:100%;height:44px;margin-top:4px;padding:3px;border:1px solid var(--line);border-radius:8px;background:var(--bg);cursor:pointer}
.ligne{display:flex;gap:8px;margin-top:12px}.ligne .btn{flex:1;padding:0 8px;font-size:15px}
.seuils{display:grid;grid-template-columns:76px repeat(4,minmax(0,1fr));gap:6px;align-items:center;margin:0 0 4px;font-size:14px}
.seuils .t{text-align:center;color:var(--mut)}
.seuils input{width:100%;height:44px;font-size:16px;text-align:center;border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:0 2px;appearance:textfield;-moz-appearance:textfield}
.seuils input::-webkit-inner-spin-button{display:none}
.seuils input[aria-invalid=true]{border:2px solid #d0392b}
.fnom{font-weight:650;margin:16px 0 6px}
.err{color:light-dark(#b3261e,#ff9d94)!important;margin:6px 0 0!important}
.err:empty{display:none}
.coches{display:grid;grid-template-columns:1fr 1fr;gap:0 12px}
.coches label{display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer}
.coches input{width:20px;height:20px;margin:0;accent-color:var(--ink)}
select{width:100%;height:44px;border:1px solid var(--line);border-radius:8px;background:var(--bg);padding:0 10px;font-size:16px}
@media(max-width:900px){.aide{display:none}}
@media(max-width:680px){
 .page{padding:10px 10px 6px}
 header{gap:8px;flex-wrap:nowrap;align-items:flex-start;margin-bottom:4px}header>div:first-child{flex:1}h1{font-size:22px}.etat{font-size:13px;line-height:1.25}
 .actions{gap:6px;flex:none}.actions .btn{padding:0 10px;font-size:14px}
 .legende{gap:4px 14px;font-size:13px}.taille{width:100%;font-size:13px}.taille input{flex:1;width:auto}
 .avis{font-size:13px;line-height:1.3}
 table{border-spacing:2px;margin:0 -2px;width:calc(100% + 4px)}
 col.nom{width:27%}col.der,th.der,td.der{display:none}
 .nomb,.serre .nomb{padding:0 6px 0 7px;flex-direction:column;justify-content:center;align-items:flex-start;gap:0;line-height:1.12}
 .nomb b{font-size:clamp(12.5px,var(--h)*.26,14px);font-stretch:88%}.nomb span{font-size:12px}
 .nomb .petit{display:block}.nomb .unite{display:none}.mini .nomb .petit{display:none}
 td.c{font-size:14px;font-stretch:88%;padding:0}
 thead th{padding:2px 0;font-size:13px}
 tr.d td{padding:8px 4px 12px}
}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style>
</head>
<body>
<div class="page">
<header>
  <div><h1>Momentum</h1><p class="etat" id="etat" role="status">Chargement des cours…</p></div>
  <div class="actions"><button class="btn" id="maj" type="button">Actualiser</button><button class="btn plein" id="ouvrir" type="button">Réglages</button></div>
</header>
<p class="avis" id="avis" hidden></p>
<div class="barre">
<ul class="legende"><li><i class="f-haut"></i>Hausse</li><li><i class="f-neutre"></i>Neutre</li><li><i class="f-bas"></i>Baisse</li><li class="aide">Cliquer sur une ligne affiche son graphique</li></ul>
<div class="taille"><label for="taille">Taille des lignes</label><input type="range" id="taille" min="22" max="76" step="1"><button class="btn" id="ajuster" type="button" aria-pressed="true">Tout voir</button></div>
</div>
<table id="tab">
  <colgroup><col class="nom"><col class="der"><col><col><col><col></colgroup>
  <thead><tr><th scope="col">Actif</th><th scope="col" class="der">Dernier</th><th scope="col">1 mois</th><th scope="col">3 mois</th><th scope="col">6 mois</th><th scope="col">12 mois</th></tr></thead>
</table>
<details class="methode" id="methode"><summary>Méthode et sources</summary>
  <p>Chaque variation compare le dernier cours à la clôture du même jour, 1, 3, 6 ou 12 mois plus tôt, ou à la dernière clôture disponible avant ce jour. Pour les taux à 10 ans, la variation est un écart en points de base (100 pb = 1 point de pourcentage).</p>
  <p>Cuivre, Brent et or : contrat à terme de référence. Copper/gold : cuivre en dollars la livre, divisé par l’or en dollars l’once, multiplié par 1 000. USD/EUR : valeur d’un dollar en euros.</p>
  <p>Sources : Yahoo Finance, cours pouvant être différés d’environ 15 minutes, et Deutsche Bundesbank pour le taux allemand, publié une fois par jour ouvré. Outil d’information, pas un conseil en investissement.</p>
</details>
</div>

<dialog id="reg" aria-labelledby="regt">
  <div class="tete"><h2 id="regt">Réglages</h2><button class="btn" id="defaut" type="button">Réinitialiser</button><button class="btn plein" id="fermer" type="button">Fermer</button></div>
  <div class="corps">
    <h3>Couleurs</h3>
    <div class="coul"><label>Hausse<input type="color" id="c-haut"></label><label>Neutre<input type="color" id="c-neutre"></label><label>Baisse<input type="color" id="c-bas"></label></div>
    <div class="ligne"><button class="btn" type="button" data-pal="classique">Vert, jaune, rouge</button><button class="btn" type="button" data-pal="daltonien">Adapté au daltonisme</button></div>
    <h3>Seuils</h3>
    <p>Entre les deux seuils, la case prend la couleur neutre.</p>
    <div id="seuils"></div>
    <h3>Couleurs inversées</h3>
    <p>Pour les lignes cochées, une hausse prend la couleur de la baisse.</p>
    <div class="coches" id="inv"></div>
    <h3><label for="nasdaq">Indice Nasdaq</label></h3>
    <select id="nasdaq"><option value="ixic">Nasdaq Composite</option><option value="ndx">Nasdaq 100</option></select>
    <p style="margin-top:20px">Les réglages sont enregistrés dans ce navigateur, sur cet appareil.</p>
  </div>
</dialog>
<script>
{
const $=i=>document.getElementById(i);
const H=[1,3,6,12];
const FAM={actions:{nom:'Indices actions',u:'%'},mat:{nom:'Matières premières',u:'%'},taux:{nom:'Taux à 10 ans',u:'pb'},dev:{nom:'Devises',u:'%'},vol:{nom:'Volatilité',u:'%'}};
const ACTIFS=[
 {id:'spx',nom:'SP500',unite:'points',fam:'actions',dec:0},
 {id:'nasdaq',nom:'Nasdaq',unite:'points',fam:'actions',dec:0},
 {id:'stoxx',nom:'STOXX600',unite:'points',fam:'actions',dec:1},
 {id:'cuivre',nom:'Copper',unite:'$ la livre',fam:'mat',dec:2},
 {id:'brent',nom:'Brent',unite:'$ le baril',fam:'mat',dec:2},
 {id:'or',nom:'Gold ounce',unite:'$ l’once',fam:'mat',dec:0},
 {id:'cuor',nom:'Copper/\\u200bgold',unite:'ratio × 1 000',fam:'mat',dec:3,ratio:['cuivre','or'],k:1000},
 {id:'us10',nom:'US 10Y',unite:'rendement',fam:'taux',dec:2,pc:1},
 {id:'de10',nom:'German 10Y',unite:'rendement',fam:'taux',dec:2,pc:1},
 {id:'dxy',nom:'DXY',unite:'indice dollar',fam:'dev',dec:2},
 {id:'usdjpy',nom:'USD/JPY',unite:'yens pour 1 $',fam:'dev',dec:2},
 {id:'usdeur',nom:'USD/EUR',unite:'euros pour 1 $',fam:'dev',dec:4},
 {id:'vix',nom:'VIX',unite:'points',fam:'vol',dec:2}];
const PAL={classique:['#5bbf86','#f7d35c','#ee7266'],daltonien:['#6fb1ea','#f2ead0','#e8873a']};
const DEF=()=>({taille:'auto',coul:[...PAL.classique],nasdaq:'ixic',inv:[],seuils:{
 actions:{bas:[-2,-4,-6,-8],haut:[2,4,6,8]},mat:{bas:[-3,-6,-9,-12],haut:[3,6,9,12]},
 taux:{bas:[-10,-20,-30,-40],haut:[10,20,30,40]},dev:{bas:[-1,-2,-3,-4],haut:[1,2,3,4]},vol:{bas:[-10,-15,-20,-25],haut:[10,15,20,25]}}});
const lire=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const ecrire=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
const APERCU=window.__APERCU__||null;
let reg={...DEF(),...lire('momentum-reglages',{})};
let series=APERCU||lire('momentum-cours',{});
let ouvert=null,enCours=false,echecs=[];

/* --- calculs --- */
const reculer=(iso,m)=>{let[a,mo,j]=iso.split('-').map(Number);mo-=m;while(mo<1){mo+=12;a--}
 const max=new Date(Date.UTC(a,mo,0)).getUTCDate();return a+'-'+String(mo).padStart(2,'0')+'-'+String(Math.min(j,max)).padStart(2,'0')};
const auPlusTard=(s,iso)=>{let g=0,d=s.d.length;while(g<d){const m=(g+d)>>1;s.d[m]<=iso?g=m+1:d=m}return g-1};
const source=a=>a.id==='nasdaq'?reg.nasdaq:a.id;
function serie(a){
 if(!a.ratio)return series[source(a)]||null;
 const[x,y]=a.ratio.map(i=>series[i]);if(!x||!y)return null;
 const m=new Map(y.d.map((d,i)=>[d,y.v[i]])),d=[],v=[];
 x.d.forEach((q,i)=>{if(m.has(q)){d.push(q);v.push(x.v[i]/m.get(q)*a.k)}});
 return d.length?{d,v}:null;
}
function calcul(a){
 const s=serie(a);if(!s||!s.d.length)return null;
 const n=s.d.length-1,fin=s.v[n],date=s.d[n];
 const h=H.map(m=>{const cible=reculer(date,m),i=auPlusTard(s,cible);
  if(i<0||(Date.parse(cible)-Date.parse(s.d[i]))/864e5>10)return null;
  return{i,x:a.pc?(fin-s.v[i])*100:(fin/s.v[i]-1)*100}});
 return{s,fin,date,h};
}
function classe(a,k,x){const s=reg.seuils[a.fam];let c=x>=s.haut[k]?1:x<=s.bas[k]?-1:0;if(reg.inv.includes(a.id))c=-c;return c>0?'haut':c<0?'bas':'neutre'}

/* --- formats --- */
const nb=(x,d)=>x.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d});
const signe=(x,d)=>{const r=+Math.abs(x).toFixed(d);return(r===0?'':x>0?'+':'−')+nb(r,d)};
const varia=(a,x)=>a.pc?signe(x,0)+'\\u202fpb':signe(x,Math.abs(x)>=99.95?0:1)+'\\u202f%';
const valeur=(a,x)=>nb(x,a.dec)+(a.pc?' %':'');
const jour=(iso,an)=>new Date(iso+'T12:00Z').toLocaleDateString('fr-FR',{day:'numeric',month:'short',...(an?{year:'numeric'}:{}),timeZone:'UTC'});
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};

/* --- tableau --- */
function couleurs(){
 const lum=h=>{const[r,g,b]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b};
 ['haut','neutre','bas'].forEach((n,i)=>{const L=lum(reg.coul[i]);document.documentElement.style.setProperty('--'+n,reg.coul[i]);
  document.documentElement.style.setProperty('--'+n+'-t',(L+.05)/.0565>=1.05/(L+.05)?'#101418':'#ffffff')});
}
function dessiner(){
 const t=$('tab');t.querySelectorAll('tbody').forEach(b=>b.remove());
 let corps,fam;
 for(const a of ACTIFS){
  if(a.fam!==fam){corps=el('tbody','fam');t.append(corps);fam=a.fam}
  const r=calcul(a),tr=el('tr','l'),th=el('th');th.scope='row';tr.dataset.id=a.id;
  const b=el('button','nomb');b.type='button';b.setAttribute('aria-expanded',ouvert===a.id);
  b.append(el('b','',a.nom),el('span','unite',a.id==='nasdaq'?(reg.nasdaq==='ndx'?'Nasdaq 100, points':'Composite, points'):a.unite),el('span','petit',r?valeur(a,r.fin):'–'));
  th.append(b);tr.append(th);
  const der=el('td','der',r?valeur(a,r.fin):'–');if(r)der.append(el('small','',jour(r.date)));tr.append(der);
  H.forEach((m,k)=>{const x=r&&r.h[k];const td=el('td','c '+(x?classe(a,k,x.x):'vide'),x?varia(a,x.x):'–');
   if(x)td.title='Depuis le '+jour(r.s.d[x.i],1)+' : '+valeur(a,r.s.v[x.i]);tr.append(td)});
  tr.onclick=()=>{ouvert=ouvert===a.id?null:a.id;dessiner();t.querySelector('tr[data-id="'+a.id+'"] button').focus({preventScroll:true});if(ouvert)t.querySelector('tr.d').scrollIntoView({block:'nearest'})};
  corps.append(tr);
  if(ouvert===a.id){const d=el('tr','d'),td=el('td');td.colSpan=matchMedia('(max-width:680px)').matches?5:6;d.append(td);corps.append(d);if(r)graphique(td,a,r);else td.append(el('p','lect','Cours indisponible pour le moment.'))}
 }
 taille();
}
/* --- taille des lignes --- */
const MIN=22,MAX=76;
function taille(){
 const t=$('tab'),auto=reg.taille==='auto',tel=matchMedia('(max-width:680px)').matches;let h=reg.taille;
 const poser=x=>{t.style.setProperty('--h',x+'px');t.classList.toggle('serre',x<44);t.classList.toggle('mini',x<30)};
 if(auto){
  // hauteur de tout ce qui n'est pas une ligne d'actif, hors graphique ouvert et méthode dépliée
  poser(MIN);const m=$('methode'),haut=q=>[...q].reduce((s,e)=>s+e.getBoundingClientRect().height,0);
  const reste=document.querySelector('.page').getBoundingClientRect().height-haut(t.querySelectorAll('tr.l'))-haut(t.querySelectorAll('tr.d'))-(m.offsetHeight-m.querySelector('summary').offsetHeight);
  h=Math.max(MIN,Math.min(tel?64:60,Math.floor((innerHeight-reste)/ACTIFS.length*2)/2));
 }
 poser(h);$('taille').value=h;$('ajuster').setAttribute('aria-pressed',auto);
}
$('taille').oninput=e=>{reg.taille=e.target.valueAsNumber;ecrire('momentum-reglages',reg);taille()};
$('ajuster').onclick=()=>{reg.taille='auto';ecrire('momentum-reglages',reg);taille();scrollTo(0,0)};
function graphique(boite,a,r){
 const debut=reculer(r.date,12),i0=Math.max(0,auPlusTard(r.s,debut)),D=r.s.d.slice(i0),V=r.s.v.slice(i0);
 const lect=el('p','lect'),gros=el('b'),txt=el('span');lect.append(gros,txt);
 const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg');svg.tabIndex=0;svg.setAttribute('role','img');
 svg.setAttribute('aria-label',a.nom+' sur 12 mois, de '+valeur(a,V[0])+' à '+valeur(a,r.fin)+'. Flèches gauche et droite pour lire les valeurs.');
 boite.append(lect,svg);
 const n=(t,o,x)=>{const e=document.createElementNS(NS,t);for(const k in o)e.setAttribute(k,o[k]);if(x!=null)e.textContent=x;svg.append(e);return e};
 const W=Math.max(260,svg.clientWidth),HT=230,dr=16,ht=30,bas=26;
 let lo=Math.min(...V),hi=Math.max(...V);const m=(hi-lo||Math.abs(hi)*.02||1)*.08;lo-=m;hi+=m;
 const T=D.map(d=>Date.parse(d)),Y=v=>ht+(hi-v)/(hi-lo)*(HT-ht-bas);
 const brut=(hi-lo)/3,p=10**Math.floor(Math.log10(brut)),pas=[1,2,5,10].map(k=>k*p).find(k=>k>=brut),dec=Math.max(0,-Math.floor(Math.log10(pas)+1e-9)),g=16+7.5*nb(hi,dec).length;
 const X=i=>g+(T[i]-T[0])/(T.at(-1)-T[0]||1)*(W-g-dr);
 for(let v=Math.ceil(lo/pas)*pas;v<=hi;v+=pas){n('line',{x1:g,x2:W-dr,y1:Y(v),y2:Y(v),stroke:'var(--line)'});n('text',{x:g-10,y:Y(v)+4,'text-anchor':'end'},nb(v,dec))}
 n('path',{d:'M'+V.map((v,i)=>X(i).toFixed(1)+' '+Y(v).toFixed(1)).join('L'),fill:'none',stroke:'var(--ink)','stroke-width':2,'stroke-linejoin':'round','stroke-linecap':'round'});
 r.h.forEach((h,k)=>{if(!h)return;const i=h.i-i0,x=X(i);
  n('line',{x1:x,x2:x,y1:20,y2:HT-bas,stroke:'var(--mut)','stroke-width':1});
  n('circle',{cx:x,cy:Y(V[i]),r:5,fill:'var(--'+classe(a,k,h.x)+')',stroke:'var(--bg)','stroke-width':2});
  n('text',{x,y:14,'text-anchor':k===3?'start':'middle',class:'fort'},H[k]+(W>520?' mois':' m'))});
 n('circle',{cx:X(V.length-1),cy:Y(r.fin),r:5,fill:'var(--ink)',stroke:'var(--bg)','stroke-width':2});
 n('text',{x:g,y:HT-6},jour(D[0],1));n('text',{x:W-dr,y:HT-6,'text-anchor':'end'},jour(r.date,1));
 const fil=n('line',{y1:20,y2:HT-bas,stroke:'var(--ink)','stroke-width':1,visibility:'hidden'}),pt=n('circle',{r:5,fill:'var(--ink)',stroke:'var(--bg)','stroke-width':2,visibility:'hidden'});
 let pos=V.length-1;
 const voir=(i,actif)=>{pos=i;gros.textContent=valeur(a,V[i]);
  const e=a.pc?(r.fin-V[i])*100:(r.fin/V[i]-1)*100;
  txt.textContent=jour(D[i],1)+(i<V.length-1?', '+varia(a,e)+' depuis':'');
  for(const q of[fil,pt])q.setAttribute('visibility',actif?'visible':'hidden');
  fil.setAttribute('x1',X(i));fil.setAttribute('x2',X(i));pt.setAttribute('cx',X(i));pt.setAttribute('cy',Y(V[i]))};
 voir(pos,false);
 const vise=e=>{const b=svg.getBoundingClientRect(),t=T[0]+((e.clientX-b.left)*W/b.width-g)/(W-g-dr)*(T.at(-1)-T[0]);let k=0;T.forEach((q,i)=>{if(Math.abs(q-t)<Math.abs(T[k]-t))k=i});voir(k,true)};
 svg.onpointermove=vise;svg.onpointerdown=vise;svg.onpointerleave=()=>voir(V.length-1,false);
 svg.onkeydown=e=>{const s={ArrowLeft:-1,ArrowRight:1}[e.key];if(s){e.preventDefault();voir(Math.min(V.length-1,Math.max(0,pos+s)),true)}};
}

/* --- chargement --- */
function etat(){
 const av=$('avis');
 if(APERCU){$('etat').textContent='Aperçu, sans connexion aux marchés';av.hidden=false;av.textContent='Chiffres fictifs. Les vrais cours apparaissent dans la version mise en ligne.';taille();return}
 const h=lire('momentum-heure',null);
 $('etat').textContent=enCours?'Mise à jour des cours…':h?'Mis à jour le '+new Date(h).toLocaleString('fr-FR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'Cours non chargés';
 const noms=echecs.map(i=>i==='ixic'||i==='ndx'?'Nasdaq':ACTIFS.find(a=>a.id===i).nom);
 av.hidden=!noms.length||enCours;
 av.textContent=noms.length===12?'Les cours n’ont pas pu être mis à jour. '+(Object.keys(series).length?'Les dernières valeurs connues restent affichées. ':'')+'Réessayer dans quelques minutes.':'Pas de mise à jour pour : '+noms.join(', ')+'. La dernière valeur connue reste affichée, avec sa date.';
 taille();
}
async function charger(){
 if(APERCU||enCours){etat();return}
 enCours=true;echecs=[];$('maj').disabled=true;etat();
 const file=ACTIFS.filter(a=>!a.ratio).map(source);let ok=0;
 const suite=async()=>{let id;while(id=file.shift()){
  try{const r=await fetch('/api/cours?id='+id,{signal:AbortSignal.timeout(25000)});const j=await r.json();if(!r.ok||!j.d?.length)throw 0;series[id]={d:j.d,v:j.v};if(j.ancien)echecs.push(id);else ok++}
  catch{echecs.push(id)}dessiner()}};
 await Promise.all([suite(),suite(),suite(),suite()]);
 enCours=false;$('maj').disabled=false;ecrire('momentum-cours',series);if(ok)ecrire('momentum-heure',Date.now());etat();
}

/* --- réglages --- */
function garder(){ecrire('momentum-reglages',reg);couleurs();dessiner()}
function panneau(){
 ['haut','neutre','bas'].forEach((n,i)=>{$('c-'+n).value=reg.coul[i]});
 $('nasdaq').value=reg.nasdaq;
 const z=$('seuils');z.textContent='';
 for(const f in FAM){
  z.append(el('div','fnom',FAM[f].nom+(FAM[f].u==='pb'?', en points de base':', en %')));
  const g=el('div','seuils'),err=el('p','err');err.setAttribute('role','alert');g.append(el('span'));H.forEach(m=>g.append(el('span','t',m+' mois')));
  const ch={};
  for(const[c,nom]of[['haut','Hausse'],['bas','Baisse']]){
   const l=el('span');l.append(el('i','pastille f-'+c),nom);g.append(l);
   ch[c]=H.map((m,k)=>{const i=el('input');i.type='number';i.step='any';i.id='s-'+f+'-'+c+'-'+m;i.value=reg.seuils[f][c][k];
    i.setAttribute('aria-label',FAM[f].nom+', '+m+' mois, seuil de '+nom.toLowerCase());g.append(i);
    i.oninput=()=>{const h=ch.haut[k].valueAsNumber,b=ch.bas[k].valueAsNumber,bon=h>b;
     ch.haut[k].setAttribute('aria-invalid',!bon);ch.bas[k].setAttribute('aria-invalid',!bon);
     err.textContent=g.querySelector('[aria-invalid=true]')?'Le seuil de hausse doit être un nombre supérieur au seuil de baisse. En attendant, l’ancien réglage reste appliqué.':'';
     if(bon){reg.seuils[f].haut[k]=h;reg.seuils[f].bas[k]=b;garder()}};return i});
  }
  z.append(g,err);
 }
 const v=$('inv');v.textContent='';
 for(const a of ACTIFS){const l=el('label'),i=el('input');i.type='checkbox';i.id='i-'+a.id;i.checked=reg.inv.includes(a.id);
  i.onchange=()=>{reg.inv=reg.inv.filter(x=>x!==a.id);if(i.checked)reg.inv.push(a.id);garder()};l.append(i,a.nom);v.append(l)}
}
['haut','neutre','bas'].forEach((n,i)=>{$('c-'+n).oninput=e=>{reg.coul[i]=e.target.value;garder()}});
document.querySelectorAll('[data-pal]').forEach(b=>b.onclick=()=>{reg.coul=[...PAL[b.dataset.pal]];garder();panneau()});
$('nasdaq').onchange=e=>{reg.nasdaq=e.target.value;garder();if(!series[reg.nasdaq])charger()};
$('defaut').onclick=()=>{reg=DEF();garder();panneau();if(!series[reg.nasdaq])charger()};
$('ouvrir').onclick=()=>{panneau();$('reg').showModal()};
$('fermer').onclick=()=>$('reg').close();
$('reg').onclick=e=>{if(e.target===$('reg'))$('reg').close()};
$('maj').onclick=charger;
let larg=innerWidth;addEventListener('resize',()=>{if(innerWidth!==larg&&ouvert)dessiner();else taille();larg=innerWidth});
document.fonts?.ready.then(taille);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-lire('momentum-heure',0)>6e5)charger()});
setInterval(()=>{if(!document.hidden)charger()},9e5);
if(APERCU)$('maj').hidden=true;
couleurs();dessiner();charger();
}
</script>
</body>
</html>
`;

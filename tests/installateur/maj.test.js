/* Essai des mises à jour sous Windows : le logiciel installé passe à la version suivante, fournie par un serveur local.
   Les blocages sont réels : une règle de contrôle d'applications de Windows, le mécanisme du Contrôle intelligent
   des applications, interdit un programme précis. Seulement sur les machines de GitHub Actions. */
'use strict';
const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { version } = require('../../package.json');
const { permis, jusqua, powershell, fiches, processus, installer, ouvrir, dossier, programme } = require('./outils.js');

const suivante = version.replace(/\d+$/, (n) => +n + 1);
const essai = path.join(__dirname, '../../dist-essai');
const ancien = path.join(__dirname, `../../dist/Momentum-Setup-${version}.exe`), nouveau = path.join(essai, `Momentum-Setup-${suivante}.exe`);
const HOTES = path.join(process.env.SystemRoot || '', 'System32/drivers/etc/hosts');
const options = { skip: permis ? false : 'réservé à GitHub Actions sous Windows', timeout: 240000 };
let temporaire, serveur, adresse, hotes, annonce, demandes, interdits = false, numero = 0;

// Interdit à Windows de lancer les programmes à ces emplacements, par exemple '*\\essai.exe' ; une liste vide lève l'interdiction.
// Règle écrite à la main : New-CIPolicyRule met plus de 3 minutes sur ces machines.
function interdire(...chemins) {
  const regles = chemins.map((c, i) => `<Deny ID="ID_DENY_D_${i}" FriendlyName="essai" FilePath="${c}" />`).join('');
  const refs = chemins.map((_, i) => `<FileRuleRef RuleID="ID_DENY_D_${i}" />`).join('');
  const id = '{5E2B7C1A-93D4-4F0E-8A66-1C7D90B3E2F5}', xml = path.join(temporaire, 'regle.xml'), cip = path.join(temporaire, id + '.cip');
  fs.writeFileSync(xml, fs.readFileSync(path.join(process.env.SystemRoot, 'schemas/CodeIntegrity/ExamplePolicies/AllowAll.xml'), 'utf8')
    .replace('<FileRules>', () => '<FileRules>' + regles).replaceAll('<FileRulesRef>', () => '<FileRulesRef>' + refs)
    .replace(/<PolicyID>[^<]*/, '<PolicyID>' + id).replace(/<BasePolicyID>[^<]*/, '<BasePolicyID>' + id).replace(/<VersionEx>[^<]*/, '<VersionEx>1.0.9.' + ++numero));
  powershell(`ConvertFrom-CIPolicy '${xml}' '${cip}' | Out-Null; $s = CiTool.exe --update-policy '${cip}' --json; if ($LASTEXITCODE -ne 0) { throw "CiTool : $s" }; Start-Sleep 2`);
  interdits = chemins.length > 0;
  for (const c of chemins) { // la règle doit vraiment agir, sinon l'essai ne prouve rien
    const copie = path.join(fs.mkdtempSync(path.join(temporaire, 'copie-')), c.slice(2)); fs.mkdirSync(path.dirname(copie), { recursive: true });
    fs.copyFileSync(path.join(process.env.SystemRoot, 'System32/where.exe'), copie);
    assert.equal(spawnSync(copie, ['node'], { timeout: 9000 }).error?.code, 'UNKNOWN', 'Windows devrait refuser ' + c);
  }
}

const texteMaj = "document.getElementById('maj-etat').textContent";
const installateursFinis = () => jusqua(() => Number(powershell("@(Get-Process Momentum-Setup* -ErrorAction SilentlyContinue).Count")) === 0, 'l’installateur ne se termine pas', 90);
const inscrite = (v) => jusqua(() => { const f = fiches('HKCU:'); return f.length === 1 && f[0].DisplayVersion === v; }, 'version inscrite : ' + v + ' attendue', 90);
const poserTaille = (dans, n) => dans(`(() => { const e = document.getElementById('taille'); e.value = ${n}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
async function ouvrirPrete() {
  const dans = await ouvrir(programme);
  await jusqua(() => dans(`${texteMaj}.includes('${suivante}') && !document.querySelector('dialog [data-maj]').hidden`), 'mise à jour non proposée', 90);
  return dans;
}
async function verifierNouvelle(taille) {
  const dans = await ouvrir(programme);
  assert.match(await dans(texteMaj), new RegExp(`^Version ${suivante.replaceAll('.', '\\.')}\\.`));
  assert.equal(await dans("document.getElementById('taille').value"), String(taille), 'réglages conservés');
  dans('window.close()'); await jusqua(() => processus() === 0, 'le logiciel ne se ferme pas');
}

before(async () => {
  if (!permis) return;
  temporaire = fs.mkdtempSync(path.join(os.tmpdir(), 'momentum-maj-'));
  serveur = http.createServer((q, r) => {
    const nom = q.url.split('?')[0].slice(1); demandes.push({ nom, id: q.headers['x-user-staging-id'] });
    if (nom === 'latest.yml' && annonce) return r.end(annonce);
    if (nom === path.basename(nouveau) && annonce) { r.setHeader('Content-Length', fs.statSync(nouveau).size); return fs.createReadStream(nouveau).pipe(r); }
    r.statusCode = 404; r.end();
  });
  await new Promise((ok) => serveur.listen(0, '127.0.0.1', ok)); adresse = `http://127.0.0.1:${serveur.address().port}/`;
  // Le logiciel rouvert par l'installateur ne doit pas interroger les vraies sources
  hotes = fs.readFileSync(HOTES);
  fs.appendFileSync(HOTES, '\r\n' + ['query1.finance.yahoo.com', 'query2.finance.yahoo.com', 'api.statistiken.bundesbank.de'].map((h) => '127.0.0.1 ' + h).join('\r\n') + '\r\n');
});
after(() => {
  if (!permis) return;
  if (hotes) fs.writeFileSync(HOTES, hotes);
  if (interdits) interdire();
  serveur?.close(); serveur?.closeAllConnections();
});
// Chaque essai part de la version publiée, qui cherche ses mises à jour sur le serveur local
beforeEach(() => {
  if (!permis) return;
  if (interdits) interdire();
  annonce = fs.readFileSync(path.join(essai, 'latest.yml'), 'utf8'); demandes = [];
  installer(ancien);
  fs.rmSync(path.join(process.env.LOCALAPPDATA, 'momentum-updater', 'pending'), { recursive: true, force: true });
  fs.rmSync(path.join(process.env.APPDATA, 'Momentum', 'maj.json'), { force: true });
  const reglage = path.join(dossier, 'resources', 'app-update.yml');
  assert.match(fs.readFileSync(reglage, 'utf8'), /provider: github/); fs.writeFileSync(reglage, `provider: generic\nurl: ${adresse}\nupdaterCacheDirName: momentum-updater\n`);
});

test('fermer le logiciel installe la mise à jour, sans rien demander', options, async () => {
  const dans = await ouvrirPrete(); await poserTaille(dans, 30);
  assert.ok(demandes.every((d) => d.id === '0'), 'aucun identifiant de l’ordinateur');
  dans('window.close()'); await inscrite(suivante); await installateursFinis();
  assert.equal(processus(), 0, 'le logiciel ne se rouvre pas seul');
  await verifierNouvelle(30);
});

test('Windows bloque l’ancien désinstallateur : la mise à jour se termine et le logiciel se rouvre', options, async (t) => {
  interdire('*\\Uninstall Momentum.exe', '*\\old-uninstaller.exe'); // l'original et la copie qu'en fait l'installateur
  const dans = await ouvrirPrete(); await poserTaille(dans, 31);
  const debut = Date.now(); dans("document.querySelector('header [data-maj]').click()");
  await inscrite(suivante); await jusqua(() => processus() > 0, 'le logiciel ne s’est pas rouvert', 60); await installateursFinis();
  t.diagnostic(`mise à jour terminée en ${Math.round((Date.now() - debut) / 1000)} s`);
  powershell('Stop-Process -Name Momentum -Force'); await jusqua(() => processus() === 0, 'fermeture');
  await verifierNouvelle(31);
});

test('Windows bloque le nouvel installateur : l’ancienne version reste ouverte et le dit', options, async (t) => {
  interdire('*\\' + path.basename(nouveau));
  const dans = await ouvrirPrete(); dans("document.querySelector('header [data-maj]').click()");
  await jusqua(() => dans(`${texteMaj}.includes('n’a pas pu s’installer')`), 'aucun message');
  t.diagnostic('raison donnée par Windows : ' + await dans("document.getElementById('maj-etat').title"));
  dans('window.close()'); await jusqua(() => processus() === 0, 'fermeture');
  assert.equal(fiches('HKCU:')[0].DisplayVersion, version);
  assert.match(await (await ouvrir(programme))(texteMaj), new RegExp(`^Version ${version.replaceAll('.', '\\.')}\\.`), 'l’ancienne version se rouvre');
});

test('Windows bloque le nouveau programme : limite connue, réinstaller l’ancienne version répare', options, async (t) => {
  const dans = await ouvrirPrete(); await poserTaille(dans, 32);
  interdire('*\\Programs\\momentum\\Momentum.exe'); // le logiciel déjà ouvert continue
  dans('window.close()'); await inscrite(suivante); await installateursFinis();
  const r = spawnSync(programme, [], { timeout: 5000 }); t.diagnostic('ouverture de la nouvelle version : ' + (r.error?.code || 'acceptée'));
  assert.ok(r.error && r.error.code !== 'ETIMEDOUT');
  interdire(); installer(ancien);
  const apres = await ouvrir(programme);
  assert.equal(await apres("document.getElementById('taille').value"), '32');
});

test('mise à jour abîmée ou introuvable : rien ne s’installe, le logiciel fonctionne', options, async () => {
  annonce = annonce.replace(/sha512: \S+/g, 'sha512: ' + Buffer.alloc(64).toString('base64'));
  const dans = await ouvrir(programme);
  await jusqua(() => dans(`${texteMaj}.includes('n’a pas abouti')`), 'aucun message', 90);
  annonce = null; dans("document.getElementById('maj-verifier').click()");
  await jusqua(() => demandes.at(-1).nom === 'latest.yml', 'pas de nouvelle recherche'); await jusqua(() => dans(`${texteMaj}.includes('n’a pas abouti')`), 'aucun message');
  assert.equal(await dans("document.querySelectorAll('tr.l').length"), 13);
  dans('window.close()'); await jusqua(() => processus() === 0, 'fermeture');
  assert.equal(fiches('HKCU:')[0].DisplayVersion, version);
});

/* Essai du vrai installateur, sous Windows : installer, ouvrir, réinstaller par-dessus, désinstaller.
   Il efface les réglages de Momentum : il ne se lance donc que sur les machines de GitHub Actions.
   Le logiciel est ouvert sans accès à internet. */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../../package.json');

const permis = process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true';
const installateur = path.join(__dirname, `../../dist/Momentum-Setup-${version}.exe`);
const PORT = 9333;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

async function jusqua(condition, message, secondes = 30) {
  for (const fin = Date.now() + secondes * 1000; Date.now() < fin; await attendre(250)) {
    const v = await condition(); if (v) return v;
  }
  assert.fail(message);
}

// PSModulePath hérité de PowerShell 7 empêche Windows PowerShell de trouver ses propres modules
const environnement = Object.fromEntries(Object.entries(process.env).filter(([nom]) => nom.toLowerCase() !== 'psmodulepath'));
function powershell(code) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ${code}`], { encoding: 'utf8', timeout: 60000, env: environnement });
  assert.equal(r.status, 0, r.stderr); return r.stdout.trim();
}
const fiches = (racine) => JSON.parse(powershell(`ConvertTo-Json -Compress @(Get-ItemProperty '${racine}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object DisplayName -eq 'Momentum' | Select-Object DisplayName, DisplayVersion, UninstallString)`) || '[]');
const processus = () => Number(powershell("@(Get-Process Momentum -ErrorAction SilentlyContinue).Count"));

function installer() {
  const r = spawnSync(installateur, ['/S'], { timeout: 120000 });
  assert.equal(r.status, 0, 'installation : ' + (r.error || r.status));
}

// Ouvre le logiciel installé et rend une fonction qui exécute du code dans sa fenêtre
async function ouvrir(programme) {
  spawn(programme, [`--remote-debugging-port=${PORT}`, '--proxy-server=http://127.0.0.1:9'], { detached: true, stdio: 'ignore' }).unref();
  const page = await jusqua(async () => {
    try { return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((p) => p.type === 'page'); } catch { return null; }
  }, 'la fenêtre ne s’est pas ouverte');
  const prise = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, ko) => { prise.onopen = ok; prise.onerror = ko; });
  let n = 0; const attentes = new Map();
  prise.onmessage = (m) => { const r = JSON.parse(m.data); attentes.get(r.id)?.(r); attentes.delete(r.id); };
  const dans = (expression) => new Promise((ok, ko) => {
    attentes.set(++n, (r) => r.result?.exceptionDetails || r.error ? ko(new Error(JSON.stringify(r))) : ok(r.result.result.value));
    prise.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
  await jusqua(() => dans("document.querySelectorAll('tr.l').length === 13 && !document.getElementById('maj').disabled"), 'le tableau ne s’est pas affiché');
  return dans;
}

test('installateur Windows', { skip: permis ? false : 'réservé à GitHub Actions sous Windows' }, async (t) => {
  const local = process.env.LOCALAPPDATA, donnees = path.join(process.env.APPDATA, 'Momentum');
  const dossier = path.join(local, 'Programs', 'momentum'), programme = path.join(dossier, 'Momentum.exe');
  const [bureau, menu] = powershell("[Environment]::GetFolderPath('Desktop'); [Environment]::GetFolderPath('Programs')").split(/\r?\n/);
  const raccourcis = [bureau, menu].map((d) => path.join(d, 'Momentum.lnk'));

  await t.test('l’installateur ne demande pas de droits d’administrateur et n’est pas signé', () => {
    const contenu = fs.readFileSync(installateur, 'latin1');
    assert.match(contenu, /requestedExecutionLevel level="asInvoker"/);
    assert.doesNotMatch(contenu, /requireAdministrator|highestAvailable/);
    assert.equal(powershell(`(Get-AuthenticodeSignature '${installateur}').Status`), 'NotSigned');
  });

  await t.test('installation pour l’utilisateur courant, avec deux raccourcis', () => {
    installer();
    assert.ok(fs.existsSync(programme));
    for (const r of raccourcis) {
      assert.ok(fs.existsSync(r), r);
      assert.equal(powershell(`(New-Object -ComObject WScript.Shell).CreateShortcut('${r}').TargetPath`).toLowerCase(), programme.toLowerCase());
    }
    const [fiche, ...autres] = fiches('HKCU:');
    assert.equal(fiche?.DisplayVersion, version); assert.deepEqual(autres, []);
    assert.deepEqual(fiches('HKLM:'), [], 'rien ne doit être inscrit pour toute la machine');
  });

  await t.test('le programme porte l’icône de Momentum, pas celle d’Electron', () => {
    const image = (f) => powershell(`Add-Type -AssemblyName System.Drawing; $m=New-Object IO.MemoryStream; [Drawing.Icon]::ExtractAssociatedIcon('${f}').ToBitmap().Save($m,[Drawing.Imaging.ImageFormat]::Png); [Convert]::ToBase64String($m.ToArray())`);
    const icone = image(programme);
    if (process.env.MOMENTUM_CAPTURES) { fs.mkdirSync(process.env.MOMENTUM_CAPTURES, { recursive: true }); fs.writeFileSync(path.join(process.env.MOMENTUM_CAPTURES, 'icone-windows.png'), Buffer.from(icone, 'base64')); }
    assert.notEqual(icone, image(require('electron')));
  });

  await t.test('le logiciel installé s’ouvre et garde ses réglages quand on réinstalle par-dessus', async () => {
    const un = await ouvrir(programme);
    assert.match(await un("document.getElementById('avis').textContent"), /connexion à internet/);
    await un("(() => { const e = document.getElementById('taille'); e.value = 30; e.dispatchEvent(new Event('input', { bubbles: true })); })()");
    const reglages = path.join(donnees, 'reglages.json');
    await jusqua(() => fs.existsSync(reglages) && JSON.parse(fs.readFileSync(reglages, 'utf8')).taille === 30, 'réglage non enregistré');
    installer(); // logiciel encore ouvert : l'installateur le ferme
    assert.equal(processus(), 0);
    const deux = await ouvrir(programme);
    assert.equal(await deux("document.getElementById('taille').value"), '30');
    assert.equal(fiches('HKCU:').length, 1);
  });

  await t.test('la désinstallation ne laisse rien', async () => {
    const commande = fiches('HKCU:')[0].UninstallString.match(/^"([^"]+)"/)[1];
    spawnSync(commande, ['/currentuser', '/S'], { timeout: 60000 }); // rend la main avant d'avoir fini
    await jusqua(() => fiches('HKCU:').length === 0, 'toujours dans la liste des applications', 60);
    for (const reste of [dossier, donnees, path.join(local, 'momentum-updater'), ...raccourcis]) {
      await jusqua(() => !fs.existsSync(reste), 'reste après désinstallation : ' + reste, 10);
    }
    assert.equal(processus(), 0);
  });
});

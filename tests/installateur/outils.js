/* Outils communs aux essais de l'installateur et des mises à jour, sous Windows. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');

const permis = process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true';
const dossier = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'momentum'), programme = path.join(dossier, 'Momentum.exe');
const donnees = path.join(process.env.APPDATA || '', 'Momentum');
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

function installer(installateur) {
  const r = spawnSync(installateur, ['/S'], { timeout: 120000 });
  assert.equal(r.status, 0, 'installation : ' + (r.error || r.status));
}

// Ouvre le logiciel installé et rend une fonction qui exécute du code dans sa fenêtre
async function ouvrir(programme, internet = false) {
  spawn(programme, [`--remote-debugging-port=${PORT}`, ...(internet ? [] : ['--proxy-server=http://127.0.0.1:9'])], { detached: true, stdio: 'ignore' }).unref();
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

// Les essais n'interrogent jamais les vraies sources de cours ; rend la fonction qui rétablit l'accès
function couperSources() {
  const hotes = path.join(process.env.SystemRoot, 'System32/drivers/etc/hosts'), avant = fs.readFileSync(hotes);
  fs.appendFileSync(hotes, '\r\n' + ['query1.finance.yahoo.com', 'query2.finance.yahoo.com', 'api.statistiken.bundesbank.de'].map((h) => '127.0.0.1 ' + h).join('\r\n') + '\r\n');
  return () => fs.writeFileSync(hotes, avant);
}

const texteMaj = "document.getElementById('maj-etat').textContent";
const installateursFinis = () => jusqua(() => Number(powershell("@(Get-Process Momentum-Setup* -ErrorAction SilentlyContinue).Count")) === 0, 'l’installateur ne se termine pas', 90);
const inscrite = (v) => jusqua(() => { const f = fiches('HKCU:'); return f.length === 1 && f[0].DisplayVersion === v; }, 'version inscrite : ' + v + ' attendue', 90);
const poserTaille = (dans, n) => dans(`(() => { const e = document.getElementById('taille'); e.value = ${n}; e.dispatchEvent(new Event('input', { bubbles: true })); })()`);

module.exports = { couperSources, texteMaj, installateursFinis, inscrite, poserTaille, permis, attendre, jusqua, powershell, fiches, processus, installer, ouvrir, dossier, programme, donnees };

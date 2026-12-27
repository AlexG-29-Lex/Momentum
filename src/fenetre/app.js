/* Fenêtre : affiche les cours reçus du processus principal et lui envoie les réglages. */
'use strict';
{
const $=i=>document.getElementById(i);
const {H,FAM,ACTIFS,PAL,MIN,MAX,DEF,reculer,auPlusTard,source,variation}=Calcul;
let reg=DEF();
let cours={series:{},heure:null,enCours:true,demandes:0,echecs:[]}; // reçu du processus principal
let ouvert=null;
const calcul=a=>Calcul.calcul(a,cours.series,reg);
const classe=(a,k,x)=>Calcul.classe(a,k,x,reg);

/* --- formats --- */
const nb=(x,d)=>x.toLocaleString('fr-FR',{minimumFractionDigits:d,maximumFractionDigits:d});
const signe=(x,d)=>{const r=+Math.abs(x).toFixed(d);return(r===0?'':x>0?'+':'−')+nb(r,d)};
const varia=(a,x)=>a.pc?signe(x,0)+'\u202fpb':signe(x,Math.abs(x)>=99.95?0:1)+'\u202f%';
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
$('taille').oninput=e=>{reg.taille=e.target.valueAsNumber;momentum.garderReglages(reg);taille()};
$('ajuster').onclick=()=>{reg.taille='auto';momentum.garderReglages(reg);taille();scrollTo(0,0)};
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
  const e=variation(a,r.fin,V[i]);
  txt.textContent=jour(D[i],1)+(i<V.length-1?', '+varia(a,e)+' depuis':'');
  for(const q of[fil,pt])q.setAttribute('visibility',actif?'visible':'hidden');
  fil.setAttribute('x1',X(i));fil.setAttribute('x2',X(i));pt.setAttribute('cx',X(i));pt.setAttribute('cy',Y(V[i]))};
 voir(pos,false);
 const vise=e=>{const b=svg.getBoundingClientRect(),t=T[0]+((e.clientX-b.left)*W/b.width-g)/(W-g-dr)*(T.at(-1)-T[0]);let k=0;T.forEach((q,i)=>{if(Math.abs(q-t)<Math.abs(T[k]-t))k=i});voir(k,true)};
 svg.onpointermove=vise;svg.onpointerdown=vise;svg.onpointerleave=()=>voir(V.length-1,false);
 svg.onkeydown=e=>{const s={ArrowLeft:-1,ArrowRight:1}[e.key];if(s){e.preventDefault();voir(Math.min(V.length-1,Math.max(0,pos+s)),true)}};
}

/* --- état des cours --- */
function etat(){
 const {heure,enCours,demandes,echecs}=cours,av=$('avis'),rates=echecs.map(e=>e.id);
 $('etat').textContent=enCours?'Mise à jour des cours…':heure?'Mis à jour le '+new Date(heure).toLocaleString('fr-FR',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'Cours non chargés';
 $('maj').disabled=enCours;
 // Le ratio dépend de deux cours : il n'est pas à jour si l'un des deux manque
 const noms=ACTIFS.filter(a=>(a.ratio||[source(a,reg)]).some(i=>rates.includes(i))).map(a=>[a.nom.replace('\u200b',''),!!calcul(a)]);
 const connus=noms.filter(n=>n[1]).map(n=>n[0]),absents=noms.filter(n=>!n[1]).map(n=>n[0]);
 av.hidden=!noms.length||enCours;
 av.textContent=rates.length===demandes
  ?'Les cours n’ont pas pu être mis à jour. Vérifier la connexion à internet, puis cliquer sur Actualiser. '+(connus.length?'Les dernières valeurs connues restent affichées.':'Aucun cours n’est encore enregistré sur cet ordinateur.')
  :[connus.length?'Pas de mise à jour pour : '+connus.join(', ')+'. La dernière valeur connue reste affichée, avec sa date.':'',absents.length?'Aucun cours reçu pour : '+absents.join(', ')+'.':''].filter(Boolean).join(' ');
 av.title=echecs.map(e=>e.id+' : '+e.raison).join('\n');
 taille();
}

/* --- mises à jour --- */
function majLogiciel({version,etape,nouvelle,raison,refusee}){
 const p=$('maj-etat'),prete=etape==='prete';
 p.textContent='Version '+version+'. '+({
  inactif:'Pas de mise à jour automatique en développement.',repos:'',verification:'Recherche d’une nouvelle version…',
  'a-jour':'Le logiciel est à jour.',telechargement:'Téléchargement de la version '+nouvelle+'…',
  echec:'La recherche de mise à jour n’a pas abouti. Le logiciel fonctionne normalement et réessaiera plus tard.',
  prete:refusee?'La version '+nouvelle+' n’a pas pu s’installer : Windows l’a peut-être bloquée. Le logiciel continue de fonctionner avec la version '+version+'.'
   :'La version '+nouvelle+' est prête. Elle s’installera à la fermeture du logiciel.'}[etape]);
 p.title=raison;
 $('maj-verifier').hidden=prete;$('maj-verifier').disabled=!['repos','a-jour','echec'].includes(etape);
 // En tête du tableau, le bouton disparaît si Windows refuse cette version ; il reste dans les réglages
 document.querySelectorAll('[data-maj]').forEach(b=>{b.hidden=!prete||(refusee&&!b.closest('dialog'))});
}
$('maj-verifier').onclick=()=>momentum.verifierMaj();
document.querySelectorAll('[data-maj]').forEach(b=>b.onclick=()=>momentum.installerMaj());

/* --- réglages --- */
function garder(){momentum.garderReglages(reg);couleurs();dessiner()}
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
$('nasdaq').onchange=e=>{reg.nasdaq=e.target.value;garder()};
$('defaut').onclick=()=>{reg=DEF();garder();panneau()};
$('ouvrir').onclick=()=>{panneau();$('reg').showModal()};
$('fermer').onclick=()=>$('reg').close();
$('reg').onclick=e=>{if(e.target===$('reg'))$('reg').close()};
$('maj').onclick=()=>momentum.actualiser();
let larg=innerWidth;addEventListener('resize',()=>{if(innerWidth!==larg&&ouvert)dessiner();else taille();larg=innerWidth});
document.fonts?.ready.then(taille);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&Date.now()-(cours.heure||0)>6e5)momentum.actualiser()});

const recevoir=c=>{cours=c;dessiner();etat()};
momentum.surCours(recevoir);momentum.surMaj(majLogiciel);
momentum.demarrer().then(d=>{reg=d.reglages;couleurs();recevoir(d.cours);majLogiciel(d.maj)});
}

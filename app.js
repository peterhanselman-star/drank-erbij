/* Wat drink ik erbij? - fase 1: ingebouwde lijst. Geen build-stap, geen externe bibliotheken. */
(function () {
'use strict';

/* ---------- Kleine helpers ---------- */
function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
function norm(s) {
  s = String(s || '').toLowerCase().replace(/&/g, ' en ');
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}
var STOP = {met:1, en:1, de:1, het:1, een:1, van:1, in:1, op:1, bij:1, a:1, la:1, au:1, aux:1, uit:1, voor:1, al:1, alla:1, di:1, du:1, des:1, 'à':1};
function tokens(n) { return n.split(' ').filter(function (t) { return t && !STOP[t]; }); }
function stem(t) {
  if (t.length > 5 && /jes$/.test(t)) return t.slice(0, -3);
  if (t.length > 4 && /en$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && /s$/.test(t)) return t.slice(0, -1);
  return t;
}
/* Damerau-Levenshtein (optimal string alignment), met afkap */
function dist(a, b, max) {
  var la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  var d = [], i, j;
  for (i = 0; i <= la; i++) { d[i] = [i]; }
  for (j = 0; j <= lb; j++) { d[0][j] = j; }
  for (i = 1; i <= la; i++) {
    for (j = 1; j <= lb; j++) {
      var c = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a.charAt(i - 1) === b.charAt(j - 2) && a.charAt(i - 2) === b.charAt(j - 1)) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[la][lb];
}
function tokScore(q, c) { /* hoe goed past zoekwoord q op woord c (0..1) */
  if (q === c) return 1;
  var sq = stem(q), sc = stem(c);
  if (sq === sc) return 0.97;
  var min = Math.min(q.length, c.length);
  if (min >= 3 && (c.indexOf(q) === 0 || q.indexOf(c) === 0)) return 0.9;
  if (min >= 3 && (sc.indexOf(sq) === 0 || sq.indexOf(sc) === 0)) return 0.88;
  if (q.length >= 4 && c.indexOf(q) >= 0) return 0.75;
  if (c.length >= 4 && q.indexOf(c) >= 0) return 0.7;
  if (min >= 4) {
    var max = min <= 6 ? 1 : 2;
    var dd = Math.min(dist(q, c, max), dist(sq, sc, max));
    if (dd <= max) return 0.82 - 0.1 * (dd - 1);
  }
  return 0;
}

/* ---------- Zoeken ---------- */
var DATA = null, INDEX = [], BYID = {};
function bouwIndex() {
  INDEX = [];
  DATA.gerechten.forEach(function (g) {
    BYID[g.id] = g;
    var cands = [{ t: g.naam, naam: true }].concat(g.synoniemen.map(function (s) { return { t: s, naam: false }; }));
    var items = cands.map(function (c) {
      var n = norm(c.t), tk = tokens(n);
      return { naam: c.naam, n: n, tk: tk, cc: tk.join('') };
    });
    INDEX.push({ g: g, items: items });
  });
}
function scoreCand(it, qn, qt, qc) {
  var best = 0, cc = it.cc, bonus = it.naam ? 1 : 0, s;
  if (!cc) return 0;
  if (qc === cc) return it.naam ? 100 : 97;
  if (qc.length >= 3 && cc.indexOf(qc) === 0) best = Math.max(best, (it.naam ? 85 : 75) + (qc.length / cc.length) * 8);
  if (cc.length >= 4 && qc.indexOf(cc) === 0) best = Math.max(best, 70 + (cc.length / qc.length) * 10);
  if (qc.length >= 4 && cc.indexOf(qc) >= 0) best = Math.max(best, 66 + (qc.length / cc.length) * 10);
  if (cc.length >= 4 && qc.indexOf(cc) >= 0) best = Math.max(best, 52 + (cc.length / qc.length) * 20);
  /* een los woord uit de zoekopdracht is precies dit gerecht of ingredient (bijv. 'kip' in 'kip met honing') */
  if (cc.length >= 3 && qt.length > 1 && qt.indexOf(cc) >= 0) best = Math.max(best, (it.naam ? 58 : 55) + (qt[0] === cc ? 6 : 0));
  /* losse woorden */
  if (qt.length) {
    var sum = 0, matchedC = {};
    qt.forEach(function (q) {
      var b = 0, bi = -1;
      it.tk.forEach(function (c, i) { var v = tokScore(q, c); if (v > b) { b = v; bi = i; } });
      sum += b; if (bi >= 0 && b > 0) matchedC[bi] = Math.max(matchedC[bi] || 0, b);
    });
    var qcov = sum / qt.length;
    var ccov = 0; Object.keys(matchedC).forEach(function (k) { ccov += matchedC[k]; }); ccov = it.tk.length ? ccov / it.tk.length : 0;
    if (qcov >= 0.6) best = Math.max(best, 30 + 55 * qcov * (0.6 + 0.4 * ccov));
  }
  /* typefouten over het hele woord / de hele zin */
  if (qc.length >= 4 && cc.length >= 4) {
    var max = Math.max(1, Math.floor(Math.min(qc.length, cc.length) / 5));
    var dd = dist(qc, cc, max);
    if (dd <= max) best = Math.max(best, 95 - 8 * dd);
  }
  s = best ? best + bonus : 0;
  return Math.min(s, 99);
}
function zoek(q) {
  var qn = norm(q), qt = tokens(qn), qc = qt.join('');
  if (!qc || qc.length < 2) return [];
  var res = [];
  INDEX.forEach(function (e) {
    var b = 0;
    e.items.forEach(function (it) { var s = scoreCand(it, qn, qt, qc); if (s > b) b = s; });
    if (b >= 30) res.push({ g: e.g, score: b });
  });
  res.sort(function (a, b) { return b.score - a.score || a.g.naam.length - b.g.naam.length || (a.g.naam < b.g.naam ? -1 : 1); });
  return res;
}
var GOED = 80;   /* vanaf deze score tonen we direct het antwoord */
var MIN_ALT = 55;

/* ---------- Opslag (alleen op dit toestel) ---------- */
function lees(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function schrijf(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
var GANGEN = [['borrel', 'Borrel en hapjes'], ['soep', 'Soep'], ['voor', 'Voorgerecht'], ['hoofd', 'Hoofdgerecht'], ['kaas', 'Kaas'], ['na', 'Nagerecht']];
function gangNaam(k) { for (var i = 0; i < GANGEN.length; i++) if (GANGEN[i][0] === k) return GANGEN[i][1]; return k; }
function menu() { return lees('drankErbij.menu', []).filter(function (m) { return BYID[m.id]; }); }
function bewaarMenu(m) { schrijf('drankErbij.menu', m); telMenu(); }
function inMenu(id) { return menu().some(function (m) { return m.id === id; }); }
function telMenu() { var n = menu().length, t = document.getElementById('teller'); t.textContent = String(n); t.className = n ? 'teller' : 'teller nul'; }
function menuToevoegen(id) { var m = menu(); if (!m.some(function (x) { return x.id === id; })) { m.push({ id: id, gang: BYID[id].gang }); bewaarMenu(m); } }
function menuWeg(id) { bewaarMenu(menu().filter(function (x) { return x.id !== id; })); }
function menuGang(id, gang) { var m = menu(); m.forEach(function (x) { if (x.id === id) x.gang = gang; }); bewaarMenu(m); }

/* ---------- Weergave ---------- */
var KLEUR = {'Witte wijn':'#d9b92e','Rode wijn':'#8e1b2e','Rosé':'#e58aa3','Bubbels':'#c8b04e','Zoete wijn':'#d98c1f','Versterkte wijn':'#7a3b12','Bier':'#d6951b','Cider':'#8fb52e','Sterke drank':'#6b4a2b','Likeur':'#8c3f7d','Sake':'#4e9bb5','Alcoholvrij':'#2f8f5b','Thee':'#3d7a3a','Koffie':'#4a2e1b'};
function drankHtml(d, i, mini) {
  return '<div class="drank' + (mini ? ' mini' : '') + '" style="--kleur:' + (KLEUR[d.type] || '#999') + '">' +
    '<span class="type"><span class="nr">' + (i + 1) + '</span>' + esc(d.type) + (d.alcoholvrij ? '<span class="av">zonder alcohol</span>' : '') + '</span>' +
    '<span class="vb">' + esc(d.voorbeeld) + '</span><span class="rd">' + esc(d.reden) + '</span></div>';
}
function gerechtHtml(g) {
  var ja = inMenu(g.id);
  return '<section class="gerecht" aria-label="' + esc(g.naam) + '"><span class="cat">' + esc(g.categorie) + '</span><h2>' + esc(g.naam) + '</h2>' +
    g.top3.map(function (d, i) { return drankHtml(d, i, false); }).join('') +
    '<button class="knop ' + (ja ? 'rand' : 'groen') + '" data-menu="' + esc(g.id) + '" type="button">' + (ja ? 'In mijn menu (tik om te verwijderen)' : '+ Zet in mijn menu') + '</button></section>';
}
function altHtml(lijst) {
  return '<div class="chips">' + lijst.map(function (r) { return '<button class="chip" type="button" data-open="' + esc(r.g.id) + '">' + esc(r.g.naam) + '</button>'; }).join('') + '</div>';
}
function aiKnopHtml() {
  /* FASE 2 (nog niet actief): hier komt de knop "Vraag het de AI". Zie vraagDeAI() onderaan. */
  return '<button class="knop" id="aiknop" type="button" disabled aria-disabled="true">Vraag het de AI (komt later)</button>' +
    '<p class="tip">Deze knop doet nog niets. In een volgende versie kun je hier een gerecht laten bedenken dat niet in de lijst staat.</p>';
}
var main = document.getElementById('main');
var zoekveld = document.getElementById('zoek');
var wisknop = document.getElementById('wis');

function setTabs(actief) {
  ['zoek', 'blader', 'menu'].forEach(function (k) { document.getElementById('tab-' + k).className = (k === actief ? 'actief' : ''); });
}
function viewHome() {
  setTabs('zoek');
  var voorbeelden = ['Draadjesvlees', 'Mosterdsoep', 'Witte chocolade', 'Zalm met dillesaus', 'Spruitjes', 'Kaasplankje'];
  var n = DATA.gerechten.length;
  main.innerHTML = '<h2>Wat ga je maken?</h2><p>Typ hierboven een gerecht of een ingrediënt. Je krijgt de drie dranken die er het best bij passen, ook thee, koffie en alcoholvrij.</p>' +
    '<h3>Probeer bijvoorbeeld</h3><div class="chips">' + voorbeelden.map(function (v) { return '<button class="chip" type="button" data-zoek="' + esc(v) + '">' + esc(v) + '</button>'; }).join('') + '</div>' +
    '<button class="knop" type="button" data-nav="#/bladeren">Bladeren per soort gerecht<small>' + n + ' gerechten en ingrediënten</small></button>' +
    '<button class="knop" type="button" data-nav="#/menu">Mijn menu<small>Bekijk per gang de beste dranken op één scherm</small></button>';
}
function viewZoek(q) {
  setTabs('zoek');
  var res = zoek(q), html = '';
  var best = res[0];
  if (!best || best.score < 35) {
    html += '<div class="leeg"><h2>Niets gevonden voor "' + esc(q) + '"</h2><p>Probeer een korter woord, bijvoorbeeld "kip" in plaats van "kip met honing en tijm". Of kijk bij Bladeren.</p>';
    var alt0 = res.filter(function (r) { return r.score >= MIN_ALT - 10; }).slice(0, 3);
    if (alt0.length) html += '<h3>Misschien bedoel je:</h3>' + altHtml(alt0);
    html += '<button class="knop rand" type="button" data-nav="#/bladeren">Bladeren per soort</button></div>' + aiKnopHtml();
  } else if (best.score >= GOED) {
    html += gerechtHtml(best.g);
    var alt = res.slice(1).filter(function (r) { return r.score >= 70; }).slice(0, 3);
    if (alt.length) html += '<h3>Misschien bedoel je ook:</h3>' + altHtml(alt);
  } else {
    html += '<div class="dichtst">Dichtstbijzijnde: ' + esc(best.g.naam) + '<br><span class="tip">Je zocht "' + esc(q) + '". Klopt dit niet? Tik op een van de andere mogelijkheden.</span></div>';
    html += gerechtHtml(best.g);
    var alt2 = res.slice(1).filter(function (r) { return r.score >= MIN_ALT - 10; }).slice(0, 3);
    if (alt2.length) html += '<h3>Of bedoel je:</h3>' + altHtml(alt2);
    html += aiKnopHtml();
  }
  main.innerHTML = html;
}
function viewGerecht(id) {
  var g = BYID[id];
  if (!g) { location.hash = '#/'; return; }
  setTabs(location.hash.indexOf('#/menu') === 0 ? 'menu' : 'blader');
  main.innerHTML = '<button class="terug" type="button" data-terug="1">&larr; Terug</button>' + gerechtHtml(g);
}
function viewBladeren() {
  setTabs('blader');
  var cats = DATA.categorieen, tel = {};
  DATA.gerechten.forEach(function (g) { tel[g.categorie] = (tel[g.categorie] || 0) + 1; });
  main.innerHTML = '<h2>Bladeren</h2><p class="tip">Kies een soort:</p>' + cats.map(function (c) {
    return '<button class="knop" type="button" data-cat="' + esc(c) + '">' + esc(c) + '<small>' + tel[c] + ' gerechten</small></button>';
  }).join('');
}
function viewCategorie(c) {
  setTabs('blader');
  var lijst = DATA.gerechten.filter(function (g) { return g.categorie === c; }).sort(function (a, b) { return a.naam.localeCompare(b.naam, 'nl'); });
  main.innerHTML = '<button class="terug" type="button" data-nav="#/bladeren">&larr; Alle soorten</button><h2>' + esc(c) + '</h2>' +
    lijst.map(function (g) { return '<button class="knop" type="button" data-open="' + esc(g.id) + '">' + esc(g.naam) + '</button>'; }).join('');
}
function menuTekst() {
  var m = menu(), out = ['Mijn menu - Wat drink ik erbij?'];
  GANGEN.forEach(function (gg) {
    var items = m.filter(function (x) { return x.gang === gg[0]; });
    if (!items.length) return;
    out.push('', gg[1].toUpperCase());
    items.forEach(function (x) {
      var g = BYID[x.id]; out.push(g.naam);
      g.top3.forEach(function (d, i) { out.push('  ' + (i + 1) + '. ' + d.voorbeeld + ' - ' + d.reden); });
    });
  });
  return out.join('\n');
}
function viewMenu() {
  setTabs('menu'); telMenu();
  var m = menu(), html = '<h2>Mijn menu</h2>';
  if (!m.length) {
    main.innerHTML = html + '<div class="leeg"><p>Je menu is nog leeg.</p><p>Zoek een gerecht en tik op "+ Zet in mijn menu". Dan zie je hier per gang de drie beste dranken.</p></div><button class="knop accent" type="button" data-nav="#/">Gerecht zoeken</button>';
    return;
  }
  GANGEN.forEach(function (gg) {
    var items = m.filter(function (x) { return x.gang === gg[0]; });
    if (!items.length) return;
    html += '<div class="gang"><h2>' + esc(gg[1]) + '</h2>';
    items.forEach(function (x) {
      var g = BYID[x.id];
      html += '<div class="menuitem"><h3>' + esc(g.naam) + '</h3>' + g.top3.map(function (d, i) { return drankHtml(d, i, true); }).join('') +
        '<div class="rij"><select data-gang="' + esc(g.id) + '" aria-label="Gang voor ' + esc(g.naam) + '">' +
        GANGEN.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === x.gang ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
        '</select><button type="button" data-weg="' + esc(g.id) + '">Haal weg</button></div></div>';
    });
    html += '</div>';
  });
  html += '<button class="knop accent" type="button" data-deel="1">Menu delen of kopiëren</button><button class="knop rand" type="button" data-leeg="1">Menu leegmaken</button>';
  main.innerHTML = html;
}
function viewOpties() {
  setTabs('');
  var t = lees('drankErbij.tekst', 'groot');
  function b(k, l) { return '<button type="button" data-maat="' + k + '" class="' + (t === k ? 'aan' : '') + '">' + l + '</button>'; }
  main.innerHTML = '<button class="terug" type="button" data-nav="#/">&larr; Terug</button><h2>Opties</h2><h3>Lettergrootte</h3><div class="maat">' + b('groot', 'Groot') + b('extra', 'Extra groot') + b('enorm', 'Enorm') + '</div>' +
    '<h3>Vraag het de AI (komt later)</h3><p class="tip">In een volgende versie vul je hier je eigen AI-sleutel in. Die blijft alleen op dit toestel staan en komt nooit in de app zelf.</p>' +
    '<input class="uit" type="text" disabled value="Nog niet beschikbaar" aria-label="AI-sleutel, nog niet beschikbaar">' +
    '<h3>Over deze app</h3><p class="tip">' + DATA.gerechten.length + ' gerechten en ingrediënten. De adviezen zijn algemene sommelierregels en bedoeld als inspiratie, niet als wet.</p>';
}

/* ---------- Routes ---------- */
function route() {
  var h = location.hash || '#/', p = h.split('/');
  if (!DATA) return;
  if (p[1] === 'zoek' && p[2]) { var q = decodeURIComponent(p.slice(2).join('/')); if (zoekveld.value !== q) zoekveld.value = q; wisknop.className = 'wis aan'; viewZoek(q); }
  else if (p[1] === 'gerecht') { viewGerecht(decodeURIComponent(p[2] || '')); }
  else if (p[1] === 'bladeren' && p[2]) { viewCategorie(decodeURIComponent(p[2])); }
  else if (p[1] === 'bladeren') { viewBladeren(); }
  else if (p[1] === 'menu' && p[2] === 'gerecht') { viewGerecht(decodeURIComponent(p[3] || '')); }
  else if (p[1] === 'menu') { viewMenu(); }
  else if (p[1] === 'opties') { viewOpties(); }
  else { if (zoekveld.value) { zoekveld.value = ''; } wisknop.className = 'wis'; viewHome(); }
  if (p[1] !== 'zoek') { if (zoekveld.value && p[1] !== 'gerecht') { zoekveld.value = ''; } wisknop.className = zoekveld.value ? 'wis aan' : 'wis'; }
  window.scrollTo(0, 0);
}
var timer = null;
function bijTypen() {
  var v = zoekveld.value;
  wisknop.className = v ? 'wis aan' : 'wis';
  clearTimeout(timer);
  timer = setTimeout(function () {
    var nieuw = v.trim() ? '#/zoek/' + encodeURIComponent(v.trim()) : '#/';
    if (location.hash !== nieuw) { try { history.replaceState(null, '', nieuw); } catch (e) { location.hash = nieuw; } }
    if (v.trim()) { viewZoek(v.trim()); window.scrollTo(0, 0); } else { viewHome(); }
  }, 120);
}
zoekveld.addEventListener('input', bijTypen);
zoekveld.addEventListener('keydown', function (e) { if (e.key === 'Enter') { zoekveld.blur(); } });
wisknop.addEventListener('click', function () { zoekveld.value = ''; wisknop.className = 'wis'; try { history.replaceState(null, '', '#/'); } catch (e) {} viewHome(); zoekveld.focus(); });
document.getElementById('optiesknop').addEventListener('click', function () { location.hash = '#/opties'; });
window.addEventListener('hashchange', route);

main.addEventListener('click', function (e) {
  var t = e.target; while (t && t !== main && !(t.getAttribute && (t.hasAttribute('data-menu') || t.hasAttribute('data-open') || t.hasAttribute('data-zoek') || t.hasAttribute('data-nav') || t.hasAttribute('data-cat') || t.hasAttribute('data-terug') || t.hasAttribute('data-weg') || t.hasAttribute('data-deel') || t.hasAttribute('data-leeg') || t.hasAttribute('data-maat')))) t = t.parentNode;
  if (!t || t === main) return;
  var a = function (k) { return t.getAttribute(k); };
  if (t.hasAttribute('data-menu')) {
    var id = a('data-menu'); if (inMenu(id)) menuWeg(id); else menuToevoegen(id);
    var sec = t.parentNode; var tmp = document.createElement('div'); tmp.innerHTML = gerechtHtml(BYID[id]); sec.parentNode.replaceChild(tmp.firstChild, sec);
  } else if (t.hasAttribute('data-open')) { location.hash = (location.hash.indexOf('#/menu') === 0 ? '#/menu/gerecht/' : '#/gerecht/') + encodeURIComponent(a('data-open')); }
  else if (t.hasAttribute('data-zoek')) { zoekveld.value = a('data-zoek'); location.hash = '#/zoek/' + encodeURIComponent(a('data-zoek')); }
  else if (t.hasAttribute('data-nav')) { location.hash = a('data-nav'); }
  else if (t.hasAttribute('data-cat')) { location.hash = '#/bladeren/' + encodeURIComponent(a('data-cat')); }
  else if (t.hasAttribute('data-terug')) { history.length > 1 ? history.back() : (location.hash = '#/'); }
  else if (t.hasAttribute('data-weg')) { menuWeg(a('data-weg')); viewMenu(); }
  else if (t.hasAttribute('data-leeg')) { if (confirm('Weet je zeker dat je het hele menu wilt leegmaken?')) { bewaarMenu([]); viewMenu(); } }
  else if (t.hasAttribute('data-deel')) {
    var tekst = menuTekst();
    if (navigator.share) { navigator.share({ title: 'Mijn menu', text: tekst }).catch(function () {}); }
    else if (navigator.clipboard) { navigator.clipboard.writeText(tekst).then(function () { alert('Het menu is gekopieerd.'); }, function () { alert(tekst); }); }
    else { alert(tekst); }
  } else if (t.hasAttribute('data-maat')) {
    var k = a('data-maat'); schrijf('drankErbij.tekst', k); document.documentElement.className = k === 'groot' ? '' : 'ts-' + k; viewOpties();
  }
});
main.addEventListener('change', function (e) { var t = e.target; if (t && t.hasAttribute && t.hasAttribute('data-gang')) { menuGang(t.getAttribute('data-gang'), t.value); viewMenu(); } });

/* ---------- FASE 2: "Vraag het de AI" (nog niet actief) ----------
   Hier komt later de AI-aanroep. Plan:
   - De API-sleutel voert Peter zelf in op het Opties-scherm en staat alleen in localStorage op zijn toestel
     (sleutelnaam bijvoorbeeld 'drankErbij.aiSleutel'). De sleutel staat NOOIT in de code of in data.json.
   - vraagDeAI(vraag) stuurt de vraag + de regels (top 3, variatie, ook alcoholvrij/thee/koffie, geen prijzen of merken)
     naar de AI-dienst en geeft hetzelfde formaat terug als een gerecht in data.json: { naam, top3: [{type, voorbeeld, reden, alcoholvrij}] }.
   - De knop #aiknop wordt dan actief (disabled weghalen in aiKnopHtml()) en laat het antwoord met gerechtHtml() zien. */
function vraagDeAI(vraag) { return Promise.reject(new Error('Nog niet beschikbaar (fase 2): ' + vraag)); }

/* ---------- Starten ---------- */
window.DrankErbij = { zoek: function (q) { return zoek(q).map(function (r) { return { naam: r.g.naam, score: Math.round(r.score * 10) / 10 }; }); }, data: function () { return DATA; }, route: route };
fetch('data.json').then(function (r) { return r.json(); }).then(function (d) {
  DATA = d; bouwIndex(); telMenu(); route(); window.DrankErbijKlaar = true;
}).catch(function () { main.innerHTML = '<div class="leeg"><h2>Er ging iets mis</h2><p>De lijst met gerechten kon niet worden geladen. Sluit de app en open hem opnieuw.</p></div>'; });
if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); }); }
})();

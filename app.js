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
/* Exact gelijk: zelfde tekst na normaliseren (kleine letters, geen accenten), ook zonder spaties/streepjes ("mosterd soep" = "mosterdsoep"). */
function exactGelijk(a, b) { return a === b || a.replace(/ /g, '') === b.replace(/ /g, ''); }
function zoek(q) {
  var qn = norm(q), qt = tokens(qn), qc = qt.join('');
  if (!qc || qc.length < 2) return [];
  var res = [];
  INDEX.forEach(function (e) {
    var b = 0;
    e.items.forEach(function (it) { var s = scoreCand(it, qn, qt, qc); if (s > b) b = s; });
    if (b >= 30) res.push({ g: e.g, score: b, exact: e.items.some(function (it) { return exactGelijk(it.n, qn); }) });
  });
  res.sort(function (a, b) { return (b.exact ? 1 : 0) - (a.exact ? 1 : 0) || b.score - a.score || a.g.naam.length - b.g.naam.length || (a.g.naam < b.g.naam ? -1 : 1); });
  return res;
}

/* ---------- v6: algemene woorden ("Bedoel je…?") en strengere typefouten ---------- */
var NAAMGROEPEN = { ei: ['ei', 'eieren', 'eitje', 'eitjes', 'eier'], eieren: ['ei', 'eieren', 'eitje', 'eitjes', 'eier'] };
/* Komt het zoekwoord voor in dit woord? Als heel woord, als begin van een samenstelling (rijstebrij)
   of als einde (kalfslever), en bij verkleinwoorden (levertjes). Nooit midden in een woord (selderijstengels). */
function woordPast(t, vormen) {
  for (var i = 0; i < vormen.length; i++) {
    var w = vormen[i];
    if (t === w || stem(t) === stem(w)) return true;
    if (w.length >= 4 && t.length > w.length) {
      if (t.indexOf(w) === 0) return true;
      if (t.slice(-w.length) === w) return true;
      if (w.length >= 5) {
        var staart = ['tje', 'tjes', 'je', 'jes', 'pje', 'pjes', 'kje', 'kjes'];
        for (var k = 0; k < staart.length; k++) if (t.slice(-(w.length + staart[k].length)) === w + staart[k]) return true;
      }
    }
  }
  return false;
}
function vormenVan(w) { return NAAMGROEPEN[w] || [w]; }
function naamHeeftWoord(e, vormen) {
  /* v6: alleen de naam van het gerecht telt; synoniemen zijn vaak bijgerechten ("ham en kaas") en geven rare keuzes */
  var tk = e.items[0].n.split(' ');
  for (var j = 0; j < tk.length; j++) if (woordPast(tk[j], vormen)) return true;
  /* synoniemen alleen als het zoekwoord vooraan staat ("spaghetti carbonara"), niet als bijgerecht ("ham en kaas") */
  for (var i = 1; i < e.items.length; i++) {
    var stk = e.items[i].n.split(' ');
    if (woordPast(stk[0], vormen)) return true;
    /* of het zoekwoord staat als heel woord in een synoniem ("gebakken rijst", "sushi rijst") */
    for (var j2 = 1; j2 < stk.length; j2++) for (var v = 0; v < vormen.length; v++) if (stk[j2] === vormen[v] || stem(stk[j2]) === stem(vormen[v])) return true;
  }
  return false;
}
var ALGEMEEN = { spaghetti:1, risotto:1, zalm:1, ei:1, eieren:1, rijst:1, gevogelte:1, lever:1 };
var GEVOGELTE = ['kip', 'kippen', 'kalkoen', 'eend', 'eenden', 'gans', 'ganzen', 'fazant', 'patrijs', 'parelhoen', 'kwartel', 'gevogelte', 'poule', 'poulet', 'haan', 'piepkuiken', 'kuiken'];
function isGevogelte(e) {
  if (e.g.id === 'foie-gras' || e.g.id === 'eendenlever') return false; /* lever, geen gevogelte als gerecht */
  var tk = e.items[0].n.split(' ');
  for (var j = 0; j < tk.length; j++) for (var i = 0; i < GEVOGELTE.length; i++) if (tk[j] === GEVOGELTE[i] || (GEVOGELTE[i].length >= 5 && tk[j].indexOf(GEVOGELTE[i]) === 0)) return true;
  return false;
}
function exacteNaam(qn) {
  for (var i = 0; i < INDEX.length; i++) if (exactGelijk(INDEX[i].items[0].n, qn)) return INDEX[i].g;
  return null;
}
/* Geeft een lijst gerechten als de zoekopdracht een algemeen woord is dat bij meerdere gerechten hoort, anders null. */
function keuzeLijst(q) {
  var qn = norm(q), qt = tokens(qn);
  if (qt.length !== 1 || qt[0].length < 2) return null;
  if (exacteNaam(qn)) return null;
  /* Alleen deze algemene woorden geven een keuzelijst; andere zoekopdrachten werken zoals in v5. */
  if (!ALGEMEEN[qt[0]]) return null;
  var w = qt[0], uit = [];
  if (w === 'gevogelte') {
    INDEX.forEach(function (e) { if (isGevogelte(e) && e.g.categorie !== 'Smaken & kruiden') uit.push(e.g); });
  } else {
    var vormen = vormenVan(w);
    INDEX.forEach(function (e) { if (naamHeeftWoord(e, vormen) && e.g.categorie !== 'Smaken & kruiden') uit.push(e.g); });
  }
  if (uit.length < 2) return null;
  uit.sort(function (a, b) { return a.naam.localeCompare(b.naam, 'nl'); });
  return uit;
}
/* Typefoutcontrole: een zoekwoord moet echt op een woord van het gerecht lijken.
   Gelijk, zelfde stam, begin van een woord (kip -> kippen), of een kleine typefout bij woorden van minstens 4 letters
   met dezelfde beginletter. Zo wordt "rijst" nooit "rijstebrij" via een ander gerecht? zie rapport: begin van woord mag,
   maar een kort woord dat alleen het begin van een langer zoekwoord is (sla in slakken) telt niet. */
function woordLijkt(q, c) {
  if (q === c || stem(q) === stem(c)) return true;
  if (q.length >= 3 && c.length > q.length && c.indexOf(q) === 0) return true;
  if (c.length >= 4 && q.length > c.length && q.indexOf(c) === 0 && c.length >= q.length - 2) return true;
  if (q.indexOf(c) >= 0 && c.length >= 5 && q.length - c.length <= 3) return true;
  if (c.indexOf(q) >= 0 && q.length >= 5) return true;
  var min = Math.min(q.length, c.length);
  if (min >= 4 && q.charAt(0) === c.charAt(0)) {
    var max = min <= 6 ? 1 : 2;
    if (Math.min(dist(q, c, max), dist(stem(q), stem(c), max)) <= max) return true;
  }
  return false;
}
function lijktErop(q, g) {
  var qt = tokens(norm(q));
  if (!qt.length) return false;
  var e = null;
  for (var i = 0; i < INDEX.length; i++) if (INDEX[i].g === g) { e = INDEX[i]; break; }
  if (!e) return false;
  return qt.some(function (t) {
    return e.items.some(function (it) {
      if (it.n.replace(/ /g, '').indexOf(t) >= 0 && t.length >= 4) return true;
      return it.n.split(' ').some(function (c) { return c && woordLijkt(t, c); });
    });
  });
}
/* Typefout in een algemeen woord ("risoto", "speghetti"): zelfde keuzelijst als het goede woord. */
function keuzeLijstTypefout(q) {
  var qt = tokens(norm(q));
  if (qt.length !== 1 || qt[0].length < 5) return null;
  var w = qt[0];
  if (exacteNaam(norm(q))) return null;
  for (var woord in ALGEMEEN) {
    if (woord === w || woord.length < 5 || woord.charAt(0) !== w.charAt(0)) continue;
    if (dist(w, woord, 1) <= 1) return keuzeLijst(woord);
  }
  return null;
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
    jouwErvaringHtml(ervaringenVoorGerecht(g.id)) +
    g.top3.map(function (d, i) { return drankHtml(d, i, false); }).join('') +
    '<button class="knop ' + (ja ? 'rand' : 'groen') + '" data-menu="' + esc(g.id) + '" type="button">' + (ja ? 'In mijn menu (tik om te verwijderen)' : '+ Zet in mijn menu') + '</button>' +
    '<button class="knop ervknop" type="button" data-ervnieuw-id="' + esc(g.id) + '">Mijn ervaring toevoegen</button>' + kloptNietKnop() + '</section>';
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
  ['zoek', 'blader', 'menu', 'ervaring'].forEach(function (k) { document.getElementById('tab-' + k).className = (k === actief ? 'actief' : ''); });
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
  var eigen = zoekEigen(q), ebest = eigen[0];
  /* Eigen gerechten (niet in de lijst) met een goede match eerst tonen */
  var lijstExact = !!(best && best.exact);
  var eigenGoed = eigen.filter(function (r) {
    if (r.exact && !lijstExact) return true;            /* eigen gerecht met exact dezelfde naam wint van een vage lijstmatch */
    if (lijstExact && !r.exact) return false;           /* exacte lijstmatch wint van een vage eigen match */
    return r.score >= GOED && (!best || r.score >= best.score || best.score < GOED);
  });
  if (eigenGoed.length && (!best || best.score < GOED) && !lijstExact) { eigenGoed.slice(0, 3).forEach(function (r) { html += eigenGerechtHtml(r.eigen); }); main.innerHTML = html; toonMeldBevestiging(); return; }
  eigenGoed.slice(0, 3).forEach(function (r) { html += eigenGerechtHtml(r.eigen); });
  /* v6: eerst ongerelateerde (typefout)treffers weggooien */
  res = res.filter(function (r) { return r.exact || lijktErop(q, r.g); });
  best = res[0];
  var keuze = keuzeLijst(q) || keuzeLijstTypefout(q);
  if (keuze) {
    html += '<div class="keuzelijst"><h2>Bedoel je…?</h2><p class="tip">Je zocht "' + esc(q) + '". Tik op het gerecht dat je bedoelt.</p>' +
      keuze.map(function (g) { return '<button class="knop keuzeknop" type="button" data-open="' + esc(g.id) + '">' + esc(g.naam) + '</button>'; }).join('') + '</div>' +
      kloptNietKnop();
    main.innerHTML = html;
    return;
  }
  if (!best || best.score < 35) {
    if (eigenGoed.length) { main.innerHTML = html; return; }
    if (ebest && ebest.score >= MIN_ALT) {
      html += '<div class="dichtst">Dichtstbijzijnde eigen gerecht: ' + esc(ebest.eigen.naam) + '</div>' + eigenGerechtHtml(ebest.eigen) + toevoegEigenKnop(q) + kloptNietKnop();
      main.innerHTML = html;
      return;
    }
    html += '<div class="leeg"><h2>Niets gevonden voor "' + esc(q) + '"</h2><p>Probeer een korter woord, bijvoorbeeld "kip" in plaats van "kip met honing en tijm". Of kijk bij Bladeren.</p>';
    var alt0 = res.filter(function (r) { return r.score >= MIN_ALT - 10; }).slice(0, 3);
    if (alt0.length) html += '<h3>Misschien bedoel je:</h3>' + altHtml(alt0);
    html += '<button class="knop rand" type="button" data-nav="#/bladeren">Bladeren per soort</button></div>' + toevoegEigenKnop(q) + kloptNietKnop() + aiKnopHtml();
  } else if (best.score >= GOED) {
    html += gerechtHtml(best.g);
    var alt = res.slice(1).filter(function (r) { return r.score >= 70; }).slice(0, 3);
    if (alt.length) html += '<h3>Misschien bedoel je ook:</h3>' + altHtml(alt);
  } else {
    html += '<div class="dichtst">Dichtstbijzijnde: ' + esc(best.g.naam) + '<br><span class="tip">Je zocht "' + esc(q) + '". Klopt dit niet? Tik op een van de andere mogelijkheden.</span></div>';
    if (!eigenGoed.length && ebest && ebest.score >= MIN_ALT) html += eigenGerechtHtml(ebest.eigen);
    html += gerechtHtml(best.g);
    var alt2 = res.slice(1).filter(function (r) { return r.score >= MIN_ALT - 10; }).slice(0, 3);
    if (alt2.length) html += '<h3>Of bedoel je:</h3>' + altHtml(alt2);
    html += toevoegEigenKnop(q) + kloptNietKnop() + aiKnopHtml();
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
      ervaringenVoorGerecht(g.id).filter(function (e) { return e.oordeel === 'lekker'; }).forEach(function (e) { out.push('  Jouw ervaring: lekker met ' + e.drank); });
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
      var lekker = ervaringenVoorGerecht(g.id).filter(function (e) { return e.oordeel === 'lekker'; });
      var lekkerHtml = lekker.length ? '<div class="menulekker"><strong>👍 Jouw ervaring: lekker met</strong>' + lekker.map(function (e) { return '<div>' + esc(e.drank) + (e.notitie ? ' <span class="tip">(' + esc(e.notitie) + ')</span>' : '') + '</div>'; }).join('') + '</div>' : '';
      html += '<div class="menuitem"><h3>' + esc(g.naam) + '</h3>' + lekkerHtml + g.top3.map(function (d, i) { return drankHtml(d, i, true); }).join('') +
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
    '<h3>Mijn ervaringen bewaren</h3><p class="tip">Je ervaringen staan alleen op dit toestel. Bewaar ze af en toe, dan raken ze niet kwijt.</p>' + backupKnoppenHtml() +
    meldingenSectieHtml() +
    '<h3>Over deze app</h3><p class="tip">' + DATA.gerechten.length + ' gerechten en ingrediënten. De adviezen zijn algemene sommelierregels en bedoeld als inspiratie, niet als wet.</p>';
}


/* ===== v2: eigen smaakervaringen ===== */
var EK = 'drankErbij.ervaringen';
var OORDEEL = {
  lekker: { label: 'Lekker', icoon: '👍', kleur: '#1f6b3f', bg: '#e3f3e8' },
  gaatwel: { label: 'Gaat wel', icoon: '👌', kleur: '#8a5a00', bg: '#fff1d6' },
  nietlekker: { label: 'Niet lekker', icoon: '👎', kleur: '#a3241c', bg: '#fbe3e1' }
};
var OORDEEL_VOLGORDE = ['lekker', 'gaatwel', 'nietlekker'];
function ervaringen() {
  var l = lees(EK, []);
  return Array.isArray(l) ? l.filter(function (e) { return e && typeof e.gerecht === 'string' && typeof e.drank === 'string' && OORDEEL[e.oordeel]; }) : [];
}
function bewaarErvaringen(l) { schrijf(EK, l); }
function nieuwId() { return 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function vandaag() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
var MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
function datumTekst(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return '';
  return (+m[3]) + ' ' + MAANDEN[+m[2] - 1] + ' ' + m[1];
}
/* v3: koppelen alleen bij een exacte (genormaliseerde) naam of synoniem van een gerecht uit de lijst.
   Eerst een exacte NAAM, pas daarna een exact synoniem. Geen vage of gedeeltelijke koppeling. */
function vindLijstGerecht(naam) {
  var n = norm(naam);
  if (!n) return null;
  var i, j, g;
  for (i = 0; i < DATA.gerechten.length; i++) { if (exactGelijk(norm(DATA.gerechten[i].naam), n)) return DATA.gerechten[i]; }
  for (i = 0; i < DATA.gerechten.length; i++) {
    g = DATA.gerechten[i];
    for (j = 0; j < g.synoniemen.length; j++) { if (exactGelijk(norm(g.synoniemen[j]), n)) return g; }
  }
  return null;
}
/* De koppeling volgt altijd uit de getypte naam. Een eerder opgeslagen gerechtId telt alleen als de getypte naam
   nog bij dat gerecht hoort (exacte naam of synoniem). Zo wordt een oude, verkeerde koppeling vanzelf opnieuw beoordeeld,
   zonder de opgeslagen gegevens te wijzigen. */
function ervaringLijstId(e) {
  var g = vindLijstGerecht(e.gerecht);
  if (g) return g.id;
  return null;
}
function ervaringenVoorGerecht(id) {
  return ervaringen().filter(function (e) { return ervaringLijstId(e) === id; }).sort(nieuwsteEerst);
}
function nieuwsteEerst(a, b) { return String(b.datum || '').localeCompare(String(a.datum || '')) || (b.gewijzigd || 0) - (a.gewijzigd || 0) || (b.gemaakt || 0) - (a.gemaakt || 0); }
/* Eigen gerechten: ervaringen waarvan het gerecht niet in de lijst staat, gegroepeerd op naam. */
function eigenGroepen() {
  var groepen = {}, volgorde = [];
  ervaringen().forEach(function (e) {
    if (ervaringLijstId(e)) return;
    var k = norm(e.gerecht);
    if (!k) return;
    if (!groepen[k]) { groepen[k] = { sleutel: k, naam: e.gerecht, ervaringen: [] }; volgorde.push(k); }
    groepen[k].ervaringen.push(e);
  });
  return volgorde.map(function (k) { return groepen[k]; });
}
function zoekEigen(q) {
  var qn = norm(q), qt = tokens(qn), qc = qt.join('');
  if (!qc || qc.length < 2) return [];
  var res = [];
  eigenGroepen().forEach(function (gr) {
    var n = norm(gr.naam), tk = tokens(n);
    var s = scoreCand({ naam: true, n: n, tk: tk, cc: tk.join('') }, qn, qt, qc);
    if (s >= 30) res.push({ eigen: gr, score: s, exact: exactGelijk(n, qn) });
  });
  res.sort(function (a, b) { return (b.exact ? 1 : 0) - (a.exact ? 1 : 0) || b.score - a.score; });
  return res;
}
function oordeelBadge(o) { var x = OORDEEL[o]; return '<span class="oordeel o-' + o + '"><span aria-hidden="true">' + x.icoon + '</span> ' + esc(x.label) + '</span>'; }
function ervaringRijHtml(e, toonGerecht) {
  return '<div class="erv o-' + e.oordeel + '" data-bewerk="' + esc(e.id) + '" role="button" tabindex="0">' +
    (toonGerecht ? '<div class="ervgerecht">' + esc(e.gerecht) + '</div>' : '') +
    '<div class="ervdrank">' + esc(e.drank) + '</div>' + oordeelBadge(e.oordeel) +
    (e.notitie ? '<div class="ervnotitie">' + esc(e.notitie) + '</div>' : '') +
    '<div class="ervdatum">' + esc(datumTekst(e.datum)) + '</div>' +
    '<div class="ervknoppen"><button type="button" class="klein" data-bewerk="' + esc(e.id) + '">Wijzig</button><button type="button" class="klein weg" data-ervweg="' + esc(e.id) + '">Verwijder</button></div></div>';
}
function jouwErvaringHtml(lijst, titel) {
  if (!lijst.length) return '';
  return '<section class="jouwerv" aria-label="Jouw ervaring"><h3 class="jouwkop">' + esc(titel || 'Jouw ervaring') + '</h3>' +
    lijst.map(function (e) { return ervaringRijHtml(e, false); }).join('') + '</section>';
}
function eigenGerechtHtml(gr) {
  return '<section class="gerecht eigen" aria-label="' + esc(gr.naam) + '"><span class="cat eigen">Eigen gerecht</span><h2>' + esc(gr.naam) + '</h2>' +
    jouwErvaringHtml(gr.ervaringen.slice().sort(nieuwsteEerst)) +
    '<p class="tip">Dit gerecht staat niet in de lijst van de app. Je eigen ervaringen staan hierboven.</p>' +
    '<button class="knop accent" type="button" data-ervnieuw-naam="' + esc(gr.naam) + '">Mijn ervaring toevoegen</button>' + kloptNietKnop() + '</section>';
}
function toevoegEigenKnop(q) {
  return '<button class="knop accent" type="button" data-ervnieuw-naam="' + esc(q) + '">Mijn ervaring toevoegen voor "' + esc(q) + '"</button>';
}

/* Formulier */
var FORM = null; /* { id, gerecht, gerechtId, drank, oordeel, notitie, terug } */
function formHtml() {
  var f = FORM;
  return '<button class="terug" type="button" data-annuleer="1">&larr; Annuleren</button><h2>' + (f.id ? 'Ervaring wijzigen' : 'Mijn ervaring toevoegen') + '</h2>' +
    '<form id="ervform" autocomplete="off">' +
    '<label class="veld"><span>Gerecht</span><input id="f-gerecht" type="text" maxlength="80" value="' + esc(f.gerecht) + '" placeholder="bijvoorbeeld spruitjes"><small class="tip">Je kunt deze naam zelf aanpassen.</small></label>' +
    '<label class="veld"><span>Drank</span><input id="f-drank" type="text" maxlength="80" value="' + esc(f.drank) + '" placeholder="bijvoorbeeld bier"></label>' +
    '<div class="veld"><span id="lbl-oordeel">Hoe was het?</span><div class="oordelen" role="group" aria-labelledby="lbl-oordeel">' +
    OORDEEL_VOLGORDE.map(function (o) {
      var x = OORDEEL[o];
      return '<button type="button" class="oordknop o-' + o + (f.oordeel === o ? ' aan' : '') + '" data-oordeel="' + o + '" aria-pressed="' + (f.oordeel === o) + '"><span class="ico" aria-hidden="true">' + x.icoon + '</span>' + esc(x.label) + '</button>';
    }).join('') + '</div></div>' +
    '<label class="veld"><span>Notitie (mag leeg blijven)</span><textarea id="f-notitie" maxlength="300" rows="3" placeholder="bijvoorbeeld: lekker bij spruitjes met spekjes">' + esc(f.notitie) + '</textarea></label>' +
    '<p class="tip">Datum: ' + esc(datumTekst(f.datum)) + (f.id ? '' : ' (vandaag)') + '</p>' +
    '<p class="fout" id="f-fout" role="alert"></p>' +
    '<button class="knop groen" type="button" data-bewaar="1">Opslaan</button>' +
    '<button class="knop rand" type="button" data-annuleer="1">Annuleren</button>' +
    (f.id ? '<button class="knop" type="button" data-ervweg="' + esc(f.id) + '" style="text-align:center;border-color:#a33;color:#a33">Deze ervaring verwijderen</button>' : '') +
    '</form>';
}
function leesForm() {
  if (!FORM) return;
  var g = document.getElementById('f-gerecht'), d = document.getElementById('f-drank'), n = document.getElementById('f-notitie');
  if (g) FORM.gerecht = g.value;
  if (d) FORM.drank = d.value;
  if (n) FORM.notitie = n.value;
}
function terugNaForm() {
  var t = (FORM && FORM.terug) || '#/ervaringen';
  FORM = null;
  if (location.hash === t) route(); else location.hash = t;
}
function startForm(opties) {
  var terug = location.hash || '#/';
  if (terug.indexOf('#/ervaring') === 0) terug = '#/ervaringen';
  FORM = { id: null, gerecht: opties.gerecht || '', gerechtId: opties.gerechtId || null, drank: '', oordeel: '', notitie: '', datum: vandaag(), terug: terug };
  if (opties.id) {
    var e = ervaringen().filter(function (x) { return x.id === opties.id; })[0];
    if (!e) { FORM = null; location.hash = '#/ervaringen'; return; }
    FORM.id = e.id; FORM.gerecht = e.gerecht; FORM.gerechtId = e.gerechtId || null; FORM.drank = e.drank; FORM.oordeel = e.oordeel; FORM.notitie = e.notitie || ''; FORM.datum = e.datum;
  }
  if (location.hash === '#/ervaring') route(); else location.hash = '#/ervaring';
}
function bewaarForm() {
  leesForm();
  var f = FORM, fout = '';
  var gerecht = f.gerecht.trim(), drank = f.drank.trim();
  if (!gerecht) fout = 'Vul in welk gerecht het was.';
  else if (!drank) fout = 'Vul in welke drank je erbij dronk.';
  else if (!OORDEEL[f.oordeel]) fout = 'Kies hoe het was: Lekker, Gaat wel of Niet lekker.';
  if (fout) { document.getElementById('f-fout').textContent = fout; return; }
  var lijst = ervaringen();
  var gekoppeld = vindLijstGerecht(gerecht);
  var gerechtId = gekoppeld ? gekoppeld.id : null;
  if (f.id) {
    lijst.forEach(function (e) {
      if (e.id === f.id) { e.gerecht = gerecht; e.gerechtId = gerechtId; e.drank = drank; e.oordeel = f.oordeel; e.notitie = f.notitie.trim(); e.gewijzigd = Date.now(); }
    });
  } else {
    lijst.push({ id: nieuwId(), gerecht: gerecht, gerechtId: gerechtId, drank: drank, oordeel: f.oordeel, notitie: f.notitie.trim(), datum: f.datum || vandaag(), gemaakt: Date.now() });
  }
  bewaarErvaringen(lijst);
  terugNaForm();
}
function verwijderErvaring(id) {
  var e = ervaringen().filter(function (x) { return x.id === id; })[0];
  if (!e) return false;
  if (!confirm('Deze ervaring verwijderen?\n\n' + e.gerecht + ' met ' + e.drank)) return false;
  bewaarErvaringen(ervaringen().filter(function (x) { return x.id !== id; }));
  return true;
}
function viewForm() {
  setTabs('');
  if (!FORM) { location.hash = '#/ervaringen'; return; }
  main.innerHTML = formHtml();
}

/* Mijn ervaringen (lijst) */
var FILTER = 'alle';
function viewErvaringen() {
  setTabs('ervaring');
  var alle = ervaringen();
  var html = '<h2>Mijn ervaringen</h2>';
  html += '<button class="knop accent" type="button" data-ervnieuw-naam="">+ Nieuwe ervaring toevoegen</button>';
  if (!alle.length) {
    html += '<div class="leeg"><p>Je hebt nog geen ervaringen opgeschreven.</p><p>Zoek een gerecht en tik op "Mijn ervaring toevoegen", of gebruik de knop hierboven.</p></div>';
  } else {
    var tel = { alle: alle.length, lekker: 0, gaatwel: 0, nietlekker: 0 };
    alle.forEach(function (e) { tel[e.oordeel]++; });
    html += '<div class="filters" role="group" aria-label="Filter op oordeel">' + [['alle', 'Alle']].concat(OORDEEL_VOLGORDE.map(function (o) { return [o, OORDEEL[o].icoon + ' ' + OORDEEL[o].label]; })).map(function (f) {
      return '<button type="button" class="filter' + (FILTER === f[0] ? ' aan' : '') + (f[0] !== 'alle' ? ' o-' + f[0] : '') + '" data-filter="' + f[0] + '" aria-pressed="' + (FILTER === f[0]) + '">' + esc(f[1]) + ' (' + tel[f[0]] + ')</button>';
    }).join('') + '</div>';
    var lijst = alle.filter(function (e) { return FILTER === 'alle' || e.oordeel === FILTER; });
    if (!lijst.length) html += '<div class="leeg"><p>Geen ervaringen met dit oordeel.</p></div>';
    var groepen = {};
    lijst.forEach(function (e) {
      var lid = ervaringLijstId(e);
      var naam = lid ? BYID[lid].naam : e.gerecht;
      var k = lid ? 'id:' + lid : 'eigen:' + norm(e.gerecht);
      if (!groepen[k]) groepen[k] = { naam: naam, eigen: !lid, items: [] };
      groepen[k].items.push(e);
    });
    Object.keys(groepen).map(function (k) { return groepen[k]; }).sort(function (a, b) { return a.naam.localeCompare(b.naam, 'nl', { sensitivity: 'base' }); }).forEach(function (gr) {
      html += '<div class="ervgroep"><h3 class="groepkop">' + esc(gr.naam) + (gr.eigen ? ' <span class="cat eigen">eigen gerecht</span>' : '') + '</h3>' +
        gr.items.sort(nieuwsteEerst).map(function (e) { return ervaringRijHtml(e, norm(e.gerecht) !== norm(gr.naam)); }).join('') + '</div>';
    });
  }
  html += '<h3>Bewaren en terugzetten</h3>' + backupKnoppenHtml();
  main.innerHTML = html;
}

/* Bewaren / terugzetten */
function backupKnoppenHtml() {
  return '<button class="knop accent" type="button" data-bewaarbestand="1">Bewaar mijn ervaringen<small>Maak een bestand of deel het, bijvoorbeeld met jezelf via Berichten</small></button>' +
    '<button class="knop rand" type="button" data-kopieer="1">Kopieer mijn ervaringen als tekst</button>' +
    '<button class="knop rand" type="button" data-terugzet="1">Zet ervaringen terug<small>Uit een bestand of geplakte tekst</small></button>' +
    '<p class="tip" id="backupmelding" role="status"></p>';
}
function exportObject() { return { app: 'Wat drink ik erbij?', soort: 'ervaringen', versie: 3, gemaakt: new Date().toISOString(), ervaringen: ervaringen(), meldingen: meldingen() }; }
function melding(t) { var m = document.getElementById('backupmelding'); if (m) m.textContent = t; else alert(t); }
function downloadBestand(naam, tekst) {
  var blob = new Blob([tekst], { type: 'application/json' });
  var url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = naam; document.body.appendChild(a); a.click();
  setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 1000);
}
function bewaarBestand() {
  var lijst = ervaringen();
  if (!lijst.length && !meldingen().length) { melding('Er zijn nog geen ervaringen om te bewaren.'); return; }
  var tekst = JSON.stringify(exportObject(), null, 1);
  var naam = 'drank-erbij-ervaringen-' + vandaag() + '.json';
  var bestand = null;
  try { bestand = new File([tekst], naam, { type: 'application/json' }); } catch (e) { bestand = null; }
  if (bestand && navigator.share && navigator.canShare && navigator.canShare({ files: [bestand] })) {
    navigator.share({ files: [bestand], title: 'Mijn ervaringen' }).then(function () { melding('Klaar. Bewaar het bestand op een veilige plek.'); }, function (err) {
      if (err && err.name === 'AbortError') return;
      downloadBestand(naam, tekst); melding('Het bestand is gedownload.');
    });
  } else { downloadBestand(naam, tekst); melding('Het bestand is gedownload: ' + naam); }
}
function kopieerTekst() {
  var lijst = ervaringen();
  if (!lijst.length && !meldingen().length) { melding('Er zijn nog geen ervaringen om te kopiëren.'); return; }
  var tekst = JSON.stringify(exportObject());
  function toonTekst() {
    var oud = document.getElementById('kopievlak'); if (oud) oud.parentNode.removeChild(oud);
    var d = document.createElement('div'); d.id = 'kopievlak';
    d.innerHTML = '<p>Kopieer deze tekst en bewaar hem ergens:</p><textarea rows="6" readonly style="width:100%;font-size:.7rem">' + esc(tekst) + '</textarea>';
    var m = document.getElementById('backupmelding'); m.parentNode.insertBefore(d, m);
    var ta = d.querySelector('textarea'); ta.focus(); ta.select();
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(tekst).then(function () { melding('De tekst is gekopieerd. Plak hem bijvoorbeeld in Notities.'); }, toonTekst);
  } else toonTekst();
}
function parseErvaringen(tekst) {
  var d;
  try { d = JSON.parse(String(tekst || '').trim()); } catch (e) { return { fout: 'Dit is geen geldige tekst met ervaringen.' }; }
  var lijst = Array.isArray(d) ? d : (d && Array.isArray(d.ervaringen) ? d.ervaringen : null);
  var meldLijst = (!Array.isArray(d) && d && Array.isArray(d.meldingen)) ? d.meldingen : null;
  if (!lijst && !meldLijst) return { fout: 'Hier staan geen ervaringen in.' };
  if (!lijst) lijst = [];
  var goed = [];
  lijst.forEach(function (e) {
    if (!e || typeof e !== 'object') return;
    var gerecht = typeof e.gerecht === 'string' ? e.gerecht.trim().slice(0, 80) : '';
    var drank = typeof e.drank === 'string' ? e.drank.trim().slice(0, 80) : '';
    if (!gerecht || !drank || !OORDEEL[e.oordeel]) return;
    goed.push({
      id: typeof e.id === 'string' && e.id ? e.id.slice(0, 40) : nieuwId(), gerecht: gerecht, gerechtId: typeof e.gerechtId === 'string' ? e.gerechtId : null,
      drank: drank, oordeel: e.oordeel, notitie: typeof e.notitie === 'string' ? e.notitie.slice(0, 300) : '',
      datum: /^\d{4}-\d{2}-\d{2}/.test(String(e.datum || '')) ? String(e.datum).slice(0, 10) : vandaag(),
      gemaakt: typeof e.gemaakt === 'number' ? e.gemaakt : Date.now(), gewijzigd: typeof e.gewijzigd === 'number' ? e.gewijzigd : undefined
    });
  });
  var meldGoed = [];
  if (meldLijst) meldLijst.forEach(function (m) { var s = schoneMelding(m); if (s) meldGoed.push(s); });
  return { lijst: goed, overgeslagen: lijst.length - goed.length, meldingen: meldGoed, meldingenOvergeslagen: meldLijst ? meldLijst.length - meldGoed.length : 0 };
}
function dubbelSleutel(e) { return [norm(e.gerecht), norm(e.drank), e.oordeel, norm(e.notitie || ''), e.datum].join('|'); }
function voegSamen(nieuw) {
  var huidig = ervaringen(), ids = {}, sleutels = {}, toegevoegd = 0, dubbel = 0;
  huidig.forEach(function (e) { ids[e.id] = 1; sleutels[dubbelSleutel(e)] = 1; });
  nieuw.forEach(function (e) {
    var s = dubbelSleutel(e);
    if (ids[e.id] || sleutels[s]) { dubbel++; return; }
    huidig.push(e); ids[e.id] = 1; sleutels[s] = 1; toegevoegd++;
  });
  bewaarErvaringen(huidig);
  return { toegevoegd: toegevoegd, dubbel: dubbel };
}
function verwerkTerugzetTekst(tekst) {
  var r = parseErvaringen(tekst);
  if (r.fout) { melding(r.fout); return; }
  if (!r.lijst.length && !(r.meldingen && r.meldingen.length)) { melding('Er zijn geen bruikbare ervaringen gevonden.'); return; }
  var s = voegSamen(r.lijst);
  var meldNieuw = voegMeldingenSamen(r.meldingen || []);
  var t = s.toegevoegd + ' ervaring' + (s.toegevoegd === 1 ? '' : 'en') + ' toegevoegd, ' + s.dubbel + ' dubbel' + (s.dubbel === 1 ? '' : 'e') + ' overgeslagen.';
  if (r.meldingen && r.meldingen.length) t += ' Daarnaast ' + meldNieuw + ' melding' + (meldNieuw === 1 ? '' : 'en') + ' toegevoegd.';
  if (r.overgeslagen) t += ' ' + r.overgeslagen + ' ' + (r.overgeslagen === 1 ? 'regel was' : 'regels waren') + ' niet leesbaar.';
  if (location.hash.indexOf('#/ervaringen') === 0) { viewErvaringen(); } else if (location.hash.indexOf('#/opties') === 0) { viewOpties(); }
  melding(t);
}
function viewTerugzetten() {
  setTabs('');
  main.innerHTML = '<button class="terug" type="button" data-terug="1">&larr; Terug</button><h2>Zet ervaringen terug</h2>' +
    '<p>Kies het bestand dat je eerder hebt bewaard, of plak de gekopieerde tekst. Wat je al hebt, blijft staan. Dubbele ervaringen worden overgeslagen.</p>' +
    '<label class="knop accent" style="display:block">Kies een bestand<input type="file" id="terugbestand" accept=".json,application/json,text/plain" style="display:block;width:100%;margin-top:.4rem;font-size:.8rem"></label>' +
    '<h3>Of plak de tekst</h3><textarea id="terugtekst" rows="5" style="width:100%;font-size:.8rem" placeholder="Plak hier de tekst"></textarea>' +
    '<button class="knop groen" type="button" data-plak="1">Zet geplakte tekst terug</button><p class="tip" id="backupmelding" role="status"></p>';
}


/* ===== v5: meldingen ("Klopt niet") =====
   Peter meldt wat niet klopt en stuurt het zelf naar de Ontwikkelaar. De app leert hier NIETS van en past niets automatisch aan. */
var APP_VERSIE = 'v6';
var MK = 'drankErbij.meldingen';
var PROBLEMEN = [['gerecht', 'Verkeerd gerecht'], ['drank', 'Raar drankadvies'], ['ontbreekt', 'Gerecht ontbreekt']];
function probleemNaam(k) { for (var i = 0; i < PROBLEMEN.length; i++) if (PROBLEMEN[i][0] === k) return PROBLEMEN[i][1]; return k; }
function meldingen() {
  var l = lees(MK, []);
  return Array.isArray(l) ? l.filter(function (m) { return m && typeof m === 'object'; }) : [];
}
function bewaarMeldingen(l) { schrijf(MK, l); }

/* Wat staat er nu op het scherm? Dat gaat mee in de melding. */
function huidigeZoekterm() {
  var h = location.hash || '';
  if (h.indexOf('#/zoek/') === 0) { try { return decodeURIComponent(h.slice(7)); } catch (e) { return h.slice(7); } }
  return (zoekveld.value || '').trim();
}
function huidigeResultaten() {
  var uit = [];
  var keuzes = main.querySelectorAll('.keuzeknop');
  if (keuzes.length) { /* v6: keuzelijst "Bedoel je…?" */
    var namen = [];
    for (var k = 0; k < keuzes.length; k++) namen.push(keuzes[k].textContent.trim());
    return [{ naam: 'Keuzelijst "Bedoel je…?": ' + namen.join(', '), eigen: false, dranken: [] }];
  }
  var kaarten = main.querySelectorAll('.gerecht');
  for (var i = 0; i < kaarten.length; i++) {
    var h2 = kaarten[i].querySelector('h2');
    var dr = kaarten[i].querySelectorAll('.drank .vb');
    var d = [];
    for (var j = 0; j < dr.length; j++) d.push(dr[j].textContent.trim());
    uit.push({ naam: h2 ? h2.textContent.trim() : '', eigen: kaarten[i].classList.contains('eigen'), dranken: d });
  }
  return uit;
}
function kloptNietKnop() { return '<button class="knop kloptniet" type="button" data-kloptniet="1">Klopt niet</button>'; }

var MELD = null; /* { zoek, resultaten, probleem, tekst, terug } */
function startMelding() {
  var terug = location.hash || '#/';
  if (terug.indexOf('#/melding') === 0) terug = '#/';
  MELD = { zoek: huidigeZoekterm(), resultaten: huidigeResultaten(), probleem: '', tekst: '', terug: terug };
  if (location.hash === '#/melding') route(); else location.hash = '#/melding';
}
function resultaatTekst(r) {
  var t = r.naam + (r.eigen ? ' (eigen gerecht)' : '');
  if (r.dranken && r.dranken.length) t += ': ' + r.dranken.join(', ');
  return t;
}
function meldingFormHtml() {
  var m = MELD;
  var res = m.resultaten.length ? m.resultaten.map(function (r) { return '<div class="meldsamenvatting">' + esc(resultaatTekst(r)) + '</div>'; }).join('') : '<div class="meldsamenvatting">Niets gevonden</div>';
  return '<button class="terug" type="button" data-meldannuleer="1">&larr; Annuleren</button><h2>Klopt niet</h2>' +
    '<p class="tip">Vertel wat er niet klopt. De melding wordt op dit toestel bewaard. Daarna kun je hem bij Opties naar de Ontwikkelaar sturen.</p>' +
    '<div class="meldblok"><span class="meldlabel">Je zocht</span><div class="meldwaarde">' + esc(m.zoek || '(niets)') + '</div>' +
    '<span class="meldlabel">De app liet zien</span>' + res + '</div>' +
    '<div class="veld"><span id="lbl-probleem">Wat is er aan de hand?</span><div class="oordelen" role="group" aria-labelledby="lbl-probleem">' +
    PROBLEMEN.map(function (p) {
      return '<button type="button" class="probleemknop' + (m.probleem === p[0] ? ' aan' : '') + '" data-probleem="' + p[0] + '" aria-pressed="' + (m.probleem === p[0]) + '">' + esc(p[1]) + '</button>';
    }).join('') + '</div></div>' +
    '<label class="veld"><span>Toelichting (mag leeg blijven)</span><textarea id="m-tekst" maxlength="400" rows="3" placeholder="bijvoorbeeld: konijn gaf haas">' + esc(m.tekst) + '</textarea></label>' +
    '<p class="fout" id="m-fout" role="alert"></p>' +
    '<button class="knop groen" type="button" data-meldbewaar="1">Melding opslaan</button>' +
    '<button class="knop rand" type="button" data-meldannuleer="1">Annuleren</button>';
}
function viewMelding() {
  setTabs('');
  if (!MELD) { location.hash = '#/'; return; }
  main.innerHTML = meldingFormHtml();
}
function leesMeldTekst() { var t = document.getElementById('m-tekst'); if (t && MELD) MELD.tekst = t.value; }
function annuleerMelding() { var t = (MELD && MELD.terug) || '#/'; MELD = null; if (location.hash === t) route(); else location.hash = t; }
function bewaarMelding() {
  leesMeldTekst();
  if (!MELD.probleem) { document.getElementById('m-fout').textContent = 'Kies eerst wat er aan de hand is.'; return; }
  var l = meldingen();
  l.push({ id: nieuwId(), zoek: MELD.zoek, resultaten: MELD.resultaten, probleem: MELD.probleem, tekst: MELD.tekst.trim(), datum: vandaag(), versie: APP_VERSIE, gemaakt: Date.now() });
  bewaarMeldingen(l);
  var t = MELD.terug; MELD = null;
  MELD_BEVESTIGD = true;
  if (location.hash === t) route(); else location.hash = t;
}
var MELD_BEVESTIGD = false;
function toonMeldBevestiging() {
  if (!MELD_BEVESTIGD) return;
  MELD_BEVESTIGD = false;
  var d = document.createElement('div');
  d.className = 'bevestiging'; d.id = 'meldbevestiging'; d.setAttribute('role', 'status');
  d.innerHTML = '✓ Bedankt! Je melding is bewaard. Je vindt hem bij Opties, onder Meldingen.';
  main.insertBefore(d, main.firstChild);
}

/* Lijst onder Opties */
function meldingRegelHtml(m, i) {
  var res = (m.resultaten && m.resultaten.length) ? m.resultaten.map(resultaatTekst).join(' | ') : 'Niets gevonden';
  return '<div class="melditem"><div class="meldnr">' + (i + 1) + '. ' + esc(probleemNaam(m.probleem)) + '</div>' +
    '<div><strong>Gezocht:</strong> ' + esc(m.zoek || '(niets)') + '</div>' +
    '<div><strong>App liet zien:</strong> ' + esc(res) + '</div>' +
    (m.tekst ? '<div><strong>Toelichting:</strong> ' + esc(m.tekst) + '</div>' : '') +
    '<div class="ervdatum">' + esc(datumTekst(m.datum)) + (m.versie ? ' · app ' + esc(m.versie) : '') + '</div>' +
    '<div class="ervknoppen"><button type="button" class="klein weg" data-meldweg="' + esc(m.id) + '">Verwijder</button></div></div>';
}
function meldingenSectieHtml() {
  var l = meldingen();
  var html = '<h3>Meldingen (' + l.length + ')</h3>';
  if (!l.length) return html + '<p class="tip">Je hebt nog geen meldingen. Tik bij een resultaat op "Klopt niet" als er iets niet klopt.</p>';
  html += '<p class="tip">Dit zijn je meldingen. Stuur ze naar de Ontwikkelaar, dan past hij de app aan.</p>';
  html += '<button class="knop accent" type="button" data-meldstuur="1">Stuur naar Ontwikkelaar</button>';
  html += l.map(meldingRegelHtml).join('');
  html += '<button class="knop rand" type="button" data-meldallesweg="1">Alles wissen</button>';
  html += '<p class="tip" id="meldmelding" role="status"></p>';
  return html;
}
function meldingenTekst() {
  var l = meldingen();
  var uit = ['Meldingen uit "Wat drink ik erbij?" (app ' + APP_VERSIE + ')'];
  l.forEach(function (m, i) {
    var res = (m.resultaten && m.resultaten.length) ? m.resultaten.map(resultaatTekst).join(' | ') : 'Niets gevonden';
    uit.push('', (i + 1) + '. ' + probleemNaam(m.probleem), 'Gezocht: ' + (m.zoek || '(niets)'), 'App liet zien: ' + res);
    if (m.tekst) uit.push('Toelichting: ' + m.tekst);
    uit.push('Datum: ' + datumTekst(m.datum) + (m.versie ? ' (app ' + m.versie + ')' : ''));
  });
  return uit.join('\n');
}
function meldStatus(t) { var s = document.getElementById('meldmelding'); if (s) s.textContent = t; }
function naVersturen() {
  if (meldingen().length && confirm('Meldingen wissen?')) { bewaarMeldingen([]); viewOpties(); meldStatus('De meldingen zijn gewist.'); }
}
function stuurMeldingen() {
  var l = meldingen();
  if (!l.length) { meldStatus('Er zijn geen meldingen om te sturen.'); return; }
  var tekst = meldingenTekst();
  if (navigator.share) {
    navigator.share({ text: tekst }).then(function () { naVersturen(); }, function (err) {
      if (err && err.name === 'AbortError') return;
      kopieerMeldingen(tekst);
    });
  } else kopieerMeldingen(tekst);
}
function kopieerMeldingen(tekst) {
  function gelukt() { meldStatus('Gekopieerd, plak het in de chat bij Ontwikkelaar'); naVersturen(); }
  function mislukt() {
    var oud = document.getElementById('meldkopievlak'); if (oud) oud.parentNode.removeChild(oud);
    var d = document.createElement('div'); d.id = 'meldkopievlak';
    d.innerHTML = '<p>Kopiëren lukte niet. Kopieer deze tekst zelf en plak hem in de chat bij Ontwikkelaar:</p><textarea rows="8" readonly style="width:100%;font-size:.75rem">' + esc(tekst) + '</textarea>';
    var s = document.getElementById('meldmelding'); if (s) s.parentNode.insertBefore(d, s);
    var ta = d.querySelector('textarea'); ta.focus(); ta.select();
  }
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(tekst).then(gelukt, mislukt); else mislukt();
}

/* Meldingen in de back-up */
function schoneMelding(m) {
  if (!m || typeof m !== 'object') return null;
  var probleem = '';
  PROBLEMEN.forEach(function (p) { if (m.probleem === p[0]) probleem = p[0]; });
  if (!probleem) return null;
  var res = [];
  if (Array.isArray(m.resultaten)) m.resultaten.forEach(function (r) {
    if (r && typeof r.naam === 'string') res.push({ naam: r.naam.slice(0, 120), eigen: !!r.eigen, dranken: Array.isArray(r.dranken) ? r.dranken.filter(function (d) { return typeof d === 'string'; }).slice(0, 5).map(function (d) { return d.slice(0, 160); }) : [] });
  });
  return { id: typeof m.id === 'string' && m.id ? m.id.slice(0, 40) : nieuwId(), zoek: typeof m.zoek === 'string' ? m.zoek.slice(0, 120) : '', resultaten: res, probleem: probleem,
    tekst: typeof m.tekst === 'string' ? m.tekst.slice(0, 400) : '', datum: /^\d{4}-\d{2}-\d{2}/.test(String(m.datum || '')) ? String(m.datum).slice(0, 10) : vandaag(),
    versie: typeof m.versie === 'string' ? m.versie.slice(0, 10) : '', gemaakt: typeof m.gemaakt === 'number' ? m.gemaakt : Date.now() };
}
function meldDubbelSleutel(m) { return [norm(m.zoek || ''), m.probleem, norm(m.tekst || ''), m.datum, (m.resultaten || []).map(function (r) { return norm(r.naam); }).join(',')].join('|'); }
function voegMeldingenSamen(nieuw) {
  var huidig = meldingen(), ids = {}, sleutels = {}, toegevoegd = 0;
  huidig.forEach(function (m) { ids[m.id] = 1; sleutels[meldDubbelSleutel(m)] = 1; });
  nieuw.forEach(function (m) {
    var s = meldDubbelSleutel(m);
    if (ids[m.id] || sleutels[s]) return;
    huidig.push(m); ids[m.id] = 1; sleutels[s] = 1; toegevoegd++;
  });
  bewaarMeldingen(huidig);
  return toegevoegd;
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
  else if (p[1] === 'ervaringen') { viewErvaringen(); }
  else if (p[1] === 'ervaring') { viewForm(); }
  else if (p[1] === 'terugzetten') { viewTerugzetten(); }
  else if (p[1] === 'melding') { viewMelding(); }
  else { if (zoekveld.value) { zoekveld.value = ''; } wisknop.className = 'wis'; viewHome(); }
  if (p[1] !== 'zoek') { if (zoekveld.value && p[1] !== 'gerecht') { zoekveld.value = ''; } wisknop.className = zoekveld.value ? 'wis aan' : 'wis'; }
  toonMeldBevestiging();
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
  var t = e.target; while (t && t !== main && !(t.getAttribute && (t.hasAttribute('data-menu') || t.hasAttribute('data-open') || t.hasAttribute('data-zoek') || t.hasAttribute('data-nav') || t.hasAttribute('data-cat') || t.hasAttribute('data-terug') || t.hasAttribute('data-weg') || t.hasAttribute('data-deel') || t.hasAttribute('data-leeg') || t.hasAttribute('data-maat') || t.hasAttribute('data-ervnieuw-id') || t.hasAttribute('data-ervnieuw-naam') || t.hasAttribute('data-bewerk') || t.hasAttribute('data-ervweg') || t.hasAttribute('data-oordeel') || t.hasAttribute('data-bewaar') || t.hasAttribute('data-annuleer') || t.hasAttribute('data-filter') || t.hasAttribute('data-bewaarbestand') || t.hasAttribute('data-kopieer') || t.hasAttribute('data-terugzet') || t.hasAttribute('data-plak') || t.hasAttribute('data-kloptniet') || t.hasAttribute('data-probleem') || t.hasAttribute('data-meldbewaar') || t.hasAttribute('data-meldannuleer') || t.hasAttribute('data-meldweg') || t.hasAttribute('data-meldallesweg') || t.hasAttribute('data-meldstuur')))) t = t.parentNode;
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
  } else if (t.hasAttribute('data-ervnieuw-id')) {
    var gid = a('data-ervnieuw-id'); startForm({ gerecht: BYID[gid].naam, gerechtId: gid });
  } else if (t.hasAttribute('data-ervnieuw-naam')) { startForm({ gerecht: a('data-ervnieuw-naam') });
  } else if (t.hasAttribute('data-bewerk')) { startForm({ id: a('data-bewerk') });
  } else if (t.hasAttribute('data-ervweg')) {
    var wid = a('data-ervweg');
    if (verwijderErvaring(wid)) { if (FORM && FORM.id === wid) terugNaForm(); else route(); }
  } else if (t.hasAttribute('data-oordeel')) {
    leesForm(); FORM.oordeel = a('data-oordeel');
    var knoppen = main.querySelectorAll('[data-oordeel]');
    for (var i = 0; i < knoppen.length; i++) { var aan = knoppen[i].getAttribute('data-oordeel') === FORM.oordeel; knoppen[i].classList.toggle('aan', aan); knoppen[i].setAttribute('aria-pressed', String(aan)); }
    document.getElementById('f-fout').textContent = '';
  } else if (t.hasAttribute('data-bewaar')) { bewaarForm();
  } else if (t.hasAttribute('data-annuleer')) { terugNaForm();
  } else if (t.hasAttribute('data-filter')) { FILTER = a('data-filter'); viewErvaringen();
  } else if (t.hasAttribute('data-bewaarbestand')) { bewaarBestand();
  } else if (t.hasAttribute('data-kopieer')) { kopieerTekst();
  } else if (t.hasAttribute('data-terugzet')) { location.hash = '#/terugzetten';
  } else if (t.hasAttribute('data-plak')) { verwerkTerugzetTekst(document.getElementById('terugtekst').value);
  } else if (t.hasAttribute('data-kloptniet')) { startMelding();
  } else if (t.hasAttribute('data-probleem')) {
    leesMeldTekst(); MELD.probleem = a('data-probleem');
    var pk = main.querySelectorAll('[data-probleem]');
    for (var pi = 0; pi < pk.length; pi++) { var pa = pk[pi].getAttribute('data-probleem') === MELD.probleem; pk[pi].classList.toggle('aan', pa); pk[pi].setAttribute('aria-pressed', String(pa)); }
    document.getElementById('m-fout').textContent = '';
  } else if (t.hasAttribute('data-meldbewaar')) { bewaarMelding();
  } else if (t.hasAttribute('data-meldannuleer')) { annuleerMelding();
  } else if (t.hasAttribute('data-meldweg')) {
    var mw = a('data-meldweg');
    if (confirm('Deze melding verwijderen?')) { bewaarMeldingen(meldingen().filter(function (m) { return m.id !== mw; })); viewOpties(); }
  } else if (t.hasAttribute('data-meldallesweg')) {
    if (meldingen().length && confirm('Weet je zeker dat je alle meldingen wilt wissen?')) { bewaarMeldingen([]); viewOpties(); }
  } else if (t.hasAttribute('data-meldstuur')) { stuurMeldingen();
  } else if (t.hasAttribute('data-maat')) {
    var k = a('data-maat'); schrijf('drankErbij.tekst', k); document.documentElement.className = k === 'groot' ? '' : 'ts-' + k; viewOpties();
  }
});
main.addEventListener('change', function (e) {
  var t = e.target;
  if (t && t.hasAttribute && t.hasAttribute('data-gang')) { menuGang(t.getAttribute('data-gang'), t.value); viewMenu(); }
  if (t && t.id === 'terugbestand' && t.files && t.files[0]) {
    var fr = new FileReader();
    fr.onload = function () { verwerkTerugzetTekst(String(fr.result || '')); };
    fr.onerror = function () { melding('Het bestand kon niet worden gelezen.'); };
    fr.readAsText(t.files[0]);
  }
});
main.addEventListener('submit', function (e) { e.preventDefault(); if (FORM) bewaarForm(); });
main.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT' && FORM) { e.preventDefault(); e.target.blur(); } });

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

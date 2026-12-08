// 集計フォーム本体
// ・入力：組＋出席番号を主キーにして送信。再送信すると同じキーのデータに上書き。
// ・集計：全員の◯✕‐から平均点・分散・標準偏差・得点分布・設問ごとの正答率を表示（氏名は出さない）。
// ・管理者：集計ページ右下の「管理者」からパスワードを入れると、提出者一覧（氏名つき）が見られる。
// Firebase の設定がないときは「試作モード」（サンプルデータで動作、保存しない）。

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MARK = { o: '◯', x: '✕', n: '‐' };
const FN = window.FIELDS;
const APP_VERSION = '20261208g';   // 画面右下に表示する版番号（更新が反映されたかの確認用）
// 画面右上の接続状態
function setConn(state, text) { const c = $('conn'); c.classList.remove('ok', 'bad'); if (state) c.classList.add(state); $('connTxt').textContent = text; }
if (!window.FIREBASE_CONFIG) setConn('', 'Firebase未接続（試作モード）'); else setConn('', 'Firebase接続中…');

// ---------- どの回を表示するか（URL の ?kai=5） ----------
const params = new URLSearchParams(location.search);
const keys = Object.keys(window.ROUNDS || {});
const kai = window.KAI || params.get('kai') || (keys.length === 1 && !window.LIST_PAGE ? keys[0] : null);
const R = kai ? window.ROUNDS[kai] : null;

if (!R) {
  // 回の一覧を表示
  $('title').textContent = '集計フォーム';
  $('tabs').hidden = true; $('list').hidden = false;
  $('roundList').innerHTML = keys.map(k => `<li><a href="${esc(window.ROUNDS[k].page || '?kai=' + encodeURIComponent(k))}">${esc(window.ROUNDS[k].title)}</a></li>`).join('');
} else {
  start();
}

function start() {
  const ITEMS = [];
  R.q.forEach(d => d.s.forEach(([st, arr]) => arr.forEach(([sym, p, f]) => ITEMS.push({ id: d.n + '-' + st + '-' + sym, dai: d.n, st, sym, p, f }))));
  const N = ITEMS.length;
  document.title = R.title + ' 集計フォーム';
  $('title').textContent = R.title + '　集計フォーム';
  $('doneTitle').textContent = R.title;
  $('dTitle').textContent = R.title + '　集計結果';

  const enc = a => ITEMS.map(it => a[it.id] || 'n').join('');
  const dec = str => { if (typeof str !== 'string' || str.length !== N || /[^oxn]/.test(str)) return null; const a = {}; ITEMS.forEach((it, i) => a[it.id] = str[i]); return a; };
  const calc = a => ITEMS.reduce((t, it) => t + (a[it.id] === 'o' ? it.p : 0), 0);
  const sumOf = (a, fn) => ITEMS.filter(fn).reduce((t, it) => t + (a[it.id] === 'o' ? it.p : 0), 0);
  const maxOf = fn => ITEMS.filter(fn).reduce((t, it) => t + it.p, 0);

  // 自己採点集計表の行（A/B に分かれる大問は分割）
  const PARTS = [];
  R.q.forEach(d => {
    const ab = [...new Set(d.s.map(([st]) => (st.match(/^([A-Z]) /) || [])[1]).filter(Boolean))];
    if (ab.length) ab.forEach(x => PARTS.push([`第${d.n}問 ${x}`, it => it.dai === d.n && it.st.startsWith(x + ' ')]));
    else PARTS.push([`第${d.n}問`, it => it.dai === d.n]);
  });

  // ---------- 入力フォーム ----------
  'ABCDEFGH'.split('').forEach(k => { $('kumi').insertAdjacentHTML('beforeend', `<option>${k}</option>`); $('fKumi').insertAdjacentHTML('beforeend', `<option>${k}</option>`); });
  for (let k = 1; k <= 45; k++) $('ban').insertAdjacentHTML('beforeend', `<option>${k}</option>`);
  R.q.forEach(d => $('qDai').insertAdjacentHTML('beforeend', `<option value="${d.n}">第${d.n}問</option>`));
  FN.forEach(([k, nm]) => { if (ITEMS.some(it => it.f === k)) $('qField').insertAdjacentHTML('beforeend', `<option value="${k}">${k} ${esc(nm)}</option>`); });
  $('tot').textContent = N;
  $('qs').innerHTML = R.q.map(d => `<section class="dai"><header><h2>第${d.n}問 <span>${d.pt}点</span></h2></header>` +
    d.s.map(([st, arr]) => `<div class="setu"><h3>${esc(st)}</h3>` + arr.map(([sym, p]) => {
      const id = d.n + '-' + st + '-' + sym;
      return `<div class="row todo" data-id="${esc(id)}"><span class="sym">${esc(sym)}</span><span class="pt">${p}点</span><div class="seg" role="group" aria-label="第${d.n}問 ${esc(st)} ${esc(sym)}">` +
        ['o', 'x', 'n'].map(v => `<button type="button" data-v="${v}" aria-pressed="false" aria-label="${v == 'o' ? '正解' : v == 'x' ? '不正解' : '未解答'}">${MARK[v]}</button>`).join('') + `</div></div>`;
    }).join('') + `</div>`).join('') + `</section>`).join('');

  let ans = {}, sentOnce = false, sending = false;
  const LS = 'seigo-' + R.id;
  const who = ['kumi', 'ban', 'shimei'];

  function paint() {
    document.querySelectorAll('.row').forEach(r => {
      const v = ans[r.dataset.id];
      r.classList.toggle('todo', !v);
      r.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v ? 'true' : 'false'));
    });
  }
  function refresh() {
    const c = Object.keys(ans).length;
    $('cnt').textContent = c;
    $('mtr').style.width = (c / N * 100) + '%';
    const lack = who.filter(id => !$(id).value.trim());
    who.forEach(id => $(id).classList.toggle('blank', !$(id).value.trim()));
    const rest = N - c + lack.length;
    $('jump').hidden = !rest;
    $('send').hidden = !!rest;
    $('send').setAttribute('aria-disabled', rest ? 'true' : 'false');
  }
  function goTo(el, focusEl) {
    const y = el.getBoundingClientRect().top + window.scrollY - Math.max(80, (window.innerHeight - 160) / 2);
    window.scrollTo(0, Math.max(0, y));
    el.scrollIntoView({ block: 'center' });
    if (focusEl) try { focusEl.focus({ preventScroll: true }); } catch (e) { focusEl.focus(); }
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
  $('qs').addEventListener('click', e => {
    const b = e.target.closest('.seg button'); if (!b) return;
    const row = b.closest('.row'); ans[row.dataset.id] = b.dataset.v;
    row.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    row.classList.remove('miss', 'todo'); refresh();
  });
  who.forEach(id => $(id).addEventListener('input', () => { $(id).classList.remove('err'); refresh(); }));
  $('jump').addEventListener('click', () => {
    const f = who.find(id => !$(id).value.trim());
    const el = f ? $(f) : document.querySelector('.row.todo');
    if (el) goTo(el, f ? el : el.querySelector('button'));
  });

  // 前回の送信内容（この端末に保存）を読み込む
  try {
    const last = JSON.parse(localStorage.getItem(LS) || 'null');
    const a = last && dec(last.a);
    if (a && /^[A-H]$/.test(last.kumi)) {
      $('kumi').value = last.kumi; $('ban').value = String(last.ban); $('shimei').value = String(last.name || '');
      ans = a; sentOnce = true; $('send').textContent = '再送信'; $('loaded').hidden = false; paint();
    }
  } catch (e) { }

  function showResult(rec, re) {
    $('form').hidden = true; $('bar').hidden = true; $('done').hidden = false;
    $('resent').hidden = !re;
    $('doneWho').textContent = `${rec.kumi}組 ${rec.ban}番　${rec.name}`;
    $('doneScore').textContent = calc(rec.a) + ' 点';
    const fr = (a, b) => `<span class="fr"><b>${a}</b><i>/</i><small>${b}</small></span>`;
    $('doneTbl').innerHTML = `<tr><th>大問</th><th class="n">得点</th></tr>` +
      PARTS.map(([lb, fn]) => `<tr><td>${esc(lb)}</td><td class="n">${fr(sumOf(rec.a, fn), maxOf(fn))}</td></tr>`).join('') +
      `<tr class="sum"><td>総合計</td><td class="n">${fr(calc(rec.a), maxOf(() => true))}</td></tr>`;
    $('fieldTbl').innerHTML = `<tr><th></th><th>分野</th><th class="n">得点</th></tr>` + FN.map(([k, nm]) => {
      const fn = it => it.f === k, mx = maxOf(fn);
      return `<tr><td class="fk">${k}</td><td>${esc(nm)}</td><td class="n">${mx ? fr(sumOf(rec.a, fn), mx) : '<small>出題なし</small>'}</td></tr>`;
    }).join('');
    window.scrollTo({ top: 0 });
  }

  $('send').addEventListener('click', async () => {
    if (sending) return;
    const miss = ITEMS.filter(it => !ans[it.id]);
    const lack = who.filter(id => !$(id).value.trim());
    lack.forEach(id => $(id).classList.add('err'));
    document.querySelectorAll('.row').forEach(r => r.classList.toggle('miss', !ans[r.dataset.id]));
    if (miss.length || lack.length) {
      $('msg').hidden = false;
      $('msg').textContent = (lack.length ? '組・出席番号・氏名を入力してください。' : '') + (miss.length ? `入力待ちの解答記号が${miss.length}個あります（オレンジの線の行）。` : '');
      const first = lack.length ? $(lack[0]) : document.querySelector('.row.miss');
      goTo(first, lack.length ? first : first.querySelector('button')); return;
    }
    $('msg').hidden = true;
    // 氏名（name）は結果画面の表示とこの端末への保存にだけ使い、データベースには送らない
    const rec = { kumi: $('kumi').value, ban: Number($('ban').value), name: $('shimei').value.trim().slice(0, 40), a: { ...ans } };
    const re = sentOnce;
    sending = true; const label = $('send').textContent; $('send').textContent = '送信中…';
    try { await store.submit(rec); }
    catch (e) {
      sending = false; $('send').textContent = label;
      const code = String((e && (e.code || e.message)) || '');
      $('msg').hidden = false;
      $('msg').textContent = /PERMISSION_DENIED|permission/i.test(code) ? '保存が許可されませんでした。先生に伝えてください（Firebaseのルールの確認が必要です）。'
        : code === 'timeout' ? '通信できませんでした。電波のよい場所で、もう一度「' + label + '」を押してください。'
        : '送信できませんでした。もう一度押してください。（' + code.slice(0, 60) + '）';
      console.error(e); return;
    }
    sending = false; sentOnce = true; $('send').textContent = '再送信';
    try { localStorage.setItem(LS, JSON.stringify({ kumi: rec.kumi, ban: rec.ban, name: rec.name, a: enc(rec.a) })); } catch (e) { }
    showResult(rec, re);
  });
  // 入力内容をリセット（画面とこの端末の保存だけを消す。データベースは触らない）
  $('resetAsk').addEventListener('click', () => { $('resetAsk').hidden = true; $('resetConfirm').hidden = false; });
  $('resetNo').addEventListener('click', () => { $('resetAsk').hidden = false; $('resetConfirm').hidden = true; });
  $('resetYes').addEventListener('click', () => {
    ans = {}; sentOnce = false;
    who.forEach(id => { $(id).value = ''; $(id).classList.remove('err'); });
    document.querySelectorAll('.row').forEach(r => r.classList.remove('miss'));
    try { localStorage.removeItem(LS); } catch (e) { }
    $('send').textContent = '送信'; $('loaded').hidden = true; $('msg').hidden = true;
    $('resetAsk').hidden = false; $('resetConfirm').hidden = true;
    paint(); refresh(); window.scrollTo({ top: 0 });
  });
  $('back').addEventListener('click', () => {
    $('form').hidden = false; $('bar').hidden = false; $('done').hidden = true; refresh(); window.scrollTo({ top: 0 });
  });
  $('again').addEventListener('click', () => {
    sentOnce = false; $('send').textContent = '送信'; ans = {}; $('shimei').value = ''; $('ban').value = ''; $('loaded').hidden = true;
    try { localStorage.removeItem(LS); } catch (e) { }
    paint(); $('form').hidden = false; $('bar').hidden = false; $('done').hidden = true; refresh(); window.scrollTo({ top: 0 });
  });

  // ---------- 集計 ----------
  let PUB = [];      // 集計用（組・解答・得点。氏名なし）
  let PRIV = [];     // 提出者一覧（管理者のみ）
  let isAdmin = false, askBulk = false;
  const sel = new Set();   // 削除のために選んだ記録（組-番号）
  const qSort = { key: 'order', dir: 1 }, sSort = { key: 'kumi', dir: 1 };
  const f1 = x => x.toFixed(1);
  const pass = sc => { const k = $('fKumi').value, mn = $('fMin').value, mx = $('fMax').value; return r => (!k || r.kumi === k) && (mn === '' || calc(r.a) >= Number(mn)) && (mx === '' || calc(r.a) <= Number(mx)); };
  const th = (label, key, st, cls = '') => `<th class="${cls}" aria-sort="${st.key === key ? (st.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sh" data-k="${key}">${label}</button></th>`;

  function renderDash() {
    const all = PUB.length;
    $('empty').hidden = all > 0; $('dashBody').hidden = all === 0; $('filt').hidden = all === 0;
    const D = PUB.filter(pass()); const n = D.length;
    $('fCount').textContent = n === all ? `全${all}人を表示しています。` : `条件に合う ${n}人 / 全${all}人 を表示しています。`;
    renderAdmin();
    if (!all) return;
    if (!n) { $('stats').innerHTML = '<div><span>条件に合う生徒がいません</span><b>0</b><small>人</small></div>'; ['hist', 'hx', 'daisum', 'qtbl'].forEach(id => $(id).innerHTML = ''); return; }
    const sc = D.map(r => calc(r.a));
    const mean = sc.reduce((a, b) => a + b, 0) / n;
    const v = sc.reduce((a, b) => a + (b - mean) ** 2, 0) / n, sd = Math.sqrt(v);
    const srt = [...sc].sort((a, b) => a - b), med = n % 2 ? srt[(n - 1) / 2] : (srt[n / 2 - 1] + srt[n / 2]) / 2;
    $('stats').innerHTML = [['提出人数', n, '人'], ['平均点', f1(mean), '点'], ['分散', f1(v), ''], ['標準偏差', f1(sd), '点'], ['中央値', f1(med), '点']]
      .map(([k, x, u]) => `<div><span>${k}</span><b>${x}</b><small>${u}</small></div>`).join('');
    const bins = Array(10).fill(0); sc.forEach(x => bins[Math.min(9, Math.floor(x / 10))]++);
    const mx = Math.max(...bins, 1);
    $('hist').innerHTML = bins.map((c, i) => `<div style="height:${c / mx * 100}%" title="${i * 10}〜${i === 9 ? 100 : i * 10 + 9}点：${c}人"><em>${c || ''}</em></div>`).join('');
    $('hx').innerHTML = bins.map((c, i) => `<span>${i * 10}${i === 9 ? '〜100' : '〜'}</span>`).join('');
    $('daisum').innerHTML = R.q.map(d => { const m = D.reduce((t, r) => t + sumOf(r.a, it => it.dai === d.n), 0) / n; return `<div><span class="muted">第${d.n}問 平均</span><br><b>${f1(m)}</b><span class="muted"> / ${d.pt}点（${Math.round(m / d.pt * 100)}％）</span></div>`; }).join('');
    const qd = $('qDai').value, qf = $('qField').value, ql = $('qLow').checked;
    let rows = ITEMS.map((it, i) => { const c = { o: 0, x: 0, n: 0 }; D.forEach(r => c[r.a[it.id]]++); return { ...it, i, c, rate: c.o / n }; })
      .filter(r => (!qd || r.dai === Number(qd)) && (!qf || r.f === qf) && (!ql || r.rate < .5));
    const val = { order: r => r.i, dai: r => r.i, st: r => r.i, sym: r => r.sym, f: r => r.f + String(r.i).padStart(3, '0'), p: r => r.p, rate: r => r.rate, o: r => r.c.o, x: r => r.c.x, n: r => r.c.n };
    const g = val[qSort.key] || val.order;
    rows.sort((a, b) => { const A = g(a), B = g(b); return (A < B ? -1 : A > B ? 1 : a.i - b.i) * qSort.dir; });
    const line = r => `<tr class="${r.rate < .5 ? 'low' : ''}"><td>第${r.dai}問</td><td>${esc(r.st)}</td><td><b>${esc(r.sym)}</b></td><td>${r.f}</td><td class="n">${r.p}</td><td><div class="rate"><span class="tr"><i class="o" style="width:${r.c.o / n * 100}%"></i><i class="x" style="width:${r.c.x / n * 100}%"></i><i class="a" style="width:${r.c.n / n * 100}%"></i></span><b>${Math.round(r.rate * 100)}%</b></div></td><td class="n">${r.c.o}</td><td class="n">${r.c.x}</td><td class="n">${r.c.n}</td></tr>`;
    const grouped = ['order', 'dai', 'st'].includes(qSort.key) && qSort.dir > 0;
    const body = !rows.length ? `<tr><td colspan="9" class="muted">条件に合う設問がありません</td></tr>` : grouped
      ? R.q.map(d => { const rr = rows.filter(r => r.dai === d.n); return rr.length ? `<tr class="grp"><td colspan="9">第${d.n}問（${d.pt}点）</td></tr>` + rr.map(line).join('') : ''; }).join('')
      : rows.map(line).join('');
    $('qtbl').innerHTML = `<tr>${th('大問', 'dai', qSort)}${th('設問', 'st', qSort)}${th('記号', 'sym', qSort)}${th('分野', 'f', qSort)}${th('配点', 'p', qSort, 'r')}${th('正答率', 'rate', qSort)}${th('◯', 'o', qSort, 'r')}${th('✕', 'x', qSort, 'r')}${th('‐', 'n', qSort, 'r')}</tr>` + body;
  }

  function renderAdmin() {
    $('adminPanel').hidden = !isAdmin; $('adminLink').hidden = isAdmin;
    if (!isAdmin) return;
    const D = PRIV.filter(pass());
    $('nSub').textContent = D.length;
    const DAIS = R.q.map(d => ['d' + d.n, `第${d.n}問`, it => it.dai === d.n]);
    const pad = x => String(x).padStart(2, '0');
    const sv = { kumi: r => r.kumi + pad(r.ban), ban: r => r.ban, total: r => calc(r.a), t: r => r.t.getTime(), rev: r => r.rev };
    DAIS.forEach(([k, , fn]) => sv[k] = r => sumOf(r.a, fn));
    const h = sv[sSort.key] || sv.kumi;
    const list = [...D].sort((a, b) => { const A = h(a), B = h(b); return (typeof A === 'string' ? A.localeCompare(B, 'ja') : A - B) * sSort.dir; });
    // 選択中の記録（表示中の行だけに絞る）
    const shown = new Set(list.map(r => r.kumi + '-' + r.ban));
    [...sel].forEach(k => { if (!shown.has(k)) sel.delete(k); });
    const allOn = list.length > 0 && list.every(r => sel.has(r.kumi + '-' + r.ban));
    $('subs').innerHTML = `<tr><th class="ck"><label class="allck"><span>すべて選択</span><input type="checkbox" id="ckAll" ${allOn ? 'checked' : ''} ${list.length ? '' : 'disabled'}></label></th>${th('組', 'kumi', sSort)}${th('番号', 'ban', sSort, 'r')}${DAIS.map(([k, lb]) => th(lb, k, sSort, 'r')).join('')}${th('合計', 'total', sSort, 'r')}${th('送信回数', 'rev', sSort, 'r')}${th('最終送信', 't', sSort)}</tr>` +
      (list.length ? list.map(r => { const key = r.kumi + '-' + r.ban; const on = sel.has(key);
        return `<tr class="${on ? 'picked' : ''}"><td class="ck"><input type="checkbox" class="ckOne" data-k="${esc(key)}" aria-label="${esc(r.kumi)}組${r.ban}番を選択" ${on ? 'checked' : ''}></td><td>${esc(r.kumi)}</td><td class="n">${r.ban}</td>${DAIS.map(([, , fn]) => `<td class="n">${sumOf(r.a, fn)}</td>`).join('')}<td class="n"><b>${calc(r.a)}</b></td><td class="n">${r.rev}</td><td>${r.t.getMonth() + 1}/${r.t.getDate()} ${pad(r.t.getHours())}:${pad(r.t.getMinutes())}</td></tr>`; }).join('')
        : `<tr><td colspan="${DAIS.length + 6}" class="muted">該当する提出者がいません</td></tr>`);
    // 削除ボタンと確認
    $('delSel').disabled = sel.size === 0;
    $('delSel').textContent = sel.size ? `選択した${sel.size}件を削除` : '選択した記録を削除';
    if (!sel.size) askBulk = false;
    $('delAsk').hidden = !askBulk; $('delSel').hidden = askBulk;
    $('delAskTxt').textContent = `${sel.size}件の記録をデータベースから削除します。元に戻せません。`;
  }
  function onSort(st, e) {
    const b = e.target.closest('button.sh'); if (!b) return; const k = b.dataset.k;
    if (st.key === k) st.dir = -st.dir; else { st.key = k; st.dir = (st === sSort && !['kumi', 'ban'].includes(k)) ? -1 : 1; }
    renderDash();
  }
  $('qtbl').addEventListener('click', e => onSort(qSort, e));
  // チェックボックス（1件ずつ／すべて選択）
  $('subs').addEventListener('change', e => {
    const c = e.target; if (c.type !== 'checkbox') return;
    if (c.id === 'ckAll') document.querySelectorAll('#subs .ckOne').forEach(x => c.checked ? sel.add(x.dataset.k) : sel.delete(x.dataset.k));
    else c.checked ? sel.add(c.dataset.k) : sel.delete(c.dataset.k);
    renderAdmin();
  });
  $('subs').addEventListener('click', e => { if (e.target.closest('button.sh')) onSort(sSort, e); });
  // 選択した記録をまとめて削除（確認してから）
  $('delSel').addEventListener('click', () => { if (sel.size) { askBulk = true; renderAdmin(); } });
  $('delNo').addEventListener('click', () => { askBulk = false; renderAdmin(); });
  $('delYes').addEventListener('click', async () => {
    const keys = [...sel]; $('delYes').disabled = true; $('delYes').textContent = '削除中…';
    try { await store.removeMany(keys); sel.clear(); $('csvMsg').textContent = `${keys.length}件の記録を削除しました。`; }
    catch (err) { $('csvMsg').textContent = '削除できませんでした。Firebaseのルールが最新か確認してください。'; console.error(err); }
    askBulk = false; $('delYes').disabled = false; $('delYes').textContent = '削除する';
    renderDash();
  });
  ['fKumi', 'fMin', 'fMax', 'qDai', 'qField', 'qLow'].forEach(id => $(id).addEventListener('input', renderDash));
  $('fReset').addEventListener('click', () => { ['fKumi', 'fMin', 'fMax'].forEach(id => $(id).value = ''); renderDash(); });
  // CSV で保存（Excel で開けるよう、文字コードは BOM 付き UTF-8）
  $('csv').addEventListener('click', () => {
    const D = PRIV.filter(pass()).sort((a, b) => a.kumi.localeCompare(b.kumi) || a.ban - b.ban);
    const q = v => '"' + String(v).replace(/"/g, '""') + '"';
    const pad = x => String(x).padStart(2, '0');
    const head = ['組', '出席番号', ...PARTS.map(([lb]) => lb), '合計', ...FN.filter(([k]) => ITEMS.some(it => it.f === k)).map(([k, nm]) => `分野${k} ${nm}`), '送信回数', '最終送信', ...ITEMS.map(it => `第${it.dai}問 ${it.st} ${it.sym}`)];
    const lines = [head.map(q).join(',')].concat(D.map(r => [r.kumi, r.ban, ...PARTS.map(([, fn]) => sumOf(r.a, fn)), calc(r.a),
      ...FN.filter(([k]) => ITEMS.some(it => it.f === k)).map(([k]) => sumOf(r.a, it => it.f === k)), r.rev,
      `${r.t.getFullYear()}/${r.t.getMonth() + 1}/${r.t.getDate()} ${pad(r.t.getHours())}:${pad(r.t.getMinutes())}`, ...ITEMS.map(it => MARK[r.a[it.id]])].map(q).join(',')));
    const d = new Date();
    const name = `${R.title}_集計_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.csv`;
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('csvMsg').textContent = `${D.length}人分を「${name}」として保存しました。`;
  });

  // 管理者ログイン
  const openLogin = () => { if (isAdmin) return; $('login').hidden = false; $('loginMsg').hidden = true; $('pw').value = ''; setTimeout(() => $('pw').focus(), 30); };
  // 閉じたあとのフォーカス先：ログインできたら提出者一覧の見出し、閉じただけなら「管理者」リンク
  const closeLogin = () => { $('login').hidden = true; if (isAdmin) { $('adminPanel').querySelector('h2').setAttribute('tabindex', '-1'); $('adminPanel').querySelector('h2').focus(); } else $('adminLink').focus(); };
  // ログイン：パスワードを確かめたら、先にダイアログを閉じてから一覧を表示する
  // （一覧の表示で問題が起きても、ダイアログが残らないようにするため）
  let loginAt = 0;
  const doLogin = async () => {
    if ($('pw').value !== String(window.ADMIN_PASSWORD)) { $('loginMsg').hidden = false; $('loginMsg').textContent = 'パスワードが違います。'; $('pw').select(); return; }
    loginAt = Date.now();
    $('login').hidden = true;
    try { await store.login($('pw').value); } catch (e) { console.error(e); }
    $('pw').value = '';
    closeLogin();
  };
  // ログイン直後（1秒以内）に「管理者」リンクが押されたことになっても、ダイアログを開かない
  $('adminLink').addEventListener('click', () => { if (Date.now() - loginAt < 1000) return; openLogin(); });
  $('loginCancel').addEventListener('click', closeLogin);
  $('loginGo').addEventListener('click', doLogin);
  // Enter でログイン。preventDefault で、Enter が次の要素（「管理者」リンク）を押したことにならないようにする
  $('pw').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doLogin(); } if (e.key === 'Escape') { e.preventDefault(); closeLogin(); } });
  $('login').addEventListener('click', e => { if (e.target === $('login')) closeLogin(); });
  $('logout').addEventListener('click', () => store.logout());

  // ---------- 画面の切り替え ----------
  function route() {
    const s = location.hash === '#summary';
    $('input').hidden = s; $('summary').hidden = !s;
    $('bar').hidden = s || !$('done').hidden;
    $('tabInput').setAttribute('aria-current', s ? 'false' : 'page');
    $('tabSummary').setAttribute('aria-current', s ? 'page' : 'false');
    if (s) renderDash();
  }
  window.addEventListener('hashchange', route);

  // ---------- データの保存先 ----------
  const setAdmin = (v, privRows) => { isAdmin = v; if (privRows) PRIV = privRows; renderDash(); };
  const setPub = rows => { PUB = rows; renderDash(); };
  let store;
  if (window.FIREBASE_CONFIG) store = firebaseStore({ R, ITEMS, enc, dec, calc, setPub, setAdmin });
  else store = demoStore({ R, ITEMS, calc, setPub, setAdmin });

  if ($('ver')) $('ver').textContent = '版 ' + APP_VERSION;
  route(); refresh();
}

// ---------- 試作モード（保存しない） ----------
function demoStore({ R, ITEMS, calc, setPub, setAdmin }) {
  $('demoNote').hidden = false; $('again').hidden = false;
  $('live').classList.remove('on'); $('liveTxt').textContent = '試作モード（サンプルデータ）';
  let seed = 20261209; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const hard = new Set(ITEMS.filter(() => rnd() < .25).map(it => it.id));
  const DATA = Array.from({ length: 24 }, (_, i) => {
    const skill = .45 + rnd() * .5, a = {};
    ITEMS.forEach(it => { const base = hard.has(it.id) ? .45 : .78; const pr = Math.min(.97, base * (.6 + skill * .7)); const r = rnd(); a[it.id] = r < pr ? 'o' : (r < pr + (1 - pr) * (it.dai >= 3 ? .3 : .1) ? 'n' : 'x'); });
    return { kumi: 'ABCDEFGH'[i % 8], ban: 1 + Math.floor(i / 8) * 14 + Math.floor(rnd() * 13), a, t: new Date(2026, 11, 9, 10, 15 + Math.floor(i / 3), Math.floor(rnd() * 60)), rev: 1 };
  });
  const push = () => { setPub(DATA.map(r => ({ kumi: r.kumi, a: r.a }))); setAdmin(admin, DATA); };
  let admin = false;
  setTimeout(push, 0);
  return {
    async submit(rec) {
      const i = DATA.findIndex(r => r.kumi === rec.kumi && r.ban === rec.ban);
      const row = { kumi: rec.kumi, ban: rec.ban, a: rec.a, t: new Date(), rev: i >= 0 ? DATA[i].rev + 1 : 1 };
      if (i >= 0) DATA[i] = row; else DATA.push(row);
      push();
    },
    async login(pw) { if (pw !== String(window.ADMIN_PASSWORD)) throw new Error('bad'); admin = true; push(); },
    async logout() { admin = false; push(); },
    async removeMany(keys) { keys.forEach(k => { const i = DATA.findIndex(r => r.kumi + '-' + r.ban === k); if (i >= 0) DATA.splice(i, 1); }); push(); },
  };
}

// ---------- Firebase（Realtime Database） ----------
// 保存場所： seigo/{回のid}/{組-番号}
//   中身：組・番号・氏名・解答（o/x/n の文字列）・得点・最終送信時刻・送信回数
//   同じ組・番号で送ると、同じ場所に上書きされる。
function firebaseStore({ R, ITEMS, enc, dec, calc, setPub, setAdmin }) {
  const V = '10.12.2';
  let admin = false, rows = [];
  const ready = (async () => {
    const [appM, dbM] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-database.js`),
    ]);
    const app = appM.initializeApp(window.FIREBASE_CONFIG);
    return { dbM, db: dbM.getDatabase(app) };
  })();
  const push = () => { setPub(rows.map(r => ({ kumi: r.kumi, a: r.a }))); setAdmin(admin, rows); };
  const timer = setTimeout(() => { if (!$('conn').classList.contains('ok')) setConn('bad', 'Firebase接続できません'); }, 10000);

  ready.then(({ dbM, db }) => {
    // 接続状態（Firebase が用意している .info/connected を見る）
    let first = true;
    dbM.onValue(dbM.ref(db, '.info/connected'), snap => {
      if (snap.val() === true) { clearTimeout(timer); setConn('ok', 'Firebase接続済み'); }
      else if (!first) setConn('bad', 'Firebaseに接続していません');
      first = false;
    });
    // この回のデータを購読（リアルタイム）
    dbM.onValue(dbM.ref(db, `seigo/${R.id}`), snap => {
      const v = snap.val() || {};
      rows = [];
      Object.keys(v).forEach(key => {
        const d = v[key] || {}; const a = dec(d.a); const ban = Number(d.ban);
        if (a && /^[A-H]$/.test(d.kumi) && ban >= 1 && ban <= 45)
          rows.push({ kumi: d.kumi, ban, a, t: new Date(Number(d.at) || 0), rev: Number(d.rev) || 1 });
      });
      $('live').classList.add('on'); $('liveTxt').textContent = 'リアルタイム更新中';
      push();
    }, err => { $('live').classList.remove('on'); $('liveTxt').textContent = '集計を読み込めませんでした'; setConn('bad', 'Firebase接続できません'); console.error(err); });
    // 画面を閉じたりほかのアプリに切りかえたりして60秒たったら接続を切る（無料プランの同時接続100に配慮）
    let off = null;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) off = setTimeout(() => dbM.goOffline(db), 60000);
      else { clearTimeout(off); dbM.goOnline(db); }
    });
  }).catch(e => { clearTimeout(timer); $('liveTxt').textContent = 'Firebaseに接続できませんでした'; setConn('bad', 'Firebase接続できません'); console.error(e); });

  return {
    async submit(rec) {
      const { dbM, db } = await ready;
      const key = `${rec.kumi}-${rec.ban}`;
      // 同じ組・番号の記録があれば送信回数を1増やす（いま受け取っているデータから数える）
      const cur = rows.find(r => r.kumi === rec.kumi && r.ban === rec.ban);
      // set は記録をまるごと置きかえる（上書き）。氏名は送らない
      const job = dbM.set(dbM.ref(db, `seigo/${R.id}/${key}`), {
        kumi: rec.kumi, ban: rec.ban, a: enc(rec.a), score: calc(rec.a),
        at: dbM.serverTimestamp(), rev: (cur ? cur.rev : 0) + 1,
      });
      // 15秒たってもFirebaseから返事がなければ失敗として知らせる
      await Promise.race([job, new Promise((_, ng) => setTimeout(() => ng(new Error('timeout')), 15000))]).catch(e => { throw (e && e.message === 'timeout') ? { code: 'timeout' } : e; });
    },
    async login(pw) { if (pw !== String(window.ADMIN_PASSWORD)) throw new Error('bad'); admin = true; push(); },
    async logout() { admin = false; push(); },
    // まとめて削除：{ 'A-1': null, 'B-3': null, ... } を1回で書きこむ（null は削除の意味）
    async removeMany(keys) { const { dbM, db } = await ready; const up = {}; keys.forEach(k => up[k] = null); await dbM.update(dbM.ref(db, `seigo/${R.id}`), up); },
  };
}

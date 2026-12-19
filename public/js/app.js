import { deriveKeys, encryptJson, decryptJson, randomBytes, toB64, fromB64, answerStrength, KDF_DEFAULTS } from './crypto.js';

const root = document.getElementById('root');
const state = { key: null, cfg: null, me: null };
const SUGGESTED = ['Personal', 'Professional', 'Financial', 'Other'];

// ---------- tiny DOM helper (no innerHTML with user data)
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
// Standard outline eye / eye-off icons (24px grid), drawn with DOM calls so the strict CSP stays happy.
const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_EYE = [['path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }], ['circle', { cx: 12, cy: 12, r: 3 }]];
const ICON_EYE_OFF = [
  ['path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24' }],
  ['line', { x1: 1, y1: 1, x2: 23, y2: 23 }],
];
function icon(parts) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  for (const [k, v] of Object.entries({ width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const [tag, attrs] of parts) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    svg.append(el);
  }
  return svg;
}
// Password input with a show/hide button to reveal what was typed.
function pwField(id, label, extra = {}) {
  const input = h('input', { id, type: 'password', required: true, autocomplete: 'off', ...extra });
  const eye = h('button', { type: 'button', class: 'eye', 'aria-label': 'Show answer', 'aria-pressed': 'false', title: 'Show / hide' }, icon(ICON_EYE));
  eye.addEventListener('click', () => {
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    eye.setAttribute('aria-pressed', String(!showing));
    eye.setAttribute('aria-label', showing ? 'Show answer' : 'Hide answer');
    eye.classList.toggle('on', !showing);
    eye.replaceChildren(icon(showing ? ICON_EYE : ICON_EYE_OFF));
  });
  return h('div', {}, h('label', { for: id }, label), h('div', { class: 'pw' }, input, eye));
}
const show = (...nodes) => { root.replaceChildren(...nodes.filter((n) => n != null && n !== false)); };

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-requested-with': 'objectives' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'Request failed'), { status: res.status });
  return json;
}
const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

// ---------- entry
async function start() {
  state.cfg = await api('GET', '/api/config');
  try {
    state.me = await api('GET', '/api/me');
    document.getElementById('who').textContent = state.me.firstName;
    return state.key ? renderMain() : renderLogin(state.me.email, true);
  } catch {
    const mode = new URLSearchParams(location.search).get('mode');
    return mode === 'login' ? renderLogin() : renderSignup();
  }
}

// ---------- signup
function renderSignup() {
  const err = h('p', { class: 'err', role: 'alert' });
  const f = (id, label, attrs = {}, hint) =>
    h('div', {}, h('label', { for: id }, label, hint ? h('small', {}, ' ', hint) : null), h('input', { id, required: true, ...attrs }));
  const agree = h('input', { type: 'checkbox', id: 'agree' });
  const tip = h('p', { class: 'muted', 'aria-live': 'polite' }, 'Tip: a phrase of 2 or more words is harder for others to guess.');
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Create my Objectives space');
  const form = h('form', { class: 'card' },
    h('h1', {}, 'Start your ' + state.cfg.year + ' Objectives'),
    h('div', { class: 'row' }, f('first', 'First name', { autocomplete: 'given-name' }), f('last', 'Last name', { autocomplete: 'family-name' })),
    f('email', 'Email', { type: 'email', autocomplete: 'email' }, '(for reminders only)'),
    h('h2', {}, 'Your private key'),
    h('p', {}, 'Your objectives are encrypted with a key made from the answer to a hint question. Only you will know the answer, so nobody else can read your goals.'),
    h('details', { class: 'guide' }, h('summary', {}, 'How to choose a good question and answer'),
      h('ul', {},
        h('li', {}, 'Choose something personal that will not change and that you will remember in December 2027.'),
        h('li', {}, 'Nobody else should be able to guess it, including family. Avoid birthdays, pet names and anything on social media.'),
        h('li', {}, 'Prefer a short phrase of two or more words (a single word is allowed but easier to guess), for example about a street, a teacher or a book from your past. Never put the answer inside the question.'))),
    f('hint', 'Hint question', { maxlength: 200, placeholder: 'e.g. Which street did I learn to ride a bike on?' }),
    pwField('answer', 'Your answer'),
    tip,
    pwField('answer2', 'Repeat your answer'),
    h('p', { class: 'banner' }, 'If you forget this answer, your objectives cannot be recovered by anyone, including us. There is no reset.'),
    h('label', {}, agree, 'I understand I cannot reset this.'),
    err, btn, ' ', h('a', { href: '/app?mode=login', class: 'muted' }, 'Already registered? Sign in'));
  form.querySelector('#answer').addEventListener('input', (e) => {
    const r = answerStrength(e.target.value);
    tip.textContent = r.tip || (r.ok ? 'Looks good.' : 'Tip: a phrase of 2 or more words is harder for others to guess.');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    const v = (id) => form.querySelector('#' + id).value;
    const strength = answerStrength(v('answer'));
    if (!strength.ok) return (err.textContent = strength.reason);
    if (v('answer') !== v('answer2')) return (err.textContent = 'The two answers do not match.');
    if (!agree.checked) return (err.textContent = 'Please confirm that you understand there is no reset.');
    btn.disabled = true; btn.textContent = 'Securing your key...';
    try {
      const salt = randomBytes(16);
      const keys = await deriveKeys(v('answer'), salt, KDF_DEFAULTS);
      await api('POST', '/api/register', {
        firstName: v('first'), lastName: v('last'), email: v('email'), hintQuestion: v('hint'),
        kdfSalt: toB64(salt), kdfParams: KDF_DEFAULTS, authToken: keys.authToken,
      });
      state.key = keys.encKey;
      state.me = await api('GET', '/api/me');
      document.getElementById('who').textContent = state.me.firstName;
      renderMain();
    } catch (ex) {
      err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Create my Objectives space';
    }
  });
  show(form);
}

// ---------- login / unlock
function renderLogin(email = '', unlock = false) {
  const err = h('p', { class: 'err', role: 'alert' });
  const emailIn = h('input', { id: 'email', type: 'email', required: true, value: email, autocomplete: 'email' });
  const qBox = h('div');
  let challenge = null;
  const btn = h('button', { class: 'btn primary', type: 'submit' }, unlock ? 'Unlock' : 'Continue');
  const form = h('form', { class: 'card' },
    h('h1', {}, unlock ? 'Unlock your objectives' : 'Sign in'),
    unlock ? h('p', {}, 'Your key lives only in this browser tab. Enter your answer to unlock.') : null,
    h('label', { for: 'email' }, 'Email'), emailIn, qBox, err, btn, ' ',
    h('a', { href: '/app?mode=signup', class: 'muted' }, 'New here? Start'));
  async function loadQuestion() {
    challenge = await api('GET', '/api/challenge?email=' + encodeURIComponent(emailIn.value.trim()));
    const field = pwField('answer', challenge.hintQuestion);
    qBox.replaceChildren(field);
    const ans = field.querySelector('input');
    emailIn.readOnly = true; btn.textContent = unlock ? 'Unlock' : 'Sign in';
    ans.focus();
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.textContent = '';
    btn.disabled = true;
    try {
      if (!challenge) return await loadQuestion();
      const keys = await deriveKeys(form.querySelector('#answer').value, fromB64(challenge.kdfSalt), challenge.kdfParams);
      await api('POST', '/api/login', { email: emailIn.value.trim(), authToken: keys.authToken });
      state.key = keys.encKey;
      state.me = await api('GET', '/api/me');
      document.getElementById('who').textContent = state.me.firstName;
      renderMain();
    } catch (ex) { err.textContent = ex.message; }
    finally { btn.disabled = false; }
  });
  show(form);
  if (unlock && email) loadQuestion().catch((ex) => (err.textContent = ex.message));
}

// ---------- main
const emptyObj = () => ({ category: '', title: '', measure: '', target: '', deadline: '', why: '' });

async function renderMain() {
  const [objs, letter] = await Promise.all([api('GET', '/api/objectives'), api('GET', '/api/letter')]);
  const decoded = [];
  for (const o of objs) {
    const entries = [];
    for (const e of o.entries) entries.push({ ...e, data: await decryptJson(state.key, e.payload) });
    decoded.push({ id: o.id, data: await decryptJson(state.key, o.payload), entries });
  }
  const me = state.me;
  const lockText = me.locked
    ? 'Your objectives are locked. The original wording is final. Add comments below if priorities change.'
    : `You can edit freely until ${fmtDate(me.lockAt)}, when your first version locks automatically.`;

  const list = h('div');
  const cards = [];
  const addDraft = () => { const c = draftCard({ id: null, data: emptyObj() }); cards.push(c); list.append(c.el); return c; };
  decoded.forEach((o) => {
    if (me.locked) list.append(lockedCard(o));
    else { const c = draftCard(o); cards.push(c); list.append(c.el); }
  });
  if (!me.locked && decoded.length === 0) addDraft();

  const lockBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!confirm('Lock your objectives now? This is final: you will not be able to edit the wording again. You can still add comments and ratings.')) return;
    await Promise.all(cards.map((c) => c.save()));
    await api('POST', '/api/objectives/lock'); state.me = await api('GET', '/api/me'); renderMain();
  } }, 'Lock my objectives now');

  show(
    h('h1', {}, `Your ${state.cfg.year} Objectives`),
    h('p', { class: 'banner' + (me.locked ? ' ok' : '') }, lockText),
    me.midyearOpen && me.locked ? h('p', { class: 'banner' }, 'Mid-year rating is open. Rate each objective below.') : null,
    me.yearendOpen && me.locked ? h('p', { class: 'banner' }, 'Year-end rating is open. Rate each objective below.') : null,
    guide(),
    list,
    me.locked ? null : h('div', { class: 'actions' },
      h('button', { class: 'btn primary', type: 'button', onclick: addDraft }, '+ Add objective'), lockBtn),
    letterSection(letter),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: logout }, 'Sign out'),
      h('button', { class: 'btn', onclick: () => exportAll(decoded) }, 'Download my objectives (PDF)'),
      h('button', { class: 'btn danger', onclick: deleteAccount }, 'Delete everything'))
  );
}

function guide() {
  const swaps = [
    ['Get fitter', 'Run 5 km without stopping by 30 Jun 2027, tracked in a running app'],
    ['Save more', 'Save 3,00,000 in an emergency fund by 30 Sep 2027'],
    ['Sleep better', 'Average 7+ hours, in bed by 11 pm, 5 nights a week, tracked on my watch'],
    ['Learn something new', 'Learn conversational Spanish: finish an A2 course and hold a 10-minute conversation with a tutor by 30 Sep 2027'],
  ];
  return h('details', { class: 'card guide', open: true }, h('summary', {}, 'How to write a measurable objective'),
    h('p', {}, 'Formula: ', h('strong', {}, 'verb + what + by how much + by when'), '. Ask "why do I want this?" until you reach something you can measure.'),
    h('p', { class: 'banner ok' }, h('strong', {}, 'Keep it achievable. '), 'Choose objectives you can realistically reach. Early wins build the motivation to keep going, and an objective you drop in March helps nobody. The task is not to be the best in a single year. It is to make steady, honest progress.'),
    h('table', {}, h('tr', {}, h('th', {}, 'Instead of'), h('th', {}, 'Write')), ...swaps.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b)))),
    h('p', {}, 'Aim for 5 to 8 objectives in total so you can keep your focus. Use any categories you like, or none. Suggestions: Personal, Professional, Financial, Other.'));
}

// ---------- draft (editable) card with autosave in the same entry
function draftCard(o) {
  const data = { ...emptyObj(), ...o.data };
  let id = o.id, timer = null, saving = Promise.resolve();
  const status = h('span', { class: 'saved' }, id ? 'Encrypted & saved' : '');
  const dl = 'cats-' + Math.random().toString(36).slice(2);
  const inp = (key, label, opts = {}) => {
    const el = h(opts.area ? 'textarea' : 'input', { id: dl + key, ...(opts.area ? {} : { type: opts.type || 'text' }), list: opts.list, placeholder: opts.ph || '' });
    el.value = data[key] || '';
    if (opts.type === 'date') {
      const y = state.cfg.year;
      el.min = `${y}-01-01`; el.max = `${y}-12-31`;
      el.addEventListener('click', () => { try { el.showPicker(); } catch { /* older browsers: typing still works */ } });
      el.addEventListener('change', () => { if (el.value && (el.value < el.min || el.value > el.max)) el.value = ''; });
    }
    el.addEventListener('input', () => {
      if (opts.type === 'date' && el.value && (el.value < el.min || el.value > el.max)) { data[key] = ''; status.textContent = `Pick a date in ${state.cfg.year}`; return; }
      data[key] = el.value; status.textContent = 'Saving...'; clearTimeout(timer); timer = setTimeout(save, 700);
    });
    return h('div', {}, h('label', { for: dl + key }, label, opts.opt ? h('small', {}, ' (optional)') : null), el);
  };
  async function save() {
    if (!data.title.trim()) return (status.textContent = 'Add an objective to save');
    saving = saving.then(async () => {
      try {
        const payload = await encryptJson(state.key, data);
        if (id) await api('PUT', '/api/objectives/' + id, { payload });
        else id = (await api('POST', '/api/objectives', { payload })).id;
        status.textContent = 'Encrypted & saved';
      } catch (ex) { status.textContent = ex.message; }
    });
    return saving;
  }
  const catIn = inp('category', 'Category', { list: dl, opt: true, ph: 'Personal, Professional, Financial, or your own' });
  const chips = h('div', { class: 'chips' }, SUGGESTED.map((c) => h('button', { type: 'button', class: 'chip', onclick: () => { const i = catIn.querySelector('input'); i.value = c; i.dispatchEvent(new Event('input')); } }, c)));
  const el = h('div', { class: 'obj' },
    catIn, chips,
    inp('title', 'Objective', { ph: 'e.g. Run 5 km without stopping' }),
    inp('measure', 'How will you measure it?', { ph: 'e.g. Weekly run logged in a fitness app' }),
    h('div', { class: 'row' }, inp('target', 'Target', { ph: 'e.g. 5 km in under 35 minutes' }), inp('deadline', `Deadline (${state.cfg.year})`, { opt: true, type: 'date' })),
    inp('why', 'Why does it matter?', { area: true, opt: true }),
    h('div', { class: 'actions' }, status,
      h('button', { class: 'btn danger', type: 'button', onclick: async () => {
        if (id && !confirm('Delete this objective?')) return;
        if (id) await api('DELETE', '/api/objectives/' + id);
        el.remove();
      } }, 'Delete')));
  return { el, save: () => save() };
}

// ---------- locked card: read-only original + timeline
function lockedCard(o) {
  const d = o.data, me = state.me;
  const read = (label, v) => (v ? h('div', {}, h('label', {}, label), h('div', { class: 'field-read' }, v)) : null);
  const tl = h('div', { class: 'tl' });
  const refresh = () => {
    tl.replaceChildren(...o.entries.map((e) => h('div', { class: 'e' },
      h('div', { class: 'when' }, ({ comment: 'Comment', midyear_rating: 'Mid-year rating', final_rating: 'Year-end rating' })[e.kind], ' · ', fmtDate(e.createdAt.replace(' ', 'T') + 'Z')),
      e.kind === 'comment' ? h('div', { class: 'field-read' }, e.data.text) : h('div', {}, h('span', { class: 'score' }, e.data.rating + ' / 100'), e.data.reason ? ' · ' + e.data.reason : ''))));
  };
  refresh();
  const add = async (kind, data) => {
    const payload = await encryptJson(state.key, data);
    const r = await api('POST', `/api/objectives/${o.id}/entries`, { kind, payload });
    o.entries.push({ id: r.id, kind, data, createdAt: new Date().toISOString().slice(0, 19) }); refresh();
  };
  const comment = h('textarea', { placeholder: 'Priorities changed? Add a comment. The original stays as written.' });
  const rateForm = (kind, label) => {
    const range = h('input', { type: 'range', min: 0, max: 100, value: 50 });
    const out = h('strong', {}, '50');
    range.addEventListener('input', () => (out.textContent = range.value));
    const reason = h('input', { placeholder: 'One line: what helped or got in the way?' });
    return h('div', { class: 'card' }, h('label', {}, label, ' ', out, ' / 100'), range, reason,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => add(kind, { rating: Number(range.value), reason: reason.value }) }, 'Save rating')),
      ratingScale());
  };
  return h('div', { class: 'obj' },
    d.category ? h('span', { class: 'chip' }, d.category) : null,
    h('h2', {}, d.title), read('Measured by', d.measure), read('Target', d.target), read('Deadline', d.deadline), read('Why', d.why),
    h('h3', {}, 'Timeline'), tl,
    me.midyearOpen ? rateForm('midyear_rating', 'Mid-year rating') : null,
    me.yearendOpen ? rateForm('final_rating', 'Year-end rating') : null,
    comment,
    h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: async () => { if (!comment.value.trim()) return; await add('comment', { text: comment.value }); comment.value = ''; } }, 'Add comment')));
}

function ratingScale() {
  return h('details', {}, h('summary', {}, 'How to rate honestly'),
    h('p', {}, 'Rate the result against your own target, not your effort.'),
    h('ul', {},
      h('li', {}, '0: nothing happened, or I abandoned it'),
      h('li', {}, '1 to 25: started, but far from the target'),
      h('li', {}, '26 to 50: real progress, under half of the target'),
      h('li', {}, '51 to 75: more than half, target still missed'),
      h('li', {}, '76 to 99: nearly there, or met with caveats (for example, late)'),
      h('li', {}, '100: target fully met as written')),
    h('p', {}, 'A low score is information, not failure. If your priorities changed, say so in a comment.'));
}

// ---------- letter to self: has its own Seal button (and the same final deadline), separate from locking objectives
function letterSection(letter) {
  const year = state.cfg.year, reveal = fmtDate(state.cfg.letterRevealDate);
  const box = h('div', { class: 'card' }, h('h2', {}, `Letter to yourself in ${year}`));
  if (letter.sealed) {
    if (!letter.revealed) return box.append(h('p', {}, `Sealed. You can open it on ${reveal}.`)), box;
    const out = h('div', { class: 'field-read' }, 'Opening...');
    decryptJson(state.key, letter.payload).then((d) => (out.textContent = d.text)).catch(() => (out.textContent = 'Could not open the letter.'));
    return box.append(out), box;
  }
  if (!letter.exists && !letter.editable) return box.append(h('p', { class: 'muted' }, 'No letter was written.')), box;
  box.append(
    h('p', {}, `Optional. Write to the person you will be at the end of ${year}. Once sealed, it stays closed until ${reveal}.`),
    h('p', { class: 'muted' }, 'Where do you hope to be? What are you worried about? What advice would you give yourself?'),
    h('p', { class: 'muted' }, `You can keep editing until you seal it, or until ${fmtDate(letter.lockAt)}, when it seals automatically. Locking your objectives does not seal it.`),
    letterEditor(letter));
  return box;
}
function letterEditor(letter) {
  const ta = h('textarea', { placeholder: 'Dear future me...' });
  const status = h('span', { class: 'saved' }, letter.exists ? 'Encrypted & saved' : '');
  let timer = null, chain = Promise.resolve();
  if (letter.exists) decryptJson(state.key, letter.payload).then((d) => { if (!ta.value) ta.value = d.text; }).catch(() => (status.textContent = 'Could not open your draft.'));
  const save = () => {
    if (!ta.value.trim()) return chain;
    chain = chain.then(async () => {
      try { await api('PUT', '/api/letter', { payload: await encryptJson(state.key, { text: ta.value }) }); status.textContent = 'Encrypted & saved'; }
      catch (ex) { status.textContent = ex.message; }
    });
    return chain;
  };
  ta.addEventListener('input', () => { status.textContent = 'Saving...'; clearTimeout(timer); timer = setTimeout(save, 700); });
  const seal = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!ta.value.trim()) return (status.textContent = 'Write something first');
    if (!confirm(`Seal your letter? You will not be able to read or edit it until ${fmtDate(state.cfg.letterRevealDate)}.`)) return;
    clearTimeout(timer); await save();
    try { await api('POST', '/api/letter/seal'); renderMain(); } catch (ex) { status.textContent = ex.message; }
  } }, 'Seal my letter');
  return h('div', {}, ta, h('div', { class: 'actions' }, status, seal));
}

// ---------- account actions
async function logout() { await api('POST', '/api/logout'); state.key = null; location.href = '/'; }
async function deleteAccount() {
  if (!confirm('Permanently delete your account and all objectives? This cannot be undone.')) return;
  await api('DELETE', '/api/account'); state.key = null; location.href = '/';
}
// PDF via the browser's print engine ("Save as PDF"): handles every script/language (Hindi, Gujarati, rupee sign...)
// and keeps the decrypted text on this device.
function exportAll(objs) {
  const me = state.me, rows = [['category', 'Category'], ['measure', 'Measured by'], ['target', 'Target'], ['deadline', 'Deadline'], ['why', 'Why']];
  const kindName = { comment: 'Comment', midyear_rating: 'Mid-year rating', final_rating: 'Year-end rating' };
  const area = h('div', { id: 'print-area' },
    h('h1', {}, `My ${state.cfg.year} objectives`),
    h('p', {}, `${me.firstName} ${me.lastName} · exported ${fmtDate(new Date().toISOString())}`),
    objs.length ? null : h('p', {}, 'No objectives saved.'),
    objs.map((o, i) => h('section', { class: 'p-obj' },
      h('h2', {}, `${i + 1}. ${o.data.title}`),
      rows.filter(([k]) => o.data[k]).map(([k, label]) => h('p', {}, h('strong', {}, label + ': '), o.data[k])),
      o.entries.length ? h('h3', {}, 'Timeline') : null,
      o.entries.map((e) => h('p', { class: 'p-entry' },
        h('strong', {}, kindName[e.kind]), ' (' + fmtDate(e.createdAt.replace(' ', 'T') + 'Z') + '): ',
        e.kind === 'comment' ? e.data.text : `${e.data.rating} / 100` + (e.data.reason ? ' — ' + e.data.reason : ''))))));
  document.body.append(area);
  const prevTitle = document.title;
  document.title = `objectives-${state.cfg.year}`; // default file name in the save dialog
  const cleanup = () => { area.remove(); document.title = prevTitle; window.removeEventListener('afterprint', cleanup); };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

start().catch((e) => show(h('p', { class: 'err' }, 'Something went wrong: ' + e.message)));

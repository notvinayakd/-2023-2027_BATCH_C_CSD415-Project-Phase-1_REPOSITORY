// Every screen of the site. The address decides which screen is drawn; see SCREENS below.

// --- Small helpers -----------------------------------------------------------------------

class Html { constructor(text) { this.text = text; } }
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (v) => String(v).replace(/[&<>"']/g, (c) => ESCAPES[c]);
const toHtml = (v) => {
  if (v instanceof Html) return v.text;
  if (Array.isArray(v)) return v.map(toHtml).join('');
  return v === null || v === undefined || v === false ? '' : escape(v);
};
/** Builds HTML. Every value put into it is escaped unless it was built by html itself. */
const html = (parts, ...values) => new Html(parts.reduce((out, part, i) => out + toHtml(values[i - 1]) + part));

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-12-22T11:48:00Z becomes "22 Dec 2026, 11:48 UTC". */
const longTime = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}, ${iso.slice(11, 16)} UTC`;
const shortTime = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[iso.slice(5, 7) - 1]}, ${iso.slice(11, 16)}`;

class ApiFailure extends Error {
  constructor(status, body) {
    super(body?.message || 'Something went wrong. Try again.');
    this.status = status;
    this.fields = body?.fields;
  }
}

async function request(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiFailure(0, { message: 'The site can’t be reached. Check your connection and try again.' });
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* handled below */ }
  if (!res.ok || json === null) throw new ApiFailure(res.status, json);
  return { json, text };
}
const api = {
  get: async (path) => (await request('GET', path)).json,
  post: async (path, body = {}) => (await request('POST', path, body)).json,
  delete: async (path) => (await request('DELETE', path)).json
};

// --- What the page remembers ---------------------------------------------------------------

let session = { account: null, testingPhase: false, demoAccounts: [] };
let message = null; // Shown once, at the top of the next screen: { kind, text }.
let bookingDraft = null; // What was typed, kept if the session ends before it was sent.
let afterSignIn = null;

let installPrompt = null; // Set by the browser when this site can be installed as an app.

const role = () => session.account?.role;
const home = () => ({ sender: '/shipments', staff: '/work' })[role()] || '/';

// --- Pieces used by several screens --------------------------------------------------------

const PATHS = {
  booked: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7"/>',
  pickedUp: '<path d="M4 10v10h16V10"/><path d="M12 15V3M8 7l4-4 4 4"/>',
  truck: '<path d="M2 6h12v11H2zM14 10h4l4 4v3h-8z"/><circle cx="7" cy="18.5" r="2"/><circle cx="18" cy="18.5" r="2"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  tick: '<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 17.8v.2"/>',
  back: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  no: '<circle cx="12" cy="12" r="9.5"/><path d="M5.5 5.5l13 13"/>',
  right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  left: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  lock: '<path d="M5 11h14v10H5z"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
const icon = (name, size = 20, weight = 2) => new Html(`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${PATHS[name]}</svg>`);

// look: the colour group in styles.css. todo: the work list's words for the next step.
// button, ask, yes, final: the words staff see when they set this status.
const STATUS = {
  'Booked': { icon: 'booked', look: '', todo: 'Pick up' },
  'Picked up': { icon: 'pickedUp', look: 'moving', todo: 'Move to in transit', ask: 'Mark this shipment as picked up?', yes: 'Yes, it was picked up' },
  'In transit': { icon: 'truck', look: 'moving', todo: 'Send out for delivery', ask: 'Move this shipment to in transit?', yes: 'Yes, it is in transit' },
  'Out for delivery': { icon: 'pin', look: 'moving', todo: 'Deliver', ask: 'Send this shipment out for delivery?', yes: 'Yes, it is out for delivery' },
  'Delivered': { icon: 'tick', look: 'done', ask: 'Mark this shipment as delivered?', yes: 'Yes, it was delivered', final: true },
  'Delivery failed': { icon: 'alert', look: 'failed', todo: 'Try again or return', ask: 'Mark this delivery as failed?', yes: 'Yes, delivery failed' },
  'Returned': { icon: 'back', look: 'ended', ask: 'Mark this shipment as returned?', yes: 'Yes, it was returned', final: true },
  'Cancelled': { icon: 'no', look: 'ended' }
};
const slug = (status) => status.toLowerCase().replaceAll(' ', '-');
const statusFromSlug = (s) => Object.keys(STATUS).find((name) => slug(name) === s);

const chip = (status) => html`<span class="chip ${STATUS[status].look}">${icon(STATUS[status].icon, 17)}<span>${status}</span></span>`;
const testingTag = html`<span class="tag">Testing phase only</span>`;
const LOGO = new Html('<svg aria-hidden="true" width="30" height="30" viewBox="0 0 30 30"><rect width="30" height="30" rx="5" fill="#C2410C"/><path d="M7 8h9.5a7 7 0 0 1 0 14H7z" fill="none" stroke="#fff" stroke-width="3"/><path d="M4 15h9" stroke="#fff" stroke-width="3"/></svg>');
const brand = () => html`<a class="brand" href="${home()}">${LOGO}<span><strong>DemoShip</strong> Courier</span></a>`;

const facts = (rows) => html`<dl class="facts">${rows.map(([name, value, mono]) => html`<div><dt>${name}</dt><dd class="${mono ? 'mono' : ''}">${value}</dd></div>`)}</dl>`;
const packageFacts = (s) => [['Packages', s.packages], ['Weight', `${s.weightKg} kg`], ['Transport document', s.transportDocNo, true]];

function takeMessage() {
  if (!message) return '';
  const { kind, text } = message;
  message = null;
  return html`<p class="notice ${kind}" role="status">${text}</p>`;
}

/** The usual page: header, menu and content. */
function pageWith(current, content, { narrow = false } = {}) {
  const links = {
    sender: [['/shipments', 'My shipments'], ['/book', 'Book a shipment'], ['/', 'Track']],
    staff: [['/work', 'Work list'], ['/', 'Track']]
  }[role()] || [['/', 'Track'], ['/sign-in', 'Sign in']];
  return html`<header class="top"><div>${brand()}<nav aria-label="Main">
    ${links.map(([href, name]) => html`<a href="${href}" ${new Html(href === current ? 'aria-current="page"' : '')}>${name}</a>`)}
    ${session.account && html`<span class="who">Signed in as <span class="mono">${session.account.id}</span></span><button type="button" data-sign-out>Sign out</button>`}
  </nav></div></header>
  <main class="${narrow ? 'narrow' : ''}">${takeMessage()}${content}</main>`;
}

/** A staff step: a back arrow, a title and the content. */
const phoneStep = (title, back, content) => html`<div class="phone">
  <header class="step"><a class="back" href="${back}" aria-label="Back">${icon('left', 24)}</a><span>${title}</span></header>
  <main>${takeMessage()}${content}</main></div>`;

/** The 4 by 6 inch label, for the preview and for printing. */
function labelSheet(l) {
  const long = (text, limit) => (text.length > limit ? 'long' : '');
  return html`<div class="label"><div>
    <div class="name"><strong>DemoShip</strong> Courier</div>
    <div class="from"><small>From</small><br>${l.from}</div>
    <div>Deliver to<div class="to ${long(l.recipientName, 34)}">${l.recipientName}</div>
      <div class="street ${long(l.street, 45)}">${l.street}</div>
      <div class="to ${long(l.destination, 34)}">${l.destination}</div></div>
    <div class="pair"><div>Packages<b>${l.packages}</b></div><div>Weight<b>${l.weightKg} kg</b></div></div>
    <div>Transport document <span class="doc">${l.transportDocNo}</span></div>
    <div class="number">Tracking number<b>${l.trackingNo}</b></div>
  </div></div>`;
}

// --- Drawing and moving between screens ------------------------------------------------------

let drawing = 0;

function draw(title, content) {
  document.title = `${title} · DemoShip Courier`;
  $('#app').innerHTML = toHtml(content);
}

async function show() {
  const mine = ++drawing;
  const path = location.pathname.replace(/\/+$/, '') || '/';
  for (const [pattern, screen, needs] of SCREENS) {
    const match = pattern.exec(path);
    if (!match) continue;
    if (needs && role() !== needs) {
      afterSignIn = path;
      return go('/sign-in', { replace: true });
    }
    try {
      const args = match.slice(1).map((part) => {
        try { return decodeURIComponent(part); } catch { return part; }
      });
      // A screen loads its data first and returns a function that draws it.
      const render = await screen(...args);
      if (mine === drawing && render) render();
    } catch (err) {
      if (mine === drawing) showFailure(err, path);
    }
    return undefined;
  }
  draw('Page not found', pageWith('', html`<h1>Page not found</h1><p>There is nothing at this address.</p><p><a class="btn" href="${home()}">Go to the start</a></p>`));
  return undefined;
}

function go(path, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  scrollTo(0, 0);
  return show().then(() => {
    // Moves keyboard and screen reader users to the new screen.
    const heading = $('h1');
    if (heading && !$('#app').contains(document.activeElement)) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  });
}

/** Sends people whose session ended to Sign in, and back again afterwards. */
function sessionEnded(err) {
  if (err.status !== 401) return false;
  session.account = null;
  afterSignIn = location.pathname;
  message = { kind: 'bad', text: 'Your session ended. Sign in again to continue.' };
  go('/sign-in');
  return true;
}

function showFailure(err, path) {
  if (sessionEnded(err)) return;
  if (!(err instanceof ApiFailure)) console.error(err);
  const text = err instanceof ApiFailure ? err.message : 'Something went wrong. Try again.';
  draw('Something went wrong', pageWith('', html`<h1>That didn’t work</h1><p>${text}</p>
    <div class="tagged"><a class="btn main" href="${path}">Try again</a><a class="btn" href="${home()}">Go to the start</a></div>`));
}

/** Runs an action once at a time, with its button switched off meanwhile. */
async function busy(button, action) {
  if (button.disabled) return;
  button.disabled = true;
  try { await action(); } finally { button.disabled = false; }
}

/** Marks the fields the server refused, without touching what was typed. */
function markErrors(form, err) {
  for (const el of $$('[aria-invalid]', form)) el.removeAttribute('aria-invalid');
  for (const el of $$('.error', form)) { el.textContent = ''; el.hidden = true; }
  if (!err) return;
  const names = Object.keys(err.fields || {});
  for (const name of names) {
    const box = $(`#${name}-error`, form);
    if (box) { box.textContent = err.fields[name]; box.hidden = false; }
    for (const input of $$(`[name="${name}"]`, form)) input.setAttribute('aria-invalid', 'true');
  }
  const summary = $('#form-error', form);
  summary.textContent = err.message;
  summary.hidden = false;
  $('[aria-invalid]', form)?.focus();
}

// --- Track -----------------------------------------------------------------------------------

async function trackScreen(typed = '') {
  let shipment = null; let steps = []; let problem = null;
  if (typed) {
    try {
      const address = `/api/track/${encodeURIComponent(typed)}`;
      const [record, past] = await Promise.all([api.get(address), api.get(`${address}/history`)]);
      shipment = record;
      steps = past.history;
    } catch (err) {
      if (err.status !== 404) throw err;
      problem = err.message;
    }
  }
  return () => {
    draw(shipment ? shipment.trackingNo : 'Track a shipment', pageWith('/', html`<h1>Track a shipment</h1>
      <form class="search" novalidate><label for="number">Tracking number</label>
        <div><input id="number" name="number" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="TRK-" value="${shipment?.trackingNo ?? typed}" aria-describedby="number-error" ${new Html(problem ? 'aria-invalid="true"' : '')}>
        <button class="btn main big">Track</button></div>
        <p class="error" id="number-error" role="alert" ${new Html(problem ? '' : 'hidden')}>${problem}</p></form>
      ${shipment && trackResult(shipment, steps)}`));
    $('.search').addEventListener('submit', (event) => {
      event.preventDefault();
      const input = $('#number');
      const number = input.value.trim();
      if (number) { go(`/track/${encodeURIComponent(number)}`); return; }
      input.setAttribute('aria-invalid', 'true');
      $('#number-error').textContent = 'Enter a tracking number.';
      $('#number-error').hidden = false;
      input.focus();
    });
  };
}

function trackResult(s, steps) {
  const look = STATUS[s.status];
  return html`<section class="hero solid ${look.look}" aria-label="Current status">
      <div>${icon(look.icon, 68, 1.8)}<div><strong>${s.status}</strong><time datetime="${s.statusSetAt}">${longTime(s.statusSetAt)}</time></div></div>
      <div class="route"><span>${s.origin}</span>${icon('right', 26)}<span>${s.destination}</span></div></section>
    <div class="columns"><section class="card"><h2>Timeline</h2><ol class="timeline">
      ${steps.map((step, i) => html`<li><span class="dot ${i === 0 ? `solid ${STATUS[step.status].look}` : ''}">${icon(STATUS[step.status].icon)}</span>
        <div><strong>${step.status}</strong><span class="small muted">${longTime(step.statusSetAt)}, set by <span class="mono">${step.statusSetBy}</span></span></div></li>`)}</ol></section>
    <div class="stack"><section class="card"><h2>Package details</h2>${facts(packageFacts(s))}</section>
      ${session.testingPhase && html`<section class="card"><div class="tagged"><h2>Public record</h2>${testingTag}</div>
        <p class="muted">The raw data for this shipment, as other systems read it.</p>
        <a class="btn" href="/track/${s.trackingNo}/record">Open the record</a></section>`}</div></div>`;
}

const MEANINGS = {
  trackingNo: 'Courier’s reference', status: 'Current status', statusCode: 'Status as a number',
  transportDocNo: 'Bill of lading or airway bill number', origin: 'City and country only',
  destination: 'City and country only', packages: 'Number of packages', weightKg: 'Total weight in kilograms',
  statusSetBy: 'Account that set the status', statusSetAt: 'When it was set, in UTC',
  recordHash: 'SHA-256 of the fields above'
};

async function recordScreen(typed) {
  if (!session.testingPhase) return go(`/track/${encodeURIComponent(typed)}`, { replace: true });
  const { json: record, text } = await request('GET', `/api/track/${encodeURIComponent(typed)}`);
  const address = `/api/track/${record.trackingNo}`;
  return () => {
    draw(`Record for ${record.trackingNo}`, pageWith('', html`<div class="split"><div class="intro">
        <h1>Record for <span class="mono">${record.trackingNo}</span></h1>
        <p class="muted">This is the raw public data for this shipment. It stays the same, byte for byte, until the shipment changes.</p></div>
        <a class="btn" href="/track/${record.trackingNo}">${icon('left', 19)}<span>Back to tracking</span></a></div>
      <section class="card address"><strong>Public address</strong><code>${address}</code><button type="button" class="btn" id="copy">Copy address</button></section>
      <div class="table" tabindex="0" role="region" aria-label="Record fields"><table class="record"><thead><tr><th scope="col">Field</th><th scope="col">Value</th><th scope="col">Meaning</th></tr></thead><tbody>
        ${Object.entries(record).map(([name, value]) => html`<tr><th scope="row" class="mono">${name}</th>
          <td class="mono ${name.startsWith('status') && !name.startsWith('statusSet') ? 'marked' : ''}">${value}</td><td class="muted">${MEANINGS[name]}</td></tr>`)}</tbody></table></div>
      <section><h2>What the address returns</h2><pre>${text.trim()}</pre></section>
      <p class="muted">Names, street addresses, phone numbers and signatures are never on this page.</p>`));
    $('#copy').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      try {
        await navigator.clipboard.writeText(location.origin + address);
        button.textContent = 'Copied';
      } catch { button.textContent = 'Couldn’t copy'; }
      setTimeout(() => { button.textContent = 'Copy address'; }, 2000);
    });
  };
}

// --- Sign in ----------------------------------------------------------------------------------

function signInScreen() {
  if (session.account) return go(home(), { replace: true });
  const demo = session.demoAccounts;
  const group = (title, wanted, about) => html`<fieldset><legend>${title}</legend>
    ${demo.filter((a) => a.role === wanted).map((a) => html`<label class="choice"><input type="radio" name="accountId" value="${a.id}" ${new Html(a === demo[0] ? 'checked' : '')}>
      <span><strong class="mono">${a.id}</strong><span class="small muted">${about}</span></span></label>`)}</fieldset>`;
  const accounts = demo.length
    ? html`<div class="tagged"><h2>Demo accounts</h2>${testingTag}</div>
      ${group('Sender', 'sender', 'Books shipments and prints labels')}
      ${group('Courier staff', 'staff', 'Updates the status of shipments')}`
    : html`<div class="field"><label for="accountId">Account</label><input id="accountId" name="accountId" autocomplete="username" autocapitalize="none" spellcheck="false" aria-describedby="accountId-error">
      <span class="error" id="accountId-error" hidden></span></div>`;
  return () => {
    draw('Sign in', pageWith('/sign-in', html`<div class="intro"><h1>Sign in</h1>
        <p class="muted">${demo.length ? 'Pick a demo account and enter its password.' : 'Enter your account and password.'} You don’t need to sign in to track a shipment.</p></div>
      <form class="card signin" novalidate>${accounts}
        <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" aria-describedby="password-error form-error">
          <span class="error" id="password-error" hidden></span></div>
        <p class="error" id="form-error" role="alert" hidden></p>
        <button class="btn main big">Sign in</button></form>`, { narrow: true }));
    const form = $('.signin');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      busy($('button', form), async () => {
        markErrors(form);
        const { accountId, password } = Object.fromEntries(new FormData(form));
        try {
          session = await api.post('/api/session', { accountId, password });
        } catch (err) {
          markErrors(form, err);
          if (err.status === 401) $('#password').select();
          return;
        }
        // Goes back to where they were heading, if that screen is for this account.
        const wanted = afterSignIn;
        afterSignIn = null;
        const allowed = SCREENS.some(([pattern, , needs]) => needs === role() && wanted && pattern.test(wanted));
        await go(allowed ? wanted : home(), { replace: true });
      });
    });
  };
}

async function signOut() {
  try {
    session = await api.delete('/api/session');
  } catch (err) {
    message = { kind: 'bad', text: `You are still signed in. ${err.message}` };
    await show();
    return;
  }
  bookingDraft = null;
  afterSignIn = null;
  await go('/sign-in');
}

// --- Sender -------------------------------------------------------------------------------------

async function shipmentsScreen() {
  const { shipments } = await api.get('/api/shipments');
  const closed = ['Cancelled', 'Delivered', 'Returned'];
  const row = (s) => html`<tr><th scope="row"><a href="/track/${s.trackingNo}">${s.trackingNo}</a></th><td>${s.destination}</td>
    <td>${chip(s.status)}</td><td class="small muted">${shortTime(s.statusSetAt)}</td>
    <td>${closed.includes(s.status) ? html`<span class="small muted">Nothing to do</span>` : html`<div class="actions">
      <button type="button" class="btn little" data-print="${s.trackingNo}" aria-label="Print label for ${s.trackingNo}">Print label</button>
      ${s.status === 'Booked' && html`<button type="button" class="btn little stop" data-cancel="${s.trackingNo}" aria-label="Cancel ${s.trackingNo}">Cancel</button>`}</div>`}</td></tr>`;
  return () => {
    draw('My shipments', pageWith('/shipments', html`<div class="split"><h1>My shipments</h1><a class="btn main" href="/book">Book a shipment</a></div>
      ${shipments.length ? html`<div class="table" tabindex="0" role="region" aria-label="My shipments"><table class="shipments"><thead><tr><th scope="col">Tracking number</th><th scope="col">Destination</th><th scope="col">Status</th><th scope="col">Last update, UTC</th><th scope="col">Actions</th></tr></thead>
        <tbody>${shipments.map(row)}</tbody></table></div>` : html`<p class="notice">You haven’t booked anything yet.</p>`}
      <p class="muted">A shipment can be cancelled only while it is Booked. After pickup, only courier staff can change its status.</p>
      <dialog aria-labelledby="cancel-title"><form method="dialog"><h2 id="cancel-title">Cancel this shipment?</h2>
        <p><strong class="mono" id="cancel-number"></strong><br>This is final. You can’t change it later.</p>
        <p class="error" id="cancel-error" role="alert" hidden></p>
        <div class="buttons"><button class="btn" value="keep">Keep it</button><button type="button" class="btn stop" id="cancel-yes">Yes, cancel it</button></div></form></dialog>`));
    for (const button of $$('[data-print]')) {
      button.addEventListener('click', () => printLabel(shipments.find((s) => s.trackingNo === button.dataset.print)));
    }
    const dialog = $('dialog');
    for (const button of $$('[data-cancel]')) {
      button.addEventListener('click', () => {
        $('#cancel-number').textContent = button.dataset.cancel;
        $('#cancel-error').hidden = true;
        dialog.showModal();
      });
    }
    $('#cancel-yes').addEventListener('click', (event) => busy(event.currentTarget, async () => {
      const number = $('#cancel-number').textContent;
      try {
        await api.post(`/api/shipments/${number}/cancel`);
      } catch (err) {
        if (sessionEnded(err)) return;
        $('#cancel-error').textContent = err.message;
        $('#cancel-error').hidden = false;
        return;
      }
      message = { kind: 'good', text: `${number} was cancelled.` };
      await show();
    }));
    // After a refusal the list behind the question may be out of date.
    dialog.addEventListener('close', () => { if (!$('#cancel-error').hidden) show(); });
  };
}

function printLabel(s) {
  $('#print').innerHTML = toHtml(labelSheet({ ...s, ...s.label }));
  document.body.classList.add('label-only');
  window.print();
}
window.addEventListener('afterprint', () => document.body.classList.remove('label-only'));

function bookScreen() {
  const draft = bookingDraft || {};
  const field = (name, label, { wide, hint, mono, max, number } = {}) => html`<div class="field ${wide ? 'wide' : ''}"><label for="${name}">${label}</label>
    <input id="${name}" name="${name}" value="${draft[name] ?? ''}" autocomplete="off" class="${mono ? 'mono' : ''}" ${new Html(number ? `type="number" min="0" step="${number}"` : `maxlength="${max}"`)} aria-describedby="${name}-error${hint ? ` ${name}-hint` : ''}">
    ${hint && html`<span class="hint" id="${name}-hint">${hint}</span>`}<span class="error" id="${name}-error" hidden></span></div>`;
  return () => {
    draw('Book a shipment', pageWith('/book', html`<h1>Book a shipment</h1><div class="booking"><form novalidate>
      <fieldset class="card"><legend>Transport document</legend><p>The reference printed on your shipping paperwork.</p><div class="fields">
        ${field('transportDocNo', 'Transport document number', { wide: true, mono: true, max: 40, hint: 'Bill of lading or airway bill number.' })}</div></fieldset>
      <fieldset class="card"><legend>Recipient and destination</legend><p>The name and street are printed on the label only. The city and country are public.</p><div class="fields">
        ${field('recipientName', 'Recipient name', { max: 60 })}${field('street', 'Street address', { max: 100 })}
        ${field('city', 'City', { max: 50 })}${field('country', 'Country', { max: 50 })}</div></fieldset>
      <fieldset class="card"><legend>Packages</legend><p>What you are handing to the courier.</p><div class="fields">
        ${field('packages', 'Number of packages', { number: '1' })}${field('weightKg', 'Total weight in kg', { number: 'any' })}
        ${field('contents', 'Contents', { wide: true, max: 120 })}</div></fieldset>
      <p class="error" id="form-error" role="alert" hidden></p>
      <div class="tagged"><button class="btn main big">Book shipment</button><span class="muted">You can cancel until the courier picks it up.</span></div></form>
      <aside class="card" aria-label="Label preview"><h2>Label preview</h2><div class="sheet"></div><p class="small muted">You get the tracking number after booking.</p></aside></div>`));

    const form = $('.booking form');
    const values = () => Object.fromEntries(new FormData(form));
    const preview = () => {
      const v = values();
      const { name, city, country } = session.account;
      const samePlace = v.city.trim().toLowerCase() === v.country.trim().toLowerCase();
      $('.sheet').innerHTML = toHtml(labelSheet({
        from: `${name}, ${city}, ${country}`, recipientName: v.recipientName || 'Recipient', street: v.street || 'Street address',
        destination: (samePlace ? [v.country] : [v.city, v.country]).filter(Boolean).join(', ') || 'City, country',
        packages: v.packages || '–', weightKg: v.weightKg || '–', transportDocNo: v.transportDocNo || '–', trackingNo: 'TRK-…'
      }));
    };
    form.addEventListener('input', () => { bookingDraft = values(); preview(); });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      busy($('button', form), async () => {
        markErrors(form);
        bookingDraft = values();
        let booked;
        try {
          booked = await api.post('/api/shipments', values());
        } catch (err) {
          if (!sessionEnded(err)) markErrors(form, err);
          return;
        }
        bookingDraft = null;
        message = { kind: 'good', text: `Booked. The tracking number is ${booked.trackingNo}. Print its label next.` };
        await go('/shipments');
      });
    });
    preview();
  };
}

// --- Courier staff --------------------------------------------------------------------------------

async function workScreen() {
  const { shipments } = await api.get('/api/work');
  return () => draw('Work list', html`<div class="phone"><header>${brand()}<button type="button" data-sign-out>Sign out</button></header>
    <main>${takeMessage()}<div class="count"><h1>Work list</h1><span class="small muted">${shipments.length} waiting</span></div>
      ${shipments.length ? html`<ul class="parcels">${shipments.map((s) => html`<li><a href="/work/${s.trackingNo}">
        <span><span class="mono">${s.trackingNo}</span>${chip(s.status)}</span><span class="muted">To ${s.destination}</span>
        <span><span>Next: <strong>${STATUS[s.status].todo}</strong></span>${icon('right')}</span></a></li>`)}</ul>`
    : html`<p class="notice">Nothing is waiting. New bookings appear here.</p>`}
      <button type="button" class="btn" id="install" ${new Html(installPrompt ? '' : 'hidden')}>Install the app on this phone</button></main></div>`);
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  const button = $('#install');
  if (button) button.hidden = false;
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('#install') || !installPrompt) return;
  // The browser asks its own question, and only once for each prompt.
  installPrompt.prompt();
  installPrompt = null;
  $('#install').hidden = true;
});

// An installed app stays open for days, so the list is refreshed when staff return to it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && location.pathname === '/work' && role() === 'staff') show();
});

async function parcelScreen(number) {
  const s = await api.get(`/api/work/${encodeURIComponent(number)}`);
  const button = (status, i) => {
    const kind = { 'Delivered': 'go', 'Delivery failed': 'stop', 'Returned': 'stop' }[status] || (i === 0 ? 'main' : '');
    return html`<a class="btn big ${kind}" href="/work/${s.trackingNo}/${slug(status)}">${icon(STATUS[status].icon, 24)}<span>${status}</span></a>`;
  };
  return () => draw(`Update ${s.trackingNo}`, phoneStep('Update status', '/work', html`<div class="parcel"><h1 class="mono">${s.trackingNo}</h1>${chip(s.status)}
      <span class="small muted">Since ${longTime(s.statusSetAt)}</span></div>${facts([['To', s.destination], ...packageFacts(s)])}
    <section class="choices">${s.next.length ? html`<h2>What happened?</h2>${s.next.map(button)}<p class="small muted">Only the next valid steps are shown.</p>`
    : html`<p class="notice">This shipment is finished. Its status can’t change any more.</p><a class="btn big" href="/work">Back to work list</a>`}</section>`));
}

async function confirmScreen(number, wanted) {
  const status = statusFromSlug(wanted);
  const s = await api.get(`/api/work/${encodeURIComponent(number)}`);
  const parcel = `/work/${s.trackingNo}`;
  if (!s.next.includes(status)) return go(parcel, { replace: true });
  const { ask, yes, final } = STATUS[status];
  return () => {
    draw(ask, phoneStep(status === 'Delivered' ? 'Confirm delivery' : 'Confirm', parcel, html`<div class="parcel"><h1>${ask}</h1><span class="mono"><strong>${s.trackingNo}</strong></span></div>
      ${facts([['To', s.destination], ...packageFacts(s)])}
      ${final && html`<section class="warning">${icon('lock', 24)}<p><strong>This is final.</strong> You can’t change it later.</p></section>`}
      <div class="choices"><p class="error" id="confirm-error" role="alert" hidden></p>
        <button type="button" class="btn big ${status === 'Delivery failed' || status === 'Returned' ? 'stop' : status === 'Delivered' ? 'go' : 'main'}" id="yes">${icon(STATUS[status].icon, 24)}<span>${yes}</span></button>
        <a class="btn big" href="${parcel}">Go back</a></div>`));
    $('#yes').addEventListener('click', (event) => busy(event.currentTarget, async () => {
      let changed;
      try {
        changed = await api.post(`/api/work/${s.trackingNo}/status`, { status });
      } catch (err) {
        if (sessionEnded(err)) return;
        if (err.status === 409) { message = { kind: 'bad', text: err.message }; await go(parcel, { replace: true }); return; }
        $('#confirm-error').textContent = err.message;
        $('#confirm-error').hidden = false;
        return;
      }
      // The result replaces the question, so that Back does not ask it again.
      history.replaceState({}, '', parcel);
      drawing += 1;
      draw(changed.status, html`<div class="phone solid ${STATUS[changed.status].look}"><main><div class="result" role="status">${icon(STATUS[changed.status].icon, 112, 1.6)}
        <h1 tabindex="-1">${changed.status}</h1><span class="mono">${changed.trackingNo}</span><span>${longTime(changed.statusSetAt)}<br>Set by ${changed.statusSetBy}</span></div>
        <a class="btn big" href="/work">Back to work list</a></main></div>`);
      scrollTo(0, 0);
      $('h1').focus();
    }));
  };
}

// --- Addresses ---------------------------------------------------------------------------------------

// [address, screen, the role it needs]
const SCREENS = [
  [/^\/$/, trackScreen],
  [/^\/track\/([^/]+)$/, trackScreen],
  [/^\/track\/([^/]+)\/record$/, recordScreen],
  [/^\/sign-in$/, signInScreen],
  [/^\/shipments$/, shipmentsScreen, 'sender'],
  [/^\/book$/, bookScreen, 'sender'],
  [/^\/work$/, workScreen, 'staff'],
  [/^\/work\/([^/]+)$/, parcelScreen, 'staff'],
  [/^\/work\/([^/]+)\/([a-z-]+)$/, confirmScreen, 'staff']
];

document.addEventListener('click', (event) => {
  const out = event.target.closest('[data-sign-out]');
  if (out) { busy(out, signOut); return; }
  const link = event.target.closest('a[href^="/"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  go(link.getAttribute('href'));
});
window.addEventListener('popstate', show);

async function begin() {
  try {
    session = await api.get('/api/session');
  } catch (err) {
    draw('Not available', html`<main><h1>DemoShip Courier isn’t available</h1><p>${err.message}</p><p><button type="button" class="btn main" id="again">Try again</button></p></main>`);
    $('#again').addEventListener('click', begin);
    return;
  }
  await show();
}
begin();

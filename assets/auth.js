import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL  = 'https://zuatzudrswlcbdgfneya.supabase.co';
const SUPABASE_ANON = 'sb_publishable_nTlaaC4KPSlfRCs9PC6GjA_qBgnve9y';
const EMAIL_DOMAIN  = 'kardline.app';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = id => document.getElementById(id);
const gate = $('gate'), acct = $('acct'), who = $('who'), bal = $('bal');
const regForm = $('regForm'), logForm = $('logForm'), recForm = $('recForm');
const regErr = $('regErr'), logErr = $('logErr'), recErr = $('recErr');
const tabReg = $('tabReg'), tabLog = $('tabLog'), recLink = $('recLink');
const pinModal = $('pinModal'), pinForm = $('pinForm'), pinTitle = $('pinTitle');
const pinInput = $('pinInput'), pinConfirm = $('pinConfirm'), pinErr = $('pinErr');
const keyModal = $('keyModal'), keyOut = $('keyOut');

const emailFor = name => `${name.toLowerCase()}@${EMAIL_DOMAIN}`;
const normTg   = v => v.trim().replace(/^@+/, '').toLowerCase();
const tgOK     = v => /^[a-z0-9_]{5,32}$/.test(normTg(v));
const nameOK   = v => /^[a-z0-9_.-]{3,24}$/i.test(v);
const money    = c => '$' + (c / 100).toFixed(2);

function errText(err) {
  const m = (err?.message || '').toLowerCase();
  if (/fetch|network|load failed/.test(m)) return "CAN'T REACH SUPABASE — CHECK PROJECT URL, KEY, OR PAUSED PROJECT";
  if (/wrong pin/.test(m)) return 'WRONG PIN';
  if (/insufficient/.test(m)) return 'INSUFFICIENT BALANCE';
  if (/set a pin/.test(m)) return 'SET A PIN FIRST';
  return (err?.message || 'REQUEST FAILED').toUpperCase();
}

const gateOpen  = () => { gate.hidden = false; document.body.classList.add('locked'); };
const gateClose = () => { gate.hidden = true;  document.body.classList.remove('locked'); };

/* ---------- recovery key ---------- */
const makeKey = () => {
  const a = new Uint8Array(20);
  crypto.getRandomValues(a);
  return [...a].map(b => '0123456789abcdef'[b & 15]).join('');
};
const groupKey = k => k.replace(/(.{5})/g, '$1-').replace(/-$/, '');
const normKey  = v => v.toLowerCase().replace(/[^a-z0-9]/g, '');

function showKey(key) {
  keyOut.textContent = groupKey(key);
  keyModal.hidden = false;
  document.body.classList.add('locked');
}

/* ---------- pin ---------- */
let hasPin = false, pinResolve = null;

function askPin() {
  return new Promise(resolve => {
    pinResolve = resolve;
    pinTitle.textContent = hasPin ? 'Enter your PIN' : 'Set a PIN';
    pinConfirm.hidden = hasPin;
    pinInput.value = ''; pinConfirm.value = ''; pinErr.textContent = '';
    pinModal.hidden = false;
    pinInput.focus();
  });
}

function closePin(value) {
  pinModal.hidden = true;
  if (pinResolve) { pinResolve(value); pinResolve = null; }
}

pinForm.addEventListener('submit', async e => {
  e.preventDefault();
  pinErr.textContent = '';
  const pin = pinInput.value.trim();

  if (!/^[0-9]{4,6}$/.test(pin)) { pinErr.textContent = 'PIN: 4-6 DIGITS'; return; }
  if (!hasPin && pin !== pinConfirm.value.trim()) { pinErr.textContent = 'PINS DO NOT MATCH'; return; }

  if (!hasPin) {
    const { error } = await sb.rpc('set_pin', { p_pin: pin });
    if (error) { pinErr.textContent = errText(error); return; }
    hasPin = true;
  }
  closePin(pin);
});

$('pinCancel').addEventListener('click', () => closePin(null));

/* ---------- profile ---------- */
async function ensureProfile(session) {
  const { data } = await sb.from('profiles')
    .select('telegram,balance_cents,pin_hash').eq('id', session.user.id).maybeSingle();
  if (data) return data;

  const md = session.user.user_metadata || {};
  if (!md.display_name || !md.telegram) return null;
  const { data: made } = await sb.from('profiles')
    .insert({ id: session.user.id, display_name: md.display_name, telegram: md.telegram })
    .select('telegram,balance_cents,pin_hash').maybeSingle();
  return made || null;
}

async function loadHistory() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return;

  const [d, w] = await Promise.all([
    sb.from('deposits').select('amount_cents,asset,status,created_at').order('id', { ascending: false }).limit(20),
    sb.from('withdrawals').select('amount_cents,asset,status,created_at').order('id', { ascending: false }).limit(20)
  ]);

  const line = r => `<div><span>${money(r.amount_cents)} · ${r.asset}</span><span class="pill ${r.status === 'confirmed' || r.status === 'paid' ? 'ok' : r.status === 'rejected' ? 'bad' : ''}">${r.status}</span></div>`;
  $('depHist').innerHTML = (d.data || []).map(line).join('') || '<div><span>no deposits yet</span></div>';
  $('wdHist').innerHTML  = (w.data || []).map(line).join('') || '<div><span>no payouts yet</span></div>';
}

async function sync() {
  const { data: { session } } = await sb.auth.getSession();
  const p = session ? await ensureProfile(session) : null;

  if (p) {
    hasPin = !!p.pin_hash;
    who.textContent = p.telegram;
    bal.textContent = money(p.balance_cents);
    acct.hidden = false;
    gateClose();
    loadHistory();
  } else {
    hasPin = false;
    who.textContent = '';
    acct.hidden = true;
    gateOpen();
  }
}

async function taken(name, tg) {
  const { data: n } = await sb.from('profiles').select('id').eq('display_name', name).limit(1);
  if (n?.length) return 'DISPLAY NAME ALREADY TAKEN';
  const { data: t } = await sb.from('profiles').select('id').eq('telegram', tg).limit(1);
  if (t?.length) return 'TELEGRAM ALREADY LINKED TO AN ACCOUNT';
  return null;
}

/* ---------- tabs ---------- */
function showForm(which) {
  [regForm, logForm, recForm].forEach(f => { f.hidden = f !== which; });
  [regErr, logErr, recErr].forEach(e => { e.textContent = ''; });
  tabReg.classList.toggle('on', which === regForm);
  tabLog.classList.toggle('on', which === logForm);
  tabReg.setAttribute('aria-selected', String(which === regForm));
  tabLog.setAttribute('aria-selected', String(which === logForm));
  if (which === recForm) tabReg.classList.remove('on'), tabLog.classList.remove('on');
}
tabReg.addEventListener('click', () => showForm(regForm));
tabLog.addEventListener('click', () => showForm(logForm));
recLink.addEventListener('click', e => { e.preventDefault(); showForm(recForm); });

/* ---------- register ---------- */
regForm.addEventListener('submit', async e => {
  e.preventDefault();
  regErr.textContent = '';

  const name = $('rName').value.trim();
  const tg   = $('rTg').value.trim();
  const pass = $('rPass').value;

  if (!nameOK(name)) { regErr.textContent = 'DISPLAY NAME: 3-24 CHARS, LETTERS NUMBERS . _ -'; return; }
  if (!tgOK(tg))     { regErr.textContent = 'TELEGRAM: 5-32 CHARS, LETTERS NUMBERS UNDERSCORE'; return; }
  if (pass.length < 8) { regErr.textContent = 'PASSWORD: MINIMUM 8 CHARACTERS'; return; }

  const btn = regForm.querySelector('button[type=submit]');
  const key = makeKey();
  btn.disabled = true;
  try {
    const clash = await taken(name, normTg(tg));
    if (clash) { regErr.textContent = clash; return; }

    const { data, error } = await sb.auth.signUp({
      email: emailFor(name),
      password: pass,
      options: { data: { display_name: name, telegram: normTg(tg) } }
    });
    if (error) {
      if (/saving new user/i.test(error.message)) {
        regErr.textContent = (await taken(name, normTg(tg))) || 'SIGN-UP FAILED, TRY AGAIN';
        return;
      }
      throw error;
    }
    if (!data.session) { regErr.textContent = 'CHECK YOUR EMAIL TO CONFIRM'; return; }

    await sb.rpc('set_recovery_key', { p_key: key });
    regForm.reset();
    await sync();
    showKey(key);
  } catch (err) {
    regErr.textContent = errText(err);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- login ---------- */
logForm.addEventListener('submit', async e => {
  e.preventDefault();
  logErr.textContent = '';

  const name = $('lName').value.trim();
  const pass = $('lPass').value;
  if (!name || !pass) { logErr.textContent = 'NAME AND PASSWORD REQUIRED'; return; }

  const btn = logForm.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const { error } = await sb.auth.signInWithPassword({ email: emailFor(name), password: pass });
    if (error) { logErr.textContent = /invalid login/i.test(error.message) ? 'WRONG NAME OR PASSWORD' : errText(error); return; }
    logForm.reset();
    await sync();
  } catch (err) {
    logErr.textContent = errText(err);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- recovery ---------- */
recForm.addEventListener('submit', async e => {
  e.preventDefault();
  recErr.textContent = '';

  const name = $('cName').value.trim();
  const key  = normKey($('cKey').value);
  const pass = $('cPass').value;

  if (!name) { recErr.textContent = 'DISPLAY NAME REQUIRED'; return; }
  if (key.length !== 20) { recErr.textContent = 'RECOVERY KEY IS 20 CHARACTERS'; return; }
  if (pass.length < 8) { recErr.textContent = 'NEW PASSWORD: MINIMUM 8 CHARACTERS'; return; }

  const btn = recForm.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    const { data, error } = await sb.rpc('recover_password', {
      p_name: name, p_key: key, p_new_password: pass
    });
    if (error) { recErr.textContent = errText(error); return; }
    recForm.reset();
    showForm(logForm);
    showKey(data);
  } catch (err) {
    recErr.textContent = errText(err);
  } finally {
    btn.disabled = false;
  }
});

/* ---------- deposit ---------- */
$('depForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('depErr');
  err.textContent = '';

  const amount = Math.round(Number($('depAmt').value) * 100);
  const txid = $('depTxid').value.trim();
  const asset = $('depAsset').value;

  if (!amount || amount < 100) { err.textContent = 'MINIMUM DEPOSIT $1.00'; return; }
  if (txid.length < 8) { err.textContent = 'PASTE THE TRANSACTION ID'; return; }

  const pin = await askPin();
  if (!pin) return;

  const { error } = await sb.rpc('request_deposit', {
    p_amount_cents: amount, p_asset: asset, p_txid: txid, p_pin: pin
  });
  if (error) { err.textContent = errText(error); return; }

  $('depForm').reset();
  err.textContent = 'DEPOSIT SUBMITTED — CREDITS AFTER CONFIRMATION';
  loadHistory();
});

/* ---------- withdraw ---------- */
$('wdForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('wdErr');
  err.textContent = '';

  const amount = Math.round(Number($('wdAmt').value) * 100);
  const address = $('wdAddr').value.trim();
  const asset = $('wdAsset').value;

  if (!amount || amount < 500) { err.textContent = 'MINIMUM PAYOUT $5.00'; return; }
  if (address.length < 20) { err.textContent = 'PASTE YOUR WALLET ADDRESS'; return; }

  const pin = await askPin();
  if (!pin) return;

  const { error } = await sb.rpc('request_withdrawal', {
    p_amount_cents: amount, p_asset: asset, p_address: address, p_pin: pin
  });
  if (error) { err.textContent = errText(error); return; }

  $('wdForm').reset();
  err.textContent = 'PAYOUT REQUESTED — SENT WITHIN 24H';
  await sync();
});

/* ---------- misc ---------- */
document.querySelectorAll('[data-copy]').forEach(b => {
  b.addEventListener('click', async () => {
    const text = $(b.dataset.copy).textContent.trim();
    try { await navigator.clipboard.writeText(text); b.textContent = 'COPIED'; }
    catch { b.textContent = 'SELECT'; }
    setTimeout(() => { b.textContent = 'COPY'; }, 1500);
  });
});

$('keyDone').addEventListener('click', () => {
  keyModal.hidden = true;
  document.body.classList.remove('locked');
});

$('logout').addEventListener('click', async () => {
  await sb.auth.signOut();
  regErr.textContent = ''; logErr.textContent = '';
  gateOpen();
});

sb.auth.onAuthStateChange((_e, session) => {
  if (session) sync();
  else { who.textContent = ''; acct.hidden = true; gateOpen(); }
});

sync();

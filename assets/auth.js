import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const SUPABASE_URL  = 'https://zuatzudrswlcbdgfneya.supabase.co';
const SUPABASE_ANON = 'sb_publishable_nTlaaC4KPSlfRCs9PC6GjA_qBgnve9y';
const EMAIL_DOMAIN  = 'kardline.app';

const sb = createClient(SUPABASE_URL, SUPABASE_ANON, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

const $ = id => document.getElementById(id);
const gate = $('gate'), acct = $('acct'), who = $('who');
const regForm = $('regForm'), logForm = $('logForm');
const regErr = $('regErr'), logErr = $('logErr');
const tabReg = $('tabReg'), tabLog = $('tabLog');

const emailFor = name => `${name.toLowerCase()}@${EMAIL_DOMAIN}`;
const normTg   = v => v.trim().replace(/^@+/, '').toLowerCase();
const tgOK     = v => /^[a-z0-9_]{5,32}$/.test(normTg(v));
const nameOK   = v => /^[a-z0-9_.-]{3,24}$/i.test(v);

const CONFIGURED = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON.includes('YOUR-ANON');

function errText(err) {
  return /fetch|network|load failed/i.test(err.message || '')
    ? "CAN'T REACH SUPABASE — CHECK PROJECT URL, KEY, OR PAUSED PROJECT"
    : (err.message || 'REQUEST FAILED').toUpperCase();
}

const gateOpen  = () => { gate.hidden = false; document.body.classList.add('locked'); };
const gateClose = () => { gate.hidden = true;  document.body.classList.remove('locked'); };

if (!CONFIGURED) {
  regErr.textContent = 'SUPABASE NOT CONFIGURED — EDIT assets/auth.js';
  logErr.textContent = 'SUPABASE NOT CONFIGURED — EDIT assets/auth.js';
}

async function ensureProfile(session) {
  const { data } = await sb.from('profiles').select('telegram')
    .eq('id', session.user.id).maybeSingle();
  if (data) return data;

  const md = session.user.user_metadata || {};
  if (!md.display_name || !md.telegram) return null;

  const { data: made } = await sb.from('profiles')
    .insert({ id: session.user.id, display_name: md.display_name, telegram: md.telegram })
    .select('telegram').maybeSingle();
  return made || null;
}

async function sync() {
  const { data: { session } } = await sb.auth.getSession();
  const p = session ? await ensureProfile(session) : null;

  if (p) {
    who.textContent = p.telegram;
    acct.hidden = false;
    gateClose();
  } else {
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

tabReg.addEventListener('click', () => {
  tabReg.classList.add('on'); tabLog.classList.remove('on');
  tabReg.setAttribute('aria-selected', 'true'); tabLog.setAttribute('aria-selected', 'false');
  regForm.hidden = false; logForm.hidden = true; logErr.textContent = '';
});
tabLog.addEventListener('click', () => {
  tabLog.classList.add('on'); tabReg.classList.remove('on');
  tabLog.setAttribute('aria-selected', 'true'); tabReg.setAttribute('aria-selected', 'false');
  logForm.hidden = false; regForm.hidden = true; regErr.textContent = '';
});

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

    regForm.reset();
    await sync();
  } catch (err) {
    regErr.textContent = errText(err);
  } finally {
    btn.disabled = false;
  }
});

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
    if (error) {
      logErr.textContent = /invalid login/i.test(error.message)
        ? 'WRONG NAME OR PASSWORD'
        : errText(error);
      return;
    }
    logForm.reset();
    await sync();
  } catch (err) {
    logErr.textContent = errText(err);
  } finally {
    btn.disabled = false;
  }
});

$('logout').addEventListener('click', async () => {
  await sb.auth.signOut();
  regErr.textContent = ''; logErr.textContent = '';
  gateOpen();
});

sb.auth.onAuthStateChange((_event, session) => {
  if (session) sync();
  else { who.textContent = ''; acct.hidden = true; gateOpen(); }
});

sync();

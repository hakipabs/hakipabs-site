// בוט הוואטסאפ של בית הכנסת הכיפה: Cloudflare Worker.
// מקבל הודעות ממטא (WhatsApp Cloud API), עונה מתוך הנתונים שבאתר (data/*.json),
// ומעביר לוועד שאלה שאין לו תשובה עליה.
//
// למספר יש Webhook אחד, ולכן ה-Worker הזה הוא גם הנתב: מה ששייך למערך החסד עובר ל-Apps Script
// של החסד (tools/hesed/hesed.gs), שעונה "handled" (טיפלתי) או "skip" (לא שלי). כל השאר נענה כאן.
// באותו Apps Script יושב גם רישום העליות של הגבאים (tools/hesed/aliyot.gs): כפתורי "g:" והודעות של גבאים.
// ושם גם הבקשות לעליות (tools/hesed/requests.gs): כפתורי "r:", הודעה קצרה עם המילה "עלייה", ומי שבאמצע בקשה.
// באותה שיטה, הודעה שמתחילה ב"אתר", תמונה או קובץ עוברים לעדכון האתר (tools/site-admin/site-admin.gs), שבודק שם מי השולח.
//
// סודות (Workers > Settings > Variables and Secrets):
//   VERIFY_TOKEN     סיסמה שממציאים; אותה מקלידים ב-Verify token במסך ה-Webhooks של מטא
//   WA_TOKEN         טוקן הגישה ממטא (System User, קבוע)
//   PHONE_NUMBER_ID  המזהה של מספר הטלפון (מסך API Setup)
//   APP_SECRET       App secret של האפליקציה (App settings > Basic): מוודא שההודעה באמת ממטא
//   FORWARD_URL      (רשות) כתובת ה-Web App של ה-Apps Script עם ?key=... : שאלות לא מוכרות נשלחות משם במייל לוועד
//   HESED_URL        (רשות) כתובת ה-Web App של מערך החסד (מסתיימת ב-/exec). בלי הסוד הזה אין ניתוב לחסד בכלל
//   HESED_KEY        הערך של FORWARD_KEY מה-Script properties של מערך החסד
//   ADMIN_KEY        (רשות) הערך של ADMIN_KEY מה-Script properties של פרויקט המיילים. בלי הסוד הזה אין עדכון אתר מוואטסאפ
//   ADMIN_URL        (רשות) כתובת ה-Web App של פרויקט המיילים. ברירת מחדל: FORWARD_URL בלי ה-?key
// משתנה רגיל (לא סוד): GRAPH_VERSION, ברירת מחדל v23.0

const SITE = 'https://hakipabs.org';
const VAAD_WA = '97286433865';   // המספר העסקי של הוועד (וואטסאפ ביזנס, הודעות ידניות)

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/card') return cardForm_(request, env);
    if (request.method === 'GET') {
      // אימות חד-פעמי של מטא בעת שמירת ה-Webhook
      if (url.searchParams.has('hub.mode')) {
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.VERIFY_TOKEN;
        return new Response(ok ? url.searchParams.get('hub.challenge') || '' : 'wrong verify token', { status: ok ? 200 : 403 });
      }
      return new Response('בוט הוואטסאפ של בית הכנסת הכיפה', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    if (request.method !== 'POST') return new Response('', { status: 405 });
    const raw = await request.text();
    if (!(await signatureOk_(raw, request.headers.get('x-hub-signature-256'), env.APP_SECRET))) return new Response('bad signature', { status: 401 });
    let body; try { body = JSON.parse(raw); } catch (e) { return new Response('', { status: 400 }); }
    // עונים למטא מיד; הטיפול בהודעה נמשך ברקע (אחרת מטא שולחת שוב)
    ctx.waitUntil(handleUpdate_(body, env).catch(err => console.log('handle failed', err && err.stack || err)));
    return new Response('ok', { status: 200 });
  },
};

// ---------- העמוד "כרטיס מתפלל" באתר (card.html) ----------
// העמוד שולח לכאן, ומכאן ל-Apps Script (cards.gs), כדי שהמפתח לא יופיע בעמוד. שום פרט לא נשמר כאן ולא נרשם ביומן.

const CARD_ORIGINS_ = [SITE, 'https://www.hakipabs.org'];
const CARD_MAX = 20000;                       // תווים
const CARD_PER_IP = 20;                       // שליחות ב-10 דקות מאותה כתובת (בבית הכנסת כולם על אותה רשת)
const cardHits_ = new Map();

function cardAllowed_(ip) {
  const now = Date.now(), hit = cardHits_.get(ip);
  if (cardHits_.size > 1000) cardHits_.forEach((h, k) => { if (h.until <= now) cardHits_.delete(k); });
  if (!hit || hit.until <= now) { cardHits_.set(ip, { n: 1, until: now + 10 * 60 * 1000 }); return true; }
  return ++hit.n <= CARD_PER_IP;
}

async function cardForm_(request, env) {
  const origin = request.headers.get('origin') || '';
  const answer = (status, body) => new Response(body ? JSON.stringify(body) : null, { status, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'origin' },
    CARD_ORIGINS_.includes(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } : {}) });
  if (!CARD_ORIGINS_.includes(origin)) return answer(403, { ok: false, error: 'origin' });
  if (request.method === 'OPTIONS') return answer(204);
  if (request.method !== 'POST') return answer(405, { ok: false, error: 'method' });
  if (!env.HESED_URL) return answer(503, { ok: false, error: 'off' });
  if (!cardAllowed_(request.headers.get('cf-connecting-ip') || '')) return answer(429, { ok: false, error: 'busy' });
  const raw = await request.text();
  let card = null;
  if (raw.length <= CARD_MAX) try { card = JSON.parse(raw); } catch (e) { /* נענה למטה */ }
  if (!card || typeof card !== 'object') return answer(400, { ok: false, error: 'bad' });
  if (card.website) return answer(200, { ok: true });   // שדה שמוסתר בעמוד: רק תוכנה ממלאת אותו
  let res = null;
  try { res = JSON.parse(await hesedCall_(env, { op: 'card', card }, 45000)); } catch (e) { console.log('card not saved'); }
  if (!res || typeof res.ok !== 'boolean') return answer(502, { ok: false, error: 'down' });
  return answer(res.ok ? 200 : res.error === 'busy' ? 429 : res.error === 'off' ? 503 : 400, res);
}

async function hmacHex_(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function signatureOk_(raw, header, secret) {
  if (!secret) return true;   // בלי APP_SECRET אין בדיקה (רק לבדיקות ראשונות)
  if (!header || !header.startsWith('sha256=')) return false;
  const hex = await hmacHex_(secret, raw);
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0; for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

async function handleUpdate_(body, env) {
  for (const entry of body.entry || []) for (const change of entry.changes || []) {
    const v = change.value || {};
    const names = Object.fromEntries((v.contacts || []).map(c => [c.wa_id || c.user_id, (c.profile || {}).name || '']));
    for (const m of v.messages || []) {
      if (m.type === 'reaction') continue;   // אימוג'י על הודעה של הבוט: לא עונים
      // משתמש עם שם משתמש בוואטסאפ עלול להגיע בלי מספר (from), רק עם מזהה עסקי (from_user_id, BSUID). עונים אליו לפי המזהה
      const who = m.from || m.from_user_id;
      if (!who) continue;
      if (await seen_(m.id)) continue;   // מטא לפעמים שולחת את אותה הודעה פעמיים
      if (env.ADMIN_KEY && await adminTook_(env, v, m)) continue;   // עדכון האתר טיפל בהודעה
      if (env.HESED_URL && await hesedTook_(env, v, m)) continue;   // מערך החסד טיפל בהודעה
      const tap = m.type === 'interactive' ? ((m.interactive || {}).list_reply || (m.interactive || {}).button_reply || {}) : null;
      const text = m.type === 'text' ? (m.text || {}).body || ''
        : tap ? (TOPICS[tap.id] || tap.title || '')
        : '';
      const reply = text ? await answer_(text, { from: who, name: names[who] || '' }, env)
        : 'אני יודע לענות רק על הודעות כתובות. כתבו "תפריט" כדי לראות מה אפשר לשאול.';
      await send_(env, who, typeof reply === 'string' ? withMenuButton_(reply) : reply);
    }
    // הודעה שלא הגיעה ליעדה (למשל קריאה למתנדב שחסם את המספר): נרשמת ביומן של מערך החסד
    const failed = (v.statuses || []).filter(s => s.status === 'failed');
    if (env.HESED_URL && failed.length) await hesedCall_(env, { payload: { entry: [{ changes: [{ value: { statuses: failed } }] }] } });
  }
}

// ---------- מודולים מאחורי ה-Worker: Apps Script שעונה "handled" או "skip" ----------

const tapId_ = m => String(m.type === 'interactive' ? (((m.interactive || {}).button_reply || (m.interactive || {}).list_reply || {}).id || '')
  : m.type === 'button' ? ((m.button || {}).payload || '') : '');
const onlyThis_ = (v, m) => ({ payload: { entry: [{ changes: [{ value: { contacts: (v.contacts || []).filter(c => c.wa_id === m.from), messages: [m] } }] }] } });

// עדכון האתר ומערך החסד מזהים גבאים, רכזים ומתנדבים לפי מספר טלפון. מי שהגיע בלי מספר מקבל הסבר במקום שקט
const NO_PHONE_ = 'אני לא רואה את מספר הטלפון שלך, כי בוואטסאפ מוגדר אצלך שם משתמש. את הפעולה הזאת אפשר לעשות רק ממספר שמוכר לנו. אפשר לפנות לוועד.';

async function moduleCall_(name, url, key, body, timeoutMs) {
  try {
    // Apps Script מריץ את doPost ועונה בהפניה (302); fetch עוקב אחריה ומקבל את התשובה
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.assign({ k: key || '' }, body)), signal: AbortSignal.timeout(timeoutMs || 20000) });
    const t = (await r.text()).trim();
    if (t !== 'handled' && t !== 'skip' && !body.op) console.log(name + ' answered', r.status, t.slice(0, 200));
    return t;
  } catch (e) { console.log(name + ' call failed', e && e.message || e); return ''; }
}

// ---------- עדכון האתר מוואטסאפ ----------

const ADMIN_TEXT_ = /^אתר([\s:,]|$)/;   // כל פקודה מתחילה במילה "אתר", כך ששאלה רגילה לא נקראת כשינוי באתר

/** true = עדכון האתר טיפל בהודעה (או שהיא שלו ונכשלה). מי רשאי לשנות נבדק ב-Apps Script; מי שלא, מקבל שם "skip" ובוט המידע עונה. */
async function adminTook_(env, v, m) {
  const url = env.ADMIN_URL || String(env.FORWARD_URL || '').split('?')[0];
  if (!url) return false;
  const file = m.type === 'image' || m.type === 'document';   // פוסטר, דף שבועי, לוח חג
  if (!file && !tapId_(m).startsWith('a:') && !(m.type === 'text' && ADMIN_TEXT_.test(String((m.text || {}).body || '').trim()))) return false;
  if (!m.from) { if (file) return false; await send_(env, m.from_user_id, { kind: 'plain', text: NO_PHONE_ }); return true; }
  const res = await moduleCall_('admin', url, env.ADMIN_KEY, onlyThis_(v, m), 25000);
  if (res === 'handled') return true;
  if (res === 'skip') return false;
  if (file && res !== 'error') return false;   // קובץ יכול להגיע מכל אחד; "error" חוזר רק כשהשולח מורשה
  await send_(env, m.from, { kind: 'plain', text: 'תקלה זמנית בעדכון האתר. נסו שוב בעוד דקה.' });
  return true;
}

// ---------- מערך החסד: ניתוב ל-Apps Script נפרד ----------

const HESED_TEXT_ = /^(חסד|הסר|הסרה)( |$)/;   // אחרי norm(): "חסד", "חסד הצטרפות דוד", "הסר"
// בקשת עלייה לקראת שמחה או יארצייט (requests.gs): הודעה קצרה עם המילה "עלייה", או שמתחילה ב"יארצייט" / "אזכרה"
const REQUEST_TEXT_ = /(^| )[ובהלמשכ]{0,2}(עליה|עלייה)( |$)|^(יארצייט|יורצייט|יארציט|אזכרה)( |$)/;
const requestText_ = q => !!q && q.split(' ').length <= 8 && REQUEST_TEXT_.test(q);
// שאלה של גבאי על העליות: "מי עלה בשבת ויגש", "מתי עלה דוד לוי" (aliyot.gs). עוברת ישר לשם, בלי לחכות קודם לרשימת הגבאים:
// כש-Apps Script מתעורר לאט הרשימה לא מגיעה בזמן, ובוט המידע היה עונה על המילה "שבת". מי שאינו גבאי מקבל שם "skip"
const ALIYOT_ASK_ = /^(גבאי |גבאימ |עליות )?ו?(מי (היו )?(עלה|עלו|העולימ|קיבלו? עליי?ה)|מתי (.* )?ש?עלה|מתי (?=.*(אחרונה|קיבל))(.* )?ה?עליי?ה)( |$)/;   // אחרי norm()
const REQUEST_FLOW_MS = 30 * 60 * 1000;       // כמו stateTtl ב-requests.gs
const inRequest_ = new Map();                 // מי שבאמצע בקשת עלייה: חתימת המספר -> עד מתי. ההודעות הרגילות שלו עוברות למודול
// שניות: כמה זמן זוכרים מי הרכזים, הגבאים ומי שבאמצע בקשת עלייה (רכז חדש בגיליון מזוהה תוך חצי דקה).
// קצר, כדי שמי שהתחיל בקשה דרך שרת אחר של Cloudflare יזוהה עד שיגיע לכתוב את השמות
const HESED_ROLES_TTL = 30;
const HESED_ROLES_RETRY = 60;                 // שניות עד ניסיון חוזר אחרי רענון שנכשל
let hesedRoles_ = { at: 0, set: null, requests: false };

/** true = החסד טיפל בהודעה (או שהיא שלו ונכשלה, והשולח קיבל הודעת תקלה). false = בוט המידע עונה כרגיל. */
async function hesedTook_(env, v, m) {
  const tap = tapId_(m), q = m.type === 'text' ? norm((m.text || {}).body) : '';
  const aliyot = tap.startsWith('g:') || ALIYOT_ASK_.test(q);   // "g:" = רישום העליות של הגבאים, באותו Apps Script
  const request = !aliyot && (tap.startsWith('r:') || requestText_(q));   // "r:" = בקשות לעליות, באותו Apps Script
  const direct = aliyot || request || tap.startsWith('h:') || HESED_TEXT_.test(q);
  if (!m.from) { if (!direct) return false; await send_(env, m.from_user_id, { kind: 'plain', text: NO_PHONE_ }); return true; }
  const sig = direct && !request ? '' : await hmacHex_(env.HESED_KEY || '', String(m.from));
  // הודעה רגילה עוברת לשם רק אם השולח רכז/ת או גבאי (ייתכן שהוא באמצע פתיחת קריאה או רישום עליות), או באמצע בקשת עלייה.
  // חבר קהילה רגיל לא מחכה ל-Apps Script
  if (!direct && !((inRequest_.get(sig) || 0) > Date.now()) && !(await hesedCoordinators_(env)).has(sig)) return false;
  const res = await hesedCall_(env, onlyThis_(v, m));
  if (res === 'handled') {
    if (request || inRequest_.has(sig)) {          // מעכשיו גם שם, שמות ופרטים שיכתוב מגיעים למודול, בלי לחכות לרענון הרשימה
      if (inRequest_.size > 500) { const now = Date.now(); inRequest_.forEach((until, k) => { if (until <= now) inRequest_.delete(k); }); }
      inRequest_.set(sig, Date.now() + REQUEST_FLOW_MS);
    }
    return true;
  }
  // "לא שלי" ממי שסומן כאן: אולי הבקשה הסתיימה, ואולי שאל משהו אחר באמצע. הסימון נשאר עוד רגע, עד שרשימה טרייה תגיד אם הוא עדיין באמצע
  if (res === 'skip' && inRequest_.has(sig)) inRequest_.set(sig, Math.min(inRequest_.get(sig), Date.now() + (HESED_ROLES_TTL + 15) * 1000));
  if (res === 'skip' || !direct) return false;   // "לא שלי", או רכז כשהחסד לא זמין: בוט המידע עונה
  await send_(env, m.from, { kind: 'plain', text: aliyot ? 'תקלה זמנית ברישום העליות. נסו שוב בעוד דקה.'
    : request ? 'תקלה זמנית בבקשת העלייה. נסו שוב בעוד דקה.' : 'תקלה זמנית במערך החסד. נסו שוב בעוד דקה.' });
  return true;
}

const hesedCall_ = (env, body, timeoutMs) => moduleCall_('hesed', env.HESED_URL, env.HESED_KEY, body, timeoutMs);

// רשימת הרכזים, הגבאים ומי שבאמצע בקשת עלייה מגיעה כחתימות (HMAC) של המספרים, לא כמספרים, ונשמרת בזיכרון לחצי דקה.
// רענון שנכשל משאיר את הרשימה האחרונה (ניסיון חוזר אחרי דקה), כדי שרכז באמצע פתיחת קריאה לא ייפול לבוט המידע
async function hesedCoordinators_(env) {
  const now = Date.now();
  if (hesedRoles_.set && now - hesedRoles_.at < HESED_ROLES_TTL * 1000) return hesedRoles_.set;
  let list = null, requests = hesedRoles_.requests;
  try {
    const j = JSON.parse(await hesedCall_(env, { op: 'roles' }, 8000));
    if (Array.isArray(j.coordinators)) {
      list = j.coordinators.concat(Array.isArray(j.gabbaim) ? j.gabbaim : [], Array.isArray(j.requesters) ? j.requesters : []);
      requests = j.requests === true;            // המודול של הבקשות לעליות פעיל: התפריט מזכיר אותו
    }
  } catch (e) { console.log('hesed roles failed', e && e.message || e); }
  hesedRoles_ = list ? { at: now, set: new Set(list), requests }
    : { at: now - (HESED_ROLES_TTL - HESED_ROLES_RETRY) * 1000, set: hesedRoles_.set || new Set(), requests };
  return hesedRoles_.set;
}

async function seen_(id) {
  if (!id || typeof caches === 'undefined' || !caches.default) return false;
  const key = new Request('https://dedupe.hakipabs.invalid/' + encodeURIComponent(id));
  if (await caches.default.match(key)) return true;
  await caches.default.put(key, new Response('1', { headers: { 'cache-control': 'max-age=86400' } }));
  return false;
}

async function send_(env, to, msg) {
  const ver = env.GRAPH_VERSION || 'v23.0';
  // מספר טלפון (ספרות בלבד) נשלח ב-to; מזהה עסקי (BSUID, למשל US.1349...) נשלח ב-recipient
  const addr = /^\d+$/.test(String(to)) ? { to } : { recipient: to };
  const post = payload => fetch(`https://graph.facebook.com/${ver}/${env.PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { 'authorization': 'Bearer ' + env.WA_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify(Object.assign({ messaging_product: 'whatsapp', recipient_type: 'individual' }, addr, payload)),
  });
  const asText = t => ({ type: 'text', text: { body: t.slice(0, 4000), preview_url: false } });
  let payload, fallback = null;
  if (typeof msg === 'string') payload = asText(msg);
  else if (msg.kind === 'plain') payload = asText(msg.text);   // טקסט עם קישור: בלי כפתורים, כדי שהקישור יהיה לחיץ
  else if (msg.kind === 'list') {
    payload = { type: 'interactive', interactive: { type: 'list', body: { text: msg.body }, footer: { text: 'hakipabs.org' },
      action: { button: msg.button, sections: [{ title: 'נושאים', rows: msg.rows }] } } };
    fallback = msg.text;
  } else {
    payload = { type: 'interactive', interactive: { type: 'button', body: { text: msg.body },
      action: { buttons: msg.buttons.map(b => ({ type: 'reply', reply: b })) } } };
    fallback = msg.body;
  }
  let r = await post(payload);
  if (!r.ok && fallback) { console.log('interactive refused', r.status, await r.text()); r = await post(asText(fallback)); }
  if (!r.ok) console.log('send failed', r.status, await r.text());
}

// תשובה קצרה מקבלת כפתור "תפריט" מתחתיה (גוף הודעה עם כפתורים מוגבל ל-1024 תווים)
function withMenuButton_(text) {
  return text.length <= 1000 ? { kind: 'buttons', body: text, buttons: [{ id: 'menu', title: 'תפריט' }] } : text;
}

async function data_(name) {
  const r = await fetch(`${SITE}/data/${name}.json`, { cf: { cacheTtl: 300, cacheEverything: true } });
  if (!r.ok) throw new Error(`${name}.json: ${r.status}`);
  return r.json();
}

// ---------- הבנת השאלה ----------

const FIN = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const norm = t => (t || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/['"`״׳]/g, '')
  .replace(/[ךםןףץ]/g, c => FIN[c]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const thin = t => t.split(' ').map(w => w.length > 2 ? w[0] + w.slice(1).replace(/[וי]/g, '') : w).join(' ');
// מילה בתחילת מילה בשאלה, גם עם אותיות שימוש לפניה ("בשבת", "לשיעור", "והספר")
const esc_ = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (q, ...words) => words.some(w => new RegExp('(^| )[ובהלמשכ]{0,2}' + esc_(norm(w))).test(q));

// כל שורה ברשימה = נושא; הלחיצה נכנסת לבוט כאילו נכתבה המילה שבצד ימין
const TOPICS = { menu: 'תפריט', shabbat: 'שבת', weekday: 'חול', zmanim: 'זמני היום', shiurim: 'שיעורים', events: 'אירועים',
  library: 'ספרייה', dvar: 'דבר תורה', vaad: 'ועד', donate: 'תרומה', contact: 'ועד ותרומה', groups: 'קבוצות' };
const MENU_ROWS = [
  ['shabbat', 'שבת', 'זמני התפילות והדלקת נרות'],
  ['weekday', 'יום חול', 'מנייני שחרית, מנחה וערבית'],
  ['zmanim', 'זמני היום', 'הנץ, סוף זמן ק"ש, שקיעה'],
  ['shiurim', 'שיעורים', 'השיעורים הקבועים'],
  ['events', 'אירועים', 'מה קורה בקרוב'],
  ['library', 'ספרייה', 'איך מחפשים ספר ובאיזה מדף הוא'],
  ['dvar', 'דבר תורה', 'דבר תורה קהילתי לפרשת השבוע'],
  ['vaad', 'ועד', 'אנשי קשר'],
  ['donate', 'תרומה', 'תרומה לבית הכנסת'],
  ['groups', 'קבוצות', 'עדכונים בוואטסאפ ובמייל'],
].map(([id, title, description]) => ({ id, title, description }));

const MENU_TEXT = [
  'שלום! אני הבוט של בית הכנסת הכיפה. אפשר לשאול למשל:',
  '• *שבת*: זמני התפילות והדלקת נרות',
  '• *חול*: מנייני שחרית, מנחה וערבית',
  '• *זמנים*: הנץ, סוף זמן ק"ש, שקיעה',
  '• *שיעורים*',
  '• *אירועים*',
  '• *ספר* ושם הספר: אם הוא בספרייה ובאיזה מדף (למשל "ספר משנה ברורה")',
  '• *דבר תורה* לפרשת השבוע',
  '• *ועד*: אנשי קשר',
  '• *כתובת*: איך מגיעים',
  '• *תרומה*',
  '• *קבוצות*: הצטרפות לקבוצת העדכונים בוואטסאפ ולקבוצת המייל',
  'כל שאלה אחרת מועברת לוועד, ונחזור אליכם.',
  `האתר: ${SITE}`,
].join('\n');
const MENU = { kind: 'list', button: 'בחירת נושא', rows: MENU_ROWS, text: MENU_TEXT,
  body: 'שלום! אני הבוט של בית הכנסת הכיפה.\nבחרו נושא מהרשימה, או כתבו שאלה, למשל "ספר משנה ברורה".\nשאלה שאין לי עליה תשובה עוברת לוועד.' };
// כשהבקשות לעליות פעילות (requests.gs): שורה שפותחת בקשה. וואטסאפ מגביל רשימה לעשר שורות, ולכן "ועד" ו"תרומה" מתאחדות אז לשורה אחת.
// "r:start" עובר ישר למודול (hesedTook_), לא ל-TOPICS
const MENU_ROWS_REQUESTS = MENU_ROWS.filter(r => r.id !== 'donate').flatMap(r =>
  r.id === 'events' ? [{ id: 'r:start', title: 'בקשת עלייה לתורה', description: 'לקראת שמחה או יארצייט' }, r]
    : r.id === 'vaad' ? [{ id: 'contact', title: 'ועד ותרומה', description: 'אנשי קשר ותרומה לבית הכנסת' }] : [r]);
const menu_ = () => !hesedRoles_.requests ? MENU : Object.assign({}, MENU, { rows: MENU_ROWS_REQUESTS,
  text: MENU_TEXT.replace('\nכל שאלה אחרת', '\n• *עלייה*: בקשת עלייה לתורה לקראת שמחה או יארצייט\nכל שאלה אחרת') });

const ADDRESS_ = [
  'בית הכנסת הכיפה: רחוב הצבי 22, שכונה ה\', באר שבע.',
  'ניווט ב-Waze: https://waze.com/ul?q=%D7%94%D7%A6%D7%91%D7%99%2022%20%D7%91%D7%90%D7%A8%20%D7%A9%D7%91%D7%A2&navigate=yes',
  'גוגל מפות: https://www.google.com/maps/search/?api=1&query=%D7%94%D7%A6%D7%91%D7%99+22+%D7%91%D7%90%D7%A8+%D7%A9%D7%91%D7%A2',
].join('\n');

const THANKS_ = new Set(['תודה', 'תודות', 'אמן', 'סבבה', 'אוקיי', 'אוקי', 'בסדר', 'מעולה', 'יופי', 'מצוין', 'ok', 'okay', 'thanks', 'תנקס'].map(norm));
const THANKS_FILL_ = new Set(['רבה', 'שבת', 'שלום', 'טוב', 'לך', 'לכם', 'ממש'].map(norm));   // "תודה רבה", "תודה ושבת שלום"
const GREET_ = new Set(['תפריט', 'עזרה', 'שלום', 'היי', 'הי', 'הלו', 'אהלן', 'אהלאן', 'הלוא', 'נשמע', 'בדיקה', 'ניסיון', 'menu', 'help', 'hi', 'hello', 'hey', 'shalom', 'start', 'test'].map(norm));

async function answer_(text, who, env) {
  const q = norm(text);
  // ברכה / בקשת תפריט: מילה שלמה בלבד (אחרת "הי" תופס גם את "היום" ו"זמני היום" מחזיר תפריט)
  const words = q.split(' ');
  if (!q || words.length <= 3 && (words.some(w => GREET_.has(w)) || /^(בוקר|ערב|לילה|שבוע) טוב/.test(q))) return menu_();
  // "תודה", "אמן", "סבבה": לא שאלה, לא מעבירים לוועד
  if (words.length <= 4 && words.some(w => THANKS_.has(w)) && words.every(w => THANKS_.has(w) || THANKS_FILL_.has(w))) return 'בשמחה! כתבו "תפריט" בכל זמן.';
  try {
    if (has(q, 'קבוצה', 'קבוצות', 'קבוצת', 'להצטרף', 'הצטרפות', 'מצטרפים', 'עדכונים', 'תפוצה', 'רשימת תפוצה')) return await groups_(env);
    if (has(q, 'מזג', 'תחזית', 'גשם', 'טמפרטורה', 'מעלות', 'מזגן', 'מזגנים')) return await weather_();
    if (has(q, 'דבר תורה', 'דברי תורה', 'דבת')) return await dvar_();
    if (has(q, 'שיעור', 'שיעורים', 'לימוד', 'דף יומי')) return await shiurim_();
    if (has(q, 'אורייתא')) return await oraita_();
    if (has(q, 'אירוע', 'אירועים', 'מה קורה')) return await events_();
    if (has(q, 'ספר', 'ספרים', 'ספרייה', 'ספריה', 'ספריית', 'מדף')) return await library_(q);
    if (q === norm(TOPICS.contact)) return [await board_(), '', `לתרומה: ${SITE}/#truma`].join('\n');   // השורה המאוחדת בתפריט
    if (has(q, 'תרומה', 'לתרום', 'תרומות')) return `אפשר לתרום לבית הכנסת דרך האתר: ${SITE}/#truma\nתודה רבה!`;
    // "מה הכתובת?", "איך מגיעים?": כתובת וקישורי ניווט ("כתובת מייל" נשאר לוועד)
    if ((has(q, 'כתובת', 'מיקום', 'איך מגיעים', 'איך להגיע', 'איך מגיעה', 'איך מגיע', 'ניווט', 'וייז', 'ווייז', 'waze', 'גוגל מפות', 'מפה', 'חניה', 'חנייה', 'איפה בית הכנסת', 'היכן בית הכנסת', 'איפה אתם', 'איפה נמצא בית', 'באיזה רחוב') || /^(איפה|היכן)( זה| נמצא| אתם)?$/.test(q))
      && !has(q, 'מייל', 'אימייל', 'דואל', 'דואר', 'אתר')) return ADDRESS_;
    if (has(q, 'ועד', 'גבאי', 'אנשי קשר', 'טלפון', 'יצירת קשר', 'השאלת ציוד', 'ציוד', 'גזבר', 'גזבן', 'יור', 'יושב ראש', 'מי אחראי', 'מי הרב', 'רב הקהילה', 'רב בית הכנסת', 'הרב של', 'מוביל', 'מנהל', 'מי עומד', 'תפקיד', 'תפקידים', 'בעלי תפקידים', 'בעל תפקיד', 'הנהלה')) return await board_();
    if (has(q, 'הנץ', 'זריחה', 'שקיעה', 'קש', 'קריאת שמע', 'סוף זמן', 'חצות', 'עלות', 'זמנים', 'זמני היום', 'טלית')) return await zmanim_();
    const sh = await data_('shabbat');
    // "תפילות היום", "מניינים מחר": לפי היום בישראל. שישי ושבת: זמני השבת (כוללים את ערב שבת), שאר הימים: חול
    if (has(q, 'תפילה', 'תפילות', 'מניין', 'מנין', 'מניינים', 'מתפללים', 'זמני תפילה') && has(q, 'היום', 'הערב', 'עכשיו', 'מחר')) {
      const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' }).format(new Date()));
      const day = (wd + (has(q, 'מחר') ? 1 : 0)) % 7;
      return day >= 5 ? shabbat_(sh) : weekday_(sh);
    }
    // "מתי נגמר הצום?": רק כשיש בדף צום קרוב, אחרת השאלה ממשיכה לוועד
    if (has(q, 'צום', 'הצום', 'תענית', 'עשרה בטבת') && fast_(sh).length) return [...fast_(sh), '', `לפי הדף השבועי. ${SITE}/#tefila`].join('\n');
    // שחרית ביום שישי היא שחרית של חול (ברשימת השבת יש רק שחרית של שבת בבוקר)
    if (has(q, 'שחרית') && has(q, 'שישי') && !has(q, 'שבת')) return weekday_(sh);
    if (has(q, 'חול', 'יום חול', 'שחרית', 'ערבית', 'מניין', 'מנין', 'מניינים') && !has(q, 'שבת', 'שישי', 'ליל שבת')) return weekday_(sh);
    if (has(q, 'מנחה') && !has(q, 'שבת', 'שישי')) return weekday_(sh);
    if (has(q, 'שבת', 'שישי', 'נרות', 'הדלקת', 'כניסת', 'יציאת', 'הבדלה', 'צאת', 'פרשה', 'פרשת', 'קבלת שבת', 'רבנו תם')) return shabbat_(sh);
    // "זמני תפילות" בלי לומר איזה יום: שלושה כפתורים לבחירה
    if (has(q, 'תפילה', 'תפילות', 'מתפללים')) return { kind: 'buttons', body: 'אילו זמנים?',
      buttons: [{ id: 'shabbat', title: 'שבת' }, { id: 'weekday', title: 'יום חול' }, { id: 'zmanim', title: 'זמני היום' }] };
    // "מה אתה יכול לעשות?", "במה אתה יכול לעזור?": התפריט
    if (has(q, 'לעזור', 'עזרה', 'יכול לעשות', 'יכולה לעשות', 'מה אתה', 'מה את', 'מה יש לך', 'מה אפשר', 'איך זה עובד')) return menu_();
    // שם ספר בלי המילה "ספר" ("היכן אני מוצא קיצור שולחן ערוך"): עונים רק אם כל המילים נמצאות בשם של ספר
    const lib = await library_(q, true);
    if (lib) return lib;
  } catch (e) {
    console.log('answer failed', e && e.stack || e);
    return `מצטער, לא הצלחתי לקרוא את הנתונים כרגע. אפשר לראות הכול באתר: ${SITE}`;
  }
  await forward_(env, who, text);   // עותק במייל לוועד, למקרה שהשואל לא ילחץ על הקישור
  // הקישור פותח שיחה עם המספר העסקי של הוועד, והשאלה כבר כתובה: השואל לוחץ "שלח" והוועד עונה משם
  const link = `https://wa.me/${VAAD_WA}?text=${encodeURIComponent(String(text).slice(0, 500))}`;
  return { kind: 'plain', text: `את השאלה הזו עדיף לשאול את הוועד. לחצו על הקישור, ואז "שלח", והיא תגיע אליהם בוואטסאפ:\n${link}\n\nכתבו "תפריט" כדי לראות על מה אני יודע לענות מיד.` };
}

// ---------- התשובות ----------

const lines = (arr, f) => (arr || []).map(f).join('\n');

function shabbat_(sh) {
  const p = (sh.parasha || '').replace(/^פרשו?ת\s+/, '');
  return [
    `*שבת פרשת ${p}*${sh.hebrew_date ? ` (${sh.hebrew_date})` : ''}`,
    `הדלקת נרות: *${sh.candles || '?'}*`, '',
    // אותן כותרות כמו באתר: ברשימה הראשונה גם שחרית של שבת בבוקר, לא רק ערב שבת
    '*ליל שבת ובוקר*', lines(sh.friday, ([n, t]) => `${n}: ${t}`), '',
    '*אחר הצהריים ומוצ"ש*', lines(sh.shabbat, ([n, t]) => `${n}: ${t}`), '',
    `צאת השבת: *${sh.havdala || '?'}*${sh.rabbeinu_tam ? ` · ר"ת: ${sh.rabbeinu_tam}` : ''}`,
    ...(sh.note ? ['', sh.note] : []),
    '', `לפי הדף השבועי. הכול באתר: ${SITE}/#tefila`,
  ].join('\n');
}

// יום צום מהדף השבועי (data/shabbat.json, fast): מופיע עד סוף אותו יום. בלי צום קרוב: מערך ריק
function fast_(sh) {
  const f = sh.fast, today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' }).format(new Date());
  if (!f || !f.date || f.date < today) return [];
  return [
    `*צום ${f.title}* (${f.day} ${Number(f.date.slice(8))}.${Number(f.date.slice(5, 7))})`,
    `תחילת הצום: ${f.start}`,
    ...(f.shacharit && f.shacharit.length ? [`שחרית: ${f.shacharit.map(r => r.time + (r.note ? ` (${r.note})` : '')).join(', ')}`] : []),
    ...(f.mincha ? [`מנחה: ${f.mincha}`] : []),
    `ערבית וסוף הצום: ${f.end}`,
  ];
}

function weekday_(sh) {
  const fast = fast_(sh);
  return [
    ...(fast.length ? [...fast, ''] : []),
    '*מניינים ביום חול*', '', '*שחרית*',
    lines(sh.weekday_shacharit, r => `${r.name}: ${r.time}${r.note ? ` (${r.note})` : ''}`), '',
    `*מנחה*: ${sh.weekday_mincha || '?'} (מתעדכן לפי השקיעה)`, '',
    '*ערבית*', lines(sh.weekday_arvit, r => `${r.name}: ${r.time}`),
    `\nלפי הדף השבועי של פרשת ${(sh.parasha || '').replace(/^פרשו?ת\s+/, '')}. ${SITE}/#tefila`,
    'לזמני השבת כתבו "שבת".',
  ].join('\n');
}

// מזג האוויר בבאר שבע: Open-Meteo (חינמי, בלי מפתח), אותו מקור כמו שורת התחזית באתר
async function weather_() {
  const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=31.262&longitude=34.786&current=temperature_2m' +
    '&hourly=temperature_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FJerusalem&forecast_days=7');
  if (!r.ok) throw new Error('open-meteo ' + r.status);
  const w = await r.json(), d = w.daily || {};
  const t = v => `${Math.round(v)}°`;
  const rain = i => { const p = (d.precipitation_probability_max || [])[i]; return p >= 30 ? ` · סיכוי לגשם ${p}%` : ''; };
  const out = ['*מזג האוויר בבאר שבע*'];
  if (w.current && w.current.temperature_2m != null) out.push(`עכשיו: ${t(w.current.temperature_2m)}`);
  ['היום', 'מחר'].forEach((label, i) => { if (d.time && d.time[i]) out.push(`${label}: ${t(d.temperature_2m_min[i])} עד ${t(d.temperature_2m_max[i])}${rain(i)}`); });
  // שבת הקרובה: הלילה (שישי 20:00 עד שבת 06:00) והיום, בשביל שעוני המזגן
  const sat = (d.time || []).findIndex((x, i) => i > 0 && new Date(x + 'T12:00:00Z').getUTCDay() === 6);
  if (sat > 0 && w.hourly) {
    const S = d.time[sat], F = d.time[sat - 1];
    const night = w.hourly.time.map((x, k) => [x, w.hourly.temperature_2m[k]])
      .filter(([x]) => (x.startsWith(F) && x.slice(11, 13) >= '20') || (x.startsWith(S) && x.slice(11, 13) <= '06')).map(v => v[1]).filter(v => v != null);
    if (night.length) out.push(`שבת: בלילה עד ${t(Math.min(...night))}, ביום עד ${t(d.temperature_2m_max[sat])}${rain(sat)}`);
  }
  out.push('', 'תחזית: Open-Meteo');
  return out.join('\n');
}

async function zmanim_() {
  const sh = await data_('shabbat');
  const z = sh.zmanim || {};
  const day = (sh.zmanim_dates || [])[0];
  return [`*זמני היום*${day ? ` (יום שישי ${day})` : ''}`, ...Object.entries(z).map(([k, v]) => `${k}: ${v}`),
    '\nהזמנים משתנים מעט מיום ליום. מתוך הדף השבועי.'].join('\n');
}

async function shiurim_() {
  const s = await data_('shiurim');
  const out = ['*שיעורים קבועים*', '', '*כל יום*'];
  (s.daily || []).forEach(x => out.push(`• ${x.title}: ${x.when} (${x.days}) · ${x.who} · ${x.place}`));
  (s.weekly || []).forEach(d => {
    out.push('', `*יום ${d.day}*${d.label ? ` · ${d.label}` : ''}`);
    (d.items || []).forEach(x => out.push(`• ${x.title}: ${x.when} · ${x.who} · ${x.place}`));
  });
  out.push('', `${SITE}/#shiurim`);
  return out.join('\n');
}

async function events_() {
  const ev = await data_('events');
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);   // בערך שעון ישראל
  const up = (ev || []).filter(e => (e.date || '') >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!up.length) return `אין כרגע אירועים קרובים באתר. ${SITE}`;
  return ['*אירועים קרובים*', ...up.slice(0, 5).map(e => `\n*${e.title}*\n${[e.when, e.place].filter(Boolean).join(' · ')}${e.text ? '\n' + e.text : ''}`), `\n${SITE}`].join('\n');
}

// אורייתא: הפרטים הקבועים, והערב הקרוב מ-events.json (מגיע מהמייל השבועי)
async function oraita_() {
  const ev = await data_('events');
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const next = (ev || []).filter(e => /אורייתא/.test(e.title || '') && (e.date || '') >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  return ['*אורייתא, באר של תורה*', 'בית מדרש ערב לצעירים, גילאי 20-35. בימי חמישי, 20:00, בבית הכנסת. ללא תשלום, עזרת הנשים פתוחה.',
    ...(next ? ['', `*הערב הקרוב:* ${[next.when, next.place].filter(Boolean).join(' · ')}`, ...(next.text ? [next.text] : [])] : []),
    '', `${SITE}/oraita.html`].join('\n');
}

// קבוצת הוואטסאפ השקטה (הקישור ב-board.json, הוועד מעדכן אותו שם) וקבוצת המייל (הצטרפות דרך הוועד)
async function groups_(env) {
  const b = await data_('board');
  return { kind: 'plain', text: [
    '*קבוצת העדכונים בוואטסאפ* (קבוצה שקטה: הודעות מהוועד בלבד)',
    b.whatsapp_group ? `להצטרפות לחצו: ${b.whatsapp_group}` : 'להצטרפות פנו לוועד.',
    '',
    'להצטרפות לקבוצת המייל של הקהילה שלחו מייל אל:',
    b.email || 'vaad@hakipabs.org',
    ...(env && env.HESED_URL ? ['', 'להצטרפות למערך המתנדבים (חסד) כתבו: חסד'] : []),
  ].join('\n') };
}

async function board_() {
  const b = await data_('board');
  return [...(b.rabbi ? [`*רב הקהילה:* ${b.rabbi}`, ''] : []), '*ועד בית הכנסת*', ...(b.members || []).map(m => `${m.role}${m.note ? ` (${m.note})` : ''}: ${m.name}${m.phone ? ' · ' + m.phone : ''}`), '', `מייל: ${b.email || 'vaad@hakipabs.org'}`].join('\n');
}

const shortKey = id => { let h = 2166136261; for (const c of (id || '')) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return 't-' + (h >>> 0).toString(36); };

async function dvar_() {
  const [sh, list] = await Promise.all([data_('shabbat'), data_('divrei-torah')]);
  const key = t => norm((t || '').replace(/^פרשו?ת\s+/, '')).replace(/ /g, '');
  const cur = key(sh.parasha);
  const mine = (list || []).filter(e => key(e.parasha) === cur)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.added || '').localeCompare(a.added || ''));
  const p = (sh.parasha || '').replace(/^פרשו?ת\s+/, '');
  // ההודעה מועברת הלאה לקבוצות: בסוף שני קישורים, לקבל מהבוט ולשלוח
  const more = [
    '', `לקבלת דבר התורה של השבוע בוואטסאפ: https://wa.me/97288609056?text=${encodeURIComponent('דבר תורה')}`,
    `לשליחת דבר תורה: ${SITE}/divrei-torah.html#send`,
  ];
  if (!mine.length) return [`עדיין אין דבר תורה לפרשת ${p}.`, ...more].join('\n');
  return [`*דבר תורה קהילתי · פרשת ${p}*`, ...mine.map(e => `\n*${e.title || 'דבר תורה'}*\n${e.author || ''}\n${SITE}/divrei-torah.html?d=${shortKey(e.id)}`), ...more].join('\n');
}

// מילים שאינן חלק משם הספר
const STOP = new Set(['ספר', 'ספרים', 'ספרייה', 'ספריה', 'ספריית', 'בספרייה', 'בספריה', 'יש', 'האם', 'את', 'של', 'לכם', 'אצלכם', 'בבית', 'הכנסת', 'כנסת', 'איפה', 'איפוא', 'נמצא', 'מחפש', 'מחפשת', 'רוצה', 'מדף', 'הספר', 'בבקשה', 'תודה',
  'היכן', 'אני', 'מוצא', 'מוצאים', 'למצוא', 'אפשר', 'ניתן', 'לי', 'מה', 'לקבל', 'להשיג'].map(norm));

// strict: בלי המילה "ספר" בשאלה. מחזיר null אם אין ספר שכל המילים מופיעות בשם שלו (ואז השאלה ממשיכה לוועד)
async function library_(q, strict) {
  const d = await data_('library');
  const LOC = d.locations || {};
  const toks = q.split(' ').filter(w => w && !STOP.has(w));
  const shelf = q.match(/(?:^| )[בהל]?מדפ (\d+)/);   // "מדף 14", "מה יש במדף 14" (אחרי norm האות ף היא פ)
  if (strict && (shelf || !toks.length || toks.length > 6)) return null;
  if (shelf) {
    const on = (d.books || []).filter(b => String(b.s) === shelf[1]);
    if (!on.length) return `לא מצאתי ספרים במדף ${shelf[1]}.`;
    return [`*מדף ${shelf[1]}* (${on.length} ספרים)`, ...on.slice(0, 25).map(b => `• ${b.t}${b.a ? ' · ' + b.a : ''}`), on.length > 25 ? `ועוד ${on.length - 25}: ${SITE}/library.html?shelf=${encodeURIComponent((on[0].l || '') + ':' + shelf[1])}` : ''].filter(Boolean).join('\n');
  }
  if (!toks.length) return `אפשר לחפש ספר כך: "ספר משנה ברורה". או בדף הספרייה: ${SITE}/library.html`;
  const scored = (d.books || []).map(b => {
    const T = norm([b.t, b.st].join(' ')), A = norm(b.a), N = norm(b.n);
    let sc = 0;
    for (const w of toks) {
      const tw = thin(w); let s = 0;
      if (T.startsWith(w)) s = 6; else if ((' ' + T).includes(' ' + w)) s = 5; else if (T.includes(w)) s = 4;
      else if (A.includes(w)) s = 3; else if (thin(T).includes(tw)) s = 3; else if (thin(A).includes(tw)) s = 2;
      else if (N.includes(w) || thin(N).includes(tw)) s = 1;
      if (!s) return [b, 0];
      sc += s;
    }
    return [b, sc];
  }).filter(x => x[1] > (strict ? 5 * toks.length - 1 : 0)).sort((x, y) => y[1] - x[1] || (y[0].s != null) - (x[0].s != null)).map(x => x[0]);
  const link = `${SITE}/library.html?q=${encodeURIComponent(toks.join(' '))}`;
  if (!scored.length && strict) return null;
  if (!scored.length) return `לא מצאתי "${toks.join(' ')}" ברשימת הספרייה. ייתכן שהספר נמצא ועוד לא נרשם (הרשימה מתעדכנת). אפשר לשאול את הוועד: כתבו את השאלה במילים אחרות, בלי המילה "ספר".`;
  const where = b => b.s != null ? `${LOC[b.l] || 'מקום לא רשום'}, מדף ${b.s}` : b.l ? `${LOC[b.l]}, מדף לא רשום` : 'מיקום לא רשום';
  return [`מצאתי ${scored.length} ${scored.length === 1 ? 'ספר' : 'ספרים'}:`, ...scored.slice(0, 6).map(b => `\n*${b.t}*${b.st ? ' · ' + b.st : ''}${b.a ? '\n' + b.a : ''}\n📍 ${where(b)}`),
    scored.length > 6 ? `\nכל התוצאות: ${link}` : '', '\n(לפי קטלוג הספרייה, שמתעדכן בימים אלה)'].filter(Boolean).join('\n');
}

async function forward_(env, who, text) {
  if (!env.FORWARD_URL) return;
  try {
    await fetch(env.FORWARD_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'whatsapp', from: who.from, name: who.name, text }) });
  } catch (e) { console.log('forward failed', e); }
}

/**
 * מערך החסד: בוט וואטסאפ שמחבר בין רכזים למתנדבים.
 *
 * פרויקט Apps Script נפרד בחשבון vaad@ (לא באותו פרויקט של gmail-to-github או gabbaim).
 * למספר של בית הכנסת יש Webhook אחד: ה-Worker של בוט הוואטסאפ (tools/whatsapp-bot/worker.js).
 * הוא בודק את החתימה של מטא ומעביר לכאן (doPost) רק את מה ששייך לחסד:
 *   לחיצה על כפתור שהמזהה שלו מתחיל ב-"h:", הודעה שמתחילה ב"חסד" או "הסר", וכל הודעה מרכז/ת.
 * doPost עונה "handled" (טיפלתי) או "skip" (לא שלי, ואז בוט המידע עונה כרגיל).
 * הנתונים (רכזים, מתנדבים, קריאות) נשמרים רק בגיליון הפרטי. בקוד הזה אין מספרי טלפון ואין מפתחות.
 *
 * Script Properties (Project Settings > Script properties):
 *   WA_TOKEN        מפתח קבוע של System User ממטא
 *   WA_PHONE_ID     ה-Phone number ID של המספר של בית הכנסת
 *   FORWARD_KEY     סיסמה משותפת עם ה-Worker (נוצרת ב-setupHesed; ב-Worker היא נקראת HESED_KEY)
 *   HESED_SHEET_ID  נוצר ב-setupHesed
 *
 * הזרימה:
 *   רכז כותב "קריאה" -> הבוט שואל מה, מתי, איזה אזור ופרטים -> אישור -> תבנית hesed_call לכל המתנדבים הפעילים
 *   מתנדב לוחץ "אני לוקח/ת" -> הראשון מקבל את הפרטים, השאר "כבר נלקח" -> הרכז מקבל עדכון
 *   בסיום המתנדב לוחץ "סיימתי" (או כותב "חסד בוצע 12") -> הקריאה מסומנת "בוצעה" והרכז מקבל עדכון
 *   מתנדבים נרשמים בעצמם: כותבים "חסד" ולוחצים "להצטרף כמתנדב/ת". להסרה: "הסר"
 *   ("הצטרפות" לבדה שייכת לבוט המידע: קבוצות הוואטסאפ והמייל)
 *
 * באותו פרויקט יכולים לשבת גם aliyot.gs (רישום העליות של הגבאים) ו-requests.gs (בקשות לעליות לקראת שמחה או יארצייט).
 * הם מקבלים כל הודעה לפני החסד, דרך אותו doPost.
 */

const HESED = {
  graph: 'v24.0',             // גרסת Graph API. מטא מוציאים גרסאות ישנות משימוש אחרי כשנתיים
  lang: 'he',
  tplCall: 'hesed_call',
  tplClaimed: 'hesed_claimed',
  tplDone: 'hesed_done',      // עדכון לרכז/ת שהקריאה בוצעה, כשהוא/היא מחוץ לחלון 24 השעות
  sheetTitle: 'מערך החסד · בית הכנסת הכיפה (פרטי, לרכזים ולוועד)',
  maxParam: 120,              // אורך מקסימלי לכל משתנה בתבנית
  maxDetails: 500,
  stateTtl: 21600,            // 6 שעות לשיחה עם רכז באמצע פתיחת קריאה
};

const TABS_ = {
  coord: ['רכזים', ['שם', 'טלפון']],
  vol: ['מתנדבים', ['שם', 'טלפון', 'פעיל', 'הצטרף', 'עודכן']],
  calls: ['קריאות', ['מספר', 'נפתחה', 'רכז', 'סוג', 'מועד', 'אזור', 'פרטים', 'סטטוס', 'נשלחה ל', 'לקח/ה', 'טלפון', 'נלקחה', 'בוצעה']],
  log: ['יומן', ['זמן', 'טלפון', 'אירוע', 'פרטים', 'שם']],
};
const ST_ = { open: 'פתוחה', taken: 'נלקחה', done: 'בוצעה', cancelled: 'בוטלה' };
const DONE_RE_ = /^(בוצע|בוצעה|סיימתי|סיום)(\s+(\d+))?$/;   // אחרי המילה "חסד": "חסד בוצע 12"
const ACT_ = 'h:';                                    // קידומת לכל מזהה כפתור של החסד; לפיה ה-Worker מנתב לכאן
const HESED_RE_ = /^חסד(\s+|$)/;                      // "חסד", "חסד הצטרפות דוד לוי"
const JOIN_RE_ = /^(הצטרפות|הצטרף|הצטרפי|להצטרף|הרשמה|join)(\s|$)/;
const LEAVE_RE_ = /^(הסר|הסרה|הסירו|הפסק|stop)(\s|$)/;
const JOIN_HINT_ = 'להצטרפות כמתנדב/ת כתבו: חסד';

// ---------- הקמה (פעם אחת, ידנית) ----------

function setupHesed() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('FORWARD_KEY')) props.setProperty('FORWARD_KEY', Utilities.getUuid().replace(/-/g, ''));
  if (props.getProperty('HESED_SHEET_ID')) {
    Logger.log('כבר הוקם. הגיליון: %s', SpreadsheetApp.openById(props.getProperty('HESED_SHEET_ID')).getUrl());
  } else {
    const ss = SpreadsheetApp.create(HESED.sheetTitle);
    Object.keys(TABS_).forEach(k => {
      const sh = ss.insertSheet(TABS_[k][0]);
      sh.appendRow(TABS_[k][1]);
      sh.setFrozenRows(1);
      sh.getRange('B:B').setNumberFormat('@');        // טלפונים כטקסט, כדי שהאפס בהתחלה לא ייעלם
    });
    ss.deleteSheet(ss.getSheets()[0]);
    props.setProperty('HESED_SHEET_ID', ss.getId());
    Logger.log('הגיליון הפרטי: %s', ss.getUrl());
  }
  Logger.log('FORWARD_KEY (להעתיק ל-Worker בשם HESED_KEY): %s', props.getProperty('FORWARD_KEY'));
  ['WA_TOKEN', 'WA_PHONE_ID'].forEach(k => { if (!props.getProperty(k)) Logger.log('חסר עדיין ב-Script properties: %s', k); });
}

// ---------- כניסה ----------

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_('bad json'); }
  const key = props_('FORWARD_KEY');
  if (!key || body.k !== key) return out_('forbidden');
  try {
    if (body.op === 'roles') {
      const req = typeof reqActiveKeys_ === 'function';   // בקשות לעליות (requests.gs): מי שבאמצע בקשה, והאם המודול פעיל
      return out_(JSON.stringify({ coordinators: coordinatorKeys_(key),
        gabbaim: typeof alyGabbaiKeys_ === 'function' ? alyGabbaiKeys_(key) : [],
        requesters: req ? reqActiveKeys_(key) : [], requests: req && !!props_('ALIYOT_SHEET_ID') }));
    }
    if (body.op === 'card') {                             // העמוד "כרטיס מתפלל" באתר (cards.gs)
      return out_(JSON.stringify(typeof cardIntake_ === 'function' ? cardIntake_(body.card) : { ok: false, error: 'off' }));
    }
    return out_(handleWebhook_(body.payload) ? 'handled' : 'skip');
  } catch (err) {
    log_('', 'שגיאה', String((err && err.stack) || err));
    return out_('error');
  }
}

/** לרשימת הרכזים שה-Worker שומר לכמה דקות: רק חתימה (HMAC) של כל מספר, לא המספר עצמו. */
function coordinatorKeys_(key) {
  return rows_('coord').map(r => phoneKey_(r[1])).filter(Boolean).map(p =>
    Utilities.computeHmacSha256Signature(p, key).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''));
}

function doGet() { return out_('hesed bot'); }

function out_(s) { return ContentService.createTextOutput(s); }

/** true = לפחות הודעה אחת טופלה כאן. false = לא שלי (בוט המידע יענה). */
function handleWebhook_(p) {
  let handled = false;
  ((p && p.entry) || []).forEach(en => (en.changes || []).forEach(ch => {
    const v = ch.value || {};
    const names = {};
    (v.contacts || []).forEach(c => { names[c.wa_id] = (c.profile && c.profile.name) || ''; });
    (v.messages || []).forEach(m => {
      const cache = CacheService.getScriptCache();
      if (cache.get('mid:' + m.id)) { handled = true; return; }   // מטא שולחים לפעמים את אותה הודעה פעמיים
      cache.put('mid:' + m.id, '1', 21600);
      // המודולים שבאותו פרויקט, אם הם שם, לפני החסד: רישום העליות (aliyot.gs: כפתורי "g:", "גבאי", גבאי באמצע רישום),
      // ואחריו בקשות לעליות (requests.gs: כפתורי "r:", "עלייה", מי שבאמצע בקשה).
      // תקלה במודול לא מפילה את החסד: רק כפתור של אותו מודול מחזיר שגיאה, כל הודעה אחרת ממשיכה הלאה כרגיל
      const tap = String((m.button && m.button.payload) || (m.interactive && ((m.interactive.button_reply && m.interactive.button_reply.id) ||
        (m.interactive.list_reply && m.interactive.list_reply.id))) || '');
      let taken = false;
      [['g:', 'רישום העליות', () => typeof alyMessage_ === 'function' && alyMessage_(m)],
        ['r:', 'בקשות העליות', () => typeof reqMessage_ === 'function' && reqMessage_(m)]].forEach(([prefix, what, run]) => {
        if (taken) return;
        try { taken = !!run(); }
        catch (err) {
          log_(m.from, 'שגיאה ב' + what, String((err && err.stack) || err));
          if (tap.startsWith(prefix)) throw err;
        }
      });
      if (taken || handleMessage_(m, names[m.from] || '')) handled = true;
    });
    (v.statuses || []).forEach(s => {
      if (s.status === 'failed') log_(s.recipient_id, 'שליחה נכשלה', JSON.stringify(s.errors || []));
    });
  }));
  return handled;
}

function handleMessage_(m, profileName) {
  const from = String(m.from);
  let text = '', action = '';
  if (m.type === 'text') text = String((m.text && m.text.body) || '').trim();
  else if (m.type === 'button') action = String((m.button && (m.button.payload || m.button.text)) || '');
  else if (m.type === 'interactive') {
    const r = (m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {};
    action = String(r.id || '');
  }
  if (action) {
    if (!action.startsWith(ACT_)) return false;        // כפתור של בוט המידע
    handleAction_(from, action.slice(ACT_.length), profileName);
    return true;
  }
  const coord = findCoordinator_(from);
  if (!text) {                                         // תמונה, הקלטה וכו': רק רכז באמצע פתיחת קריאה מקבל תשובה מכאן
    if (!coord || !getState_(from)) return false;
    reply_(from, 'כאן אני קורא רק הודעות טקסט. אפשר להמשיך, או לכתוב "ביטול".');
    return true;
  }
  if (coord && handleCoordinatorText_(from, coord, text)) return true;
  return handleVolunteerText_(from, text, profileName, coord);
}

// ---------- מתנדבים ----------

/** הודעת טקסט שאינה פקודת רכז. מחזיר true אם ההודעה שייכת לחסד. */
function handleVolunteerText_(from, text, profileName, coord) {
  const t = norm_(text);
  if (LEAVE_RE_.test(t)) { leave_(from); return true; }
  if (!HESED_RE_.test(t)) return false;
  const rest = text.trim().replace(/^\S+\s*/, '');      // מה שאחרי המילה "חסד"
  if (JOIN_RE_.test(norm_(rest))) { join_(from, rest.trim().replace(/^\S+\s*/, ''), profileName); return true; }
  if (LEAVE_RE_.test(norm_(rest))) { leave_(from); return true; }
  const dm = norm_(rest).match(DONE_RE_);
  if (dm) { doneCall_(from, dm[3] || ''); return true; }
  const vol = findVolunteer_(from);
  const head = coord ? coordHelp_() + '\n\n' : '';
  log_(from, 'פקודה: חסד', vol && vol.active ? 'מתנדב/ת רשום/ה' : 'לא רשום/ה', (coord && coord.name) || (vol && vol.name) || '');
  if (vol && vol.active) {
    buttons_(from, head + 'את/ה רשום/ה כמתנדב/ת במערך החסד ✅\nכשתיפתח קריאה תגיע אליך הודעה.', [[ACT_ + 'leave', 'להסיר אותי']]);
  } else {
    buttons_(from, head + (coord ? 'רוצה לקבל קריאות גם כמתנדב/ת?' :
      'מערך החסד של בית הכנסת הכיפה: מתנדבים שעוזרים למשפחות בקהילה, למשל ארוחה ליולדת.\n' +
      'כשנפתחת קריאה נשלחת הודעה עם מה צריך, מתי ובאיזה אזור. מי שלוחץ ראשון "אני לוקח/ת" מקבל את הפרטים.'),
      [[ACT_ + 'join', 'להצטרף כמתנדב/ת']]);
  }
  return true;
}

function join_(from, givenName, profileName) {
  const vol = findVolunteer_(from);
  const name = clean_(givenName || (vol && vol.name) || profileName || 'מתנדב/ת', 40);
  upsertVolunteer_(from, name, true);
  log_(from, 'הצטרפות', name);
  return reply_(from, `${name}, נרשמת למערך החסד של בית הכנסת הכיפה ✅\n` +
    'כשתיפתח קריאה תגיע אליך הודעה עם מה צריך, מתי ובאיזה אזור. מי שלוחץ ראשון "אני לוקח/ת" מקבל את הפרטים.\n' +
    'בכל רגע אפשר לכתוב "הסר".');
}

function leave_(from) {
  const vol = findVolunteer_(from);
  if (vol && vol.active) { upsertVolunteer_(from, vol.name, false); log_(from, 'הסרה', vol.name); }
  return reply_(from, 'הוסרת מרשימת המתנדבים. אפשר לחזור בכל עת: כתבו "חסד".');
}

function takeCall_(from, id, profileName) {
  let vol, call, outcome;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    vol = findVolunteer_(from);
    call = getCall_(id);
    if (!vol || !vol.active) outcome = 'not-volunteer';
    else if (!call) outcome = 'missing';
    else if (call.status === ST_.cancelled) outcome = 'cancelled';
    else if (call.status === ST_.done) outcome = call.takerPhone === from ? 'finished' : 'taken';
    else if (call.status === ST_.taken) outcome = call.takerPhone === from ? 'mine' : 'taken';
    else { setCallTaken_(call, vol); outcome = 'won'; }
  } finally {
    lock.releaseLock();
  }
  if (outcome !== 'won') log_(from, `קריאה ${id} לא נלקחה`, TAKE_WHY_[outcome], (vol && vol.name) || '');
  switch (outcome) {
    case 'not-volunteer': return reply_(from, 'רק מתנדבים רשומים יכולים לקחת קריאות. ' + JOIN_HINT_);
    case 'missing': return reply_(from, 'לא מצאתי את הקריאה הזו.');
    case 'cancelled': return reply_(from, 'הקריאה הזו בוטלה. תודה על הנכונות!');
    case 'mine': return reply_(from, 'הקריאה כבר שלך 🙂 הפרטים בהודעה הקודמת.');
    case 'finished': return reply_(from, 'הקריאה הזו כבר דווחה כבוצעה. תודה רבה!');
    case 'taken': return reply_(from, 'כבר נלקח, תודה רבה! נעדכן בקריאה הבאה.');
  }
  log_(from, `לקח/ה קריאה ${call.id}`, vol.name);
  const coord = findCoordinator_(call.coord) || { name: 'הרכז/ת', phone: call.coord };
  const details = `תודה ${firstName_(vol.name)}! הקריאה שלך ✅\n\n${call.type}\nמועד: ${call.when}\n\n` +
    `*הפרטים:*\n${call.details}\n\nאם משהו משתנה: ${coord.name}, ${disp_(coord.phone)}`;
  const r = buttons_(from, details + '\n\nבסיום, לחיצה על "סיימתי" מעדכנת את הרכז/ת.', [[ACT_ + 'done:' + call.id, 'סיימתי']]);
  if (!r.ok) reply_(from, details + `\n\nבסיום כתבו: חסד בוצע ${call.id}`);   // הפרטים חייבים להגיע גם אם הכפתור נכשל
  notifyCoordinator_(call, vol);
}

/** המתנדב/ת מדווח/ת שהקריאה בוצעה. id ריק = הקריאה היחידה שלקח/ה ועוד לא דווחה. */
function doneCall_(from, id) {
  let call, outcome, mine = [];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!id) {
      mine = rows_('calls').map(callFromRow_).filter(c => c.takerPhone === from && c.status === ST_.taken);
      if (mine.length === 1) id = mine[0].id;
    }
    call = id ? getCall_(id) : null;
    if (!id) outcome = mine.length ? 'which' : 'none';
    else if (!call) outcome = 'missing';
    else if (call.takerPhone !== from) outcome = 'not-mine';
    else if (call.status === ST_.cancelled) outcome = 'cancelled';
    else if (call.status === ST_.done) outcome = 'already';
    else { setCallDone_(call); outcome = 'done'; }
  } finally {
    lock.releaseLock();
  }
  switch (outcome) {
    case 'none': return reply_(from, 'אין קריאה פתוחה על שמך.');
    case 'which': return reply_(from, 'יש כמה קריאות על שמך. על איזו מדובר?\n' + mine.map(c => `• ${c.id} · ${c.type} · ${c.when}`).join('\n') + `\nלמשל: חסד בוצע ${mine[0].id}`);
    case 'missing': return reply_(from, 'לא מצאתי את הקריאה הזו.');
    case 'not-mine': return reply_(from, 'רק מי שלקח/ה את הקריאה יכול/ה לדווח שהיא בוצעה.');
    case 'cancelled': return reply_(from, 'הקריאה הזו בוטלה, אין צורך לדווח. תודה!');
    case 'already': return reply_(from, 'כבר דיווחת על הקריאה הזו. תודה רבה!');
  }
  log_(from, `קריאה ${call.id} בוצעה`, call.takerName);
  reply_(from, 'תודה רבה! עדכנתי את הרכז/ת שהקריאה בוצעה 🙏');
  const r = reply_(call.coord, `קריאה ${call.id} (${call.type}) בוצעה ✅\nדיווח/ה: ${call.takerName}.`);
  if (r.ok) return;
  // מחוץ לחלון 24 השעות: רק תבנית מאושרת עוברת. אם גם היא נכשלת (למשל עוד לא אושרה), נשאר רישום ביומן
  const t = waSend_(call.coord, template_(HESED.tplDone, [call.type, call.takerName]));
  if (!t.ok) log_(call.coord, `העדכון על סיום קריאה ${call.id} לא נשלח לרכז/ת`, `${t.code} ${t.err}`);
}

function notifyCoordinator_(call, vol) {
  const text = `קריאה ${call.id} (${call.type}) נלקחה ✅\nעל ידי ${vol.name}, טלפון ${disp_(vol.phone)}. הפרטים נשלחו אליו/ה בלבד.\nאעדכן כאן כשיגיע דיווח על סיום.`;
  const r = buttons_(call.coord, text, [[ACT_ + 'ack:' + call.id, 'קיבלתי'], [ACT_ + 'cancel:' + call.id, 'לבטל את הקריאה']]);
  if (r.ok) return;
  // מחוץ לחלון 24 השעות (שגיאה 131047) או כל כשל אחר: התבנית המאושרת עוברת תמיד
  waSend_(call.coord, template_(HESED.tplClaimed, [call.type, vol.name, disp_(vol.phone)],
    [ACT_ + 'ack:' + call.id, ACT_ + 'cancel:' + call.id]));
}

// ---------- רכזים ----------

/** מחזיר true אם ההודעה היא פקודת רכז (או המשך של פתיחת קריאה). אחרת false, והיא ממשיכה הלאה. */
function handleCoordinatorText_(from, coord, text) {
  const t = norm_(text);
  const st = getState_(from);
  if (/^(ביטול|בטל)$/.test(t)) {
    if (st) { clearState_(from); log_(from, 'פתיחת קריאה בוטלה', 'בהודעה', coord.name); reply_(from, 'בוטל. לא נשלח כלום.'); }
    else reply_(from, 'כדי לבטל קריאה שכבר נשלחה כתבו "ביטול" ואת מספר הקריאה, למשל: ביטול 12');
    return true;
  }
  const mc = t.match(/^(ביטול|בטל)\s+(?:קריאה\s+)?(\d+)$/);
  if (mc) { cancelCall_(from, mc[2]); return true; }
  if (/^(קריאות|רשימה|סטטוס)$/.test(t)) { log_(from, 'פקודה: קריאות', '', coord.name); reply_(from, listCalls_()); return true; }
  if (st && st.step) { wizardStep_(from, st, text); return true; }
  if (/^(קריאה|קריאה חדשה)$/.test(t)) {
    setState_(from, { step: 'type' });
    log_(from, 'התחלת פתיחת קריאה', '', coord.name);
    reply_(from, 'קריאה חדשה. מה צריך? (למשל: ארוחה ליולדת)\nבכל שלב אפשר לכתוב "ביטול".');
    return true;
  }
  if (HESED_RE_.test(t) || LEAVE_RE_.test(t)) return false;   // "חסד", "הסר": הטיפול הרגיל, עם העזרה לרכזים
  const parts = text.split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  if (parts.length >= 4) {
    askConfirm_(from, { type: parts[0], when: parts[1], area: parts[2], details: parts.slice(3).join(', ') });
    return true;
  }
  return false;                                         // שאלה רגילה ("מתי מנחה"): בוט המידע עונה
}

function wizardStep_(from, st, text) {
  if (st.step === 'confirm') return reply_(from, 'לחצו "שלח למתנדבים" או "ביטול" בהודעה הקודמת.');
  if (st.step === 'type') {
    st.type = clean_(text, HESED.maxParam); st.step = 'when'; setState_(from, st);
    return reply_(from, "מתי? (למשל: יום ג' 15.12 בשעה 18:00)");
  }
  if (st.step === 'when') {
    st.when = clean_(text, HESED.maxParam); st.step = 'area'; setState_(from, st);
    return reply_(from, 'באיזה אזור? (למשל: צפון השכונה)\nאת זה יראו כל המתנדבים, אז בלי כתובת.');
  }
  if (st.step === 'area') {
    st.area = clean_(text, HESED.maxParam); st.step = 'details'; setState_(from, st);
    return reply_(from, 'הפרטים למי שייקח: שם המשפחה, כתובת וטלפון.\nרק המתנדב/ת שלוקח/ת את הקריאה יקבל/תקבל אותם.');
  }
  return askConfirm_(from, { type: st.type, when: st.when, area: st.area, details: text });
}

function askConfirm_(from, d) {
  const st = {
    step: 'confirm', type: clean_(d.type, HESED.maxParam), when: clean_(d.when, HESED.maxParam),
    area: clean_(d.area, HESED.maxParam), details: String(d.details || '').trim().slice(0, HESED.maxDetails),
  };
  const all = activeVolunteers_();
  const n = all.filter(v => v.phone !== from).length;
  if (!n) {
    clearState_(from);
    return reply_(from, (all.length ? 'אין מתנדבים רשומים חוץ ממך, ורכז/ת לא מקבל/ת את הקריאות שפתח/ה בעצמו/ה.'
      : 'אין עדיין מתנדבים רשומים, אז אין למי לשלוח.') + ' מתנדבים מצטרפים כשהם כותבים לבוט: חסד');
  }
  setState_(from, st);
  return buttons_(from, `לבדיקה לפני שליחה:\n\n*כל המתנדבים יראו:*\n${st.type}\nמועד: ${st.when}\nאזור: ${st.area}\n\n` +
    `*רק מי שלוקח יראה:*\n${st.details}\n\nלשלוח ל-${n} מתנדבים?`, [[ACT_ + 'send', 'שלח למתנדבים'], [ACT_ + 'abort', 'ביטול']]);
}

function sendCall_(from) {
  const coord = findCoordinator_(from);
  if (!coord) return;
  let st, id, vols;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    st = getState_(from);
    if (!st || st.step !== 'confirm') return reply_(from, 'אין קריאה שמחכה לשליחה. כדי לפתוח קריאה כתבו: קריאה');
    clearState_(from);                                  // לחיצה כפולה על "שלח" לא תשלח פעמיים
    vols = activeVolunteers_().filter(v => v.phone !== from);
    id = addCall_(from, st);
  } finally {
    lock.releaseLock();
  }
  const res = waSendAll_(vols.map(v => [v.phone, template_(HESED.tplCall,
    [firstName_(v.name), st.type, st.when, st.area], [ACT_ + 'take:' + id, ACT_ + 'pass:' + id])]));
  const ok = res.filter(r => r.ok).length;
  setCallSent_(id, ok);
  const failed = vols.filter((v, i) => !res[i].ok);
  vols.forEach((v, i) => (res[i].ok ? log_(v.phone, `קריאה ${id} נשלחה אליו/ה`, '', v.name)
    : log_(v.phone, `קריאה ${id} לא נשלחה`, `${res[i].code} ${res[i].err}`, v.name)));
  log_(from, `קריאה ${id} נפתחה`, `נשלחה ל-${ok} מתוך ${vols.length}`, coord.name);
  return reply_(from, `קריאה ${id} נשלחה ל-${ok} מתנדבים` +
    (failed.length ? ` (${failed.length} לא נשלחו, הפרטים בלשונית "יומן")` : '') +
    `. אעדכן ברגע שמישהו לוקח.\nלביטול: ביטול ${id}`);
}

function cancelCall_(from, id) {
  let call, outcome;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    call = getCall_(id);
    if (!call) outcome = 'missing';
    else if (call.status === ST_.cancelled) outcome = 'already';
    else if (call.status === ST_.done) outcome = 'finished';
    else { setCallStatus_(call, ST_.cancelled); outcome = 'done'; }
  } finally {
    lock.releaseLock();
  }
  if (outcome === 'missing') return reply_(from, `לא מצאתי קריאה ${id}.`);
  if (outcome === 'already') return reply_(from, `קריאה ${id} כבר בוטלה.`);
  if (outcome === 'finished') return reply_(from, `קריאה ${id} כבר בוצעה, אין מה לבטל.`);
  log_(from, `קריאה ${id} בוטלה`, '');
  if (call.takerPhone) {
    const r = reply_(call.takerPhone, `קריאה ${id} (${call.type}) בוטלה על ידי הרכז/ת. תודה על הנכונות!`);
    if (!r.ok) return reply_(from, `קריאה ${id} בוטלה. לא הצלחתי לעדכן את ${call.takerName} בוואטסאפ, כדאי להתקשר: ${disp_(call.takerPhone)}`);
    return reply_(from, `קריאה ${id} בוטלה, ועדכנתי את ${call.takerName}.`);
  }
  return reply_(from, `קריאה ${id} בוטלה.`);
}

function listCalls_() {
  const since = Date.now() - 14 * 864e5;
  const calls = rows_('calls').map(callFromRow_).filter(c => c.opened && new Date(c.opened).getTime() >= since).slice(-10);
  if (!calls.length) return 'אין קריאות בשבועיים האחרונים.';
  return 'הקריאות האחרונות:\n' + calls.map(c => `• ${c.id} · ${c.type} · ${c.when} · ${c.status}` +
    (c.takerName ? ` (${c.takerName})` : '')).join('\n');
}

function coordHelp_() {
  return 'פקודות לרכזים:\n' +
    '• קריאה: פתיחת קריאה חדשה, שלב אחר שלב\n' +
    '• או בהודעה אחת, מופרד בפסיקים: מה, מתי, אזור, פרטים\n' +
    '• קריאות: הקריאות האחרונות\n' +
    '• ביטול 12: ביטול קריאה 12\n' +
    'כל הודעה אחרת עוברת לבוט המידע הרגיל. כדי לראות שוב את הפקודות: חסד';
}

// ---------- כפתורים (המזהה מגיע לכאן בלי הקידומת "h:") ----------

// כל לחיצה נרשמת ביומן, עם מי שלחץ: כך רואים גם מי לחץ "לא הפעם", ומי ניסה לקחת קריאה שכבר נלקחה
const HESED_BTN_ = { send: 'שלח למתנדבים', abort: 'ביטול', take: 'אני לוקח/ת', done: 'סיימתי', pass: 'לא הפעם', ack: 'קיבלתי',
  cancel: 'לבטל את הקריאה', join: 'להצטרף כמתנדב/ת', leave: 'להסיר אותי' };
const TAKE_WHY_ = { 'not-volunteer': 'לא רשום/ה כמתנדב/ת', missing: 'הקריאה לא נמצאה', cancelled: 'הקריאה בוטלה', mine: 'כבר שלו/ה',
  finished: 'כבר בוצעה', taken: 'כבר נלקחה' };

function handleAction_(from, action, profileName) {
  const i = action.indexOf(':');
  const kind = i < 0 ? action : action.slice(0, i);
  const id = i < 0 ? '' : action.slice(i + 1);
  log_(from, 'לחיצה: ' + (HESED_BTN_[kind] || 'כפתור לא מוכר'), /^\d+$/.test(id) ? 'קריאה ' + id : '');
  switch (kind) {
    case 'send': return sendCall_(from);
    case 'abort': clearState_(from); return reply_(from, 'בוטל. לא נשלח כלום.');
    case 'take': return takeCall_(from, id, profileName);
    case 'done': return doneCall_(from, id);
    case 'pass': return reply_(from, 'אין בעיה, תודה!');
    case 'ack': return reply_(from, '👍');
    case 'cancel': return findCoordinator_(from) ? cancelCall_(from, id) : undefined;
    case 'join': return join_(from, '', profileName);
    case 'leave': return leave_(from);
  }
  return reply_(from, findCoordinator_(from) ? coordHelp_() : JOIN_HINT_);
}

// ---------- גיליון ----------

let ss__ = null;
function ss_() {
  if (ss__) return ss__;
  const id = props_('HESED_SHEET_ID');
  if (!id) throw new Error('קודם להריץ setupHesed');
  return (ss__ = SpreadsheetApp.openById(id));
}
function tab_(key) { return ss_().getSheetByName(TABS_[key][0]); }
function rows_(key) { return tab_(key).getDataRange().getValues().slice(1); }

function findCoordinator_(phone) {
  const r = rows_('coord').find(r => phoneKey_(r[1]) === phone);
  return r ? { name: String(r[0]).trim() || 'רכז/ת', phone } : null;
}

function volunteers_() {
  return rows_('vol').map((r, i) => ({ row: i + 2, name: String(r[0]).trim(), phone: phoneKey_(r[1]), active: String(r[2]).trim() === 'כן' }))
    .filter(v => v.phone);
}
function activeVolunteers_() { return volunteers_().filter(v => v.active); }
function findVolunteer_(phone) { return volunteers_().find(v => v.phone === phone) || null; }

function upsertVolunteer_(phone, name, active) {
  const v = findVolunteer_(phone);
  const sh = tab_('vol');
  if (v) sh.getRange(v.row, 1, 1, 5).setValues([[name, phone, active ? 'כן' : 'לא', sh.getRange(v.row, 4).getValue(), new Date()]]);
  else sh.appendRow([name, phone, active ? 'כן' : 'לא', new Date(), new Date()]);
}

function callFromRow_(r, i) {
  return { row: i + 2, id: String(r[0]), opened: r[1], coord: phoneKey_(r[2]), type: String(r[3]), when: String(r[4]),
    area: String(r[5]), details: String(r[6]), status: String(r[7]), sentTo: r[8], takerName: String(r[9] || ''),
    takerPhone: phoneKey_(r[10]) };
}
function getCall_(id) { return rows_('calls').map(callFromRow_).find(c => c.id === String(id)) || null; }

function addCall_(coordPhone, st) {
  const ids = rows_('calls').map(r => Number(r[0]) || 0);
  const id = (ids.length ? Math.max.apply(null, ids) : 0) + 1;
  tab_('calls').appendRow([id, new Date(), coordPhone, st.type, st.when, st.area, st.details, ST_.open, 0, '', '', '']);
  return String(id);
}
function setCallSent_(id, n) { const c = getCall_(id); if (c) tab_('calls').getRange(c.row, 9).setValue(n); }
function setCallStatus_(call, status) { tab_('calls').getRange(call.row, 8).setValue(status); }
function setCallTaken_(call, vol) {
  const sh = tab_('calls');
  sh.getRange(call.row, 8).setValue(ST_.taken);
  sh.getRange(call.row, 10, 1, 3).setValues([[vol.name, vol.phone, new Date()]]);
}

function setCallDone_(call) {
  const sh = tab_('calls');
  if (!sh.getRange(1, 13).getValue()) sh.getRange(1, 13).setValue('בוצעה');   // גיליון שנוצר לפני שהייתה העמודה הזו
  sh.getRange(call.row, 8).setValue(ST_.done);
  sh.getRange(call.row, 13).setValue(new Date());
}

/**
 * שורה ביומן: מתי, מי (טלפון ושם), מה קרה. name שלא נמסר: המספר מחופש ברכזים, במתנדבים ובגבאים.
 * היומן לא מפיל שום דבר: תקלה בכתיבה נרשמת רק ביומן הריצה של Apps Script.
 */
function log_(phone, event, details, name) {
  try {
    const sh = tab_('log');
    logHead_(sh, 'hesed');
    sh.appendRow([new Date(), phone || '', event, String(details || '').slice(0, 500), clean_(name === undefined ? logName_(phone) : name, 60)]);
  } catch (e) { Logger.log('%s %s %s', phone, event, details); }
}

/** גיליון שנוצר לפני שהייתה עמודת "שם": הכותרת מתווספת לבד, פעם אחת בכל ריצה. */
const logHeadDone__ = {};
function logHead_(sh, key) {
  if (logHeadDone__[key]) return;
  logHeadDone__[key] = true;
  if (!sh.getRange(1, 5).getValue()) sh.getRange(1, 5).setValue(TABS_.log[1][4]);
}

function logName_(phone) {
  if (!phone) return '';
  try {
    const c = findCoordinator_(phone);
    if (c && c.name !== 'רכז/ת') return c.name;
    const v = findVolunteer_(phone);
    if (v && v.name) return v.name;
    return typeof alyLogName_ === 'function' ? alyLogName_(phone) : '';
  } catch (e) { return ''; }
}

// ---------- מצב שיחה עם רכז ----------

function getState_(phone) { const s = CacheService.getScriptCache().get('st:' + phone); return s ? JSON.parse(s) : null; }
function setState_(phone, st) { CacheService.getScriptCache().put('st:' + phone, JSON.stringify(st), HESED.stateTtl); }
function clearState_(phone) { CacheService.getScriptCache().remove('st:' + phone); }

// ---------- שליחה לוואטסאפ ----------

function waParams_(to, msg) {
  return {
    url: `https://graph.facebook.com/${HESED.graph}/${props_('WA_PHONE_ID')}/messages`,
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + props_('WA_TOKEN') },
    payload: JSON.stringify(Object.assign({ messaging_product: 'whatsapp', recipient_type: 'individual', to }, msg)),
  };
}

function parseRes_(resp) {
  const code = resp.getResponseCode();
  let j = {};
  try { j = JSON.parse(resp.getContentText()); } catch (e) { /* לא JSON */ }
  if (code >= 200 && code < 300 && !j.error) return { ok: true, code };
  return { ok: false, code: (j.error && j.error.code) || code, err: (j.error && j.error.message) || String(code) };
}

function waSend_(to, msg) {
  const p = waParams_(to, msg);
  const url = p.url; delete p.url;
  let r;
  try { r = parseRes_(UrlFetchApp.fetch(url, p)); } catch (e) { r = { ok: false, code: 0, err: String(e) }; }
  if (!r.ok) log_(to, 'שליחה נכשלה', `${r.code} ${r.err}`);
  return r;
}

function waSendAll_(list) {
  const out = [];
  for (let i = 0; i < list.length; i += 50) {
    const batch = list.slice(i, i + 50);
    let resps;
    try { resps = UrlFetchApp.fetchAll(batch.map(([to, msg]) => waParams_(to, msg))).map(parseRes_); }
    catch (e) { resps = batch.map(() => ({ ok: false, code: 0, err: String(e) })); }
    out.push.apply(out, resps);
  }
  return out;
}

function reply_(to, text) { return waSend_(to, { type: 'text', text: { body: text, preview_url: false } }); }

function buttons_(to, text, btns) {
  return waSend_(to, { type: 'interactive', interactive: { type: 'button', body: { text: text.slice(0, 1024) },
    action: { buttons: btns.map(([id, title]) => ({ type: 'reply', reply: { id, title } })) } } });
}

function template_(name, params, payloads) {
  const components = [{ type: 'body', parameters: params.map(p => ({ type: 'text', text: param_(p) })) }];
  (payloads || []).forEach((pl, i) => components.push({ type: 'button', sub_type: 'quick_reply', index: String(i),
    parameters: [{ type: 'payload', payload: pl }] }));
  return { type: 'template', template: { name, language: { code: HESED.lang }, components } };
}

// ---------- עזר ----------

function props_(k) { return PropertiesService.getScriptProperties().getProperty(k); }

/** טלפון בכל צורה (050-1234567, 501234567 כשהגיליון מחק את האפס, +972...) -> 972501234567 */
function phoneKey_(x) {
  let d = String(x == null ? '' : x).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  else if (d.length === 9 && /^[5-9]/.test(d)) d = '972' + d;
  return d;
}

/** 972501234567 -> 050-1234567 (בתוך בידוד כיווניות, כדי שלא יתהפך בטקסט עברי) */
function disp_(phone) {
  const p = String(phone || '');
  if (!p.startsWith('972')) return p;
  const local = '0' + p.slice(3);
  return '⁦' + (local.length === 10 ? local.slice(0, 3) + '-' + local.slice(3) : local) + '⁩';
}

function norm_(s) { return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?,:;]+$/, ''); }
function clean_(s, max) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max); }
function param_(s) { return clean_(s, HESED.maxParam) || '-'; }   // בתבנית אסור ירידת שורה או יותר מ-4 רווחים
/** השם לפנייה: המילה הראשונה. תואר בתחילת השם נשאר צמוד לשם הפרטי: "הרב אמנון דינר" -> "הרב אמנון". */
const TITLES_ = ['הרב', 'רב', "ר'", 'הרבנית', 'רבנית', 'ד"ר', "דר'", "פרופ'", 'מר', "גב'"];
function firstName_(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return 'חבר/ה';
  const first = w[0].replace(/׳/g, "'").replace(/״/g, '"');
  return w.length > 1 && TITLES_.indexOf(first) >= 0 ? w[0] + ' ' + w[1] : w[0];
}

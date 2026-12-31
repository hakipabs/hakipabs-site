/**
 * רישום העליות: במוצאי שבת הבוט שואל את הגבאים "היית הגבאי השבת?", ומי שעונה כן רושם מי עלה לתורה.
 *
 * קובץ נוסף באותו פרויקט Apps Script של מערך החסד (File > + > Script, בשם aliyot). הוא משתמש בפונקציות השליחה
 * של hesed.gs (reply_, buttons_, template_, phoneKey_...) ובאותו Web App: אין כתובת חדשה ואין סוד חדש ב-Worker.
 * ה-Worker מעביר לכאן לחיצה על כפתור שהמזהה שלו מתחיל ב-"g:", וכל הודעה ממי שרשום בלשונית "גבאים".
 * הנתונים (גבאים, שבתות, עליות) נשמרים רק בגיליון פרטי משלהם. בקוד הזה אין שמות, אין מספרים ואין מפתחות.
 *
 * הקמה, פעם אחת: setupAliyot (יוצר את הגיליון), למלא את לשונית "גבאים", ואז installAliyotTrigger.
 * Script property אחד נוסף: ALIYOT_SHEET_ID (נוצר ב-setupAliyot). בלעדיו הקובץ הזה לא עושה כלום.
 *
 * הזרימה:
 *   כל 10 דקות aliyotTick בודק אם השבת יצאה. אחרי צאת השבת: שורה לכל מניין בלשונית "שבתות",
 *   ותבנית aliyot_record לכל גבאי של המניין, עם הכפתורים "כן, הייתי הגבאי" / "לא הייתי"
 *   הראשון שעונה כן כותב את העולים בהודעה אחת (שם בכל שורה), בודק את הסיכום ולוחץ "שמור". תיקון של שורה אחת: כותבים רק אותה
 *   כל עלייה היא שורה בלשונית "עליות". גבאי יכול לכתוב "גבאי" כדי לראות מה המצב, ו"גבאי תיקון" כדי לתקן
 *   גבאי יכול גם לשאול: "מי עלה בשבת ויגש", "מתי עלה דוד לוי"
 */

const ALIYOT = {
  tpl: 'aliyot_record',
  sheetTitle: 'עליות לתורה · בית הכנסת הכיפה (פרטי, לגבאים ולוועד)',
  order: ['כהן', 'לוי', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'מפטיר'],
  afterHavdala: 60,        // דקות אחרי צאת השבת שבדף השבועי
  fallbackTime: '21:30',   // כשאין דף שבועי עדכני, וגם במוצאי יום טוב
  earliest: '07:00',       // לא שולחים הודעה יזומה בלילה
  latest: '23:00',
  windowDays: 2,           // אם לא נשלח במוצאי שבת (תקלה, יום טוב): מנסים עד יום שני בערב
  tickMinutes: 10,         // מותר ב-Apps Script: 1, 5, 10, 15, 30. אחרי שינוי מריצים שוב installAliyotTrigger
  extras: ['הגבהה', 'גלילה'],   // לא עליות: לא נספרות עם העולים, ולא תופסות מקום בסדר
  maxLines: 14,
  maxName: 60,
  maxDetail: 80,           // מה שנכתב בסוגריים אחרי השם
  maxCard: 1000,           // הודעה עם כפתורים מוגבלת ל-1024 תווים. סיכום ארוך יותר יוצא כטקסט, והכפתורים אחריו
  maxNotes: 500,
  longName: 8,             // שם באורך כזה ומעלה: מציעים תיקון גם כששתי אותיות שונות. שם קצר יותר: אות אחת
  memberName: 'שם מלא',    // רשימת המתפללים (רשות, MEMBERS_SHEET_ID): קוראים רק עמודות עם הכותרת הזו
  memberAlso: /^שם לעלייה|^בן \d+: שם/,   // או כותרת שמתחילה כך
  claimHours: 6,           // גבאי שהתחיל ולא סיים: אחרי כמה שעות גבאי אחר יכול לקחת
  stateTtl: 21600,
  site: 'https://hakipabs.org',
  tz: 'Asia/Jerusalem',
};

const ALY_TABS_ = {
  gab: ['גבאים', ['שם', 'טלפון', 'מניין']],
  ses: ['שבתות', ['מספר', 'שבת', 'פרשה', 'מניין', 'סטטוס', 'נשלחה ל', 'גבאי', 'טלפון', 'הערות', 'עודכן']],
  ali: ['עליות', ['מספר שבת', 'שבת', 'פרשה', 'מניין', 'עלייה', 'שם', 'גבאי', 'נרשם', 'פרטים']],
  log: ['יומן', ['זמן', 'טלפון', 'אירוע', 'פרטים', 'שם']],
};
const ALY_ST_ = { wait: 'ממתין', busy: 'בתהליך', saved: 'נרשם' };
const ALY_ACT_ = 'g:';
const ALY_RE_ = /^(גבאי|גבאים|עליות)(\s+|$)/;
const ALY_FIX_RE_ = /^(תיקון|לתקן|תקן)$/;
const ALY_STOP_RE_ = /^(ביטול|בטל|עצור)$/;
const ALY_SAVE_RE_ = /^(שמור|לשמור|שמירה|אישור|מאשר|מאשרת|כן)$/;
const ALY_NOTE_RE_ = /^(?:הערה|הערות)(?:\s*[:\-–]\s*|\s+)([\s\S]+)$/;
const ALY_OOPS_RE_ = /(^|\s)(טעות|טעיתי|תיקון|לתקן|שכחתי)(?=$|[\s.,!:])/;
// איך כותבים בפועל -> השם שנשמר
const ALY_ALIAS_ = { 'ששי': 'שישי', 'הגביה': 'הגבהה', 'הגבה': 'הגבהה', 'מגביה': 'הגבהה', 'גלל': 'גלילה', 'גולל': 'גלילה' };

// ---------- הקמה (פעם אחת, ידנית) ----------

function setupAliyot() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('ALIYOT_SHEET_ID')) {
    Logger.log('כבר הוקם. הגיליון: %s', SpreadsheetApp.openById(props.getProperty('ALIYOT_SHEET_ID')).getUrl());
    return;
  }
  const ss = SpreadsheetApp.create(ALIYOT.sheetTitle);
  Object.keys(ALY_TABS_).forEach(k => {
    const sh = ss.insertSheet(ALY_TABS_[k][0]);
    sh.appendRow(ALY_TABS_[k][1]);
    sh.setFrozenRows(1);
  });
  ss.getSheets().filter(s => !Object.keys(ALY_TABS_).some(k => ALY_TABS_[k][0] === s.getName())).forEach(s => ss.deleteSheet(s));
  ss.getSheetByName(ALY_TABS_.gab[0]).getRange('B:B').setNumberFormat('@');   // טלפון כטקסט, כדי שה-0 בהתחלה לא ייעלם
  props.setProperty('ALIYOT_SHEET_ID', ss.getId());
  Logger.log('נוצר גיליון העליות: %s', ss.getUrl());
  Logger.log('עכשיו: למלא את הלשונית "גבאים" (שם, טלפון, מניין), ואז להריץ installAliyotTrigger');
}

/** בדיקה כל 10 דקות אם השבת יצאה. הרצה נוספת מחליפה את הקודמת, לא מוסיפה עוד אחת. */
function installAliyotTrigger() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'aliyotTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('aliyotTick').timeBased().everyMinutes(ALIYOT.tickMinutes).create();
  Logger.log('הותקן. הבוט יפנה לגבאים בכל מוצאי שבת, בין שעה לשעה ועשר דקות אחרי צאת השבת.');
}

/** בדיקה ידנית: מה הבוט היה עושה עכשיו, בלי לשלוח כלום. */
function aliyotDryRun() {
  const now = alyNow_(), p = alyParts_(now), sh = alyLastShabbat_(p);
  const cal = alyCalendar_(sh.ymd);
  Logger.log('עכשיו %s %s. השבת האחרונה: %s (%s)', p.ymd, p.hm, sh.ymd, cal ? cal.label : 'אין תשובה מ-Hebcal');
  Logger.log('שעת הפנייה במוצאי שבת: %s', alyThreshold_(sh.ymd));
  Logger.log('האם שולחים עכשיו: %s', alyMaySend_(p, sh, cal) ? 'כן' : 'לא');
  alyGabbaim_().forEach(g => Logger.log('גבאי: %s · %s', g.name, g.minyan));
}

// ---------- השעון: הפנייה היזומה במוצאי שבת ----------
// השעון עצמו רץ כל השבוע (ב-Apps Script אין "כל 10 דקות רק במוצאי שבת"), אבל מחוץ לזמנים שלו הוא יוצא מיד,
// בלי לקרוא את הגיליון ובלי לפנות לאתר או ל-Hebcal

function aliyotTick() {
  if (!props_('ALIYOT_SHEET_ID')) return;
  try { alyTick_(alyNow_()); } catch (e) { alyLog_('', 'שגיאה בפנייה השבועית', String((e && e.stack) || e)); }
  // אותו שעון משמש גם את הבקשות לעליות (requests.gs, אם הוא בפרויקט): סיכום לגבאים לפני השבת
  try { if (typeof reqTick_ === 'function') reqTick_(alyNow_()); } catch (e) { alyLog_('', 'שגיאה בסיכום הבקשות', String((e && e.stack) || e)); }
}

function alyNow_() { return new Date(); }

/** השעה והתאריך בישראל, בלי תלות באזור הזמן של הפרויקט. dow: 0 = ראשון ... 6 = שבת */
function alyParts_(d) {
  const s = Utilities.formatDate(d, ALIYOT.tz, 'yyyy-MM-dd HH:mm');
  const ymd = s.slice(0, 10);
  return { ymd, hm: s.slice(11), dow: alyDow_(ymd) };
}
function alyDow_(ymd) { const a = ymd.split('-').map(Number); return new Date(Date.UTC(a[0], a[1] - 1, a[2])).getUTCDay(); }
function alyAddDays_(ymd, n) {
  const a = ymd.split('-').map(Number);
  return new Date(Date.UTC(a[0], a[1] - 1, a[2] + n)).toISOString().slice(0, 10);
}
function alyDaysBetween_(from, to) { return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000); }
function alyLastShabbat_(p) {
  const back = (p.dow + 1) % 7;                        // שבת 0, ראשון 1, שני 2 ...
  return { ymd: alyAddDays_(p.ymd, -back), back };
}
function alyShort_(ymd) { const a = String(ymd).split('-'); return a.length === 3 ? `${Number(a[2])}.${Number(a[1])}` : String(ymd); }

function alyTick_(now) {
  const p = alyParts_(now), sh = alyLastShabbat_(p);
  if (sh.back > ALIYOT.windowDays) return 'outside';
  if (sh.back === 0 && p.hm < '16:00') return 'early';                               // שבת לפני 16:00: אין צאת שבת מוקדמת מזה
  if (p.hm < ALIYOT.earliest || p.hm > ALIYOT.latest) return 'night';
  if (alySessions_().some(s => s.ymd === sh.ymd && s.sent !== '')) return 'sent';   // כבר נשלח לשבת הזו
  const cal = alyCalendar_(sh.ymd);
  if (!alyMaySend_(p, sh, cal)) return 'quiet';
  const gabbaim = alyGabbaim_();
  if (!gabbaim.length) return 'no gabbaim';
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let todo;
  try {
    const ses = alyEnsure_(sh.ymd, cal.label, gabbaim).filter(s => s.sent === '');
    ses.forEach(s => alySet_(s, 'sent', 0));           // מסמנים לפני השליחה: תקלה באמצע לא תשלח לכולם פעמיים
    todo = ses;
  } finally { lock.releaseLock(); }
  todo.forEach(s => {
    const to = s.status === ALY_ST_.wait ? gabbaim.filter(g => g.minyan === s.minyan) : [];   // מניין שכבר נרשם ידנית לא מקבל פנייה
    const res = waSendAll_(to.map(g => [g.phone, template_(ALIYOT.tpl, [firstName_(g.name), s.label, s.minyan],
      [ALY_ACT_ + 'yes:' + s.id, ALY_ACT_ + 'no:' + s.id])]));
    res.forEach((r, i) => (r.ok ? alyLog_(to[i].phone, `הפנייה לשבת ${s.ymd} נשלחה אליו/ה`, s.minyan, to[i].name)
      : alyLog_(to[i].phone, `הפנייה לשבת ${s.ymd} לא נשלחה`, `${r.code} ${r.err}`, to[i].name)));
    alySet_(s, 'sent', res.filter(r => r.ok).length);
    alyLog_('', `פנייה לגבאים: ${s.minyan}`, `שבת ${s.ymd}, נשלחה ל-${res.filter(r => r.ok).length} מתוך ${to.length}`);
  });
  return 'done';
}

/** true = מותר לפנות עכשיו לגבאים. בלי תשובה מ-Hebcal לא שולחים (אולי יום טוב), והבדיקה הבאה תנסה שוב. */
function alyMaySend_(p, sh, cal) {
  if (!cal) return false;
  const holy = ymd => cal.yomtov.indexOf(ymd) >= 0;
  const tomorrow = alyAddDays_(p.ymd, 1);
  if (sh.back === 0) return !holy(tomorrow) && p.hm >= alyThreshold_(sh.ymd);          // שבת עצמה: רק אחרי צאת השבת
  if (holy(p.ymd)) return !holy(tomorrow) && p.hm >= ALIYOT.fallbackTime;             // יום טוב: רק במוצאי החג
  if (holy(tomorrow)) return p.hm < '15:00';                                           // ערב יום טוב: עד הצהריים
  return true;
}

/** השעה שממנה פונים במוצאי שבת: צאת השבת מהדף השבועי שבאתר + שעה, או 21:30 אם הדף לא של השבוע הזה. */
function alyThreshold_(shabbatYmd) {
  try {
    const r = UrlFetchApp.fetch(ALIYOT.site + '/data/shabbat.json', { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return ALIYOT.fallbackTime;
    const j = JSON.parse(r.getContentText());
    const up = String(j.source_pdf || '').match(/(\d{4}-\d{2}-\d{2})/);
    const age = up ? alyDaysBetween_(up[1], shabbatYmd) : -1;
    const m = String(j.havdala || '').match(/^(\d{1,2}):(\d{2})$/);
    if (age < 0 || age > 7 || !m) return ALIYOT.fallbackTime;
    const mins = Number(m[1]) * 60 + Number(m[2]) + ALIYOT.afterHavdala;
    if (mins < 16 * 60 || mins > 22 * 60) return ALIYOT.fallbackTime;                  // שעה לא הגיונית לצאת שבת
    return String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
  } catch (e) { return ALIYOT.fallbackTime; }
}

/** מ-Hebcal: שם השבת (פרשה או חג) והימים שהם יום טוב, משבת ועד שלושה ימים אחריה. null = אין תשובה. */
function alyCalendar_(shabbatYmd) {
  const cache = CacheService.getScriptCache(), key = 'aly:cal:' + shabbatYmd;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  try {
    const r = UrlFetchApp.fetch(`https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&s=on&i=on&leyning=off&start=${shabbatYmd}&end=${alyAddDays_(shabbatYmd, 3)}`,
      { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return null;
    const items = JSON.parse(r.getContentText()).items;
    if (!Array.isArray(items)) return null;
    const day = it => String(it.date || '').slice(0, 10);
    const on = items.filter(it => day(it) === shabbatYmd);
    const par = on.find(it => it.category === 'parashat'), hol = on.find(it => it.category === 'holiday');
    const cal = { label: clean_((par && par.hebrew) || (hol && hol.hebrew) || alyShort_(shabbatYmd), 60),
      yomtov: items.filter(it => it.yomtov === true).map(day) };
    cache.put(key, JSON.stringify(cal), 21600);
    return cal;
  } catch (e) { return null; }
}

// ---------- כניסה: הודעה אחת מה-Worker ----------

/** true = ההודעה שייכת לרישום העליות וטופלה כאן. */
function alyMessage_(m) {
  if (!props_('ALIYOT_SHEET_ID')) return false;
  const from = String(m.from || '');
  if (!from) return false;
  let text = '', action = '';
  if (m.type === 'text') text = String((m.text && m.text.body) || '').trim();
  else if (m.type === 'button') action = String((m.button && (m.button.payload || m.button.text)) || '');
  else if (m.type === 'interactive') {
    const r = (m.interactive && (m.interactive.button_reply || m.interactive.list_reply)) || {};
    action = String(r.id || '');
  }
  if (action) {
    if (!action.startsWith(ALY_ACT_)) return false;
    alyAction_(from, action.slice(ALY_ACT_.length));
    return true;
  }
  const st = alyState_(from);
  if (!text) {                                          // תמונה, הקלטה: רק גבאי באמצע רישום מקבל תשובה מכאן
    if (!st) return false;
    reply_(from, 'כאן אני קורא רק הודעות טקסט. אפשר להמשיך, או לכתוב "ביטול".');
    return true;
  }
  const t = norm_(text), cmd = ALY_RE_.test(t);
  const rest = cmd ? text.replace(/^\S+\s*/, '') : text;   // "גבאי מתי עלה דוד לוי" ו"מתי עלה דוד לוי" הם אותה שאלה
  const ask = alyAsk_(rest);
  if (cmd || ask) {
    const me = alyMine_(from);
    if (!me.length) return false;                       // מי שאינו גבאי: בוט המידע עונה כרגיל
    alyLog_(from, ask ? (ask.when !== undefined ? 'שאלה: מתי עלה' : 'שאלה: מי עלה') : ALY_FIX_RE_.test(norm_(rest)) ? 'פקודה: גבאי תיקון' : 'פקודה: גבאי',
      ask ? (ask.when !== undefined ? ask.when : ask.who) : '', me[0].name);
    if (ask) alyAnswer_(from, me, ask, st);             // גם באמצע רישום: השאלה לא נרשמת כשם, והרישום נשאר פתוח
    else if (ALY_FIX_RE_.test(norm_(rest))) alyFixLatest_(from, me);
    else alyStatus_(from, me);
    return true;
  }
  if (!st) return alyAfterSave_(from, text);
  alyStep_(from, st, text);
  return true;
}

/**
 * גבאי שנזכר בטעות אחרי השמירה, וכותב הודעה רגילה. true = טופל כאן; כל דבר אחר הולך לבוט המידע.
 * "רביעי: דוד לוי" או "הערה: בר מצווה" (עם נקודתיים או מקף): נשמר מיד, עד השבת הבאה.
 * "רביעי דוד לוי" הוא גם יום בשבוע, ולכן רק בשעות שאחרי השמירה, ורק אחרי "שמור". "טעיתי": הסבר איך מתקנים.
 */
function alyAfterSave_(from, text) {
  const note = text.match(/^(?:הערה|הערות)\s*[:\-–]\s*([\s\S]+)$/);
  const help = ALY_OOPS_RE_.test(text), ask = /\?/.test(text) || /(^|\s)(מתי|איפה|האם|מה|מי|כמה|יש)(\s|$)/.test(text);
  const known = l => ALIYOT.order.concat(ALIYOT.extras).indexOf(l) >= 0 || /^הוספה( \d)?$/.test(l);
  const rows = alyLines_(text);
  const fix = !ask && rows.length > 0 && rows.length <= ALIYOT.maxLines && rows.every(r => known(r.label) && r.name);
  if (!note && !help && !fix) return false;
  if (typeof reqState_ === 'function' && reqState_(from)) return false;         // באמצע בקשת עלייה: ההודעה שייכת לבקשה
  const me = alyMine_(from);
  if (!me.length) return false;
  const last = alyLastShabbat_(alyParts_(alyNow_())).ymd;
  const ses = alySessions_().filter(s => s.ymd === last && s.status === ALY_ST_.saved && s.phone === from).sort((a, b) => b.updated - a.updated)[0];
  if (!ses) return false;
  const recent = ses.updated instanceof Date && (alyNow_() - ses.updated) < ALIYOT.claimHours * 3600000;
  const exact = text.split(/\r?\n/).filter(l => l.trim()).every(l => /^\s*\S+( \d)?(\s*:| [-–] )/.test(l));
  if (note || (fix && exact)) { alyFixNow_(from, me, ses.id, fix && !note ? rows : [], note ? note[1] : ''); return true; }
  if (!recent) return false;
  if (fix) {
    alyClaim_(from, me, ses.id, true, rows);
    return true;
  }
  buttons_(from, `לתקן את הרישום של ${ses.minyan}, שבת ${ses.label}? כתבו רק את השורה, למשל:\nרביעי: דוד לוי`, [[ALY_ACT_ + 'fix:' + ses.id, 'להציג את הרישום']]);
  return true;
}

/** תיקון ישר ברישום השמור, בלי שלב "שמור": גבאי שכבר סיים לא יחכה לסיכום. התשובה מראה מה היה קודם. */
function alyFixNow_(from, me, id, rows, note) {
  const st = {}, was = [];
  let ses, empty = false, ok = false;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ses = alySession_(id);
    if (ses && ses.status === ALY_ST_.saved && ses.phone === from) {
      alyLoad_(st, ses);
      const before = st.aliyot || [];
      const list = alyMerge_(before, alyCheck_(rows, id));
      rows.forEach(r => {
        const a = before.find(x => x.label === r.label), b = list.find(x => x.label === r.label);
        const show = x => x.name + (x.detail ? ` (${x.detail})` : '');
        was.push(`${r.label}: ${b ? show(b) : 'נמחק'}` + (a ? ` (היה: ${show(a)})` : ''));
      });
      empty = !list.length;
      if (!empty) {
        const n = clean_(note, ALIYOT.maxNotes);
        const notes = !n ? ses.notes : alyBlank_(n) ? '' : clean_((ses.notes ? ses.notes + '; ' : '') + n, ALIYOT.maxNotes);
        if (n) was.push(`הערה: ${notes || 'נמחקה'}`);
        alyWrite_(ses, list, notes, me[0].name, false);
        ok = true;
      }
    }
  } finally { lock.releaseLock(); }
  if (empty) return reply_(from, 'זה היה מוחק את כל הרישום, אז לא שיניתי.');
  if (!ok) return reply_(from, 'הרישום השתנה בינתיים, ולא תיקנתי. כתבו "גבאי" כדי לראות מה המצב.');
  alyLog_(from, 'רישום תוקן', `${ses.minyan}, שבת ${ses.ymd}, בהודעה אחרי השמירה`, me[0].name);
  return buttons_(from, `תוקן ונשמר ✅ ${ses.minyan}, שבת ${ses.label}\n\n${was.join('\n')}`.slice(0, ALIYOT.maxCard), [[ALY_ACT_ + 'fix:' + ses.id, 'להציג את הרישום']]);
}

// כל לחיצה נרשמת ביומן, עם מי שלחץ. הכיתוב על הכפתור משתנה לפי ההקשר, ולכן כאן שם קבוע לכל פעולה
const ALY_BTN_ = { yes: 'כן, הייתי הגבאי', no: 'לא הייתי', fix: 'לתקן את הרישום', note: 'להוסיף הערה', nonotes: 'בלי הערות', save: 'שמור',
  savefix: 'לתקן ולשמור', redo: 'לכתוב מחדש', abort: 'ביטול', sh: 'הצגת שבת' };

function alyAction_(from, action) {
  const i = action.indexOf(':');
  const kind = i < 0 ? action : action.slice(0, i), id = i < 0 ? '' : action.slice(i + 1);
  const me = alyMine_(from);
  alyLog_(from, 'לחיצה: ' + (ALY_BTN_[kind] || 'כפתור לא מוכר'), kind === 'sh' ? `שבת ${id}` : id ? `שבת מספר ${id}` : '', me.length ? me[0].name : '');
  if (!me.length) return reply_(from, 'הרישום הזה פתוח רק לגבאים. אם את/ה גבאי/ת, אפשר לפנות לוועד.');
  switch (kind) {
    case 'yes': return alyClaim_(from, me, id, false);
    case 'fix': return alyClaim_(from, me, id, true);
    case 'no': alyLog_(from, 'לא היה גבאי', `שבת מספר ${id}`, me[0].name); return reply_(from, 'תודה, שבוע טוב!');
    case 'note': return alyAskNote_(from);
    case 'nonotes': return alyNotes_(from, '');         // כפתור מהנוסח הקודם, שאולי עוד מופיע בשיחה
    case 'save': return alySave_(from, me, false);
    case 'savefix': return alySave_(from, me, true);
    case 'redo': return alyRedo_(from);
    case 'abort': return alyAbort_(from);
    case 'sh': return alyShabbat_(from, me, id, '');
  }
  return alyStatus_(from, me);
}

// ---------- הרישום עצמו ----------

/** גבאי לוקח את הרישום של מניין אחד בשבת אחת. fix = לפתוח מחדש רישום שכבר נשמר. rows = תיקון שכבר נכתב, ומוצג בסיכום. */
function alyClaim_(from, me, id, fix, rows) {
  let ses, outcome, st;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ses = alySession_(id);
    const fresh = ses && ses.updated instanceof Date && (alyNow_() - ses.updated) < ALIYOT.claimHours * 3600000;
    if (!ses) outcome = 'missing';
    else if (ses.status === ALY_ST_.saved && !fix) outcome = 'saved';
    else if (ses.status === ALY_ST_.busy && ses.phone !== from && fresh) outcome = 'busy';
    else if (fix && ses.status === ALY_ST_.wait) outcome = 'nothing';
    else {
      // רישום שכבר נשמר ונפתח לתיקון: זוכרים מי רשם אותו, כדי להחזיר אם התיקון יבוטל
      const wasSaved = ses.status === ALY_ST_.saved || (ses.status === ALY_ST_.busy && alyAliyot_(ses.id).length > 0);
      const prev = wasSaved ? { gabbai: ses.gabbai, phone: ses.phone } : null;
      alySet_(ses, 'gabbai', me[0].name); alySet_(ses, 'phone', from);
      alySet_(ses, 'status', ALY_ST_.busy);
      alySet_(ses, 'updated', alyNow_());
      st = { id: ses.id, step: 'names', fix: wasSaved, prev };
      if (wasSaved) alyLoad_(st, ses);                  // בתיקון מתחילים ממה שנשמר, לא מדף ריק
      alyPutState_(from, st);
      outcome = 'go';
    }
  } finally { lock.releaseLock(); }
  const what = ses ? `${ses.minyan}, שבת ${ses.label}` : '';
  if (outcome === 'missing' || outcome === 'saved' || outcome === 'busy') alyLog_(from, 'הרישום לא נפתח',
    outcome === 'missing' ? 'השבת לא נמצאה' : `${what}: ${outcome === 'saved' ? 'כבר נשמר' : 'רושם/ת עכשיו'} (${ses.gabbai})`, me[0].name);
  switch (outcome) {
    case 'missing': return reply_(from, 'לא מצאתי את השבת הזו. כתבו "גבאי" כדי לראות מה פתוח.');
    case 'saved': return buttons_(from, `הרישום של ${what} כבר נשמר (${ses.gabbai}). תודה!`, [[ALY_ACT_ + 'fix:' + ses.id, 'לתקן את הרישום']]);
    case 'busy': return reply_(from, `${ses.gabbai} כבר רושם/ת את ${what}. תודה!`);
    case 'nothing': return alyClaim_(from, me, id, false);
  }
  alyLog_(from, fix ? 'תיקון רישום' : 'התחלת רישום', what, me[0].name);
  if (st.aliyot && rows) return alyPatch_(from, st, rows);
  return st.aliyot ? alyConfirm_(from, st, 'זה מה שנשמר. ') : alyAskNames_(from, ses);
}

/** רישום שמור חוזר לסיכום, כדי שאפשר יהיה לתקן בו שורה אחת. */
function alyLoad_(st, ses) {
  const rows = alyAliyot_(ses.id);
  if (!rows.length) return;
  st.aliyot = alyCheck_(rows.map(r => ({ label: String(r[4]), name: clean_(r[5], ALIYOT.maxName), detail: clean_(r[8], ALIYOT.maxDetail) })), ses.id);
  st.notes = ses.notes; st.step = 'confirm';
}

function alyAskNames_(from, ses) {
  return reply_(from, `*מי עלה לתורה?*\n${ses.minyan}, שבת ${ses.label}\n\n` +
    'הרישום עוזר לחלק את העליות בצורה הוגנת, ולדעת בסוף השנה מי עלה ומתי.\n\n' +
    'כתבו בהודעה אחת רק את השמות, שם בכל שורה, לפי הסדר. את "כהן, לוי, שלישי" אני מוסיף לבד. למשל:\n\n' +
    'אברהם כהן\nיצחק לוי\nיעקב ישראלי (אורח)\n\n' +
    'זוכרים מי הגביה וגלל? מוסיפים בסוף:\nהגבהה: דוד לוי\nגלילה: משה כהן\n\nלעצירה: ביטול');
}

function alyStep_(from, st, text) {
  const t = norm_(text);
  if (ALY_STOP_RE_.test(t)) return alyAbort_(from);
  if (st.step === 'notes') return alyNotes_(from, text);
  if (st.step === 'names') {
    const parsed = alyParse_(text);
    if (parsed.error) return reply_(from, parsed.error);
    st.aliyot = alyCheck_(parsed.list, st.id);
    st.step = 'confirm';
    alyPutState_(from, st);
    return alyConfirm_(from, st, '');
  }
  // הסיכום מוצג: שמירה, הערה, תיקון של שורה, או רשימה חדשה
  if (ALY_SAVE_RE_.test(t) && !st.aliyot.some(a => a.suggest)) return alySave_(from, alyMine_(from), false);
  const note = text.match(ALY_NOTE_RE_);
  if (note) return alyNotes_(from, note[1]);
  const rows = alyLines_(text);
  if (rows.length && rows.length <= ALIYOT.maxLines && rows.every(r => r.label)) return alyPatch_(from, st, rows);
  if (rows.length >= 3) {
    const parsed = alyParse_(text);
    if (parsed.error) return reply_(from, parsed.error);
    st.aliyot = alyCheck_(parsed.list, st.id);
    alyPutState_(from, st);
    return alyConfirm_(from, st, 'החלפתי את הרשימה. ');
  }
  return alyConfirm_(from, st, 'לא הבנתי. כדי לסיים בחרו באחד הכפתורים.\n\n');
}

/** "רביעי: דוד לוי" בזמן הסיכום: מחליף רק את השורה הזו. עלייה שלא הייתה ברשימה נוספת במקומה, ו"רביעי: -" מוחק. */
function alyPatch_(from, st, rows) {
  const list = alyMerge_(st.aliyot, alyCheck_(rows, st.id));
  if (!list.length) return alyConfirm_(from, st, 'זה היה מוחק את כל הרשימה, אז לא שיניתי.\n\n');
  st.aliyot = list;
  alyPutState_(from, st);
  return alyConfirm_(from, st, 'עדכנתי. ');
}

function alyMerge_(old, rows) {
  const list = old.slice();
  rows.forEach(r => {
    const i = list.findIndex(a => a.label === r.label);
    if (alyBlank_(r.name)) { if (i >= 0) list.splice(i, 1); }
    else if (i >= 0) list[i] = r;
    else list.push(r);
  });
  const rank = a => {
    if (/^הוספה/.test(a.label)) return ALIYOT.order.length - 1.5;      // בין שביעי למפטיר
    const i = ALIYOT.order.indexOf(a.label), x = ALIYOT.extras.indexOf(a.label);
    return i >= 0 ? i : ALIYOT.order.length + (x >= 0 ? x + 1 : 0);
  };
  return list.map((a, i) => [a, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
}

const alyBlank_ = name => !name || /^[-–.]+$/.test(name) || /^(אין|ללא)$/.test(name);
const alyCount_ = list => list.filter(a => ALIYOT.extras.indexOf(a.label) < 0).length;

/** שגיאות כתיב: משווים לשמות מוכרים. כל עולה: { label, name, detail, suggest: הצעה לתיקון, known: שם מוכר, unsure } */
function alyCheck_(list, id) {
  const known = alyKnown_(id);
  return list.map(a => {
    const m = alyMatch_(a.name, known);
    return { label: a.label, name: m.name, detail: a.detail || '', suggest: m.suggest || '', known: !!m.known, unsure: !!a.unsure };
  });
}

/**
 * השורות כמו שנכתבו: { label, name, detail }. label ריק = לא נכתב שם עלייה.
 * שם העלייה מזוהה עם נקודתיים או מקף ("שלישי: דוד"), וגם בלעדיהם ("שלישי דוד").
 * "כהן" ו"לוי" הם גם שמות משפחה, ולכן בלי נקודתיים הם שם עלייה רק כששורה אחרת כתובה כך בוודאות ("שלישי דוד").
 */
function alyLines_(text) {
  let lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length === 1 && /[,،]/.test(lines[0])) lines = lines[0].split(/[,،](?![^()]*\))/).map(l => l.trim()).filter(Boolean);
  // "פלוני הגביה ואלמוני גלל" בשורה אחת
  lines = [].concat.apply([], lines.map(l => { const m = l.match(/^(.+?) הגביה[,.]? ו?(.+) גלל\.?$/); return m ? ['הגבהה: ' + m[1], 'גלילה: ' + m[2]] : [l]; }));
  const canon = l => ALY_ALIAS_[l] || l;
  const names = ALIYOT.order.concat(ALIYOT.extras);
  const family = l => l === 'כהן' || l === 'לוי';
  let sure = false;
  const rows = lines.map(l => {
    const detail = [];
    let t = l.replace(/^\d{1,2}[.)]\s*/, '').replace(/\(([^()]*)(?:\)|$)/g, (_, d) => { if (d.trim()) detail.push(d.trim()); return ' '; }).replace(/\s+/g, ' ').trim();
    if (!t) { t = detail.join(', '); detail.length = 0; }                  // כל השורה בסוגריים: זה השם
    const row = { label: '', name: t, detail: clean_(detail.join(', '), ALIYOT.maxDetail), family: '' };
    let m = t.match(/^([^:]{1,20}?)\s*:\s*(.*)$/);                          // "הגבהה: דוד": כל שם עלייה, עם נקודתיים
    if (m) { row.label = canon(clean_(m[1], 20)); row.name = m[2]; }
    else if ((m = t.match(/^(\S+)( \d)?(?: [-–])? (.+)$/)) && (names.indexOf(canon(m[1])) >= 0 || m[1] === 'הוספה')) {
      const dash = / [-–] /.test(t.slice(0, t.length - m[3].length));      // מקף יש גם בשמות, ולכן רק אחרי שם עלייה מוכר
      if (family(m[1]) && !dash) row.family = m[1];
      else { row.label = canon(m[1]) + (m[1] === 'הוספה' ? m[2] || '' : ''); row.name = m[3]; if (!dash && ALIYOT.order.indexOf(row.label) >= 2 && row.label !== 'מפטיר') sure = true; }
    } else if ((m = t.match(/^(.+) (הגביה|גלל)$/))) { row.label = canon(m[2]); row.name = m[1]; }
    row.name = clean_(row.name, ALIYOT.maxName);
    return row;
  });
  if (sure) rows.forEach(r => {
    if (r.family && !rows.some(x => x.label === r.family)) { r.label = r.family; r.name = clean_(r.name.slice(r.family.length), ALIYOT.maxName); }
  });
  return rows.map(r => ({ label: r.label, name: r.name, detail: r.detail }));
}

/** רשימת העולים מהודעה אחת. שורה בלי שם עלייה מקבלת את העלייה הבאה לפי הסדר; "הוספה: שם" נשארת כמו שנכתבה. */
function alyParse_(text) {
  const rows = alyLines_(text);
  if (!rows.length) return { error: 'לא מצאתי שמות. כתבו שם בכל שורה, לפי סדר העליות.' };
  if (rows.length > ALIYOT.maxLines) return { error: `זה יותר מ-${ALIYOT.maxLines} שורות. כתבו רק את העולים, שם בכל שורה. הערה אפשר להוסיף אחר כך.` };
  // כמעט כל השורות עם שם עלייה, ואחת בלי: כנראה התיקון האוטומטי של הטלפון שינה אותו ("רביעי" -> "רביבי")
  const labelled = rows.filter(r => ALIYOT.order.indexOf(r.label) >= 0).length;
  if (labelled >= 3) rows.forEach(r => { if (!r.label && !alyBlank_(r.name)) r.unsure = true; });
  const used = rows.map(r => r.label).filter(Boolean);
  const free = ALIYOT.order.filter(a => used.indexOf(a) < 0);
  const plain = rows.filter(r => !r.label);
  // יותר שורות מעליות: האחרונה היא המפטיר, ומה שבין שביעי למפטיר הוספות
  const extra = Math.max(0, plain.length - free.length);
  const maftirLast = extra > 0 && free[free.length - 1] === 'מפטיר';
  let n = 0;
  plain.forEach((r, i) => {
    if (maftirLast && i === plain.length - 1) r.label = 'מפטיר';
    else if (i < free.length - (maftirLast ? 1 : 0)) r.label = free[i];
    else r.label = 'הוספה' + (extra > 1 ? ' ' + (++n) : '');
  });
  const list = rows.filter(r => !alyBlank_(r.name));
  if (!list.length) return { error: 'לא מצאתי שמות. כתבו שם בכל שורה, לפי סדר העליות.' };
  return { list };
}

function alyAskNote_(from) {
  const st = alyState_(from);
  if (!st || !st.aliyot) return reply_(from, 'אין רישום פתוח. כתבו "גבאי" כדי להתחיל.');
  st.step = 'notes';
  alyPutState_(from, st);
  return reply_(from, 'מה לרשום? למשל: בר מצווה, חתן, אורח מיוחד.\nבלי הערה: אין');
}

function alyNotes_(from, text) {
  const st = alyState_(from);
  if (!st || !st.aliyot) return reply_(from, 'אין רישום פתוח. כתבו "גבאי" כדי להתחיל.');
  const n = clean_(text, ALIYOT.maxNotes);
  st.notes = alyBlank_(n) ? '' : n; st.step = 'confirm';
  alyPutState_(from, st);
  return alyConfirm_(from, st, '');
}

function alyConfirm_(from, st, head) {
  const ses = alySession_(st.id);
  if (!ses) { alyClearState_(from); return reply_(from, 'לא מצאתי את השבת הזו. כתבו "גבאי" כדי להתחיל מחדש.'); }
  const fixes = st.aliyot.filter(a => a.suggest).length, unsure = st.aliyot.filter(a => a.unsure);
  const line = a => `${a.label}: ${a.name}` + (a.suggest ? ` ← ${a.suggest}?` : a.known ? ' ✓' : '') + (a.detail ? ` (${a.detail})` : '') + (a.unsure ? ' ⚠️' : '');
  const example = (unsure[0] || st.aliyot.find(a => a.label === 'שלישי') || st.aliyot[0]).label;
  const body = head + `*לבדיקה לפני שמירה*\n${ses.minyan} · שבת ${ses.label} (${alyShort_(ses.ymd)})\n\n` + st.aliyot.map(line).join('\n') +
    (st.notes ? `\n\nהערה: ${st.notes}` : '') +
    (st.aliyot.some(a => a.known) ? '\n\n✓ שם מוכר' : '') +
    (unsure.length ? `\n\n⚠️ לא זיהיתי שם עלייה בשורה הזו, ורשמתי לפי הסדר (${unsure.map(a => a.label).join(', ')}). כדאי לבדוק.` : '') +
    // שם דומה לשם מוכר לא מתוקן לבד: הגבאי בוחר. שני אנשים שונים יכולים להיבדל באות אחת
    (!fixes ? '' : fixes === 1 ? '\n\nשם אחד דומה לשם מוכר (מסומן בחץ). לתקן לפיו?' : `\n\n${fixes} שמות דומים לשמות מוכרים (מסומנים בחץ). לתקן לפיהם?`) +
    `\n\nטעות בשורה אחת? כתבו רק אותה, למשל:\n${example}: דוד לוי`;
  const btns = fixes ? [[ALY_ACT_ + 'savefix', 'לתקן ולשמור'], [ALY_ACT_ + 'save', 'לשמור כמו שכתבתי'], [ALY_ACT_ + 'note', 'להוסיף הערה']]
    : [[ALY_ACT_ + 'save', 'שמור'], [ALY_ACT_ + 'note', st.notes ? 'לשנות את ההערה' : 'להוסיף הערה'], [ALY_ACT_ + 'redo', 'לכתוב מחדש']];
  if (body.length <= ALIYOT.maxCard) return buttons_(from, body, btns);
  reply_(from, body);
  return buttons_(from, 'לשמור את הרישום?', btns);
}

function alyRedo_(from) {
  const st = alyState_(from), ses = st && alySession_(st.id);
  if (!ses) return reply_(from, 'אין רישום פתוח. כתבו "גבאי" כדי להתחיל.');
  st.step = 'names'; delete st.aliyot; delete st.notes;
  alyPutState_(from, st);
  return alyAskNames_(from, ses);
}

function alySave_(from, me, fixNames) {
  const st = alyState_(from);
  if (!st || !st.aliyot) return reply_(from, 'אין רישום שמחכה לשמירה. כתבו "גבאי" כדי לראות מה פתוח.');
  let ses, ok = false;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ses = alySession_(st.id);
    // רק מי שמחזיק ברישום שומר. גבאי אחר שלקח אותו בינתיים (אחרי 6 שעות) הוא הקובע
    if (ses && ses.status === ALY_ST_.busy && ses.phone === from) {
      alyWrite_(ses, st.aliyot, st.notes || '', me[0].name, fixNames);
      ok = true;
    }
  } finally { lock.releaseLock(); }
  alyClearState_(from);
  if (!ok) { alyLog_(from, 'הרישום לא נשמר', 'כבר לא פתוח על שמו/ה', me[0].name); return reply_(from, 'הרישום הזה כבר לא פתוח על שמך, ולא שמרתי. כתבו "גבאי" כדי לראות מה המצב.'); }
  alyLog_(from, st.fix ? 'רישום תוקן' : 'רישום נשמר', `${ses.minyan}, שבת ${ses.ymd}, ${alyCount_(st.aliyot)} עולים`, me[0].name);
  return buttons_(from, `נשמר ✅ ${alyCount_(st.aliyot)} עולים, ${ses.minyan}, שבת ${ses.label}.\nתודה ${firstName_(me[0].name)}! זה הכול.\n\nנזכרתם בטעות? אפשר לתקן גם עכשיו, כותבים רק את השורה, למשל:\nרביעי: דוד לוי` + alyLinkLine_('הרישום בגיליון', ALY_TABS_.ali[0]),
    [[ALY_ACT_ + 'fix:' + ses.id, 'לתקן את הרישום']]);
}

/** כותב רישום אחד לגיליון, במקום מה שהיה בו. קוראים לזה בתוך נעילה. */
function alyWrite_(ses, list, notes, gabbai, fixNames) {
  const sh = alyTab_('ali'), now = alyNow_();
  const data = sh.getDataRange().getValues();
  for (let r = data.length - 1; r >= 1; r--) if (String(data[r][0]) === ses.id) sh.deleteRow(r + 1);
  if (!data[0][8]) sh.getRange(1, 9).setValue(ALY_TABS_.ali[1][8]);         // גיליון שנוצר לפני שהייתה עמודת "פרטים"
  list.forEach(a => sh.appendRow([Number(ses.id), ses.ymd, ses.label, ses.minyan, a.label, (fixNames && a.suggest) || a.name, gabbai, now, a.detail]));
  alySet_(ses, 'notes', notes); alySet_(ses, 'status', ALY_ST_.saved); alySet_(ses, 'updated', now);
}

/** עצירה באמצע: רישום חדש חוזר ל"ממתין" (גבאי אחר יכול לקחת), תיקון משאיר את מה שנשמר קודם. */
function alyAbort_(from) {
  const st = alyState_(from);
  alyClearState_(from);
  if (!st) return reply_(from, 'אין רישום פתוח.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ses = alySession_(st.id);
    if (ses && ses.status === ALY_ST_.busy && ses.phone === from) {
      const prev = st.fix ? (st.prev || {}) : {};
      alySet_(ses, 'status', st.fix ? ALY_ST_.saved : ALY_ST_.wait);
      alySet_(ses, 'gabbai', prev.gabbai || ''); alySet_(ses, 'phone', prev.phone || '');
      alySet_(ses, 'updated', alyNow_());
    }
  } finally { lock.releaseLock(); }
  alyLog_(from, st.fix ? 'תיקון בוטל באמצע' : 'רישום בוטל באמצע', `שבת מספר ${st.id}`);
  return reply_(from, st.fix ? 'בוטל. הרישום הקודם נשאר כמו שהיה.' : 'בוטל, לא שמרתי כלום. כדי להתחיל שוב: גבאי');
}

// ---------- שגיאות כתיב: השוואה לשמות מוכרים ----------

/** מפתח להשוואה: בלי ניקוד, גרשיים וסימני פיסוק, ואות סופית כמו רגילה. תואר (הרב, ד"ר) נשאר חלק מהשם. */
function alyKey_(name) {
  const fin = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  return String(name || '').replace(/[\u0591-\u05C7]/g, '').replace(/["'`\u05F3\u05F4\u2019\u201D]/g, '')
    .replace(/[^\u05D0-\u05EAa-zA-Z0-9]+/g, ' ').replace(/[ךםןףץ]/g, c => fin[c]).trim().toLowerCase();
}

/** כמה אותיות צריך לשנות כדי להגיע מ-a ל-b. מעל max מפסיקים לספור. */
function alyDist_(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < low) low = cur[j];
    }
    if (low > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * השמות המוכרים, לפי מפתח: רשימת המתפללים (אם חוברה ב-MEMBERS_SHEET_ID) ושמות שנרשמו בשבתות קודמות.
 * skipId: השבת שנרשמת עכשיו. בתיקון לא משווים רישום לעצמו.
 */
function alyKnown_(skipId) {
  const known = {};
  const add = (name, where) => {                        // where: מספר השבת, או '' לרשימת המתפללים
    const n = clean_(name, ALIYOT.maxName), k = alyKey_(n);
    if (!k) return;
    if (!known[k]) known[k] = { name: n, weeks: {}, sure: false };
    if (where === '') known[k].sure = true; else known[k].weeks[where] = 1;
  };
  const mid = props_('MEMBERS_SHEET_ID');
  if (mid) {
    try {                                               // רשימה שלא נקראת לא עוצרת את הרישום
      SpreadsheetApp.openById(mid).getSheets().forEach(sh => {
        const data = sh.getDataRange().getValues();
        const head = (data[0] || []).map(h => String(h).trim());
        head.forEach((h, c) => {
          if (h === ALIYOT.memberName || ALIYOT.memberAlso.test(h)) data.slice(1).forEach(r => add(r[c], ''));
        });
      });
    } catch (e) { alyLog_('', 'רשימת המתפללים לא נקראה', String(e)); }
  }
  if (typeof cardNames_ === 'function') {                // כרטיסי המתפללים (cards.gs)
    try { cardNames_().forEach(n => add(n, '')); } catch (e) { alyLog_('', 'כרטיסי המתפללים לא נקראו', String(e)); }
  }
  alyRows_('ali').forEach(r => { if (String(r[0]) !== String(skipId)) add(r[5], String(r[0])); });
  // שם שנרשם רק בשבת אחת עוד לא "מוכר": אולי הוא עצמו שגיאת כתיב
  Object.keys(known).forEach(k => { if (!known[k].sure && Object.keys(known[k].weeks).length < 2) delete known[k]; });
  return known;
}

/**
 * שם אחד מול המוכרים (מתפלל רשום, או שם שנרשם בשתי שבתות לפחות).
 * אותו שם (עד כדי רווח, גרש או אות סופית): נכתב כמו המוכר. שם קרוב, ורק אחד כזה: הצעה שהגבאי מאשר.
 */
function alyMatch_(name, known) {
  const k = alyKey_(name);
  if (!k) return { name };
  if (known[k]) return { name: known[k].name, known: true };
  const max = k.length >= ALIYOT.longName ? 2 : 1;
  let best = null, bestD = max + 1, tie = false;
  Object.keys(known).forEach(c => {
    const d = alyDist_(k, c, max);
    if (d < bestD) { best = known[c]; bestD = d; tie = false; }
    else if (d === bestD && d <= max) tie = true;
  });
  return best && !tie ? { name, suggest: best.name } : { name };
}

// ---------- "גבאי": מה המצב, ותיקון ----------

function alyLatest_(me) {
  const p = alyParts_(alyNow_()), sh = alyLastShabbat_(p);
  let all = alySessions_().filter(s => s.ymd === sh.ymd);
  // פנייה ידנית לפני שהשעון רץ (או כשהוא לא מותקן): פותחים את השבת האחרונה, אבל לא בשבת עצמה
  if (!all.length && sh.back > 0) {
    const cal = alyCalendar_(sh.ymd) || { label: alyShort_(sh.ymd) };
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { all = alyEnsure_(sh.ymd, cal.label, alyGabbaim_()); } finally { lock.releaseLock(); }
  }
  const mine = me.map(g => g.minyan);
  return { all, mine: all.filter(s => mine.indexOf(s.minyan) >= 0) };
}

function alyStatus_(from, me) {
  const l = alyLatest_(me);
  const help = '\n\nגבאי: המצב של השבת האחרונה\nגבאי תיקון: לתקן רישום שנשמר' +
    '\nמי עלה בשבת ויגש: העולים של שבת מסוימת (אפשר גם תאריך)\nמתי עלה דוד לוי: העלייה האחרונה שלו' +
    (typeof reqMessage_ === 'function' ? '\nבקשות: בקשות לעלייה לשבתות הקרובות' : '') + alyLinkLine_('הגיליון', ALY_TABS_.ali[0]);
  if (!l.all.length) return reply_(from, 'עוד אין שבת פתוחה לרישום. במוצאי שבת תגיע אליך הודעה.' + help);
  const line = s => `• ${s.minyan}: ${s.status}${s.gabbai ? ` (${s.gabbai})` : ''}`;
  const open = l.mine.filter(s => s.status !== ALY_ST_.saved).slice(0, 3);
  const text = `*רישום העליות*\nשבת ${l.all[0].label} (${alyShort_(l.all[0].ymd)})\n` + l.all.map(line).join('\n') + help;
  if (!open.length) return reply_(from, text);
  return buttons_(from, text, open.map(s => [ALY_ACT_ + 'yes:' + s.id, open.length === 1 ? 'לרשום עכשיו' : clean_(s.minyan, 20)]));
}

function alyFixLatest_(from, me) {
  const saved = alyLatest_(me).mine.filter(s => s.status === ALY_ST_.saved);
  if (!saved.length) return reply_(from, 'אין רישום שמור לשבת האחרונה במניין שלך. כתבו "גבאי" כדי לראות מה פתוח.');
  if (saved.length === 1) return alyClaim_(from, me, saved[0].id, true);
  return buttons_(from, 'איזה רישום לתקן?', saved.slice(0, 3).map(s => [ALY_ACT_ + 'fix:' + s.id, clean_(s.minyan, 20)]));
}

// ---------- שאלות של גבאי: מי עלה בשבת מסוימת, ומתי עלה פלוני לאחרונה ----------

const ALY_WHO_RE_ = /^ו?מי (?:היו )?(?:עלה|עלו|העולים|קיבל עליי?ה|קיבלו עליי?ה)(?= |$)/;
const ALY_WHEN_RE_ = /^ו?מתי (?:.* )?ש?עלה(?= |$)|^ו?מתי (?=.*(?:אחרונה|קיבל))(?:.* )?ה?עליי?ה(?= |$)/;
// מילים שאינן חלק מהשם או משם השבת
const ALY_WHO_SKIP_ = /^(?:לתורה|של|שבת|[בהל]שבת|[בל]?פרשת|[בה]?פרשה|בתאריך|ב|ב?יום|ה?אחרונה|לאחרונה|שעברה|ה?קודמת|כהן|לוי|שלישי|רביעי|חמישי|שישי|שביעי|מפטיר)$/;
const ALY_WHEN_SKIP_ = /^(?:ו?מתי|ב?פעם|ה?פעם|היה|היי?תה|ש?עלה|ה?עליי?ה|ש?קיבל|לתורה|של|הכי|ה?אחרונה|לאחרונה|כבר)$/;
const ALY_TITLES_ = /^(?:הרב|רב|ר|הרבנית|רבנית|דר|פרופ|מר|גב)$/;     // אחרי alyKey_

/** מה הגבאי שואל: { who: שבת } או { when: שם }. null = זו לא שאלה על עליות. */
function alyAsk_(text) {
  if (/[\r\n]/.test(text)) return null;
  const s = clean_(String(text).replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '').replace(/[?!,:;]+/g, ' ').replace(/\.+(?=\s|$)/g, ' '), 120);
  const drop = (str, skip) => str.split(' ').filter(w => w && !skip.test(w)).join(' ');
  const who = s.match(ALY_WHO_RE_);
  if (who) return { who: drop(s.slice(who[0].length).replace(/ ב?מניין \S+/, ''), ALY_WHO_SKIP_) };
  if (ALY_WHEN_RE_.test(s)) {
    const name = drop(s, ALY_WHEN_SKIP_);
    return /^ה?שחר$/.test(name) ? null : { when: name };   // "מתי עלה השחר": בוט המידע
  }
  return null;
}

function alyAnswer_(from, me, ask, st) {
  const tail = st ? '\n\nהרישום שהתחלת עדיין פתוח, אפשר להמשיך.' : '';
  return ask.when !== undefined ? alyWhen_(from, ask.when, tail) : alyWho_(from, me, ask.who, tail);
}

/** "פרשת ויגש (19.12)". שנה מופיעה רק כשהיא לא השנה הנוכחית. */
function alyDay_(ymd) { return alyShort_(ymd) + (ymd.slice(0, 4) === alyParts_(alyNow_()).ymd.slice(0, 4) ? '' : '.' + ymd.slice(2, 4)); }
function alyTitle_(label, ymd) { return !label || label === alyShort_(ymd) ? alyDay_(ymd) : `${label} (${alyDay_(ymd)})`; }

// --- מי עלה בשבת מסוימת ---

/**
 * שם פרשה להשוואה: בלי ו' ו-י' באמצע מילה, כדי ש"קורח" ו"קרח", "תצווה" ו"תצוה" יהיו אותו דבר.
 * לא משווים לפי מרחק אותיות: "וירא" ו"ויקרא" רחוקות אות אחת.
 */
function alyParsha_(label) {
  return alyKey_(String(label).replace(/\u05BE/g, ' ')).split(' ').filter(w => w && w !== 'פרשת' && w !== 'שבת')
    .map(w => (w.length < 3 ? w : w[0] + w.slice(1, -1).replace(/[וי]/g, '') + w.slice(-1))).join(' ');
}

/** "19.12", "19/12/26": yyyy-MM-dd. null = אין תאריך בטקסט, '' = תאריך שלא קיים. בלי שנה: הפעם האחרונה שהתאריך הזה היה. */
function alyPastDate_(text, today) {
  const m = String(text).match(/(\d{1,2})\s*[./\-]\s*(\d{1,2})(?:\s*[./\-]\s*(\d{4}|\d{2}))?(?!\d)/);
  if (!m) return null;
  const pad = n => String(n).padStart(2, '0');
  const mk = y => `${y}-${pad(m[2])}-${pad(m[1])}`;
  const real = s => { const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
  if (m[3]) { const y = Number(m[3]) + (m[3].length === 2 ? 2000 : 0); return real(mk(y)) ? mk(y) : ''; }
  const y = Number(today.slice(0, 4));
  return [y, y - 1].map(mk).find(s => real(s) && s <= today) || '';
}

function alyWho_(from, me, what, tail) {
  const today = alyParts_(alyNow_()).ymd;
  const all = alySessions_().sort((a, b) => b.ymd.localeCompare(a.ymd));
  const ids = alyRows_('ali').map(r => String(r[0]));
  const saved = all.filter(s => ids.indexOf(s.id) >= 0).map(s => s.ymd).filter((d, i, a) => a.indexOf(d) === i);
  if (!saved.length) return reply_(from, 'עוד לא נרשמו עליות.' + tail);
  if (!what) {                                          // "מי עלה בשבת": האחרונה שנרשמה
    const last = all[0].ymd;
    return alyShabbat_(from, me, saved[0], (saved[0] === last ? '' : `\n\nשבת ${alyTitle_(all[0].label, last)} עוד לא נרשמה.`) + tail);
  }
  const pick = days => days.slice(0, 3).map(d => {
    const s = all.find(x => x.ymd === d);
    return [ALY_ACT_ + 'sh:' + d, clean_(`${s ? s.label.replace(/^פרשת /, '') : 'שבת'} ${alyShort_(d)}`, 20)];
  });
  const d = alyPastDate_(what, today);
  if (d === '') return reply_(from, 'לא הצלחתי לקרוא את התאריך. כתבו יום וחודש, למשל: מי עלה ב-19.12' + tail);
  if (d) {
    if (alyDow_(d) === 6) return alyShabbat_(from, me, d, tail);
    const before = alyAddDays_(d, -((alyDow_(d) + 1) % 7));
    return buttons_(from, `${alyDay_(d)} אינו שבת. איזו שבת להציג?` + tail,
      [before, alyAddDays_(before, 7)].filter(x => x <= today).map(x => [ALY_ACT_ + 'sh:' + x, 'שבת ' + alyShort_(x)]));
  }
  // לפי שם הפרשה: קודם שם זהה, ואחר כך חלק מהשם ("ויקהל" בשבת ויקהל-פקודי). "בויגש" = ב + ויגש
  const find = q => {
    if (!q) return [];
    const same = all.filter(s => alyParsha_(s.label) === q);
    return same.length ? same : all.filter(s => ` ${alyParsha_(s.label)} `.includes(` ${q} `));
  };
  let hits = find(alyParsha_(what));
  if (!hits.length && /^ב/.test(what)) hits = find(alyParsha_(what.replace(/^ב[\s\-]*/, '')));
  if (!hits.length) {
    return buttons_(from, `לא מצאתי רישום לשבת "${clean_(what, 40)}". הרישום התחיל בשבת ${alyDay_(saved[saved.length - 1])}.\n` +
      'אפשר לכתוב פרשה או תאריך, למשל: מי עלה ב-19.12' + tail + '\n\nהשבתות האחרונות שנרשמו:', pick(saved));
  }
  const days = hits.map(s => s.ymd).filter((x, i, a) => a.indexOf(x) === i);
  const more = days.slice(1, 4);                        // אותה פרשה משנים קודמות
  return alyShabbat_(from, me, days[0], (more.length ? `\n\nיש רישום גם ל-${more.map(alyDay_).join(', ')}. לצפייה: מי עלה ב-${alyShort_(more[0])}.${more[0].slice(0, 4)}` : '') + tail);
}

/**
 * כל העולים של שבת אחת, בכל המניינים. המניין של הגבאי ששאל ראשון.
 * מה שקובע הוא השורות בלשונית "עליות", לא הסטטוס: אפשר למחוק שורות ביד, ואז השבת עדיין מסומנת "נרשם".
 */
function alyShabbat_(from, me, ymd, tail) {
  const mine = me.map(g => g.minyan), rank = s => (mine.indexOf(s.minyan) >= 0 ? 0 : 1);
  const list = alySessions_().filter(s => s.ymd === ymd).sort((a, b) => rank(a) - rank(b));
  if (!list.length) return reply_(from, `אין רישום לשבת ${/^\d{4}-\d{2}-\d{2}$/.test(ymd) ? alyDay_(ymd) : 'הזו'}.` + tail);
  const parts = list.map(s => {
    const rows = alyAliyot_(s.id);
    if (!rows.length) return `*${s.minyan}*\n` + (s.status !== ALY_ST_.saved ? 'עוד לא נרשם'
      : 'השבת מסומנת כרשומה, אבל אין לה שמות בלשונית "עליות". אפשר להוסיף אותם ישירות בגיליון.' + (s.notes ? `\nהערה: ${s.notes}` : ''));
    return `*${s.minyan}*` + (s.status === ALY_ST_.busy ? ' (פתוח עכשיו לתיקון)' : '') + '\n' +
      rows.map(r => `${r[4]}: ${r[5]}` + (r[8] ? ` (${r[8]})` : '')).join('\n') + (s.notes ? `\nהערה: ${s.notes}` : '');
  });
  parts[0] = `*העולים לתורה, שבת ${alyTitle_(list[0].label, ymd)}*\n\n` + parts[0];
  parts[parts.length - 1] += tail;
  // הודעת טקסט מוגבלת ל-4096 תווים. שבת ארוכה במיוחד יוצאת בהודעה לכל מניין
  if (parts.join('\n\n').length <= 3500) return reply_(from, parts.join('\n\n'));
  let r;
  parts.forEach(x => { r = reply_(from, x.slice(0, 4000)); });
  return r;
}

// --- מתי עלה פלוני לאחרונה ---

/** כל השמות שנרשמו: { name, key, words, turns: [{ ymd, label, minyan, what: [עליות], extra }] }, החדש קודם. הגבהה וגלילה אינן עלייה. */
function alyPeople_() {
  const by = {};
  alyRows_('ali').forEach(r => {
    const name = clean_(r[5], ALIYOT.maxName), key = alyKey_(name), ymd = alyYmd_(r[1]);
    if (!key || !ymd) return;
    const p = by[key] || (by[key] = { name, key, words: alyWords_(key), turns: [] });
    const extra = ALIYOT.extras.indexOf(String(r[4])) >= 0;
    const same = p.turns.find(x => x.ymd === ymd && x.minyan === String(r[3]) && x.extra === extra);
    if (same) same.what.push(String(r[4]));
    else p.turns.push({ ymd, label: String(r[2] || ''), minyan: String(r[3] || ''), what: [String(r[4])], extra });
  });
  const list = Object.keys(by).map(k => by[k]);
  list.forEach(p => {
    p.turns.sort((a, b) => b.ymd.localeCompare(a.ymd));
    p.last = p.turns.find(x => !x.extra) || null;
  });
  return list.sort((a, b) => (b.last ? b.last.ymd : '').localeCompare(a.last ? a.last.ymd : ''));
}
function alyWords_(key) { return key.split(' ').filter(w => w && !ALY_TITLES_.test(w)); }

/**
 * מי מתאים לשם שנשאל. hits: כל מילות השאלה נמצאות בשם ("לוי" מוצא את כל משפחת לוי; הסדר והתואר לא משנים).
 * maybe: שם שנרשם חלקית ("דוד" כששאלו על דוד לוי), או שונה באות או שתיים. הגבאי מחליט אם זה אותו אדם.
 */
function alyFind_(name, people) {
  const key = alyKey_(name), words = alyWords_(key);
  if (!words.length) return { hits: [], maybe: [] };
  const inside = (a, b) => a.length > 0 && a.every(w => b.indexOf(w) >= 0);
  const hits = people.filter(p => inside(words, p.words));
  hits.sort((a, b) => (b.key === key) - (a.key === key));   // השם המדויק ראשון; השאר לפי תאריך
  const flat = words.join(' '), max = flat.length >= ALIYOT.longName ? 2 : 1;
  const near = p => (words.length > 1 ? alyDist_(flat, p.words.join(' '), max) <= max
    : !hits.length && flat.length >= 4 && p.words.some(w => w.length >= 3 && alyDist_(flat, w, 1) <= 1));
  return { hits, maybe: people.filter(p => hits.indexOf(p) < 0 && (inside(p.words, words) || near(p))) };
}

function alyWhen_(from, asked, tail) {
  if (!alyWords_(alyKey_(asked)).length) return reply_(from, 'על מי? כתבו את השם, למשל: מתי עלה דוד לוי' + tail);
  const people = alyPeople_();
  let name = asked, f = alyFind_(asked, people);
  if (!f.hits.length && /^[של]\S/.test(asked)) {        // "הפעם האחרונה שדוד לוי עלה", "עלייה אחרונה לדוד לוי"
    const g = alyFind_(asked.slice(1), people);
    if (g.hits.length) { f = g; name = asked.slice(1); }
  }
  name = clean_(name, ALIYOT.maxName);
  const first = people.reduce((mn, p) => p.turns.reduce((m, x) => (!m || x.ymd < m ? x.ymd : m), mn), '');
  const since = first ? `הרישום התחיל בשבת ${alyDay_(first)}.` : 'עוד לא נרשמו עליות.';
  const line = p => {
    const x = p.last || p.turns[0];
    return `• ${p.name}: ${alyTitle_(x.label, x.ymd)}, ${x.what.join(' ו')}, ${x.minyan}` + (p.last ? '' : ' (בלי עלייה)');
  };
  const cut = (list, n) => list.slice(0, n).map(line).join('\n') + (list.length > n ? `\nועוד ${list.length - n}. שם מלא יותר יצמצם את הרשימה.` : '');
  const maybe = f.maybe.length ? '\n\nאולי זה אותו אדם, בכתיב אחר או בשם חלקי:\n' + cut(f.maybe, 4) : '';
  if (!f.hits.length) return reply_(from, `לא מצאתי עלייה של "${name}". ${since}` + maybe + tail);
  if (f.hits.length > 1) return reply_(from, `*מתי עלו לאחרונה: ${name}*\n${cut(f.hits, 10)}` + maybe + `\n\n${since}` + tail);
  const p = f.hits[0], n = p.turns.filter(x => !x.extra).length;
  if (!p.last) return reply_(from, `*${p.name}*\nלא רשומה עלייה, רק ${p.turns[0].what.join(' ו')} בשבת ${alyTitle_(p.turns[0].label, p.turns[0].ymd)}, ${p.turns[0].minyan}.\n${since}` + maybe + tail);
  const weeks = Math.round(alyDaysBetween_(p.last.ymd, alyParts_(alyNow_()).ymd) / 7);
  return reply_(from, `*${p.name}*\nעלה לאחרונה בשבת ${alyTitle_(p.last.label, p.last.ymd)}` + (weeks >= 2 ? `, לפני ${weeks} שבועות` : '') +
    `\n${p.last.what.join(' ו')}, ${p.last.minyan}\n\n` + (n === 1 ? 'זו השבת היחידה שנרשמה לו עלייה. ' : `עלה ב-${n} שבתות. `) + since + maybe + tail);
}

// ---------- גיליון ----------

/**
 * קישור ללשונית בגיליון העליות, רק בהודעות לגבאים. הכתובת נבנית מה-Script property: מזהה הגיליון לא כתוב בקוד.
 * אין לשונית כזו: קישור לגיליון עצמו. תקלה: ''.
 */
function alyLink_(tab) {
  try {
    const id = props_('ALIYOT_SHEET_ID'), sh = id && tab ? alySs_().getSheetByName(tab) : null;
    return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` + (sh ? `#gid=${sh.getSheetId()}` : '') : '';
  } catch (e) { return ''; }
}
function alyLinkLine_(what, tab) { const url = alyLink_(tab); return url ? `\n\n📋 ${what}:\n${url}` : ''; }

function alySs_() {
  const id = props_('ALIYOT_SHEET_ID');
  if (!id) throw new Error('ALIYOT_SHEET_ID חסר. להריץ setupAliyot');
  return SpreadsheetApp.openById(id);
}
function alyTab_(key) { return alySs_().getSheetByName(ALY_TABS_[key][0]); }
function alyRows_(key) { return alyTab_(key).getDataRange().getValues().slice(1); }

/** תא של תאריך חוזר מהגיליון כ-Date; כאן הוא תמיד טקסט yyyy-MM-dd */
function alyYmd_(v) { return v instanceof Date ? Utilities.formatDate(v, ALIYOT.tz, 'yyyy-MM-dd') : String(v || '').trim(); }

function alyGabbaim_() {
  return alyRows_('gab').map(r => ({ name: String(r[0] || '').trim(), phone: phoneKey_(r[1]), minyan: clean_(r[2], 40) }))
    .filter(g => g.phone && g.minyan);
}
function alyMine_(phone) { return alyGabbaim_().filter(g => g.phone === phone); }

/** לרשימה שה-Worker שומר לכמה דקות: רק חתימה (HMAC) של כל מספר, לא המספר עצמו. */
function alyGabbaiKeys_(key) {
  if (!props_('ALIYOT_SHEET_ID')) return [];
  return alyGabbaim_().map(g => g.phone).filter((p, i, a) => a.indexOf(p) === i).map(p =>
    Utilities.computeHmacSha256Signature(p, key).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''));
}

const ALY_COL_ = { status: 5, sent: 6, gabbai: 7, phone: 8, notes: 9, updated: 10 };
function alySesFromRow_(r, i) {
  return { row: i + 2, id: String(r[0]), ymd: alyYmd_(r[1]), label: String(r[2] || ''), minyan: String(r[3] || ''), status: String(r[4] || ''),
    sent: r[5] === '' || r[5] == null ? '' : Number(r[5]), gabbai: String(r[6] || ''), phone: phoneKey_(r[7]), notes: String(r[8] || ''), updated: r[9] };
}
function alySessions_() { return alyRows_('ses').map(alySesFromRow_).filter(s => s.id); }
function alySession_(id) { return alySessions_().find(s => s.id === String(id)) || null; }
function alySet_(ses, field, value) { alyTab_('ses').getRange(ses.row, ALY_COL_[field]).setValue(value); ses[field] = value; }
function alyAliyot_(id) { return alyRows_('ali').filter(r => String(r[0]) === String(id)); }

/** שורה לכל מניין שיש לו גבאי, לשבת אחת. מחזיר את כל השורות של השבת (גם כאלה שכבר היו). קוראים לזה בתוך נעילה. */
function alyEnsure_(ymd, label, gabbaim) {
  const have = alySessions_();
  let next = have.reduce((mx, s) => Math.max(mx, Number(s.id) || 0), 0);
  const minyanim = gabbaim.map(g => g.minyan).filter((m, i, a) => a.indexOf(m) === i);
  minyanim.filter(m => !have.some(s => s.ymd === ymd && s.minyan === m))
    .forEach(m => alyTab_('ses').appendRow([++next, ymd, label, m, ALY_ST_.wait, '', '', '', '', alyNow_()]));
  return alySessions_().filter(s => s.ymd === ymd);
}

/**
 * שורה ביומן: מתי, מי (טלפון ושם), מה קרה. name שלא נמסר: השם מהלשונית "גבאים". מתפלל שאינו גבאי: מי שקורא מוסר את השם.
 * היומן לא מפיל שום דבר: תקלה בכתיבה נרשמת רק ביומן הריצה של Apps Script.
 */
function alyLog_(phone, event, details, name) {
  try {
    const sh = alyTab_('log');
    if (!alyLogHead__) { alyLogHead__ = true; if (!sh.getRange(1, 5).getValue()) sh.getRange(1, 5).setValue(ALY_TABS_.log[1][4]); }   // גיליון מלפני עמודת "שם"
    sh.appendRow([alyNow_(), phone || '', event, String(details || '').slice(0, 500), clean_(name === undefined ? alyLogName_(phone) : name, 60)]);
  } catch (e) { Logger.log('%s %s %s', phone, event, details); }
}
let alyLogHead__ = false;
function alyLogName_(phone) {
  if (!phone || !props_('ALIYOT_SHEET_ID')) return '';
  try { const g = alyMine_(phone)[0]; return g ? g.name : ''; } catch (e) { return ''; }
}

// ---------- מצב שיחה עם גבאי באמצע רישום ----------

function alyState_(phone) { const s = CacheService.getScriptCache().get('aly:st:' + phone); return s ? JSON.parse(s) : null; }
function alyPutState_(phone, st) { CacheService.getScriptCache().put('aly:st:' + phone, JSON.stringify(st), ALIYOT.stateTtl); }
function alyClearState_(phone) { CacheService.getScriptCache().remove('aly:st:' + phone); }

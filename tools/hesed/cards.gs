/**
 * כרטיסי מתפללים: מה שמתפלל שולח בעמוד "כרטיס מתפלל" (card.html) הופך לשורה אחת בלשונית "מתפללים", ולשורה לכל מועד בלשונית "תאריכים".
 * העמוד שולח ל-Worker (/card), וה-Worker מעביר לכאן דרך doPost: cardIntake_. גם הטופס הישן בגוגל עדיין נקלט: cardNew_.
 *
 * קובץ נוסף באותו פרויקט Apps Script של מערך החסד (File > + > Script, בשם cards), לצד aliyot.gs ו-requests.gs שהוא נשען עליהם.
 * הלשוניות נוצרות בגיליון הפרטי של העליות. שינוי ב-cardIntake_ דורש גרסה חדשה של הפריסה.
 * בקוד הזה אין שמות, אין מספרים ואין מפתחות: הפרטים נשמרים רק בגיליון הפרטי.
 *
 * הקמה, פעם אחת: Script property בשם MEMBERS_SHEET_ID (המזהה של גיליון התשובות של הטופס), ואז להריץ setupCards.
 * מכאן זה רץ לבד: מיד כשמישהו שולח, ועוד פעם ביום.
 *
 * תיקונים ידניים נשמרים. כל תשובה נקלטת פעם אחת (CARDS_DONE_UNTIL), ורק תשובה חדשה של אותו מתפלל מעדכנת את הכרטיס שלו:
 *   תשובה שהשאיר ריקה לא מוחקת את מה שכבר כתוב, ובלשונית "תאריכים" משתנות רק שורות שהמקור שלהן "טופס".
 *   מועד שנשלח מהעמוד מעדכן את השורה של אותו אדם או מוסיף שורה, ואף פעם לא מוחק מועדים אחרים.
 * תאריכי לידה נשמרים בעברית עם שנה, למשל ט"ו שבט תשמ"ה. מי שמתקן ביד יכול לכתוב גם תאריך לועזי.
 *   "שמות נוספים" ו"הערות הוועד" הן עמודות ידניות. הטופס אף פעם לא נוגע בהן.
 *   "וואטסאפ" היא עמודה שהקוד ממלא לבד מהטלפון: קישור שפותח שיחה עם המתפלל. אם היא חסרה, היא נוספת אחרי "טלפון".
 * העמודות נקראות לפי הכותרת, כך שאפשר לסדר אותן מחדש ולהוסיף עמודות. את הכותרות עצמן לא משנים.
 */

const CARD = {
  people: ['מתפללים', ['מספר', 'שם מלא', 'שם לעלייה', 'כהן/לוי/ישראל', 'טלפון', 'מייל', 'מניין', 'נוכחות', 'חבר עמותה', 'תאריך לידה',
    'נשוי', 'שם האישה', 'שם האישה לברכה', 'תאריך לידה של האישה', 'הודעה לגבאים', 'שמות נוספים', 'הערות הוועד', 'עודכן מהטופס']],
  dates: ['תאריכים', ['מספר מתפלל', 'מתפלל', 'סוג', 'של מי', 'קרבה', 'תאריך עברי', 'פרשה', 'הפטרה', 'תאריך לידה', 'מקור', 'לבדיקה']],
  added: { dates: ['הפטרה'] },   // עמודות שנוספו אחרי ההתקנה הראשונה: setupCards מוסיפה אותן בסוף הלשונית
  wa: 'וואטסאפ',              // עמודה מחושבת בלשונית המתפללים. לא חובה לקליטה: cardNumber_ מוסיפה וממלאת אותה
  sons: 10,                   // כמו בטופס
  yahrzeits: 8,
  maxRows: 20,                // בעמוד: עד כמה בני משפחה, ועד כמה יארצייטים, בשליחה אחת
  perHour: 200,               // הכתובת פתוחה לכולם: מעל זה העמוד מבקש לנסות מאוחר יותר
  maxText: 300,
  dailyHour: 4,
};
const CARD_KIND_ = { bar: 'בר מצווה', yahr: 'יארצייט' };
const CARD_FORM_ = 'טופס';    // הערך בעמודה "מקור" של שורה שהגיעה מהמתפלל, מהעמוד או מהטופס הישן
const CARD_SELF_ = 'המתפלל עצמו';
const CARD_NOTE_ = {
  calc: 'הפרשה חושבה מתאריך הלידה. לאשר עם המתפלל, ואז למחוק את ההערה הזו',
  parsha: 'אין פרשה בשם הזה. לתקן, או למחוק כדי שתחושב מתאריך הלידה',
  noParsha: 'חסרה פרשה, וגם תאריך לידה לחשב ממנו',
  holiday: 'לפי תאריך הלידה, שבת בר המצווה הייתה בחג ואין לה פרשה. לברר ולכתוב פרשה',
  later: 'הפרשה עוד לא חושבה (אין תשובה מ-Hebcal). תהיה בדיקה נוספת מחר',
  birth: 'חסרה פרשה, ואת תאריך הלידה לא הצלחתי לקרוא. לכתוב אותו עם שנה, למשל ט"ו שבט תשמ"ה',
  heb: 'לא הצלחתי לקרוא את התאריך העברי. לכתוב יום וחודש, למשל ט"ו שבט',
};

// השאלות בטופס, לפי תחילת הכותרת: אפשר לשנות דוגמה או "(רשות)" בלי לשבור את הקליטה
const CARD_Q_ = {
  at: /^(חותמת זמן|Timestamp)/, name: /^שם מלא$/, aliya: /^שם לעלייה/, tribe: /^כהן \/ לוי/, phone: /^טלפון/,
  mail: /^(כתובת אימייל|אימייל|מייל|Email)/, minyan: /^באיזה מניין/, attend: /^כמה פעמים/, assoc: /^חבר עמותה/,
  birth: /^תאריך לידה(?! של)/, bar: /^פרשת בר המצווה/, married: /^נשוי/, wife: /^שם מלא של האישה/, wifeBless: /^שם האישה/,
  wifeBirth: /^תאריך לידה של האישה/, note: /^משהו שהגבאים/,
};

// ---------- הקמה (פעם אחת, ידנית; הרצה נוספת לא מזיקה) ----------

function setupCards() {
  cardSource_();                                        // עוצר כאן אם אין MEMBERS_SHEET_ID או שאין בו לשונית תשובות
  cardTab_('people'); cardTab_('dates'); cardUpgrade_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'cardsSync').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('cardsSync').forSpreadsheet(props_('MEMBERS_SHEET_ID')).onFormSubmit().create();
  ScriptApp.newTrigger('cardsSync').timeBased().everyDays(1).atHour(CARD.dailyHour).inTimezone(ALIYOT.tz).create();
  Logger.log('הלשוניות "%s" ו"%s" מוכנות, והקליטה מהטופס פעילה.', CARD.people[0], CARD.dates[0]);
  const r = cardSync_();
  Logger.log('נקלטו עכשיו %s תשובות. לבדיקה בלשונית "%s": %s שורות.', String(r.read), CARD.dates[0], String(r.check));
}

/** הטריגרים קוראים לזה. תקלה נרשמת ביומן, והתשובה שלא נקלטה תנוסה שוב בפעם הבאה. */
function cardsSync() {
  if (!props_('ALIYOT_SHEET_ID') || !props_('MEMBERS_SHEET_ID')) return;
  try { cardSync_(); } catch (e) { alyLog_('', 'שגיאה בקליטת כרטיסי מתפללים', String((e && e.stack) || e)); }
}

function cardSync_() {
  const fresh = cardNew_();
  return { read: fresh.length, check: cardSave_(fresh) };
}

/** שומר תשובות (מהעמוד או מהטופס הישן), ואחר כך משלים פרשות והערות "לבדיקה" בכל הלשונית. מחזיר כמה שורות מחכות לבדיקה. */
function cardSave_(list) {
  const locked = run => { const lock = LockService.getScriptLock(); lock.waitLock(20000); try { return run(); } finally { lock.releaseLock(); } };
  locked(() => {
    list.forEach(a => {
      const p = cardPerson_(a);
      if (a.part) cardMerge_(p, a);
      else {
        cardDates_(p, a);
        PropertiesService.getScriptProperties().setProperty('CARDS_DONE_UNTIL', String(a.at));   // רק אחרי שהכול נכתב
      }
    });
    cardNumber_();
  });
  try {
    // הפרשות מחושבות בלי נעילה: הפנייה ל-Hebcal לא תעכב גבאי ששומר רישום באותו רגע
    const calc = {};
    cardTable_('dates').rows.forEach(r => {
      const birth = r.get('תאריך לידה'), h = r.get('סוג') === CARD_KIND_.bar && CARD_GUEST_.indexOf(r.get('קרבה')) < 0 && !r.get('פרשה') && !(birth in calc) ? cardBirth_(birth) : null;
      if (h) calc[birth] = cardBar_(h);
    });
    return locked(() => cardCheck_(calc));
  } catch (e) {
    if (!list.some(a => a.part)) throw e;
    alyLog_('', 'שגיאה בבדיקת התאריכים', String((e && e.stack) || e));   // הפרטים כבר נשמרו: המתפלל לא צריך לשלוח שוב
    return 0;
  }
}

// ---------- מהעמוד באתר (card.html), דרך ה-Worker ----------

// מה שמותר לבחור בעמוד. חובה רק מה שהגבאי לא יכול בלעדיו (CARD_MUST_): עדיף כרטיס חלקי מאשר מתפלל שהפסיק באמצע
const CARD_FAMILY_ = ['בן', 'חתן', 'אבא', 'חם'];
// אורחים שמגיעים רק לפעמים: נשמר השם בלבד, כדי שהרישום יזהה אותם כשהם עולים. שבת בר המצווה שלהם לא מעניינת את הגבאים
const CARD_GUEST_ = ['אבא', 'חם'];
const CARD_MUST_ = ['tribe', 'minyan'];
const CARD_PICK_ = { tribe: ['כהן', 'לוי', 'ישראל'], minyan: ["מניין א'", "מניין ב'", 'משתנה'], attend: ['כמעט כל שבת', 'לפעמים', 'לעיתים רחוקות'],
  assoc: ['כן', 'ההורים חברים', 'לא'], married: ['כן', 'לא'] };

/** { ok: true }, או { ok: false, error: 'bad' (עם field) / 'busy' / 'off' }. התשובה לא מגלה אם כבר יש כרטיס. */
function cardIntake_(card) {
  if (!props_('ALIYOT_SHEET_ID')) return { ok: false, error: 'off' };
  const a = cardRead_(card);
  if (a.bad) return { ok: false, error: 'bad', field: a.bad };
  const cache = CacheService.getScriptCache(), hour = 'card:' + Utilities.formatDate(new Date(), ALIYOT.tz, 'yyyy-MM-dd HH'), n = Number(cache.get(hour)) || 0;
  if (n >= CARD.perHour) return { ok: false, error: 'busy' };
  cache.put(hour, String(n + 1), 3600);
  cardSave_([a]);
  alyLog_(a.phone, 'כרטיס מתפלל נשמר מהאתר', a.part === 'me' ? 'הפרטים שלי' : 'מועדים', a.name);
  return { ok: true };
}

/** בודק ומנקה את מה שהגיע מהעמוד. הכתובת פתוחה לכולם, ולכן כאן לא סומכים על הבדיקות של העמוד. bad = השדה הראשון שלא תקין. */
function cardRead_(c) {
  c = c && typeof c === 'object' ? c : {};
  const txt = (v, max) => reqSafe_(typeof v === 'string' ? v : '', max || 80);
  const list = v => (Array.isArray(v) ? v : []).map(x => (x && typeof x === 'object' ? x : {}));
  const a = { at: Date.now(), part: ['me', 'dates'].indexOf(c.part) >= 0 ? c.part : '', name: txt(c.name), phone: phoneKey_(txt(c.phone, 20)), dates: [] };
  const no = field => ({ bad: field });
  if (!a.part) return no('part');
  if (alyKey_(a.name).length < 2) return no('name');
  if (!/^(9725\d{8}|972[2-46-9]\d{7,8}|(?!972)[1-9]\d{9,14})$/.test(a.phone)) return no('phone');
  if (c.consent !== true) return no('consent');
  const bar = (who, rel, x, h) => ({ kind: CARD_KIND_.bar, who, rel, parsha: cardParsha_(txt(x.parsha)), haftara: txt(x.haftara),
    birth: h ? cardBirthText_(h) : '', heb: h ? cardHebText_(h) : '' });
  if (a.part === 'me') {
    for (const k of Object.keys(CARD_PICK_)) { a[k] = CARD_PICK_[k].indexOf(c[k]) >= 0 ? c[k] : ''; if (!a[k] && (c[k] || (c.update !== true && CARD_MUST_.indexOf(k) >= 0))) return no(k); }
    a.aliya = txt(c.aliya); a.mail = txt(c.mail); a.note = txt(c.note, CARD.maxText);
    if (!a.aliya && c.update !== true) return no('aliya');          // בעדכון ממלאים רק מה שהשתנה, ומה שריק נשאר כמו שהוא
    if (a.mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.mail)) return no('mail');
    const h = c.birth ? cardDay_(c.birth, true) : null;
    if (c.birth && !h) return no('birth');
    a.birth = h ? cardBirthText_(h) : '';
    if (a.married === 'כן') {
      a.wife = txt(c.wife); a.wifeBless = txt(c.wifeBless);
      const w = c.wifeBirth ? cardDay_(c.wifeBirth, true) : null;
      if (c.wifeBirth && !w) return no('wifeBirth');
      a.wifeBirth = w ? cardBirthText_(w) : '';
    }
    if (c.update === true && !['aliya', 'mail', 'note', 'birth'].concat(Object.keys(CARD_PICK_)).some(k => a[k])) return no('empty');
    if (h) a.dates.push(bar(a.aliya, CARD_SELF_, {}, h));
    return a;
  }
  const family = list(c.family), yahr = list(c.yahrzeits);
  if (yahr.length > CARD.maxRows) return no('yahrzeits');
  const own = bar('', CARD_SELF_, c.own && typeof c.own === 'object' ? c.own : {}, null);
  if (own.parsha || own.haftara) a.dates.push(own);
  if (family.length > CARD.maxRows) return no('family');
  for (const x of family) {
    const who = txt(x.name), h = x.birth ? cardDay_(x.birth, true) : null;
    if (!who || CARD_FAMILY_.indexOf(x.rel) < 0 || (x.birth && !h)) return no('family');
    a.dates.push(CARD_GUEST_.indexOf(x.rel) >= 0 ? bar(who, x.rel, {}, null) : bar(who, x.rel, x, h));
  }
  for (const x of yahr) {
    const who = txt(x.name), h = cardDay_(x.day, false);
    if (!who || !h) return no('yahrzeits');
    a.dates.push({ kind: CARD_KIND_.yahr, who, rel: txt(x.rel, 40), parsha: '', haftara: '', birth: '', heb: cardHebText_(h) });
  }
  return a.dates.length ? a : no('empty');
}

/** { d, m, y } מהעמוד -> תאריך עברי שקיים בלוח ולא בעתיד, או null. */
function cardDay_(v, withYear) {
  const h = v && typeof v === 'object' ? { d: Number(v.d), m: String(v.m || ''), y: Number(v.y) } : null;
  if (!h || !Number.isInteger(h.d) || HEB_M_.indexOf(h.m) < 0) return null;
  if (!withYear) return cardHebParse_(cardHebText_(h));
  return hebValid_(h) && h.y >= 5600 && hebNth_(h, 0) <= cardYmd_(new Date()) ? h : null;
}

/** המועדים שנשלחו מהעמוד: שורה קיימת של אותו אדם מתעדכנת, אחרת נוספת שורה. מה שלא נשלח הפעם נשאר. */
function cardMerge_(p, a) {
  const t = cardTable_('dates'), mine = t.rows.filter(r => r.get('מספר מתפלל') === p.id && r.get('מקור') === CARD_FORM_);
  a.dates.forEach(d => {
    const self = d.rel === CARD_SELF_, birth = d.birth || (self ? p.birth : ''), h = self && !d.heb && birth ? cardBirth_(birth) : null;
    const v = { 'של מי': d.who || p.aliya || p.name, 'קרבה': d.rel, 'תאריך עברי': d.heb || (h ? cardHebText_(h) : ''), 'פרשה': d.parsha, 'הפטרה': d.haftara, 'תאריך לידה': birth };
    const old = mine.find(r => r.get('סוג') === d.kind && (self ? r.get('קרבה') === CARD_SELF_ : r.get('קרבה') !== CARD_SELF_ && alyKey_(r.get('של מי')) === alyKey_(d.who)));
    if (!old) return t.add(Object.assign({ 'מספר מתפלל': p.id, 'מתפלל': p.name, 'סוג': d.kind, 'מקור': CARD_FORM_ }, v));
    // פרשה שחושבה מתאריך לידה אחר, או שהמתפלל כתב עכשיו פרשה בעצמו: ההערה הישנה כבר לא נכונה
    const calc = old.get('לבדיקה') === CARD_NOTE_.calc;
    if (calc && (d.parsha || (birth && birth !== old.get('תאריך לידה')))) { old.set('לבדיקה', ''); old.set('פרשה', ''); }
    Object.keys(v).forEach(k => { if (v[k] !== '') old.set(k, v[k]); });
  });
}

/** השמות שבכרטיסים, לזיהוי שגיאות כתיב ברישום העליות (alyKnown_ ב-aliyot.gs). לא יוצר לשוניות. */
function cardNames_() {
  if (!cardReady_()) return [];
  const out = [];
  cardTable_('people').rows.forEach(r => out.push(r.get('שם מלא'), r.get('שם לעלייה')));
  cardTable_('dates').rows.filter(r => r.get('סוג') === CARD_KIND_.bar).forEach(r => out.push(r.get('של מי')));
  return out.filter(Boolean);
}
function cardReady_() { const ss = alySs_(); return ['people', 'dates'].every(k => ss.getSheetByName(CARD[k][0])); }

// ---------- מהטופס הישן בגוגל ----------

/** לשונית התשובות של הטופס: זו שיש בה גם "שם מלא" וגם חותמת זמן. */
function cardSource_() {
  const id = props_('MEMBERS_SHEET_ID');
  if (!id) throw new Error('MEMBERS_SHEET_ID חסר: המזהה של גיליון התשובות של הטופס');
  const ss = SpreadsheetApp.openById(id);
  for (const sh of ss.getSheets()) {
    const data = sh.getDataRange().getValues(), head = (data[0] || []).map(h => String(h).trim());
    if (head.some(h => CARD_Q_.name.test(h)) && head.some(h => CARD_Q_.at.test(h))) return { head, rows: data.slice(1), tz: ss.getSpreadsheetTimeZone() };
  }
  throw new Error('לא מצאתי לשונית תשובות של הטופס בגיליון שב-MEMBERS_SHEET_ID');
}

/** התשובות שעוד לא נקלטו, מהישנה לחדשה. */
function cardNew_() {
  const src = cardSource_(), done = Number(props_('CARDS_DONE_UNTIL')) || 0;
  const cols = {};
  // שאלה שנמחקה ונוספה מחדש משאירה בגיליון שתי עמודות: קוראים מהחדשה (הימנית ברשימה), ואם היא ריקה מהישנה
  const get = (row, re) => {
    const c = cols[re] || (cols[re] = src.head.map((h, i) => (re.test(h) ? i : -1)).filter(i => i >= 0).reverse());
    const i = c.find(k => row[k] !== '' && row[k] != null);
    return i === undefined ? '' : row[i];
  };
  const txt = (row, re, max) => reqSafe_(get(row, re), max || CARD.maxText);
  const day = (row, re) => { const ymd = cardYmd_(get(row, re), src.tz); return ymd ? cardBirthText_(hebOf_(ymd)) : ''; };
  return src.rows.map(row => {
    const at = get(row, CARD_Q_.at), a = { at: at instanceof Date ? at.getTime() : 0, name: txt(row, CARD_Q_.name, 80) };
    if (!a.name || a.at <= done) return null;
    ['aliya', 'tribe', 'mail', 'attend', 'assoc', 'married', 'wife', 'wifeBless', 'note'].forEach(k => { a[k] = txt(row, CARD_Q_[k]); });
    a.phone = phoneKey_(get(row, CARD_Q_.phone));
    a.minyan = txt(row, CARD_Q_.minyan).split(/[(,]/)[0].trim();          // "מניין א' (7:00, בית המדרש)" -> כמו בלשונית "גבאים"
    a.birth = day(row, CARD_Q_.birth); a.wifeBirth = day(row, CARD_Q_.wifeBirth);
    a.dates = [];
    const bar = (who, rel, said, birth) => {
      const parsha = cardUnknown_(said) ? '' : cardParsha_(said) || said;
      if (parsha || birth) a.dates.push({ kind: CARD_KIND_.bar, who, rel, birth, parsha, heb: birth ? cardHebText_(cardBirth_(birth)) : '' });
    };
    bar(a.aliya || a.name, CARD_SELF_, txt(row, CARD_Q_.bar, 60), a.birth);
    for (let i = 1; i <= CARD.sons; i++) {
      const q = s => new RegExp(`^בן ${i}: ${s}`), who = txt(row, q('שם'), 80);
      if (who) bar(who, 'בן', txt(row, q('פרשת'), 60), day(row, q('תאריך לידה')));
    }
    for (let i = 1; i <= CARD.yahrzeits; i++) {
      const q = s => new RegExp(`^יארצייט ${i}: ${s}`), who = txt(row, q('שם'), 80), said = txt(row, q('תאריך'), 60);
      if (!who && !said) continue;
      const h = cardHebParse_(said);
      a.dates.push({ kind: CARD_KIND_.yahr, who, rel: txt(row, q('קרבה'), 40), birth: '', parsha: '', heb: h ? cardHebText_(h) : said });
    }
    return a;
  }).filter(Boolean).sort((x, y) => x.at - y.at);
}

/** תאריך מהגיליון או טקסט כמו "3.5.1990" -> yyyy-MM-dd. '' = אין תאריך, או שאי אפשר לקרוא אותו. */
function cardYmd_(v, tz) {
  if (v instanceof Date) return isNaN(v) ? '' : Utilities.formatDate(v, tz || ALIYOT.tz, 'yyyy-MM-dd');
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/), n = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (!m && !n) return '';
  const pad = x => String(x).padStart(2, '0');
  const out = m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : `${n[3]}-${pad(n[2])}-${pad(n[1])}`;
  const d = new Date(out + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === out ? out : '';
}

// ---------- לגיליון ----------

function cardTab_(key) {
  const ss = alySs_(), [name, head] = CARD[key];
  let sh = ss.getSheetByName(name);
  if (sh) return sh;
  sh = ss.insertSheet(name);
  sh.getRange('A:Z').setNumberFormat('@');              // הכול טקסט: ה-0 בטלפון לא נעלם, ותאריך לא מתהפך
  sh.appendRow(head);
  sh.setFrozenRows(1);
  return sh;
}

/** מוסיף בסוף הלשונית עמודה חדשה שעוד אין בה. שאר הכותרות נבדקות ב-cardTable_ ולא מתוקנות לבד. */
function cardUpgrade_() {
  Object.keys(CARD.added).forEach(key => {
    const sh = cardTab_(key), head = (sh.getDataRange().getValues()[0] || []).map(h => String(h).trim());
    let n = head.length;
    CARD.added[key].filter(h => head.indexOf(h) < 0).forEach(h => sh.getRange(1, ++n).setNumberFormat('@').setValue(h));
  });
}

/** לשונית שלמה, לפי כותרות. כותרת שנמחקה או ששמה שונה עוצרת את הקליטה: עדיף מלכתוב בעמודה הלא נכונה. */
function cardTable_(key) {
  const sh = cardTab_(key), data = sh.getDataRange().getValues(), head = (data[0] || []).map(h => String(h).trim());
  const missing = CARD[key][1].filter(h => head.indexOf(h) < 0);
  if (missing.length) throw new Error(`בלשונית "${CARD[key][0]}" חסרות הכותרות: ${missing.join(', ')}`);
  const rows = data.slice(1).map((vals, i) => ({
    row: i + 2,
    get: h => { const v = vals[head.indexOf(h)]; return v instanceof Date ? cardYmd_(v) : String(v == null ? '' : v).trim(); },
    set: (h, v) => { const c = head.indexOf(h); if (String(vals[c] == null ? '' : vals[c]) !== String(v)) { sh.getRange(i + 2, c + 1).setNumberFormat('@').setValue(v); vals[c] = v; } },
    empty: vals.every(v => v === '' || v == null),
  })).filter(r => !r.empty);
  // לא appendRow: הוא מפרש "050..." כמספר גם בעמודה שהוגדרה כטקסט, וה-0 נעלם
  const add = o => {
    const n = sh.getLastRow() + 1;
    if (n > sh.getMaxRows()) sh.insertRowsAfter(n - 1, 1);
    sh.getRange(n, 1, 1, head.length).setNumberFormat('@').setValues([head.map(h => (h in o ? o[h] : ''))]);
  };
  return { sh, rows, add };
}

/** מי בגיליון הוא האדם שמילא. אותו טלפון לבד לא מספיק: אב ובן יכולים לתת את הטלפון של הבית. */
function cardSame_(rows, a) {
  const key = alyKey_(a.name), words = alyWords_(key);
  const like = r => {
    const k = alyKey_(r.get('שם מלא')), w = alyWords_(k);
    return k === key || alyDist_(k, key, 2) <= (key.length >= ALIYOT.longName ? 2 : 1) ||
      (w.length > 1 && words.length > 1 && (w.every(x => words.indexOf(x) >= 0) || words.every(x => w.indexOf(x) >= 0)));
  };
  return rows.find(r => a.phone && phoneKey_(r.get('טלפון')) === a.phone && like(r)) ||
    rows.find(r => !phoneKey_(r.get('טלפון')) && alyKey_(r.get('שם מלא')) === key) || null;       // כרטיס שנפתח ידנית בלי טלפון
}

const cardLocal_ = phone => (phone.startsWith('972') ? '0' + phone.slice(3) : phone);

/** קישור שפותח שיחת וואטסאפ עם המתפלל. רק לנייד ישראלי או למספר מחו"ל; קו נייח או מספר לא תקין: ''. */
function cardWa_(phone) {
  const p = phoneKey_(phone);
  return /^\d{9,15}$/.test(p) && (!p.startsWith('972') || /^9725\d{8}$/.test(p)) ? `https://wa.me/${p}` : '';
}

/** מוסיף את עמודת הוואטסאפ מיד אחרי "טלפון", אם היא עוד לא בלשונית. מי שהזיז אותה: היא נשארת איפה שהיא. */
function cardWaCol_() {
  const sh = cardTab_('people'), head = (sh.getDataRange().getValues()[0] || []).map(h => String(h).trim()), at = head.indexOf('טלפון') + 1;
  if (head.indexOf(CARD.wa) >= 0 || !at) return;          // בלי "טלפון" cardTable_ עוצרת ממילא
  sh.insertColumnAfter(at);
  sh.getRange(1, at + 1).setNumberFormat('@').setValue(CARD.wa);
}
const cardNext_ = rows => rows.reduce((mx, r) => Math.max(mx, Number(r.get('מספר')) || 0), 0) + 1;

function cardPerson_(a) {
  const t = cardTable_('people'), old = cardSame_(t.rows, a);
  const v = { 'שם מלא': a.name, 'שם לעלייה': a.aliya, 'כהן/לוי/ישראל': a.tribe, 'טלפון': cardLocal_(a.phone), 'מייל': a.mail, 'מניין': a.minyan,
    'נוכחות': a.attend, 'חבר עמותה': a.assoc, 'תאריך לידה': a.birth, 'נשוי': a.married, 'שם האישה': a.wife, 'שם האישה לברכה': a.wifeBless,
    'תאריך לידה של האישה': a.wifeBirth, 'הודעה לגבאים': a.note,
    'עודכן מהטופס': Utilities.formatDate(new Date(a.at), ALIYOT.tz, 'yyyy-MM-dd HH:mm') };
  Object.keys(v).forEach(h => { if (!v[h]) delete v[h]; });                  // מה שלא נענה לא מוחק
  if (!old) {
    const id = String(cardNext_(t.rows));
    t.add(Object.assign({ 'מספר': id }, v));
    return { id, name: a.name, aliya: a.aliya || '', birth: a.birth || '' };
  }
  const id = old.get('מספר') || String(cardNext_(t.rows));
  old.set('מספר', id);
  if (a.part === 'dates') delete v['שם מלא'];                                // במועדים השם רק מזהה את הכרטיס
  Object.keys(v).forEach(h => old.set(h, v[h]));
  if (a.married === 'לא') ['שם האישה', 'שם האישה לברכה', 'תאריך לידה של האישה'].forEach(h => old.set(h, ''));
  return { id, name: old.get('שם מלא'), aliya: old.get('שם לעלייה'), birth: old.get('תאריך לידה') };
}

/** המועדים של אדם אחד, מהטופס הישן. שורות מהטופס מוחלפות בתשובה החדשה; שורות שנוספו ביד נשארות. */
function cardDates_(p, a) {
  const t = cardTable_('dates');
  t.rows.filter(r => r.get('מספר מתפלל') === p.id && r.get('מקור') === CARD_FORM_).map(r => r.row).sort((x, y) => y - x)   // מלמטה למעלה
    .forEach(n => t.sh.deleteRow(n));
  a.dates.forEach(d => t.add({ 'מספר מתפלל': p.id, 'מתפלל': p.name, 'סוג': d.kind, 'של מי': d.who, 'קרבה': d.rel, 'תאריך עברי': d.heb,
    'פרשה': d.parsha, 'תאריך לידה': d.birth, 'מקור': CARD_FORM_ }));
}

/**
 * טלפון שאיבד את ה-0 שבהתחלה מקבל אותו בחזרה, ועמודת הוואטסאפ מתמלאת לפי הטלפון (גם אחרי תיקון ביד).
 * מי שנוסף ביד מקבל מספר, ומועד שנוסף ביד עם שם של מתפלל אחד בלבד מקבל את המספר שלו.
 */
function cardNumber_() {
  cardWaCol_();
  const people = cardTable_('people').rows.filter(r => r.get('שם מלא'));
  let next = cardNext_(people);
  people.filter(r => /^[5-9]\d{8}$/.test(r.get('טלפון'))).forEach(r => r.set('טלפון', '0' + r.get('טלפון')));
  people.forEach(r => r.set(CARD.wa, cardWa_(r.get('טלפון'))));
  people.filter(r => !r.get('מספר')).forEach(r => r.set('מספר', String(next++)));
  cardTable_('dates').rows.filter(r => !r.get('מספר מתפלל') && r.get('מתפלל')).forEach(r => {
    const who = people.filter(p => alyKey_(p.get('שם מלא')) === alyKey_(r.get('מתפלל')));
    if (who.length === 1) r.set('מספר מתפלל', who[0].get('מספר'));
  });
}

/** העמודה "לבדיקה", בכל השורות. תיקון של התאריך או של הפרשה בגיליון מנקה את ההערה בבדיקה הבאה. מחזיר כמה שורות מחכות. */
function cardCheck_(calc) {
  let n = 0;
  cardTable_('dates').rows.forEach(r => {
    let note = '';
    if (r.get('סוג') === CARD_KIND_.yahr) note = cardHebParse_(r.get('תאריך עברי')) ? '' : CARD_NOTE_.heb;
    else if (r.get('סוג') === CARD_KIND_.bar && CARD_GUEST_.indexOf(r.get('קרבה')) < 0) {
      const birth = r.get('תאריך לידה');
      if (r.get('פרשה')) {
        if (!cardParsha_(r.get('פרשה'))) note = CARD_NOTE_.parsha;
        else if (r.get('לבדיקה') === CARD_NOTE_.calc) note = CARD_NOTE_.calc;              // נשארת עד שמוחקים אותה ביד
      } else if (!cardBirth_(birth)) note = birth ? CARD_NOTE_.birth : r.get('קרבה') === 'חתן' ? '' : CARD_NOTE_.noParsha;   // על חתן מספיק השם
      else if (calc[birth]) { r.set('פרשה', calc[birth]); note = CARD_NOTE_.calc; }
      else note = calc[birth] === '' ? CARD_NOTE_.holiday : CARD_NOTE_.later;
    }
    // הערה שכתבו ביד בעמודה הזו לא נמחקת
    const mine = !r.get('לבדיקה') || Object.keys(CARD_NOTE_).some(k => CARD_NOTE_[k] === r.get('לבדיקה'));
    if (mine) r.set('לבדיקה', note);
    if (r.get('לבדיקה')) n++;
  });
  return n;
}

// ---------- פרשות ----------

const CARD_PARSHIYOT_ = ('בראשית,נח,לך לך,וירא,חיי שרה,תולדות,ויצא,וישלח,וישב,מקץ,ויגש,ויחי,שמות,וארא,בא,בשלח,יתרו,משפטים,תרומה,תצוה,כי תשא,' +
  'ויקהל,פקודי,ויקרא,צו,שמיני,תזריע,מצורע,אחרי מות,קדושים,אמור,בהר,בחוקותי,במדבר,נשא,בהעלותך,שלח,קרח,חקת,בלק,פינחס,מטות,מסעי,' +
  'דברים,ואתחנן,עקב,ראה,שופטים,כי תצא,כי תבוא,נצבים,וילך,האזינו,וזאת הברכה,' +
  'ויקהל פקודי,תזריע מצורע,אחרי מות קדושים,בהר בחוקותי,חקת בלק,מטות מסעי,נצבים וילך').split(',');
// כתיבים שההשוואה של alyParsha_ לא תופסת
const CARD_PARSHA_ALIAS_ = { 'שלח לך': 'שלח', 'אחרי': 'אחרי מות', 'תצווה': 'תצוה', 'פנחס': 'פינחס', 'אחרי קדושים': 'אחרי מות קדושים', 'ברכה': 'וזאת הברכה' };

/** "פרשת חוקת" -> "חקת". '' = אין פרשה כזו. */
function cardParsha_(text) {
  const t = String(text || '').replace(/[\u05BE\-–]/g, ' ').replace(/(^|\s)(?:ב?פרשת|פרשה|שבת)(?=\s|$)/g, ' '), key = alyParsha_(t);
  if (!key) return '';
  const alias = Object.keys(CARD_PARSHA_ALIAS_).find(k => alyParsha_(k) === key);
  return alias ? CARD_PARSHA_ALIAS_[alias] : CARD_PARSHIYOT_.find(p => alyParsha_(p) === key) || '';
}
function cardUnknown_(text) { return /^(?:אני )?(?:(?:לא|אין)(?: |$).*|[^\u05D0-\u05EAa-zA-Z]*)$/.test(String(text || '').trim()); }

/**
 * פרשת השבת של בר המצווה לפי תאריך הלידה העברי: יום ההולדת העברי ה-13, והשבת שבו או מיד אחריו. '' = שבת של חג, null = אין תשובה מ-Hebcal.
 * לא כולם חגגו בשבת הזו, ומי שמילא תאריך לועזי אולי נולד אחרי השקיעה. בגלל זה השורה מסומנת "לבדיקה".
 */
function cardBar_(h) {
  const day = hebNth_(h, 13), shabbat = alyAddDays_(day, 6 - alyDow_(day));
  const items = reqHebcal_(shabbat, shabbat);
  return items ? cardParsha_(reqLabelOf_(items, shabbat)) : null;
}

// ---------- המועדים לקראת שבת אחת (הסיכום לגבאים ב-requests.gs) ----------

const CARD_DAYS_ = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי'];

/**
 * המתפללים שיש להם מועד לקראת השבת: [{ name, minyan, phone, lines, last }], לפי הסדר בלשונית "תאריכים".
 * יארצייט: חל בשבת עצמה או בששת הימים שאחריה. שבת בר מצווה: הפרשה של השבת, בכל שנה מגיל 13.
 * label ריק = שם השבת לא ידוע, ואז רק יארצייטים. לא יוצר לשוניות ולא כותב כלום.
 */
function cardDue_(shabbatYmd, label) {
  if (!cardReady_()) return [];
  const people = cardTable_('people').rows, parts = cardParts_(cardParsha_(label)), out = [];
  const week = Array.from({ length: 7 }, (_, i) => alyAddDays_(shabbatYmd, i));
  let olim = null;
  cardTable_('dates').rows.forEach(r => {
    const line = r.get('סוג') === CARD_KIND_.yahr ? cardYahrLine_(r, week) : r.get('סוג') === CARD_KIND_.bar ? cardBarLine_(r, shabbatYmd, parts) : '';
    if (!line) return;
    const id = r.get('מספר מתפלל'), p = id ? people.find(x => x.get('מספר') === id) : null;
    const name = (p && p.get('שם מלא')) || r.get('מתפלל') || 'בלי שם', key = p ? 'id' + id : alyKey_(name);
    let e = out.find(x => x.key === key);
    if (!e) {
      olim = olim || alyPeople_();
      out.push(e = { key, name: clean_(name, 80), minyan: p ? p.get('מניין') : '', phone: p ? p.get('טלפון') : '', lines: [], last: cardLast_(p ? [name, p.get('שם לעלייה')].concat(p.get('שמות נוספים').split(/[,\n]/)) : [name], olim) });
    }
    e.lines.push(line);
  });
  return out;
}

function cardYahrLine_(r, week) {
  const h = cardHebParse_(r.get('תאריך עברי')), i = h ? week.findIndex(ymd => cardOnDay_(h, ymd)) : -1;
  if (i < 0) return '';
  const rel = r.get('קרבה');
  return `🕯 יארצייט: ${clean_(r.get('של מי') || 'לא נכתב של מי', 80)}${rel ? ` (${clean_(rel, 40)})` : ''}, ${cardHebText_(h)}, ` +
    (i ? `יום ${CARD_DAYS_[i - 1]} ${alyShort_(week[i])}` : 'בשבת עצמה') +
    (h.m === 'אדר' && hebLeap_(hebOf_(week[i]).y) ? ". השנה מעוברת: לברר אם באדר א' או באדר ב'" : '');
}

/** האם התאריך העברי חל ביום הזה. "אדר" סתם בשנה מעוברת: בשני החודשים. ל' בחודש שהשנה אין בו 30 יום: א' בחודש שאחריו. */
function cardOnDay_(h, ymd) {
  const adar = /^אדר/, on = (d, m) => h.d === d && (h.m === m || (adar.test(h.m) && adar.test(m) && (h.m === 'אדר' || m === 'אדר')));
  const t = hebOf_(ymd);
  if (on(t.d, t.m)) return true;
  const y = t.d === 1 ? hebOf_(alyAddDays_(ymd, -1)) : null;
  return !!y && y.d === 29 && on(30, y.m);
}

/** פרשה מחוברת -> שתי הפרשות שבה. ריק -> []. */
function cardParts_(p) {
  const a = CARD_PARSHIYOT_.find(x => p.startsWith(x + ' ') && CARD_PARSHIYOT_.indexOf(p.slice(x.length + 1)) >= 0);
  return a ? [a, p.slice(a.length + 1)] : p ? [p] : [];
}

function cardBarLine_(r, shabbatYmd, parts) {
  if (CARD_GUEST_.indexOf(r.get('קרבה')) >= 0) return '';
  if (!cardParts_(cardParsha_(r.get('פרשה'))).some(p => parts.indexOf(p) >= 0)) return '';
  const birth = cardBirth_(r.get('תאריך לידה')), age = birth ? alyDaysBetween_(hebNth_(birth, 13), shabbatYmd) : 999;
  if (age < -30) return '';                              // עוד לא הגיע לבר מצווה
  const self = r.get('קרבה') === CARD_SELF_, haf = r.get('הפטרה'), young = !birth && r.get('קרבה') === 'בן';   // בלי תאריך לידה: אולי הבן עוד ילד
  const what = age <= 30 ? '🎉 חוגג עכשיו בר מצווה' : young ? '📖 שבת בר המצווה' : `📖 יום השנה לבר המצווה${self ? ' שלו' : ''}`;
  return `${what}${self ? '' : `: ${clean_(r.get('של מי'), 80)} (${clean_(r.get('קרבה'), 40)})`}, פרשת ${cardParsha_(r.get('פרשה'))}` +
    (haf ? `, הפטרה: ${clean_(haf, 80)}` : '') + (r.get('לבדיקה') === CARD_NOTE_.calc ? ' (הפרשה חושבה מתאריך הלידה ועוד לא אושרה)' : '') +
    (young ? '. אין תאריך לידה: לברר אם כבר חגג' : '');
}

/** העלייה האחרונה של מתפלל לפי השמות שבכרטיס. שם שנרשם קצת אחרת מוצג, כדי שהגבאי ישפוט. '' = אין רישום שלו. */
function cardLast_(names, olim) {
  let best = null;
  names.map(n => alyWords_(alyKey_(n))).filter(w => w.length > 1).forEach(words => {
    olim.filter(o => o.last && words.every(w => o.words.indexOf(w) >= 0)).forEach(o => {
      const same = o.words.length === words.length;
      if (!best || o.last.ymd > best.ymd || (o.last.ymd === best.ymd && same)) best = { ymd: o.last.ymd, label: o.last.label, as: same ? '' : o.name };
    });
  });
  return best ? alyTitle_(best.label, best.ymd) + (best.as ? `, נרשם "${best.as}"` : '') : '';
}

// ---------- מזל טוב מהדף השבועי: מי בעל השמחה, ובאיזה מניין הוא מתפלל ----------

const CARD_EVENT_ = 'ל(?:הולדת|אירוס\\S*|נישוא\\S*|חתונת|קראת|רגל|כבוד|הכנסת|סיום|בר|בת)(?=\\s)';
const CARD_SPLIT_RE_ = new RegExp('[,;.]|\\s(?=' + CARD_EVENT_ + ')|\\s(?=ו?ה?(?:נכדה?|נינה?|בן|בת)\\s+ל)|\\sעם\\s');   // איפה נגמרת משפחה אחת ומתחילה אחרת

/**
 * ברכות המזל טוב של השבת הזו: [{ text, minyan, note }]. minyan ריק = לא בטוח, והברכה מופיעה אצל הגבאים של כל המניינים.
 * קישור לוואטסאפ רק למי שזוהה בוודאות, לא ל"אולי".
 * רק כרטיס או הלשונית "גבאים" קובעים מניין. שם שנמצא רק ברישום העליות, או רק שם משפחה זהה, הוא רמז: מי שעלה פעם אחת במניין לא בהכרח מתפלל בו.
 */
function cardSimchot_(shabbatYmd) {
  const items = cardMazal_(shabbatYmd);
  if (!items.length) return [];
  const olim = alyPeople_(), folk = cardFolk_(olim), title = p => `${p.name}${p.minyan ? ` (${p.minyan})` : ''}`;
  const last = p => `עלה לאחרונה: ${cardLast_(p.names, olim) || 'לא מצאתי ברישום'}`;
  return items.map(text => {
    const { full, family } = cardWho_(text, folk), sure = full.filter(p => p.sure), hint = sure.length ? [] : full.length ? full : family;
    const mns = sure.map(p => p.minyan).filter((m, i, a) => a.indexOf(m) === i);
    return { text, minyan: mns.length === 1 ? mns[0] : '',
      note: sure.length ? sure.slice(0, 3).map(p => [`${title(p)}, ${last(p)}`, reqContact_(p.phone)].filter(Boolean).join('\n')).join('\n')
        : hint.length ? 'אולי: ' + hint.slice(0, 3).map(title).join(', ') : 'לא מצאתי באיזה מניין' };
  });
}

/** הברכות מהדף השבועי שבאתר, רק אם הדף הוא של השבת הזו (הועלה בששת הימים שלפניה). */
function cardMazal_(shabbatYmd) {
  const cache = CacheService.getScriptCache(), key = 'card:mz:' + shabbatYmd, hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  const r = UrlFetchApp.fetch(ALIYOT.site + '/data/shabbat.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return [];
  const j = JSON.parse(r.getContentText()), up = String(j.source_pdf || '').match(/(\d{4}-\d{2}-\d{2})/), age = up ? alyDaysBetween_(up[1], shabbatYmd) : -1;
  const raw = age >= 0 && age <= 6 && j.mazal_tov && Array.isArray(j.mazal_tov.items) ? j.mazal_tov.items : [];
  const items = raw.map(t => clean_(String(t).split('יהי רצון')[0].replace(/\s+\)/g, ')').replace(/\sל\s+/g, ' ל').replace(/[*_~`]/g, ' '), 300).replace(/[\s.]+$/, '')).filter(Boolean).slice(0, 20);
  cache.put(key, JSON.stringify(items), 600);
  return items;
}

/** כל מי שיודעים עליו משהו: כרטיסים, גבאים, ומי שעלה לתורה (sure: false). מניין ריק = משתנה או לא ידוע. */
function cardFolk_(olim) {
  const real = alyGabbaim_(), out = [];
  const add = (names, minyan, sure, phone) => {
    const p = { name: clean_(names[0], 80), names: names.filter(Boolean), minyan, sure, phone };
    p.words = p.names.map(n => alyWords_(alyKey_(n))).filter(w => w.length > 1);
    if (!p.words.length) return;
    const same = out.find(o => o.words.some(a => p.words.some(b => a[0] === b[0] && cardFamily_(a) === cardFamily_(b))));
    if (!same) out.push(p); else if (sure && same.sure && same.minyan !== minyan) same.minyan = '';     // גבאי בשני המניינים
  };
  const minyanOf = v => (real.find(g => alyKey_(g.minyan) === alyKey_(v)) || { minyan: '' }).minyan;   // "מניין א'" בכרטיס = "מניין א" בלשונית "גבאים"
  if (cardReady_()) cardTable_('people').rows.filter(r => r.get('שם מלא')).forEach(r =>
    add([r.get('שם מלא')].concat(r.get('שמות נוספים').split(/[,\n]/)), minyanOf(r.get('מניין')), true, r.get('טלפון')));
  const cards = out.length;
  real.forEach(g => { if (!out.slice(0, cards).some(o => o.words.some(a => { const b = alyWords_(alyKey_(g.name)); return a[0] === b[0] && cardFamily_(a) === cardFamily_(b); }))) add([g.name], g.minyan, true, g.phone); });
  olim.forEach(p => add([p.name], p.turns.every(t => t.minyan === p.turns[0].minyan) ? p.turns[0].minyan : '', false));
  return out;
}

/** שם המשפחה מתוך מילות השם: המילה האחרונה, או שתיים ("בן דוד", "אבו חצירא"). */
function cardFamily_(words) { const n = words.length; return words.slice(n > 2 && /^(בנ|בר|אבנ|אבו)$/.test(words[n - 2]) ? -2 : -1).join(' '); }

/** full: השם הפרטי ושם המשפחה באותה משפחה שבברכה. family: רק שם המשפחה של מי שמברכים. */
function cardWho_(text, folk) {
  const flat = s => alyKey_(String(s).replace(/[()\u05BE-]/g, ' ')), bare = w => [w, w.replace(/^ו/, ''), w.replace(/^ו?ל/, '')];
  const groups = text.split(CARD_SPLIT_RE_).map(g => [].concat(...flat(g).split(' ').map(bare)));
  const families = [].concat(...text.split(new RegExp('\\s' + CARD_EVENT_))[0].replace(/\([^)]*\)/g, ' ').replace(/\sו?ל?משפחת[וםןה]\S*/g, ' ').split(',').map(g => {
    const w = flat(g).split(' ').filter(Boolean), at = w.findIndex(x => /^ו?ל?משפחו?ת$/.test(x)), rest = w.slice(at + 1).join(' ');
    if (at >= 0 && /ות$/.test(w[at])) return rest.split(/\sו/);       // "למשפחות עברי ודנן": כמה משפחות בברכה אחת
    return [at >= 0 ? rest : w.length > 1 ? cardFamily_(w) : ''];
  })).filter(Boolean);
  const full = folk.filter(p => p.words.some(w => groups.some(g => g.indexOf(w[0]) >= 0 && cardFamily_(w).split(' ').every(x => g.indexOf(x) >= 0))));
  return { full, family: folk.filter(p => p.words.some(w => families.indexOf(cardFamily_(w)) >= 0)) };
}

// ---------- הלוח העברי (חישוב מקומי: תאריכי לידה לא נשלחים לשום שירות) ----------

const HEB_M_ = ['תשרי', 'חשוון', 'כסלו', 'טבת', 'שבט', 'אדר', "אדר א'", "אדר ב'", 'ניסן', 'אייר', 'סיוון', 'תמוז', 'אב', 'אלול'];
const hebLeap_ = y => (7 * y + 1) % 19 < 7;
function hebElapsed_(y) {
  const m = Math.floor((235 * y - 234) / 19), d = m * 29 + Math.floor((12084 + 13753 * m) / 25920);
  return (3 * (d + 1)) % 7 < 3 ? d + 1 : d;
}
/** א' בתשרי של השנה, בימים מאז 1.1.1970 */
function hebNewYear_(y) {
  const a = hebElapsed_(y - 1), b = hebElapsed_(y), c = hebElapsed_(y + 1);
  return -1373427 - 719163 + b + (c - b === 356 ? 2 : b - a === 382 ? 1 : 0);
}
/** חודשי השנה לפי הסדר: [שם, אורך] */
function hebMonths_(y) {
  const len = hebNewYear_(y + 1) - hebNewYear_(y);
  const adar = hebLeap_(y) ? [["אדר א'", 30], ["אדר ב'", 29]] : [['אדר', 29]];
  return [['תשרי', 30], ['חשוון', len % 10 === 5 ? 30 : 29], ['כסלו', len % 10 === 3 ? 29 : 30], ['טבת', 29], ['שבט', 30]]
    .concat(adar, [['ניסן', 30], ['אייר', 29], ['סיוון', 30], ['תמוז', 29], ['אב', 30], ['אלול', 29]]);
}
/** yyyy-MM-dd -> { y, m, d }, לפי היום הלועזי (לפני השקיעה) */
function hebOf_(ymd) {
  const n = Math.round(Date.parse(ymd + 'T00:00:00Z') / 86400000);
  let y = Number(ymd.slice(0, 4)) + 3761;
  while (hebNewYear_(y) > n) y--;
  let left = n - hebNewYear_(y);
  for (const [m, len] of hebMonths_(y)) { if (left < len) return { y, m, d: left + 1 }; left -= len; }
}
/** יום ההולדת העברי ה-n, כ-yyyy-MM-dd. אדר בשנה מעוברת: אדר ב'. ל' בחודש שאין בו 30 יום: א' בחודש הבא. */
function hebNth_(h, n) {
  const y = h.y + n, leap = hebLeap_(y);
  const m = leap && h.m === 'אדר' ? "אדר ב'" : !leap && /^אדר/.test(h.m) ? 'אדר' : h.m;
  let at = hebNewYear_(y);
  for (const [name, len] of hebMonths_(y)) { if (name === m) break; at += len; }
  return new Date((at + h.d - 1) * 86400000).toISOString().slice(0, 10);
}

/** התאריך קיים בלוח של אותה שנה: אדר א' רק בשנה מעוברת, ל' בחשוון רק בשנה שלמה. */
function hebValid_(h) {
  const m = Number.isInteger(h.y) && h.y > 5000 && h.y < 6000 ? hebMonths_(h.y).find(x => x[0] === h.m) : null;
  return !!m && h.d >= 1 && h.d <= m[1];
}

/** 5745 -> תשמ"ה */
function hebYearText_(y) {
  let n = y % 1000, s = '';
  [[400, 'ת'], [300, 'ש'], [200, 'ר'], [100, 'ק'], [90, 'צ'], [80, 'פ'], [70, 'ע'], [60, 'ס'], [50, 'נ'], [40, 'מ'], [30, 'ל'], [20, 'כ'], [15, 'טו'], [16, 'טז'], [10, 'י'],
    [9, 'ט'], [8, 'ח'], [7, 'ז'], [6, 'ו'], [5, 'ה'], [4, 'ד'], [3, 'ג'], [2, 'ב'], [1, 'א']]
    .forEach(([v, c]) => { while (n >= v && (c.length === 1 || n === v)) { s += c; n -= v; } });
  s = s.replace(/[כמנ]$/, c => ({ כ: 'ך', מ: 'ם', נ: 'ן' }[c]));
  return s.length > 1 ? s.slice(0, -1) + '"' + s.slice(-1) : s + "'";
}
/** תשמה, התשמה, 5745 -> 5745 (אחרי שהוסרו הגרשיים) */
function hebYearParse_(t) {
  if (/^\d+$/.test(t)) return Number(t);
  const val = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ך: 20, ל: 30, מ: 40, ם: 40, נ: 50, ן: 50, ס: 60, ע: 70, פ: 80, ף: 80, צ: 90, ץ: 90, ק: 100, ר: 200, ש: 300, ת: 400 };
  return 5000 + t.replace(/^ה(?=ת)/, '').split('').reduce((n, c) => n + (val[c] || 0), 0);
}
const cardBirthText_ = h => cardHebText_(h) + ' ' + hebYearText_(h.y);
/** תאריך לידה מהגיליון: עברי עם שנה, או לועזי -> { y, m, d }. null = חסר, בלי שנה, או לא קיים בלוח. */
function cardBirth_(text) {
  const ymd = cardYmd_(text);
  if (ymd) return hebOf_(ymd);
  const h = cardHebParse_(text);
  return h && h.y && hebValid_(h) ? h : null;
}

function cardHebText_(h) {
  const g = h.d === 15 ? 'טו' : h.d === 16 ? 'טז' : ['', 'י', 'כ', 'ל'][Math.floor(h.d / 10)] + ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'][h.d % 10];
  return (g.length > 1 ? g[0] + '"' + g[1] : g + "'") + ' ' + h.m;
}

/** "ט"ו בשבט", "15 שבט תשפ"ד", "כ"ג באדר ב'" -> { d, m }, ועם שנה גם y. null = לא מובן, או יום שלא קיים בחודש הזה. */
function cardHebParse_(text) {
  const t = String(text || '').replace(/[\u0591-\u05BD\u05BF-\u05C7]/g, '').replace(/["'`\u05F3\u05F4\u2019\u201D]/g, '').replace(/[^\u05D0-\u05EA0-9]+/g, ' ').trim();
  const m = t.match(/^(\d{1,2}|[א-ל]{1,2}|טו|טז) (?:לחודש |לחדש )?(.+)$/);
  if (!m) return null;
  const val = { א: 1, ב: 2, ג: 3, ד: 4, ה: 5, ו: 6, ז: 7, ח: 8, ט: 9, י: 10, כ: 20, ל: 30 };
  const c = m[1], d = /^\d/.test(c) ? Number(c) : c.length === 1 ? val[c] : c === 'טו' ? 15 : c === 'טז' ? 16 : val[c[0]] >= 10 && val[c[1]] < 10 ? val[c[0]] + val[c[1]] : 0;
  const yr = m[2].match(/ (ה?ת[א-ת]{1,4}|5\d{3})$/), y = yr ? { y: hebYearParse_(yr[1]) } : {};
  const name = m[2].replace(/ (?:ה?ת[א-ת]{1,4}|5\d{3})$/, '').replace(/^[בל](?=[א-ת]{2})/, '');
  const mo = [[/^תשרי$/, 'תשרי'], [/^(מר)?חשו?ון$/, 'חשוון'], [/^כסליו$|^כסלו$/, 'כסלו'], [/^טבת$/, 'טבת'], [/^שבט$/, 'שבט'], [/^אדר$/, 'אדר'],
    [/^אדר (א|ראשון)$/, "אדר א'"], [/^אדר (ב|שני)$/, "אדר ב'"], [/^ניסן$/, 'ניסן'], [/^איי?ר$/, 'אייר'], [/^סיוו?ן$/, 'סיוון'], [/^תמוז$/, 'תמוז'],
    [/^(מנחם )?אב$/, 'אב'], [/^אלול$/, 'אלול']].find(([re]) => re.test(name));
  if (!mo || d < 1 || d > 30) return null;
  return d === 30 && ['טבת', 'אדר', "אדר ב'", 'אייר', 'תמוז', 'אלול'].indexOf(mo[1]) >= 0 ? null : Object.assign({ d, m: mo[1] }, y);
}

/**
 * בקשות לעליות: חבר קהילה כותב לבוט לקראת שמחה או יארצייט, עונה על כמה שאלות, והגבאים מקבלים סיכום לפני השבת.
 *
 * קובץ נוסף באותו פרויקט Apps Script של מערך החסד (File > + > Script, בשם requests), לצד aliyot.gs שהוא נשען עליו:
 * אותו גיליון פרטי של העליות (לשונית "בקשות" נוצרת לבד בבקשה הראשונה), אותה לשונית "גבאים", אותו שעון (aliyotTick).
 * אין Script property חדש, אין כתובת חדשה ואין סוד חדש ב-Worker. בלי ALIYOT_SHEET_ID הקובץ הזה לא עושה כלום.
 * בקוד הזה אין שמות, אין מספרים ואין מפתחות: הבקשות נשמרות רק בגיליון הפרטי.
 *
 * מה מגיע לכאן מה-Worker: כפתור שהמזהה שלו מתחיל ב-"r:", הודעה קצרה עם המילה "עלייה" (או שמתחילה ב"יארצייט" / "אזכרה"),
 * וכל הודעה ממי שנמצא באמצע בקשה (ה-Worker מקבל את החתימות שלהם יחד עם רשימת הרכזים והגבאים).
 *
 * הזרימה של המבקש/ת:
 *   "עלייה" -> שמחה / יארצייט / סיבה אחרת -> לאיזו שבת (רשימה, או תאריך בכתב) -> באיזה מניין -> שם מלא
 *   -> שמות העולים, שם בכל שורה -> פרטים -> סיכום לבדיקה -> "לשלוח לגבאי". רק אז נכתבת שורה בלשונית "בקשות"
 *   "עלייה ביטול 12" מבטל בקשה. "ביטול" באמצע עוצר בלי לשמור
 *
 * הגבאים:
 *   ביום חמישי בערב שלפני השבת (ואחר כך עד יום שישי, כשעה וחצי לפני הדלקת נרות) תבנית aliyot_requests_update לכל גבאי של המניין,
 *   עם כמה בקשות יש והכפתור "הצגת הבקשות". בקשה או ביטול שמגיעים אחרי הסיכום יוצאים בעדכון נוסף.
 *   לאותה הודעה נכנסים גם המועדים מכרטיסי המתפללים (cardDue_ ב-cards.gs): פעם אחת לכל שבת ומניין.
 *   גבאי יכול לכתוב "בקשות" בכל זמן ולראות את כל הבקשות לשבתות הקרובות במניין שלו
 */

const REQ = {
  tpl: 'aliyot_requests_update',
  tab: ['בקשות', ['מספר', 'נפתחה', 'שבת', 'פרשה', 'מניין', 'סוג', 'מבקש/ת', 'טלפון', 'עולים', 'פרטים', 'סטטוס', 'דווח לגבאים', 'עודכן']],
  kinds: { simcha: 'שמחה', yahr: 'יארצייט', other: 'סיבה אחרת' },
  anyMinyan: 'עוד לא ידוע',   // מי שלא יודע באיזה מניין: הבקשה מגיעה לגבאים של כל המניינים
  weeks: 8,                   // כמה שבתות ברשימה. שבת מאוחרת יותר: כותבים תאריך
  maxAheadDays: 400,
  summaryDaysBefore: 2,       // הסיכום הראשון יוצא יומיים לפני השבת (יום חמישי)...
  summaryTime: '20:00',       // ...מהשעה הזו
  erevUntil: '15:00',         // כשיום שישי הוא יום טוב: הסיכום יוצא בערב החג, עד השעה הזו
  beforeCandles: 90,          // יום שישי: עד כמה דקות לפני הדלקת הנרות שבדף השבועי עוד שולחים לגבאים
  fridayFallback: '13:00',    // כשאין דף שבועי עדכני
  maxOlim: 8,
  maxName: 60,
  maxWho: 40,
  maxDetails: 300,
  maxCard: 1000,              // סיכום ארוך מזה נשלח כהודעה נפרדת לפני הכפתורים (גוף של הודעה עם כפתורים מוגבל ל-1024 תווים)
  maxOpen: 5,                 // בקשות פתוחות למספר אחד
  stateTtl: 1800,             // חצי שעה בלי תשובה: הבקשה שבאמצע נשכחת, והודעות חוזרות לבוט המידע
};

const REQ_ST_ = { open: 'פתוחה', cancelled: 'בוטלה' };
const REQ_COL_ = { status: 11, seen: 12, updated: 13 };
const REQ_ACT_ = 'r:';
const REQ_RE_ = /(^| )[ובהלמשכ]{0,2}(עליה|עלייה)( |$)|^(יארצייט|יורצייט|יארציט|אזכרה)( |$)/;   // אותו ביטוי כמו ב-Worker
const REQ_AGAIN_RE_ = /^(עליה|עלייה)$/;
const REQ_CANCEL_RE_ = /^(?:עליה|עלייה) (?:ביטול|בטל|לבטל) (\d+)$/;
const REQ_LIST_RE_ = /^בקשות( |$)/;
const REQ_HINT_ = 'כדי להתחיל בקשה חדשה כתבו: עלייה';

// ---------- כניסה: הודעה אחת מה-Worker ----------

/** true = ההודעה שייכת לבקשות העליות וטופלה כאן. */
function reqMessage_(m) {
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
    if (!action.startsWith(REQ_ACT_)) return false;
    reqAction_(from, action.slice(REQ_ACT_.length));
    return true;
  }
  const st = reqState_(from);
  if (!text) {                                          // תמונה, הקלטה: רק מי שבאמצע בקשה מקבל תשובה מכאן
    if (!st) return false;
    reply_(from, 'כאן אני קורא רק הודעות טקסט. אפשר להמשיך, או לכתוב "ביטול".');
    return true;
  }
  const t = reqNorm_(text);
  if (REQ_LIST_RE_.test(t) && alyMine_(from).length) { alyLog_(from, 'פקודה: בקשות', 'הרשימה של כל השבתות'); reqShowAll_(from); return true; }   // "בקשות" מגבאי
  const cm = t.match(REQ_CANCEL_RE_);
  if (cm) { reqCancel_(from, cm[1]); return true; }
  if (st) return reqStep_(from, st, text, t);
  if (!reqAsks_(t) || getState_(from)) return false;    // רכז/ת באמצע פתיחת קריאה: הטקסט שלו שייך לחסד
  reqStart_(from);
  return true;
}

/** בלי ניקוד, גרשיים וסימני פיסוק, כדי ש"עלייה, בבקשה" ו"עלייה!" ייקראו אותו דבר. */
function reqNorm_(s) {
  return String(s || '').toLowerCase().replace(/[\u0591-\u05C7]/g, '').replace(/["'`\u05F3\u05F4]/g, '')
    .replace(/[^\u05D0-\u05EAa-z0-9]+/g, ' ').trim();
}
function reqAsks_(t) { return t.split(' ').length <= 8 && REQ_RE_.test(t); }

/** טקסט שמשתמש כתב ונכנס לגיליון: בלי סימן בהתחלה שהגיליון היה קורא כנוסחה. */
function reqSafe_(s, max) { return clean_(String(s || '').replace(/^[\s=+@\-]+/, ''), max); }

// כל לחיצה נרשמת ביומן, עם מי שלחץ: גבאי שפתח את הסיכום, ומתפלל בכל שלב של הבקשה (כך רואים איפה מי שהפסיק באמצע נעצר)
const REQ_BTN_ = { show: 'הצגת הבקשות', start: 'בקשה חדשה', k: 'סוג האירוע', d: 'בחירת שבת', m: 'בחירת מניין', send: 'לשלוח את הבקשה', redo: 'להתחיל מחדש', abort: 'ביטול' };
/** השם ליומן: גבאי מהלשונית "גבאים", ומתפלל באמצע בקשה לפי השם שכתב. */
function reqLogName_(from, st) { return alyLogName_(from) || (st && st.who) || ''; }

function reqAction_(from, action) {
  const i = action.indexOf(':');
  const kind = i < 0 ? action : action.slice(0, i), arg = i < 0 ? '' : action.slice(i + 1);
  const st = reqState_(from);
  alyLog_(from, 'לחיצה: ' + (REQ_BTN_[kind] || 'כפתור לא מוכר'), kind === 'k' ? (REQ.kinds[arg] || '') : kind === 'show' || kind === 'd' ? (arg === 'other' ? 'תאריך אחר' : `שבת ${arg}`) : '',
    reqLogName_(from, st));
  if (kind === 'show') return reqShow_(from, arg);
  if (kind === 'start') return reqStart_(from);
  if (!st) return reply_(from, 'הבקשה הזו כבר לא פתוחה: היא נשלחה, בוטלה, או שעבר זמן רב. ' + REQ_HINT_);
  switch (kind) {
    case 'k': if (!REQ.kinds[arg]) break; st.kind = arg; return reqAskDate_(from, st, '');
    case 'd': return st.kind ? reqPickDate_(from, st, arg) : reqStart_(from);
    case 'm': return st.ymd ? reqPickMinyan_(from, st, arg) : reqStart_(from);
    case 'send': return reqSave_(from);
    case 'redo': return reqStart_(from);
    case 'abort': reqClearState_(from); alyLog_(from, 'בקשת עלייה בוטלה באמצע', `בשלב: ${st.step}`, reqLogName_(from, st)); return reply_(from, 'בוטל, הבקשה לא נשלחה.');
  }
  return reqStart_(from);
}

// ---------- הבקשה, שלב אחר שלב ----------

function reqStart_(from) {
  const today = alyParts_(alyNow_()).ymd;
  const mine = reqRows_().filter(r => r.phone === from && r.status === REQ_ST_.open && r.ymd >= today);
  const open = !mine.length ? '' : '\n\nהבקשות הפתוחות שלך:\n' +
    mine.map(r => `• ${r.id} · ${reqWhen_(r.label, r.ymd)} · ${r.kind}`).join('\n') + `\nלביטול: עלייה ביטול ${mine[0].id}`;
  if (mine.length >= REQ.maxOpen) {
    reqClearState_(from);
    return reply_(from, `יש לך כבר ${mine.length} בקשות פתוחות, וזה המספר הגדול ביותר. לבקשה נוספת אפשר לפנות לגבאי.` + open);
  }
  const who = reqKnownName_(from);
  reqPutState_(from, { step: 'kind', who });
  alyLog_(from, 'התחלת בקשת עלייה', '', who);
  return buttons_(from, '*בקשת עלייה לתורה*\nלקראת שמחה או יארצייט אפשר לבקש כאן עלייה. הבקשה נרשמת ומועברת לגבאי לפני השבת.' +
    open + '\n\nמה האירוע?', Object.keys(REQ.kinds).map(k => [REQ_ACT_ + 'k:' + k, REQ.kinds[k]]));
}

/** מי שכבר רשום בשמו המלא (גבאי, רכז/ת) לא נשאל שוב לשמו. */
function reqKnownName_(from) {
  const g = alyMine_(from)[0];
  if (g && g.name) return g.name;
  try { const c = findCoordinator_(from); return c && c.name !== 'רכז/ת' ? c.name : ''; } catch (e) { return ''; }
}

function reqAskDate_(from, st, head) {
  const list = reqUpcoming_(alyParts_(alyNow_()));
  st.step = 'date';
  reqPutState_(from, st);
  const rows = list.map(s => {
    const short = alyShort_(s.ymd), name = s.label === short ? '' : s.label.replace(/^פרשת\s+/, '');
    const row = { id: REQ_ACT_ + 'd:' + s.ymd, title: clean_(name ? `${short} · ${name}` : `שבת ${short}`, 24) };
    if (name) row.description = clean_(s.label, 72);
    return row;
  });
  rows.push({ id: REQ_ACT_ + 'd:other', title: 'תאריך אחר', description: 'שבת מאוחרת יותר' });
  const r = waSend_(from, { type: 'interactive', interactive: { type: 'list',
    body: { text: head + 'לאיזו שבת הבקשה?\nבחרו מהרשימה, או כתבו את התאריך של השבת (למשל 26.12).' },
    action: { button: 'בחירת שבת', sections: [{ title: 'שבתות', rows }] } } });
  if (r.ok) return r;
  return reply_(from, head + 'לאיזו שבת הבקשה? כתבו את התאריך של השבת, למשל 26.12');   // הרשימה לא נשלחה: ממשיכים בכתב
}

function reqPickDate_(from, st, arg) {
  if (arg === 'other') return reply_(from, 'כתבו את התאריך של השבת, למשל 14.3');
  return reqSetDate_(from, st, arg);
}

function reqSetDate_(from, st, ymd) {
  if (!reqOpen_(ymd, alyParts_(alyNow_()))) return reqAskDate_(from, st, 'השבת הזו כבר עברה, או שכבר מאוחר מדי לבקש לקראתה.\n\n');
  const cal = alyCalendar_(ymd);
  st.ymd = ymd; st.label = cal ? cal.label : alyShort_(ymd);
  return reqAskMinyan_(from, st);
}

/** תאריך בכתב. לא שבת: מציעים את השבת שלפניו ואת השבת שאחריו. false = זה לא תאריך, ובוט המידע עונה. */
function reqDateText_(from, st, text) {
  const p = alyParts_(alyNow_()), ymd = reqParseDate_(text, p);
  if (ymd === null) return false;
  if (!ymd) { reply_(from, 'לא הצלחתי לקרוא את התאריך. כתבו יום וחודש, למשל 26.12'); return true; }
  if (alyDow_(ymd) === 6) { reqSetDate_(from, st, ymd); return true; }
  const before = alyAddDays_(ymd, -((alyDow_(ymd) + 1) % 7)), after = alyAddDays_(before, 7);
  const btns = [before, after].filter(s => reqOpen_(s, p)).map(s => [REQ_ACT_ + 'd:' + s, 'שבת ' + alyShort_(s)]);
  if (!btns.length) { reply_(from, 'התאריך הזה כבר עבר, או שהוא רחוק מדי (אפשר לבקש עד כשנה מראש). כתבו תאריך אחר.'); return true; }
  buttons_(from, `${alyShort_(ymd)} אינו שבת. לאיזו שבת הבקשה?`, btns);
  return true;
}

/** "26.12", "26/12/27": yyyy-MM-dd. null = אין תאריך בטקסט, '' = תאריך שלא קיים. בלי שנה: הפעם הבאה שהתאריך הזה מגיע. */
function reqParseDate_(text, p) {
  const m = String(text || '').match(/(\d{1,2})\s*[./\-]\s*(\d{1,2})(?:\s*[./\-]\s*(\d{2,4}))?/);
  if (!m) return null;
  const pad = n => String(n).padStart(2, '0');
  const mk = y => `${y}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  const real = s => { const d = new Date(s + 'T00:00:00Z'); return !isNaN(d) && d.toISOString().slice(0, 10) === s; };
  let y = m[3] ? Number(m[3]) : Number(p.ymd.slice(0, 4));
  if (m[3] && y < 100) y += 2000;
  if (m[3]) return real(mk(y)) ? mk(y) : '';
  if (real(mk(y)) && mk(y) > p.ymd) return mk(y);
  return real(mk(y + 1)) ? mk(y + 1) : '';
}

function reqAskMinyan_(from, st) {
  const all = alyGabbaim_().map(g => g.minyan).filter((mn, i, a) => a.indexOf(mn) === i);
  if (all.length <= 1) { st.minyan = all[0] || REQ.anyMinyan; return reqAfterMinyan_(from, st); }
  st.minyanim = all.slice(0, all.length > 3 ? 2 : 3);
  st.step = 'minyan';
  reqPutState_(from, st);
  const btns = st.minyanim.map((mn, i) => [REQ_ACT_ + 'm:' + i, clean_(mn, 20)]);
  if (btns.length < 3) btns.push([REQ_ACT_ + 'm:any', REQ.anyMinyan]);
  return buttons_(from, `${reqWhen_(st.label, st.ymd)}.\nבאיזה מניין?`, btns);
}

function reqPickMinyan_(from, st, arg) {
  const mn = arg === 'any' ? REQ.anyMinyan : (st.minyanim || [])[Number(arg)];
  if (!mn) return reqAskMinyan_(from, st);
  st.minyan = mn;
  return reqAfterMinyan_(from, st);
}

function reqAfterMinyan_(from, st) {
  if (st.who) return reqAskOlim_(from, st);
  st.step = 'who';
  reqPutState_(from, st);
  return reply_(from, 'מה שמך המלא? כך הגבאי ידע עם מי לתאם.\n\nלעצירה: ביטול');
}

function reqAskOlim_(from, st) {
  st.step = 'olim';
  reqPutState_(from, st);
  return reply_(from, 'מי מבקש לעלות לתורה?\nכתבו את השם לעלייה, שם ושם האב, למשל: יעקב בן אברהם.\n' +
    'כמה עולים: שם בכל שורה. כהן או לוי: כדאי לציין ליד השם.\n\nלעצירה: ביטול');
}

const REQ_ASK_ = {
  simcha: 'מה השמחה? למשל: בר מצווה של נועם, שבת חתן, הולדת בת.\nאפשר להוסיף בקשה מיוחדת, למשל מפטיר.',
  yahr: 'יארצייט של מי, ובאיזה תאריך? למשל: אבי, יעקב בן אברהם, כ"ג בטבת.',
  other: 'מה הסיבה לבקשה? אפשר להוסיף כל פרט שיעזור לגבאי.',
};

/** הודעת טקסט ממי שבאמצע בקשה. false = ההודעה לא שייכת לבקשה, והיא ממשיכה לחסד או לבוט המידע. */
function reqStep_(from, st, text, t) {
  if (ALY_STOP_RE_.test(t)) { reqClearState_(from); alyLog_(from, 'בקשת עלייה בוטלה באמצע', `בשלב: ${st.step}`, reqLogName_(from, st)); reply_(from, 'בוטל, הבקשה לא נשלחה. ' + REQ_HINT_); return true; }
  if (REQ_AGAIN_RE_.test(t)) { reqStart_(from); return true; }
  if (HESED_RE_.test(t) || LEAVE_RE_.test(t)) return false;
  switch (st.step) {
    case 'kind': case 'minyan': return false;           // שלב של כפתורים: שאלה אחרת נענית כרגיל, והכפתורים עדיין עובדים
    case 'date': return reqDateText_(from, st, text);
    case 'who': {
      const who = reqSafe_(text, REQ.maxWho);
      if (who.length < 2) { reply_(from, 'כתבו שם מלא, למשל: יעקב כהן'); return true; }
      st.who = who;
      reqAskOlim_(from, st);
      return true;
    }
    case 'olim': {
      const olim = String(text).split(/\r?\n/).map(l => reqSafe_(l.replace(/^\s*\d{1,2}[.)]\s*/, ''), REQ.maxName)).filter(Boolean);
      if (!olim.length) { reply_(from, 'לא מצאתי שם. כתבו את השם לעלייה, שם בכל שורה.'); return true; }
      if (olim.length > REQ.maxOlim) { reply_(from, `אפשר לבקש עד ${REQ.maxOlim} עולים בבקשה אחת. לקבוצה גדולה יותר כדאי לדבר עם הגבאי.`); return true; }
      st.olim = olim; st.step = 'details';
      reqPutState_(from, st);
      reply_(from, REQ_ASK_[st.kind] || REQ_ASK_.other);
      return true;
    }
    case 'details': {
      const details = reqSafe_(text, REQ.maxDetails);
      if (!details) { reply_(from, REQ_ASK_[st.kind] || REQ_ASK_.other); return true; }
      st.details = details; st.step = 'confirm';
      reqPutState_(from, st);
      reqConfirm_(from, st, '');
      return true;
    }
  }
  reqConfirm_(from, st, 'כדי לסיים בחרו באחד הכפתורים. לעצירה: ביטול\n\n');
  return true;
}

function reqConfirm_(from, st, head) {
  const card = head + '*לבדיקה לפני שליחה*\n' + reqCard_({ kind: REQ.kinds[st.kind], label: st.label, ymd: st.ymd, minyan: st.minyan,
    details: st.details, olim: st.olim, name: st.who, phone: from });
  const btns = [[REQ_ACT_ + 'send', 'לשלוח לגבאי'], [REQ_ACT_ + 'redo', 'להתחיל מחדש'], [REQ_ACT_ + 'abort', 'ביטול']];
  if (card.length <= REQ.maxCard) return buttons_(from, card, btns);
  reply_(from, card);
  return buttons_(from, 'לשלוח את הבקשה לגבאי?', btns);
}

/** בקשה אחת כטקסט: למבקש/ת לפני השליחה, ולגבאי ברשימה. */
function reqCard_(r) {
  return `${r.kind} · ${reqWhen_(r.label, r.ymd)}\n${r.minyan === REQ.anyMinyan ? 'מניין: ' + r.minyan : r.minyan}\n${r.details}\n\n` +
    'עולים:\n' + r.olim.map(o => '• ' + o).join('\n') + `\n\nמבקש/ת: ${r.name}, ${disp_(r.phone)}`;
}

/** שורת קשר לגבאי: קישור שפותח שיחת וואטסאפ. קו נייח ישראלי: המספר בלבד. אין מספר תקין: ''. */
function reqContact_(phone) {
  const p = phoneKey_(phone);
  if (!/^\d{9,15}$/.test(p)) return '';
  if (!p.startsWith('972')) return `💬 https://wa.me/${p}`;
  return /^9725\d{8}$/.test(p) ? `💬 https://wa.me/${p}` : `☎️ ${disp_(p)}`;
}

function reqWhen_(label, ymd) { const short = alyShort_(ymd); return !label || label === short ? `שבת ${short}` : `שבת ${label} (${short})`; }

function reqSave_(from) {
  let st, id = '', outcome;
  const p = alyParts_(alyNow_());
  const pre = reqState_(from);
  const open = !!pre && pre.step === 'confirm' && reqOpen_(pre.ymd, p);   // קריאות לרשת לפני הנעילה, לא בתוכה
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    st = reqState_(from);
    if (!st || st.step !== 'confirm') outcome = 'none';
    else if (!open) outcome = 'closed';
    else {
      reqDropState_(from);                              // לחיצה כפולה על "לשלוח" לא תרשום פעמיים
      const now = alyNow_();
      id = String(reqRows_().reduce((mx, r) => Math.max(mx, Number(r.id) || 0), 0) + 1);
      reqTab_().appendRow([Number(id), now, st.ymd, st.label, st.minyan, REQ.kinds[st.kind], st.who, from, st.olim.join('\n'), st.details,
        REQ_ST_.open, '', now]);
      outcome = 'saved';
    }
  } finally { lock.releaseLock(); }
  if (outcome === 'none') return reply_(from, 'אין בקשה שמחכה לשליחה. ' + REQ_HINT_);
  if (outcome === 'closed') return reqAskDate_(from, st, 'בינתיים כבר מאוחר מדי לבקש לקראת השבת הזו.\n\n');
  reqMark_(from, false);
  alyLog_(from, `בקשת עלייה ${id}`, `שבת ${st.ymd}, ${st.minyan}, ${st.olim.length} עולים`, st.who);
  return reply_(from, `הבקשה נרשמה ✅ (מספר ${id})\n${reqWhen_(st.label, st.ymd)}${st.minyan === REQ.anyMinyan ? '' : ', ' + st.minyan}.\n\n` +
    `היא תועבר ${st.minyan === REQ.anyMinyan ? 'לגבאים' : 'לגבאי'} לקראת השבת. חלוקת העליות בידי הגבאי, ואם תהיה שאלה הוא יחזור אליך.\n\n` +
    `לביטול: עלייה ביטול ${id}`);
}

function reqCancel_(from, id) {
  let row;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    row = reqRows_().find(r => r.id === String(Number(id)) && r.phone === from && r.status === REQ_ST_.open);
    if (row) { reqSet_(row, 'status', REQ_ST_.cancelled); reqSet_(row, 'updated', alyNow_()); }
  } finally { lock.releaseLock(); }
  if (!row) return reply_(from, `לא מצאתי בקשה פתוחה מספר ${id} על שמך. כדי לראות את הבקשות שלך כתבו: עלייה`);
  alyLog_(from, `בקשת עלייה ${row.id} בוטלה`, `שבת ${row.ymd}`, row.name);
  if (row.seen !== REQ_ST_.open) return reply_(from, `בקשה ${row.id} בוטלה.`);
  const p = alyParts_(alyNow_());
  const inTime = `${p.ymd} ${p.hm}` < reqLastCall_(row.ymd, reqCal_(row.ymd));
  return reply_(from, `בקשה ${row.id} בוטלה. ` + (inTime ? 'הגבאי יקבל עדכון.'
    : 'הגבאי כבר קיבל אותה, ועדכון נוסף כבר לא יישלח לפני השבת. כדאי להודיע לו ישירות.'));
}

// ---------- איזו שבת, ועד מתי אפשר לבקש ----------

/** השבת הבאה. בשבת עצמה: השבת שאחריה. */
function reqNextShabbat_(p) { return alyAddDays_(p.ymd, ((6 - p.dow + 7) % 7) || 7); }

/** השבתות שברשימה, עם שם הפרשה כשיש תשובה מ-Hebcal. שבת שכבר מאוחר מדי לבקש לקראתה לא מופיעה. */
function reqUpcoming_(p) {
  let first = reqNextShabbat_(p);
  if (!reqOpen_(first, p)) first = alyAddDays_(first, 7);
  const days = Array.from({ length: REQ.weeks }, (_, i) => alyAddDays_(first, 7 * i));
  const items = reqHebcal_(days[0], days[days.length - 1]) || [];
  return days.map(ymd => ({ ymd, label: reqLabelOf_(items, ymd) || alyShort_(ymd) }));
}

/** true = אפשר עוד לבקש עלייה לשבת הזו: היא בעתיד, והגבאים עוד יקבלו הודעה לפניה. */
function reqOpen_(ymd, p) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd)) || alyDow_(ymd) !== 6) return false;
  const d = alyDaysBetween_(p.ymd, ymd);
  if (d < 1 || d > REQ.maxAheadDays) return false;
  if (d > 5) return true;
  return `${p.ymd} ${p.hm}` < reqLastCall_(ymd, reqCal_(ymd));
}

/**
 * הרגע האחרון ("yyyy-MM-dd HH:mm") שבו עוד שולחים לגבאים לפני השבת: יום שישי, כשעה וחצי לפני הדלקת נרות.
 * כשיום שישי הוא יום טוב: ערב החג עד 15:00 (ראש השנה בחמישי ושישי: יום רביעי).
 */
function reqLastCall_(shabbatYmd, cal) {
  const holy = ymd => !!cal && cal.yomtov.indexOf(ymd) >= 0;
  const fri = alyAddDays_(shabbatYmd, -1);
  if (!holy(fri)) return fri + ' ' + reqCutoff_(shabbatYmd);
  let back = 2;
  while (back < 5 && holy(alyAddDays_(shabbatYmd, -back))) back++;
  return alyAddDays_(shabbatYmd, -back) + ' ' + REQ.erevUntil;
}

/** מתי יוצא הסיכום הראשון: יום חמישי בערב. כשהרגע האחרון מוקדם מזה (יום טוב), מהבוקר של אותו יום. */
function reqFirstCall_(shabbatYmd, last) {
  const usual = alyAddDays_(shabbatYmd, -REQ.summaryDaysBefore) + ' ' + REQ.summaryTime;
  return usual < last ? usual : last.slice(0, 10) + ' ' + ALIYOT.earliest;
}

/** true = מותר לשלוח עכשיו לגבאים. בלי תשובה מ-Hebcal לא שולחים (אולי יום טוב), והבדיקה הבאה תנסה שוב. */
function reqMaySend_(p, shabbatYmd, cal) {
  if (!cal) return false;
  const now = `${p.ymd} ${p.hm}`, holy = ymd => cal.yomtov.indexOf(ymd) >= 0;
  // שבוע רגיל, לפני יום חמישי בערב: אין מה לבדוק את שעת הדלקת הנרות באתר
  if (!holy(alyAddDays_(shabbatYmd, -1)) && now < alyAddDays_(shabbatYmd, -REQ.summaryDaysBefore) + ' ' + REQ.summaryTime) return false;
  const last = reqLastCall_(shabbatYmd, cal);
  if (now < reqFirstCall_(shabbatYmd, last) || now >= last) return false;
  if (holy(p.ymd)) return !holy(alyAddDays_(p.ymd, 1)) && p.hm >= ALIYOT.fallbackTime;   // יום טוב: רק במוצאי החג
  return true;
}

/** יום שישי: השעה שעד אליה שולחים. הדלקת הנרות מהדף השבועי שבאתר פחות שעה וחצי, או 13:00 אם הדף לא של השבוע הזה. */
function reqCutoff_(shabbatYmd) {
  const cache = CacheService.getScriptCache(), key = 'req:cut:' + shabbatYmd;
  const hit = cache.get(key);
  if (hit) return hit;
  let out = REQ.fridayFallback;
  try {
    const r = UrlFetchApp.fetch(ALIYOT.site + '/data/shabbat.json', { muteHttpExceptions: true });
    if (r.getResponseCode() === 200) {
      const j = JSON.parse(r.getContentText());
      const up = String(j.source_pdf || '').match(/(\d{4}-\d{2}-\d{2})/);
      const age = up ? alyDaysBetween_(up[1], shabbatYmd) : -1;
      const m = String(j.candles || '').match(/^(\d{1,2}):(\d{2})$/);
      const mins = m ? Number(m[1]) * 60 + Number(m[2]) - REQ.beforeCandles : 0;
      if (age >= 0 && age <= 7 && mins >= 12 * 60 && mins <= 19 * 60) {                // שעה הגיונית להדלקת נרות
        out = String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0');
      }
    }
  } catch (e) { /* נשארים עם ברירת המחדל */ }
  cache.put(key, out, 600);
  return out;
}

/** מ-Hebcal, לטווח תאריכים: פרשות וחגים בלבד. null = אין תשובה. */
function reqHebcal_(start, end) {
  const cache = CacheService.getScriptCache(), key = `req:hc:${start}:${end}`;
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  try {
    const r = UrlFetchApp.fetch(`https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&s=on&i=on&leyning=off&start=${start}&end=${end}`,
      { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return null;
    const items = JSON.parse(r.getContentText()).items;
    if (!Array.isArray(items)) return null;
    const slim = items.filter(it => it.category === 'parashat' || it.category === 'holiday')
      .map(it => ({ d: String(it.date || '').slice(0, 10), c: it.category, h: clean_(it.hebrew, 60), y: it.yomtov === true }));
    cache.put(key, JSON.stringify(slim), 21600);
    return slim;
  } catch (e) { return null; }
}
function reqLabelOf_(items, ymd) {
  const on = items.filter(it => it.d === ymd);
  const hit = on.find(it => it.c === 'parashat') || on.find(it => it.c === 'holiday');
  return hit ? hit.h : '';
}

/** שם השבת, והימים שהם יום טוב מיום שלישי שלפניה. null = אין תשובה מ-Hebcal. */
function reqCal_(shabbatYmd) {
  const items = reqHebcal_(alyAddDays_(shabbatYmd, -4), shabbatYmd);
  if (!items) return null;
  return { label: reqLabelOf_(items, shabbatYmd) || alyShort_(shabbatYmd), yomtov: items.filter(it => it.y).map(it => it.d) };
}

// ---------- השעון: הסיכום לגבאים (נקרא מ-aliyotTick, כל 10 דקות) ----------

function reqTick_(now) {
  const p = alyParts_(now), sh = reqNextShabbat_(p);
  if (alyDaysBetween_(p.ymd, sh) > 3) return 'outside';     // לפני יום רביעי אין מה לשלוח (רביעי: רק כשחמישי ושישי הם יום טוב)
  if (p.hm < ALIYOT.earliest || p.hm > ALIYOT.latest) return 'night';
  // מה שהגבאים עוד לא ראו: בקשה חדשה, או ביטול של בקשה שכבר דווחה להם
  const due = r => r.ymd === sh && ((r.status === REQ_ST_.open && r.seen === '') || (r.status === REQ_ST_.cancelled && r.seen === REQ_ST_.open));
  const all = (alySs_().getSheetByName(REQ.tab[0]) ? reqRows_() : []).filter(r => r.ymd === sh);   // השעון לא יוצר את הלשונית
  const todo = all.filter(due);
  const minyanim = alyGabbaim_().map(g => g.minyan).filter((mn, i, a) => a.indexOf(mn) === i);
  const told = reqTold_(sh), fresh = mn => told.indexOf(mn) < 0, joy = mn => REQ_JOY_ + mn;      // המועדים, וברכות המזל טוב, יוצאים פעם אחת לכל מניין
  const waitD = reqCards_() && minyanim.some(fresh), waitJ = reqJoyOn_() && minyanim.some(mn => fresh(joy(mn)));
  if (!todo.length && !waitD && !waitJ) return 'none';
  const cal = reqCal_(sh);
  if (!reqMaySend_(p, sh, cal)) return 'quiet';
  const gabbaim = alyGabbaim_();
  if (!gabbaim.length) return 'no gabbaim';
  const when = cal.label === alyShort_(sh) ? cal.label : `${cal.label} (${alyShort_(sh)})`;
  const dates = waitD ? reqDates_(sh, cal) : [], joys = waitJ ? reqJoy_(sh) : [], seen = {};
  let sent = 0, failed = 0;
  minyanim.forEach(mn => {
    const mine = r => r.minyan === mn || r.minyan === REQ.anyMinyan;
    const batch = todo.filter(mine);
    const n = fresh(mn) ? reqDatesFor_(dates, [mn]).reduce((sum, d) => sum + d.lines.length, 0) : 0;
    const j = fresh(joy(mn)) ? reqDatesFor_(joys, [mn]).length : 0;
    if (!batch.length && !n && !j) return;
    const what = [reqWhat_(batch, fresh(mn) && !all.some(r => mine(r) && r.seen !== '')),
      n === 1 ? 'מועד אחד מהכרטיסים' : n ? `${n} מועדים מהכרטיסים` : '',
      j === 1 ? 'ברכת מזל טוב אחת מהדף השבועי' : j ? `${j} ברכות מזל טוב מהדף השבועי` : ''].filter(Boolean).join(', ');
    const to = gabbaim.filter(g => g.minyan === mn);
    const res = waSendAll_(to.map(g => [g.phone, template_(REQ.tpl, [firstName_(g.name), when, mn, what], [REQ_ACT_ + 'show:' + sh])]));
    const ok = res.filter(r => r.ok).length, bad = res.find(r => !r.ok);
    res.forEach((r, i) => alyLog_(to[i].phone, r.ok ? `סיכום הבקשות לשבת ${sh} נשלח אליו/ה` : `סיכום הבקשות לשבת ${sh} לא נשלח`, r.ok ? mn : `${r.code} ${r.err}`, to[i].name));
    alyLog_('', `סיכום בקשות: ${mn}`, `שבת ${sh}, ${what}, נשלח ל-${ok} מתוך ${to.length}` + (bad ? ` (${bad.code} ${bad.err})` : ''));
    if (!ok) { failed++; return; }                       // אף גבאי לא קיבל: הבדיקה הבאה תנסה שוב
    sent++;
    if (n) reqTell_(sh, told, mn);
    if (j) reqTell_(sh, told, joy(mn));
    batch.forEach(r => { seen[r.id] = r; });
  });
  Object.keys(seen).forEach(id => reqSet_(seen[id], 'seen', seen[id].status));
  return sent ? 'done' : failed ? 'failed' : 'none';
}

// ---------- המועדים מכרטיסי המתפללים (cards.gs, אם הוא בפרויקט) ----------

function reqCards_() { return typeof cardDue_ === 'function' && cardReady_(); }

/** תקלה בכרטיסים לא עוצרת את הבקשות. היא נרשמת ביומן פעם בשעה. */
function reqDates_(shabbatYmd, cal) {
  return reqTry_('שגיאה במועדים מהכרטיסים', () => (reqCards_() ? cardDue_(shabbatYmd, cal ? cal.label : '') : []));
}
function reqTry_(what, get) {
  try { return get(); } catch (e) {
    const cache = CacheService.getScriptCache(), key = 'req:err:' + what;
    if (!cache.get(key)) { cache.put(key, '1', 3600); alyLog_('', what, String((e && e.stack) || e)); }
    return [];
  }
}

/** ברכות המזל טוב מהדף השבועי. מי שלא ידוע באיזה מניין הוא מתפלל מופיע אצל כולם. */
const REQ_JOY_ = 'מזל טוב: ';
function reqJoyOn_() { return typeof cardSimchot_ === 'function'; }
function reqJoy_(shabbatYmd) { return reqTry_('שגיאה בברכות המזל טוב', () => (reqJoyOn_() ? cardSimchot_(shabbatYmd) : [])); }
function reqJoyParts_(shabbatYmd, cal, minyanim) {
  const list = reqDatesFor_(reqJoy_(shabbatYmd), minyanim);
  if (!list.length) return [];
  return [`*מזל טוב מהדף השבועי · ${reqWhen_((cal && cal.label) || '', shabbatYmd)}*`].concat(list.map(x => `🎉 ${x.text}\n${x.note}`));
}

/** המועדים של המניינים האלה. מתפלל בלי מניין קבוע (או עם מניין שאין לו גבאי) מופיע אצל כולם. */
function reqDatesFor_(dates, minyanim) {
  const all = alyGabbaim_().map(g => alyKey_(g.minyan)), mine = minyanim.map(alyKey_);
  return dates.filter(d => all.indexOf(alyKey_(d.minyan)) < 0 || mine.indexOf(alyKey_(d.minyan)) >= 0);
}

function reqDatesParts_(shabbatYmd, cal, minyanim) {
  const list = reqDatesFor_(reqDates_(shabbatYmd, cal), minyanim);
  if (!list.length) return [];
  return [`*מועדים מהכרטיסים · ${reqWhen_((cal && cal.label) || '', shabbatYmd)}*`]
    .concat(list.map(d => [`*${d.name}*`].concat(d.lines, [`עלה לאחרונה: ${d.last || 'לא מצאתי ברישום'}`, reqContact_(d.phone)]).filter(Boolean).join('\n')));
}

/** קישור לכרטיסי המתפללים, אחרי הרשימה שגבאי רואה: שם נמצאות ההודעות האישיות לגבאים. בלי כרטיסים: []. */
function reqSheet_() {
  const url = reqCards_() ? alyLink_(CARD.people[0]) : '';
  return url ? [`📋 כרטיסי המתפללים, עם ההודעות האישיות לגבאים:\n${url}`] : [];
}

/** המניינים שכבר קיבלו את המועדים לשבת הזו. נשמרת רק השבת האחרונה. */
function reqTold_(shabbatYmd) {
  const s = JSON.parse(props_('CARD_DATES_TOLD') || '{}');
  return s.ymd === shabbatYmd ? s.minyanim : [];
}
function reqTell_(shabbatYmd, told, minyan) {
  told.push(minyan);
  PropertiesService.getScriptProperties().setProperty('CARD_DATES_TOLD', JSON.stringify({ ymd: shabbatYmd, minyanim: told }));
}

/** "3 בקשות", ובעדכון שאחרי הסיכום: "בקשה חדשה אחת, ביטול אחד". */
function reqWhat_(batch, first) {
  const n = batch.filter(r => r.status === REQ_ST_.open).length, c = batch.length - n;
  const parts = [];
  if (n) parts.push(first ? (n === 1 ? 'בקשה אחת' : `${n} בקשות`) : (n === 1 ? 'בקשה חדשה אחת' : `${n} בקשות חדשות`));
  if (c) parts.push(c === 1 ? 'ביטול אחד' : `${c} ביטולים`);
  return parts.join(', ');
}

// ---------- הרשימה לגבאי ----------

/** מה שגבאי רואה: בקשות פתוחות במניינים שלו (ובקשות בלי מניין), וביטול של בקשה שכבר דווחה לגבאים. */
function reqFor_(me) {
  const mine = me.map(g => g.minyan);
  return reqRows_().filter(r => (mine.indexOf(r.minyan) >= 0 || r.minyan === REQ.anyMinyan) &&
    (r.status === REQ_ST_.open || (r.status === REQ_ST_.cancelled && r.seen !== '')));
}

function reqLine_(r) {
  if (r.status !== REQ_ST_.open) return `בקשה ${r.id} בוטלה (${r.name}, ${r.kind})`;
  const contact = reqContact_(r.phone);
  return `*בקשה ${r.id}*\n` + reqCard_({ kind: r.kind, label: r.label, ymd: r.ymd, minyan: r.minyan, details: r.details,
    olim: r.olim.split('\n').filter(Boolean), name: r.name, phone: r.phone }) + (contact ? '\n' + contact : '');
}

/** הכפתור "הצגת הבקשות" שבסיכום: הבקשות לשבת אחת. */
function reqShow_(from, ymd) {
  const me = alyMine_(from);
  if (!me.length) return reply_(from, 'הרשימה הזו פתוחה רק לגבאים. לבקשת עלייה כתבו: עלייה');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return reqShowAll_(from);
  const rows = reqFor_(me).filter(r => r.ymd === ymd);
  const cal = reqCal_(ymd);
  const head = `*בקשות לעלייה · ${reqWhen_((rows[0] && rows[0].label) || (cal && cal.label) || '', ymd)}*`;
  const mns = me.map(g => g.minyan), dates = reqDatesParts_(ymd, cal, mns).concat(reqJoyParts_(ymd, cal, mns));
  if (!rows.length) return reqSendLong_(from, (dates.length ? dates.concat(['אין בקשות לשבת הזו במניין שלך.']) : [head, 'אין בקשות לשבת הזו במניין שלך.']).concat(reqSheet_()));
  const n = rows.filter(r => r.status === REQ_ST_.open).length;
  return reqSendLong_(from, [head].concat(rows.map(reqLine_), [n === 1 ? 'בקשה אחת.' : `${n} בקשות.`], dates, reqSheet_()));
}

/** "בקשות" מגבאי: כל הבקשות לשבתות הקרובות, והמועדים לקראת השבת הבאה. */
function reqShowAll_(from) {
  const me = alyMine_(from);
  if (!me.length) return reply_(from, 'הרשימה הזו פתוחה רק לגבאים. לבקשת עלייה כתבו: עלייה');
  const today = alyParts_(alyNow_()).ymd;
  const rows = reqFor_(me).filter(r => r.ymd >= today).sort((a, b) => a.ymd.localeCompare(b.ymd) || Number(a.id) - Number(b.id));
  const sh = reqNextShabbat_(alyParts_(alyNow_())), mns = me.map(g => g.minyan), cal = reqCards_() || reqJoyOn_() ? reqCal_(sh) : null;
  const dates = reqDatesParts_(sh, cal, mns).concat(reqJoyParts_(sh, cal, mns));
  const foot = 'לפני כל שבת שיש לקראתה בקשות, מועדים או ברכות מזל טוב נשלח אליך סיכום.';
  if (!rows.length) return reqSendLong_(from, ['אין כרגע בקשות לעלייה לשבתות הקרובות.'].concat(dates, reqSheet_(), [foot]));
  const parts = [];
  rows.forEach((r, i) => {
    if (!i || rows[i - 1].ymd !== r.ymd) parts.push(`*בקשות לעלייה · ${reqWhen_(r.label, r.ymd)}*`);
    parts.push(reqLine_(r));
  });
  return reqSendLong_(from, parts.concat(dates, reqSheet_(), [foot]));
}

/** כמה חלקים בהודעה אחת, ואם היא ארוכה מדי: בכמה הודעות. */
function reqSendLong_(to, parts) {
  let buf = '', r = { ok: true };
  parts.forEach(part => {
    if (buf && buf.length + part.length + 2 > 3500) { r = reply_(to, buf); buf = ''; }
    buf += (buf ? '\n\n' : '') + part;
  });
  return buf ? reply_(to, buf) : r;
}

// ---------- גיליון ----------

/** הלשונית "בקשות" בגיליון העליות. נוצרת בפעם הראשונה שצריך אותה. */
function reqTab_() {
  const ss = alySs_();
  let sh = ss.getSheetByName(REQ.tab[0]);
  if (sh) return sh;
  sh = ss.insertSheet(REQ.tab[0]);
  sh.appendRow(REQ.tab[1]);
  sh.setFrozenRows(1);
  sh.getRange('C:C').setNumberFormat('@');              // תאריך השבת כטקסט
  sh.getRange('H:H').setNumberFormat('@');              // טלפון כטקסט
  return sh;
}

function reqFromRow_(r, i) {
  return { row: i + 2, id: String(r[0]), opened: r[1], ymd: alyYmd_(r[2]), label: String(r[3] || ''), minyan: String(r[4] || ''),
    kind: String(r[5] || ''), name: String(r[6] || ''), phone: phoneKey_(r[7]), olim: String(r[8] || ''), details: String(r[9] || ''),
    status: String(r[10] || ''), seen: String(r[11] || ''), updated: r[12] };
}
function reqRows_() { return reqTab_().getDataRange().getValues().slice(1).map(reqFromRow_).filter(r => r.id); }
function reqSet_(row, field, value) { reqTab_().getRange(row.row, REQ_COL_[field]).setValue(value); row[field] = value; }

// ---------- מצב שיחה, ומי נמצא באמצע בקשה ----------

function reqState_(phone) { const s = CacheService.getScriptCache().get('req:st:' + phone); return s ? JSON.parse(s) : null; }
function reqPutState_(phone, st) {
  CacheService.getScriptCache().put('req:st:' + phone, JSON.stringify(st), REQ.stateTtl);
  reqMark_(phone, true);
}
function reqDropState_(phone) { CacheService.getScriptCache().remove('req:st:' + phone); }
function reqClearState_(phone) { reqDropState_(phone); reqMark_(phone, false); }

/** הרשימה של מי שבאמצע בקשה, כדי שה-Worker יעביר לכאן גם את ההודעות הרגילות שלהם. לא קוראים לזה בתוך נעילה אחרת. */
function reqMark_(phone, on) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return; }
  try {
    const cache = CacheService.getScriptCache(), now = Date.now();
    const map = JSON.parse(cache.get('req:active') || '{}');
    Object.keys(map).forEach(k => { if (map[k] <= now) delete map[k]; });
    if (on) map[phone] = now + REQ.stateTtl * 1000; else delete map[phone];
    cache.put('req:active', JSON.stringify(map), 21600);
  } finally { lock.releaseLock(); }
}

/** לרשימה שה-Worker שומר לחצי דקה: רק חתימה (HMAC) של כל מספר, לא המספר עצמו. */
function reqActiveKeys_(key) {
  if (!props_('ALIYOT_SHEET_ID')) return [];
  const map = JSON.parse(CacheService.getScriptCache().get('req:active') || '{}'), now = Date.now();
  return Object.keys(map).filter(p => map[p] > now).map(p =>
    Utilities.computeHmacSha256Signature(p, key).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''));
}

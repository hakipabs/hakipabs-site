/**
 * עדכון האתר מוואטסאפ: תיקון קטן בזמן תפילה, או הודעה קצרה, בהודעה לבוט. רק מהמספרים שב-ADMIN_PHONES.
 * קובץ נוסף באותו פרויקט Apps Script של gmail-to-github.gs (File > + > Script, בשם site-admin):
 * שם כבר נמצאים הטוקן של GitHub, הפונקציות getFile_ / putFile_ והדוח במייל לוועד.
 *
 * איך זה מגיע לכאן: למספר של בית הכנסת יש Webhook אחד, ה-Worker (tools/whatsapp-bot/worker.js).
 * הוא מעביר לכאן הודעה שמתחילה במילה "אתר" ולחיצה על כפתור שהמזהה שלו מתחיל ב-"a:".
 * הקוד כאן עונה "handled" (טיפלתי) או "skip" (לא שלי, למשל כי השולח לא מורשה), ושולח את התשובות בעצמו.
 *
 * מה נכתב לאתר: רק הקובץ data/overrides.json. את data/shabbat.json ממשיך לכתוב רק ה-Action של הדף השבועי
 * (scripts/update_shabbat.py), שמחיל את התיקונים בסוף כל ריצה. תיקון נשאר עד שעולה דף שבועי חדש.
 *
 * Script properties (בקוד הציבורי הזה אין מספרים ואין מפתחות):
 *   ADMIN_KEY      נוצר ב-setupSiteAdmin. אותו ערך נכנס כסוד ADMIN_KEY ב-Worker
 *   ADMIN_PHONES   מי רשאי לשנות: מספר אחד או כמה, מופרדים בפסיק (050-... או 9725...)
 *   WA_TOKEN       אותו טוקן של בוט הוואטסאפ
 *   WA_PHONE_ID    אותו Phone number ID
 *   ADMIN_BLOCKED  (רשות) שמות שאסור שיופיעו בהודעה באתר, מופרדים בפסיק
 */

const ADMIN = {
  graph: 'v23.0',
  overrides: 'data/overrides.json',
  shabbat: 'data/shabbat.json',
  workflow: 'weekly-sheet.yml',
  pendingSec: 600,        // כמה זמן מחכים ללחיצה על "פרסם"
  maxPerDay: 20,          // תקרת שינויים ביום
  noteMax: 200,           // אורך הודעה, בתווים
  bigJumpMin: 90,         // שינוי גדול מזה מקבל אזהרה במסך האישור
  verifyAfterMs: 120000,  // בדיקה ראשונה של האתר שתי דקות אחרי השינוי
  verifyAgainMs: 60000,   // ואז כל דקה
  verifyTries: 5,
};
const ADM_KEYS_ = ['weekday_mincha', 'candles', 'havdala', 'rabbeinu_tam', 'kids_tefila'];
const ADM_HELP_ = [
  '*מה אפשר לכתוב*',
  'אתר מנחה 16:25',
  'אתר שחרית ג 6:35',
  'אתר ערבית ב 18:50',
  'אתר שבת מנחה ד 16:05',
  'אתר שבת נרות 16:17',
  'אתר הודעה: הקידוש בחסות הקהילה',
  'אתר הודעה מחק',
  'אתר בטל (מבטל את השינוי האחרון)',
].join('\n');

/** פעם אחת: יוצר את ADMIN_KEY ומדפיס ביומן מה עוד חסר. הרצה נוספת לא מחליפה את המפתח. */
function setupSiteAdmin() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', Utilities.getUuid().replace(/-/g, ''));
  Logger.log('ADMIN_KEY (לסוד ADMIN_KEY ב-Worker): %s', props.getProperty('ADMIN_KEY'));
  const missing = ['ADMIN_PHONES', 'WA_TOKEN', 'WA_PHONE_ID', 'GITHUB_TOKEN'].filter(k => !props.getProperty(k));
  Logger.log(missing.length ? 'חסר ב-Script properties: ' + missing.join(', ') : 'כל המאפיינים במקום. מי רשאי לשנות: ' + admPhones_().length + ' מספרים.');
}

/** נקרא מ-doPost שב-gmail-to-github.gs כשבגוף הבקשה יש מפתח (k). מחזיר handled / skip / forbidden / error. */
function adminPost_(d) {
  const key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
  if (!key || String(d.k) !== key) return 'forbidden';
  // נעילת משתמש ולא נעילת סקריפט: הריצה השעתית של המיילים מחזיקה את נעילת הסקריפט כמה דקות
  const lock = LockService.getUserLock();
  try { lock.waitLock(10000); } catch (e) { return 'error'; }
  try { return admHandle_(d.payload || {}) ? 'handled' : 'skip'; }
  catch (err) { Logger.log('site admin failed: %s', err && err.stack || err); return 'error'; }
  finally { lock.releaseLock(); }
}

function admPhones_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PHONES') || '').split(/[,;\n]+/)
    .map(p => p.replace(/\D/g, '').replace(/^0/, '972')).filter(Boolean);
}

function admHandle_(payload) {
  const value = ((((payload.entry || [])[0] || {}).changes || [])[0] || {}).value || {};
  const m = (value.messages || [])[0];
  if (!m) return false;
  const from = String(m.from || '');
  if (!admPhones_().includes(from)) return false;   // לא מורשה: "לא שלי", ובוט המידע עונה כרגיל
  const cache = CacheService.getScriptCache();
  if (m.id) { if (cache.get('adm:seen:' + m.id)) return true; cache.put('adm:seen:' + m.id, '1', 3600); }   // מטא לפעמים שולחת פעמיים
  const tap = m.type === 'interactive' ? String(((m.interactive || {}).button_reply || {}).id || '') : '';
  if (tap.startsWith('a:')) { admTap_(from, tap); return true; }
  if (m.type !== 'text') return false;
  const hit = String((m.text || {}).body || '').replace(/\s+/g, ' ').trim().match(/^אתר(?:[\s:,]+(.*))?$/);
  if (!hit) return false;
  admCommand_(from, (hit[1] || '').trim());
  return true;
}

function admCommand_(from, rest) {
  if (!rest || /^(עזרה|מצב|תפריט)$/.test(rest)) return admSend_(from, admStatus_());
  let m = rest.match(/^בטל(?:\s+(\d+))?$/);
  if (m) return admUndo_(from, m[1] ? Number(m[1]) : 0);
  m = rest.match(/^הודעה(?:\s*[:\-]\s*|\s+|$)(.*)$/);
  if (m) return admNotice_(from, m[1].trim());
  m = rest.match(/^(.+?)\s+(\d{1,2})[:.](\d{2})$/);
  if (m) return admTimeChange_(from, m[1], m[2], m[3]);
  return admSend_(from, 'לא הבנתי את הפקודה.\n\n' + ADM_HELP_);
}

// ---------- מה שמור עכשיו ----------

/** הדף כפי שהוא שמור ב-GitHub (טרי יותר מהאתר), והתיקונים שנעשו עבורו. תיקון של דף קודם כבר לא חי. */
function admState_() {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!token) throw new Error('GITHUB_TOKEN missing');
  const sh = JSON.parse(getFile_(token, ADMIN.shabbat).text || '{}');
  const f = getFile_(token, ADMIN.overrides);
  let list = [];
  try { list = JSON.parse(f.text || '[]'); } catch (e) { list = []; }
  const live = (Array.isArray(list) ? list : []).filter(o => o && o.field && o.sheet && o.sheet === sh.source_pdf);
  return { token, sh, sha: f.sha, live };
}

function admSave_(st, live, message) {
  putFile_(st.token, ADMIN.overrides, JSON.stringify(live, null, 2) + '\n', message, st.sha);
}

const admNorm_ = t => String(t || '').replace(/[֑-ׇ]/g, '').replace(/['"`׳״()]/g, '').replace(/\s+/g, ' ').trim();

/** הערך שמוצג עכשיו בשדה, או null כשבדף הזה אין שורה כזו. אותה כתובת שדה כמו ב-update_shabbat.py */
function admGet_(sh, field) {
  const i = field.indexOf('|'), key = i < 0 ? field : field.slice(0, i), row = i < 0 ? '' : field.slice(i + 1);
  if (!row) return ADM_KEYS_.includes(key) || key === 'note' ? String(sh[key] || '') : null;
  const rows = Array.isArray(sh[key]) ? sh[key] : [];
  if (key === 'friday' || key === 'shabbat') { const r = rows.find(r => Array.isArray(r) && r[0] === row); return r ? String(r[1]) : null; }
  if (key === 'weekday_shacharit' || key === 'weekday_arvit') { const r = rows.find(r => r && r.name === row); return r ? String(r.time || '') : null; }
  return null;
}

/** מה שנכתב אחרי "אתר" ולפני השעה -> { field, label }, או { error } עם הסבר. */
function admTarget_(sh, phrase) {
  const q = admNorm_(phrase);
  if (/^מנחה( (ב?חול|בימי חול))?$/.test(q)) return { field: 'weekday_mincha', label: 'מנחה בימי חול' };
  if (/^(תפילת )?ילדים$/.test(q)) return { field: 'kids_tefila', label: 'תפילת ילדים בשבת' };
  let m = q.match(/^(שחרית|ערבית)(?: (?:ב?חול|בימי חול))?(?: (?:מניין )?([א-י]))?$/);
  if (m) {
    const key = m[1] === 'שחרית' ? 'weekday_shacharit' : 'weekday_arvit';
    const rows = (Array.isArray(sh[key]) ? sh[key] : []).filter(r => r && r.name);
    const letters = rows.map(r => admNorm_(r.name).replace(/^מניין /, '')).join(', ');
    if (!m[2]) return { error: `איזה מניין? ב${m[1]} של ימי חול יש: ${letters}.\nלמשל: אתר ${m[1]} ${letters.slice(0, 1) || 'א'} 6:35\nלזמני שבת כתבו "שבת" לפני: אתר שבת ${m[1]} א 8:00` };
    const r = rows.find(r => admNorm_(r.name) === 'מניין ' + m[2]);
    return r ? { field: key + '|' + r.name, label: `${m[1]} בימי חול, ${r.name}` } : { error: `אין ${m[1]} ${m[2]} בימי חול. יש: ${letters}.` };
  }
  m = q.match(/^שבת (.+)$/);
  if (!m) return { error: 'לא זיהיתי איזה זמן לשנות.' };
  const s = m[1];
  if (/^((הדלקת )?נרות|הדלקה)$/.test(s)) return { field: 'candles', label: 'הדלקת נרות' };
  if (/^(צאת( ה?שבת)?|הבדלה|מוצש|מוצאי שבת)$/.test(s)) return { field: 'havdala', label: 'צאת השבת' };
  if (/^(רת|רבי?נו תם)$/.test(s)) return { field: 'rabbeinu_tam', label: 'רבנו תם' };
  const all = ['friday', 'shabbat'].reduce((acc, key) => acc.concat((Array.isArray(sh[key]) ? sh[key] : [])
    .filter(r => Array.isArray(r) && r.length === 2).map(r => ({ key, name: r[0], w: admNorm_(r[0]).split(' ') }))), []);
  // מילה בשורה מתאימה גם עם אות שימוש לפניה: "היכל" מתאים ל"בהיכל"
  const fits = (x, w) => x === w || (x.length === w.length + 1 && /^[ובהל]/.test(x) && x.endsWith(w));
  let found = all.filter(r => r.w.join(' ') === s);
  if (!found.length) found = all.filter(r => s.split(' ').every(w => r.w.some(x => fits(x, w))));
  if (found.length === 1) return { field: found[0].key + '|' + found[0].name, label: 'שבת: ' + found[0].name };
  return { error: (found.length ? 'יש כמה שורות מתאימות. איזו מהן?' : 'לא מצאתי שורה כזו בזמני השבת. השורות בדף:') + '\n'
    + (found.length ? found : all).map(r => '• ' + r.name).join('\n') + '\nלמשל: אתר שבת מנחה ד 16:05' };
}

// ---------- הפקודות ----------

function admStatus_() {
  const st = admState_(), sh = st.sh, was = sh.overridden || {};
  const out = ['*עדכון האתר*', `הדף באתר: ${sh.parasha || '?'}`, `מנחה בימי חול: ${sh.weekday_mincha || '?'}`, ''];
  if (st.live.length) {
    out.push('*שינויים פעילים*');
    st.live.forEach((o, i) => out.push(`${i + 1}. ${o.label || o.field}: ${o.value}${o.field !== 'note' && was[o.field] ? ` (בדף: ${was[o.field]})` : ''}`));
    out.push('לביטול אחד מהם: אתר בטל 1');
  } else out.push('אין שינויים פעילים.');
  return out.concat(['', ADM_HELP_]).join('\n');
}

function admTimeChange_(from, phrase, hh, mm) {
  if (Number(hh) > 23 || Number(mm) > 59) return admSend_(from, `"${hh}:${mm}" היא לא שעה תקינה.`);
  const value = Number(hh) + ':' + mm;
  const st = admState_(), t = admTarget_(st.sh, phrase);
  if (t.error) return admSend_(from, t.error + (/\n/.test(t.error) ? '' : '\n\n' + ADM_HELP_));
  const cur = admGet_(st.sh, t.field);
  if (cur === null) return admSend_(from, `בדף השבועי הנוכחי אין "${t.label}".`);
  if (cur === value) return admSend_(from, `${t.label}: באתר כבר מוצג ${value}.`);
  const mins = x => { const p = /^(\d{1,2}):(\d{2})$/.exec(x || ''); return p ? Number(p[1]) * 60 + Number(p[2]) : null; };
  const jump = mins(cur) === null ? 0 : Math.abs(mins(cur) - mins(value));
  admAsk_(from, { field: t.field, value, label: t.label }, [`*${t.label}*`, `עכשיו באתר: ${cur || '(ריק)'}`, `אחרי השינוי: ${value}`]
    .concat(jump > ADMIN.bigJumpMin ? [`⚠️ שינוי של ${jump} דקות. כדאי לוודא שאין טעות הקלדה.`] : []));
}

function admNotice_(from, text) {
  if (!text || /^(מחק|הסר|בטל)$/.test(text)) {
    const st = admState_(), i = st.live.findIndex(o => o.field === 'note');
    return i < 0 ? admSend_(from, 'אין הודעה פעילה.') : admRemove_(from, st, i);
  }
  if (text.length > ADMIN.noteMax) return admSend_(from, `ההודעה ארוכה מדי: ${text.length} תווים, ואפשר עד ${ADMIN.noteMax}.`);
  const blocked = String(PropertiesService.getScriptProperties().getProperty('ADMIN_BLOCKED') || '').split(/[,;\n]+/).map(admNorm_).filter(Boolean);
  if (blocked.some(b => admNorm_(text).includes(b))) return admSend_(from, 'בהודעה יש שם שמסומן כחסום לפרסום באתר. לא פרסמתי.');
  admAsk_(from, { field: 'note', value: text, label: 'הודעה בזמני השבת' }, ['*הודעה בכרטיס זמני השבת*', `"${text}"`]);
}

/** מסך האישור: לפני ואחרי, ושני כפתורים. שום דבר לא נכתב עד הלחיצה על "פרסם". */
function admAsk_(from, change, lines) {
  const id = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  CacheService.getScriptCache().put('adm:p:' + id, JSON.stringify(Object.assign({ from }, change)), ADMIN.pendingSec);
  admSend_(from, { body: lines.concat(['נשאר עד שעולה דף שבועי חדש.']).join('\n'),
    buttons: [{ id: 'a:ok:' + id, title: 'פרסם' }, { id: 'a:no:' + id, title: 'בטל' }] });
}

function admTap_(from, tap) {
  const parts = tap.split(':'), act = parts[1], id = parts[2] || '';
  const cache = CacheService.getScriptCache(), raw = cache.get('adm:p:' + id);
  const p = raw ? JSON.parse(raw) : null;
  if (p && p.from !== from) return;
  if (p) cache.remove('adm:p:' + id);
  if (act === 'no') return admSend_(from, 'בוטל, לא שיניתי כלום.');
  if (act !== 'ok') return;
  if (!p) return admSend_(from, 'הבקשה כבר לא בתוקף (טופלה, או שעברו 10 דקות). שלחו שוב את הפקודה.');
  if (!admCountOk_()) return admSend_(from, `כבר נעשו ${ADMIN.maxPerDay} שינויים היום, וזו התקרה. אפשר שוב מחר.`);
  const st = admState_();
  if (admGet_(st.sh, p.field) === null) return admSend_(from, `הדף השבועי התחלף בינתיים, ואין בו "${p.label}". לא שיניתי כלום.`);
  const entry = { field: p.field, value: p.value, label: p.label, sheet: st.sh.source_pdf, at: new Date().toISOString() };
  admSave_(st, st.live.filter(o => o.field !== p.field).concat([entry]), 'Site change from WhatsApp: ' + p.field.split('|')[0]);
  admSend_(from, 'קיבלתי, מעלה לאתר. אכתוב כשזה מופיע (2 עד 3 דקות).');
  admQueue_({ to: from, field: p.field, value: p.value, label: p.label, tries: 0 });
  admMail_(from, `${p.label}: ${p.value}`);
}

function admUndo_(from, n) {
  const st = admState_();
  if (!st.live.length) return admSend_(from, 'אין שינויים פעילים לבטל.');
  const i = n ? n - 1 : st.live.length - 1;
  if (!st.live[i]) return admSend_(from, `אין שינוי מספר ${n}. יש ${st.live.length}.`);
  admRemove_(from, st, i);
}

function admRemove_(from, st, i) {
  const o = st.live[i], was = (st.sh.overridden || {})[o.field];
  admSave_(st, st.live.filter((x, k) => k !== i), 'Site change from WhatsApp: undo ' + o.field.split('|')[0]);
  admSend_(from, `מבטל: ${o.label || o.field}${o.field !== 'note' && was ? `, חוזר ל-${was}` : ''}. אכתוב כשזה מופיע (2 עד 3 דקות).`);
  admQueue_({ to: from, field: o.field, value: null, label: o.label || o.field, tries: 0 });
  admMail_(from, `בוטל: ${o.label || o.field}`);
}

function admCountOk_() {
  const props = PropertiesService.getScriptProperties();
  const day = Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');
  const cur = String(props.getProperty('ADMIN_COUNT') || '').split('|');
  const n = cur[0] === day ? Number(cur[1]) || 0 : 0;
  if (n >= ADMIN.maxPerDay) return false;
  props.setProperty('ADMIN_COUNT', day + '|' + (n + 1));
  return true;
}

function admMail_(from, what) {
  try {
    sendReport_(`✏️ שינוי באתר מוואטסאפ: ${what}`, [`שינוי באתר נעשה בהודעת וואטסאפ לבוט, מהמספר שמסתיים ב-${from.slice(-4)}:`, '', what, '',
      'השינוי נשאר עד שעולה דף שבועי חדש. לביטול, מאותו מספר: אתר בטל', CONFIG.siteUrl].join('\n'));
  } catch (e) { Logger.log('admin mail failed: %s', e); }
}

// ---------- בדיקה שהאתר באמת מציג את השינוי (טיימר חד-פעמי, לא בתוך הבקשה) ----------

function admQueue_(job) {
  const props = PropertiesService.getScriptProperties();
  let jobs = [];
  try { jobs = JSON.parse(props.getProperty('ADMIN_JOBS') || '[]'); } catch (e) { jobs = []; }
  // שינוי חדש באותו שדה מחליף את הבדיקה הקודמת שלו
  props.setProperty('ADMIN_JOBS', JSON.stringify(jobs.filter(j => !(j.to === job.to && j.field === job.field)).concat([job])));
  admArm_(ADMIN.verifyAfterMs);
}

function admArm_(ms) {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'adminVerify').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('adminVerify').timeBased().after(ms).create();
}

/** רץ מהטיימר: קורא את הדף מהאתר החי ומודיע בוואטסאפ מה מוצג. אחרי כמה ניסיונות מדווח גם לוועד. */
function adminVerify() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'adminVerify').forEach(t => ScriptApp.deleteTrigger(t));
  const props = PropertiesService.getScriptProperties();
  let jobs = [];
  try { jobs = JSON.parse(props.getProperty('ADMIN_JOBS') || '[]'); } catch (e) { jobs = []; }
  if (!jobs.length) return;
  let live = null;
  try {
    const res = UrlFetchApp.fetch(`${CONFIG.siteUrl}/${ADMIN.shabbat}?t=${Date.now()}`, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) live = JSON.parse(res.getContentText());
  } catch (e) { live = null; }
  const left = [];
  jobs.forEach(j => {
    const shown = live && (j.value === null ? (live.overridden || {})[j.field] === undefined
      : j.field === 'note' ? String(admGet_(live, 'note') || '').includes(j.value) : admGet_(live, j.field) === j.value);
    if (shown) return admSend_(j.to, `✅ מופיע באתר: ${j.label}${j.value === null ? ' בוטל' : j.field === 'note' ? '' : ' ' + j.value}.\n${CONFIG.siteUrl}`);
    j.tries = (j.tries || 0) + 1;
    if (j.tries < ADMIN.verifyTries) return left.push(j);
    const run = latestRun_(props.getProperty('GITHUB_TOKEN'), ADMIN.workflow);
    const where = run && run.url ? `\nהריצה האחרונה ב-GitHub: ${run.url}` : '';
    admSend_(j.to, `⚠️ השינוי נשמר, אבל האתר עדיין לא מציג אותו: ${j.label}.${where}`);
    try { sendReport_(`⚠️ שינוי מוואטסאפ לא מופיע באתר: ${j.label}`, `השינוי נשמר ב-${ADMIN.overrides}, אבל ${CONFIG.siteUrl} לא מציג אותו אחרי ${ADMIN.verifyTries} בדיקות.${where}`); } catch (e) { Logger.log('admin mail failed: %s', e); }
  });
  props.setProperty('ADMIN_JOBS', JSON.stringify(left));
  if (left.length) admArm_(ADMIN.verifyAgainMs);
}

function admSend_(to, msg) {
  const props = PropertiesService.getScriptProperties();
  const payload = typeof msg === 'string' ? { type: 'text', text: { body: msg.slice(0, 4000), preview_url: false } }
    : { type: 'interactive', interactive: { type: 'button', body: { text: msg.body.slice(0, 1024) },
      action: { buttons: msg.buttons.map(b => ({ type: 'reply', reply: b })) } } };
  const res = UrlFetchApp.fetch(`https://graph.facebook.com/${ADMIN.graph}/${props.getProperty('WA_PHONE_ID')}/messages`, {
    method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + props.getProperty('WA_TOKEN') },
    payload: JSON.stringify(Object.assign({ messaging_product: 'whatsapp', to }, payload)), muteHttpExceptions: true });
  if (res.getResponseCode() >= 300) Logger.log('admin send failed: %s %s', res.getResponseCode(), res.getContentText().slice(0, 300));
}

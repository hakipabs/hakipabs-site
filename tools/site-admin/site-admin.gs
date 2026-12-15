/**
 * עדכון האתר מוואטסאפ: תיקון קטן בזמן תפילה, הודעה קצרה, פוסטר של אירוע או של אורייתא, דף שבועי ולוח חג,
 * בהודעה לבוט. רק מהמספרים שב-ADMIN_PHONES.
 * קובץ נוסף באותו פרויקט Apps Script של gmail-to-github.gs (File > + > Script, בשם site-admin):
 * שם כבר נמצאים הטוקן של GitHub, הפונקציות getFile_ / putFile_ והדוח במייל לוועד.
 *
 * איך זה מגיע לכאן: למספר של בית הכנסת יש Webhook אחד, ה-Worker (tools/whatsapp-bot/worker.js).
 * הוא מעביר לכאן הודעה שמתחילה במילה "אתר", תמונה או קובץ, ולחיצה על כפתור שהמזהה שלו מתחיל ב-"a:".
 * הקוד כאן עונה "handled" (טיפלתי) או "skip" (לא שלי, למשל כי השולח לא מורשה), ושולח את התשובות בעצמו.
 *
 * מה נכתב לאתר: רק הקובץ data/overrides.json. את data/shabbat.json ממשיך לכתוב רק ה-Action של הדף השבועי
 * (scripts/update_shabbat.py), שמחיל את התיקונים בסוף כל ריצה. תיקון נשאר עד שעולה דף שבועי חדש.
 * תמונה ו-PDF עולים באותן פונקציות של המייל (addEvent_, uploadToGitHub_, buildReport_), כך שהתוצאה באתר זהה.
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
  mediaMaxMb: 15,         // קובץ גדול מזה לא עולה
  keywordMax: 40,         // כיתוב ארוך מזה שמזכיר "אורייתא" הוא טקסט של מישהו אחר, לא פקודה
};
const ADM_AVEL_ = /ברוך דיי?ן ה?אמת|ה?מודעת אבל|הודעת אבל|הודעה על פטירת|הלווי?ית|ה?לוויה/;   // הודעות אבל לא מתפרסמות באתר (אותו ביטוי כמו ב-scripts/update_holidays.py)
const ADM_MEDIA_HOSTS_ = /^https:\/\/[a-z0-9.\-]+\.(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)\//i;   // מאיפה מטא מגישה קבצים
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
  '',
  '*תמונה או קובץ* (הפקודה בכיתוב)',
  'תמונה + אורייתא',
  'תמונה + אירוע: מסיבת חנוכה 17.12',
  'PDF + דף שבועי',
  'PDF + לוח זמני חנוכה',
  'אתר אירועים (רשימה ומחיקה)',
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
  const value = (((((d.payload || {}).entry || [])[0] || {}).changes || [])[0] || {}).value || {};
  const m = (value.messages || [])[0];
  // לא מורשה: "לא שלי", ובוט המידע עונה כרגיל. נבדק לפני הנעילה, כך ש-"error" נאמר רק למי שמורשה
  if (!m || !admPhones_().includes(String(m.from || ''))) return 'skip';
  // נעילת משתמש ולא נעילת סקריפט: הריצה השעתית של המיילים מחזיקה את נעילת הסקריפט כמה דקות
  const lock = LockService.getUserLock();
  try { lock.waitLock(15000); } catch (e) { return 'error'; }
  try { return admHandle_(m) ? 'handled' : 'skip'; }
  catch (err) { Logger.log('site admin failed: %s', err && err.stack || err); return 'error'; }
  finally { lock.releaseLock(); }
}

function admPhones_() {
  return String(PropertiesService.getScriptProperties().getProperty('ADMIN_PHONES') || '').split(/[,;\n]+/)
    .map(p => p.replace(/\D/g, '').replace(/^0/, '972')).filter(Boolean);
}

function admHandle_(m) {
  const from = String(m.from || '');
  const cache = CacheService.getScriptCache();
  if (m.id) { if (cache.get('adm:seen:' + m.id)) return true; cache.put('adm:seen:' + m.id, '1', 3600); }   // מטא לפעמים שולחת פעמיים
  const tap = m.type === 'interactive' ? String(((m.interactive || {}).button_reply || {}).id || '') : '';
  if (tap.startsWith('a:')) { admTap_(from, tap); return true; }
  if (m.type === 'image' || m.type === 'document') { admMedia_(from, m); return true; }
  if (m.type !== 'text') return false;
  const hit = String((m.text || {}).body || '').trim().match(/^אתר(?:[\s:,]+([\s\S]*))?$/);
  if (!hit) return false;
  admCommand_(from, (hit[1] || '').trim());
  return true;
}

/** raw = מה שנכתב אחרי "אתר", עם ירידות השורה (לאירוע, השורה השנייה היא השעה והמקום). */
function admCommand_(from, raw) {
  const rest = raw.replace(/\s+/g, ' ').trim();
  if (!rest || /^(עזרה|מצב|תפריט)$/.test(rest)) return admSend_(from, admStatus_());
  let m = rest.match(/^בטל(?:\s+(\d+))?$/);
  if (m) return admUndo_(from, m[1] ? Number(m[1]) : 0);
  m = rest.match(/^הודעה(?:\s*[:\-]\s*|\s+|$)(.*)$/);
  if (m) return admNotice_(from, m[1].trim());
  if (/^אירועים$/.test(rest)) return admEvents_(from);
  m = rest.match(/^אירוע(?:ים)? (?:מחק|הסר)(?: (\d+))?$/) || rest.match(/^(?:מחק|הסר) אירוע(?: (\d+))?$/);
  if (m) return admEventRemove_(from, m[1] ? Number(m[1]) : 0);
  if (admMediaCommand_(from, raw)) return;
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
  if (admBlocked_(text)) return admSend_(from, 'בהודעה יש שם שמסומן כחסום לפרסום באתר. לא פרסמתי.');
  admAsk_(from, { field: 'note', value: text, label: 'הודעה בזמני השבת' }, ['*הודעה בכרטיס זמני השבת*', `"${text}"`]);
}

function admBlocked_(text) {
  const blocked = String(PropertiesService.getScriptProperties().getProperty('ADMIN_BLOCKED') || '').split(/[,;\n]+/).map(admNorm_).filter(Boolean);
  return blocked.some(b => admNorm_(text).includes(b));
}

/** מסך האישור: לפני ואחרי, ושני כפתורים. שום דבר לא נכתב עד הלחיצה על "פרסם". */
function admAsk_(from, change, lines, tail) {
  const id = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  CacheService.getScriptCache().put('adm:p:' + id, JSON.stringify(Object.assign({ from }, change)), ADMIN.pendingSec);
  admSend_(from, { body: lines.concat(tail === undefined ? ['נשאר עד שעולה דף שבועי חדש.'] : tail ? [tail] : []).join('\n'),
    buttons: [{ id: 'a:ok:' + id, title: 'פרסם' }, { id: 'a:no:' + id, title: 'בטל' }] });
}

function admTap_(from, tap) {
  if (/^a:m[oewhx]$/.test(tap)) return admMediaTap_(from, tap.slice(3));
  const parts = tap.split(':'), act = parts[1], id = parts[2] || '';
  const cache = CacheService.getScriptCache(), raw = cache.get('adm:p:' + id);
  const p = raw ? JSON.parse(raw) : null;
  if (p && p.from !== from) return;
  if (p) cache.remove('adm:p:' + id);
  if (act === 'no') return admSend_(from, 'בוטל, לא שיניתי כלום.');
  if (act !== 'ok') return;
  if (!p) return admSend_(from, 'הבקשה כבר לא בתוקף (טופלה, או שעברו 10 דקות). שלחו שוב את הפקודה.');
  if (!admCountOk_()) return admSend_(from, `כבר נעשו ${ADMIN.maxPerDay} שינויים היום, וזו התקרה. אפשר שוב מחר.`);
  if (p.kind === 'event-del') return admEventDelete_(from, p);
  if (p.kind) return admPublishMedia_(from, p);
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

function admMail_(from, what, how) {
  try {
    sendReport_(`✏️ שינוי באתר מוואטסאפ: ${what}`, [`שינוי באתר נעשה בהודעת וואטסאפ לבוט, מהמספר שמסתיים ב-${from.slice(-4)}:`, '', what, '',
      how || 'השינוי נשאר עד שעולה דף שבועי חדש. לביטול, מאותו מספר: אתר בטל', CONFIG.siteUrl].join('\n'));
  } catch (e) { Logger.log('admin mail failed: %s', e); }
}

// ---------- תמונה או קובץ: פוסטר של אירוע או של אורייתא, דף שבועי, לוח חג ----------

/** תמונה או קובץ מאחד המורשים. הקובץ נשמר 10 דקות כ"ממתין"; פקודה בכיתוב, או כפתורים ששואלים מה זה. */
function admMedia_(from, m) {
  const f = (m.type === 'image' ? m.image : m.document) || {};
  const mime = String(f.mime_type || '').split(';')[0].trim().toLowerCase();
  const kind = /^image\/(jpeg|png|webp)$/.test(mime) ? 'img' : mime === 'application/pdf' ? 'pdf' : '';
  if (!kind || !f.id) return admSend_(from, 'לאתר אפשר לשלוח תמונה (JPG או PNG) או קובץ PDF. את הקובץ הזה אני לא יודע להעלות.');
  const media = { id: String(f.id), mime, kind, name: String(f.filename || '').slice(0, 120) };
  CacheService.getScriptCache().put('adm:m:' + from, JSON.stringify(media), ADMIN.pendingSec);
  const caption = String(f.caption || '').trim();
  if (caption && admMediaCommand_(from, caption)) return;
  admSend_(from, kind === 'img'
    ? { body: 'קיבלתי תמונה. מה לעשות איתה?', buttons: [{ id: 'a:mo', title: 'אורייתא' }, { id: 'a:me', title: 'אירוע' }, { id: 'a:mx', title: 'בטל' }] }
    : { body: 'קיבלתי קובץ PDF. מה זה?', buttons: [{ id: 'a:mw', title: 'דף שבועי' }, { id: 'a:mh', title: 'לוח חג' }, { id: 'a:mx', title: 'בטל' }] });
}

/** כיתוב או פקודה -> מה רוצים לעשות בקובץ, או null כשזו לא פקודה של קובץ. */
function admIntent_(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const first = (lines[0] || '').replace(/^אתר[\s:,]+/, ''), body = lines.slice(1).join('\n');
  let m;
  if (/^אלבום([\s:\-]|$)/.test(first)) return { type: 'album' };
  if (new RegExp('^' + CONFIG.eventPrefix + '([\\s:\\-]|$)').test(first)) return { type: 'event', subj: first, body };
  // "אורייתא", "מחר אורייתא", "מחר באורייתא הרב..." כמו בנושא של המייל. כיתוב ארוך שרק מזכיר את המילה אינו פקודה
  if (first.length <= ADMIN.keywordMax && CONFIG.eventKeywords.some(k => new RegExp('^(?:(?:מחר|הערב|היום) )?ב?' + k).test(first))) return { type: 'event', subj: first, body };
  if ((m = first.match(/^(?:ה?דף ה?שבועי|דף השבוע|דף ה?זמנים|זמני השבוע)(?:[\s:\-]+(.*))?$/))) return { type: 'weekly', rest: (m[1] || '').trim() };
  if ((m = first.match(/^לוח חג(?:[\s:\-]+(.*))?$/))) return { type: 'holiday', title: (m[1] || '').trim() };
  if (/^לוח \S/.test(first)) return { type: 'holiday', title: first };
  return null;
}

/** true = זו הייתה פקודה של קובץ, והיא טופלה (גם אם התשובה היא "חסר קובץ"). */
function admMediaCommand_(from, text) {
  const it = admIntent_(text);
  if (!it) return false;
  if (it.type === 'album') { admSend_(from, `אלבום תמונות עוד לא עולה דרך הבוט. בינתיים: מייל ל-${CONFIG.mailbox} עם הנושא "אלבום <שם>" והתמונות מצורפות.`); return true; }
  const raw = CacheService.getScriptCache().get('adm:m:' + from);
  if (!raw) admSend_(from, it.type === 'event' ? 'שלחו קודם את התמונה של הפוסטר. אפשר לכתוב את הפקודה ככיתוב של התמונה.' : 'שלחו קודם את קובץ ה-PDF. אפשר לכתוב את הפקודה ככיתוב של הקובץ.');
  else admPlan_(from, JSON.parse(raw), it);
  return true;
}

function admMediaTap_(from, act) {
  const cache = CacheService.getScriptCache(), raw = cache.get('adm:m:' + from);
  if (act === 'x') { cache.remove('adm:m:' + from); return admSend_(from, 'בוטל, לא העליתי כלום.'); }
  if (!raw) return admSend_(from, 'הקובץ כבר לא שמור אצלי (עברו 10 דקות). שלחו אותו שוב.');
  const media = JSON.parse(raw);
  if (act === 'e') return media.kind !== 'img' ? admPlan_(from, media, { type: 'event', subj: '', body: '' })
    : admSend_(from, 'כתבו את שם האירוע, ואחריו עד איזה תאריך להציג אותו. למשל:\nאתר אירוע: מסיבת חנוכה 17.12\nאפשר להוסיף שורה שנייה עם השעה והמקום.');
  admPlan_(from, media, act === 'o' ? { type: 'event', subj: CONFIG.eventKeywords[0], body: '' } : act === 'w' ? { type: 'weekly', rest: '' } : { type: 'holiday', title: '' });
}

const admDay_ = iso => { const p = String(iso).split('-').map(Number); return `${p[2]}.${p[1]}.${p[0]} (יום ${['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'שבת'][new Date(p[0], p[1] - 1, p[2]).getDay()]})`.replace('יום שבת', 'שבת'); };
const admToday_ = () => Utilities.formatDate(new Date(), 'Asia/Jerusalem', 'yyyy-MM-dd');

/** מסך האישור לקובץ: מה בדיוק יעלה ולאן. שום דבר לא עולה עד הלחיצה על "פרסם". */
function admPlan_(from, media, it) {
  const now = Date.now(), stem = media.name.replace(/\.[A-Za-z0-9]{2,5}$/, '').trim(), hebrew = /[א-ת]/.test(stem);
  if ((it.type === 'event') !== (media.kind === 'img')) return admSend_(from, it.type === 'event'
    ? 'לאירוע ולאורייתא צריך תמונה, והקובץ האחרון ששלחתם הוא PDF.' : 'דף שבועי ולוח חג הם קובצי PDF, והקובץ האחרון ששלחתם הוא תמונה.');
  if (it.type === 'event') {
    const d = eventDraft_(it.subj, it.body, new Date(now), media.mime);
    if (!d.byKeyword && d.title === 'אירוע') return admSend_(from, 'חסר שם לאירוע. למשל:\nאירוע: מסיבת חנוכה 17.12');
    if (ADM_AVEL_.test([d.title, d.when, d.text].join(' '))) return admSend_(from, 'הודעות אבל לא מתפרסמות באתר. לא העליתי.');
    if (admBlocked_([d.title, d.when, d.text].join(' '))) return admSend_(from, 'בטקסט יש שם שמסומן כחסום לפרסום באתר. לא פרסמתי.');
    const lines = [d.byKeyword ? '*פוסטר של אורייתא*' : '*אירוע באתר*', `כותרת: ${d.title}`, `יוצג עד: ${admDay_(d.dateStr)}`];
    if (d.when) lines.push(`מתי ואיפה: ${d.when}`);
    if (d.text) lines.push(`טקסט: ${d.text}`);
    if (!d.byKeyword && !/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[.\/]\d{1,2}/.test(it.subj)) lines.push(`לא נכתב תאריך, אז האירוע יוצג ${CONFIG.eventDefaultDays} יום. לתאריך אחר: בטל, ושלחו שוב עם תאריך אחרי השם (17.12).`);
    if (d.dateStr < admToday_()) lines.push('⚠️ התאריך הזה כבר עבר, אז האירוע לא יוצג באתר.');
    return admAsk_(from, { kind: 'event', media, subj: it.subj, body: it.body, at: now, label: d.title }, lines, 'הפוסטר והפרטים יופיעו בדף הבית.');
  }
  if (it.type === 'weekly') {
    const name = fileNameFor_(it.rest ? `${CONFIG.subjectPrefix} ${it.rest}` : hebrew ? stem : '', new Date(now));
    const sh = JSON.parse(getFile_(PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN'), ADMIN.shabbat).text || '{}');
    return admAsk_(from, { kind: 'weekly', media, path: `${CONFIG.folder}/${name}`, name, at: now, label: 'דף שבועי' },
      ['*דף שבועי חדש*', `הקובץ: ${media.name || 'PDF'}`, `הדף שבאתר עכשיו: ${sh.parasha || '?'}`], 'הזמנים באתר יוחלפו בזמנים של הדף הזה, ותיקונים שנעשו לדף הקודם יתבטלו.');
  }
  const title = (it.title || (hebrew ? stem : '')).replace(/\s+/g, ' ').trim();
  if (!title) return admSend_(from, 'איך לקרוא ללוח באתר? כתבו למשל:\nאתר לוח זמני חנוכה');
  if (ADM_AVEL_.test(title)) return admSend_(from, 'הודעות אבל לא מתפרסמות באתר. לא העליתי.');
  if (admBlocked_(title)) return admSend_(from, 'בכותרת יש שם שמסומן כחסום לפרסום באתר. לא פרסמתי.');
  const name = fileNameFor_(title, new Date(now));
  admAsk_(from, { kind: 'holiday', media, path: `${CONFIG.holidayFolder}/${name}`, name, at: now, label: title },
    ['*לוח חג*', `הקובץ: ${media.name || 'PDF'}`, `כותרת באתר: ${title}`], 'הלוח יוצג ברשימת לוחות החגים 45 יום.');
}

/** מוריד את הקובץ ממטא. הכתובת שמטא נותנת תקפה 5 דקות, לכן מבקשים אותה רק עכשיו. */
function admFetchMedia_(media) {
  const fail = (log, say) => { const e = new Error(log); e.say = say; return e; };
  const auth = { Authorization: 'Bearer ' + PropertiesService.getScriptProperties().getProperty('WA_TOKEN') };
  const meta = UrlFetchApp.fetch(`https://graph.facebook.com/${ADMIN.graph}/${media.id}`, { headers: auth, muteHttpExceptions: true });
  if (meta.getResponseCode() !== 200) throw fail(`media meta ${meta.getResponseCode()} ${meta.getContentText().slice(0, 200)}`);
  const info = JSON.parse(meta.getContentText());
  const mb = Number(info.file_size || 0) / 1048576;
  if (mb > ADMIN.mediaMaxMb) throw fail('media too big', `הקובץ גדול מדי (${Math.round(mb)} MB). אפשר עד ${ADMIN.mediaMaxMb} MB.`);
  if (!ADM_MEDIA_HOSTS_.test(String(info.url || ''))) throw fail('media url is not a Meta host: ' + String(info.url || '').slice(0, 80));   // הטוקן נשלח רק למטא
  const res = UrlFetchApp.fetch(info.url, { headers: auth, muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw fail(`media download ${res.getResponseCode()}`);
  const bytes = res.getContent();
  if (bytes.length > ADMIN.mediaMaxMb * 1048576) throw fail('media too big', `הקובץ גדול מדי. אפשר עד ${ADMIN.mediaMaxMb} MB.`);
  if (media.kind === 'pdf' && !(bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70)) throw fail('not a pdf', 'הקובץ לא נראה כמו PDF תקין. לא העליתי אותו.');
  return Utilities.newBlob(bytes, media.mime, media.name || 'file');
}

function admPublishMedia_(from, p) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  let blob;
  try { blob = admFetchMedia_(p.media); }
  catch (e) { Logger.log('admin media failed: %s', e); return admSend_(from, e.say || 'לא הצלחתי להוריד את הקובץ מוואטסאפ. שלחו אותו שוב.'); }
  const u = { kind: p.kind, subject: p.kind === 'event' ? p.subj : p.label, via: `הודעת וואטסאפ לבוט (מהמספר שמסתיים ב-${from.slice(-4)})`, kb: Math.round(blob.getBytes().length / 1024) };
  if (p.kind === 'event') {
    u.event = addEvent_(token, p.subj, p.body, new Date(p.at), blob, 'WhatsApp');
    u.path = u.event.poster;
  } else {
    uploadToGitHub_(token, p.path, blob.getBytes(), `Sheet from WhatsApp: ${p.name}`);
    u.path = p.path; u.name = p.name;
  }
  CacheService.getScriptCache().remove('adm:m:' + from);
  admSend_(from, 'קיבלתי, מעלה לאתר. אכתוב כשזה מופיע (2 עד 4 דקות).');
  admQueue_({ to: from, field: 'media:' + u.path, label: p.label, u, tries: 0 });
}

// ---------- אירועים שכבר באתר: רשימה ומחיקה ----------

function admEventList_() {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  const f = getFile_(token, CONFIG.eventsJson);
  let all = [];
  try { all = JSON.parse(f.text || '[]'); } catch (e) { all = []; }
  if (!Array.isArray(all)) all = [];
  const today = admToday_();
  return { token, sha: f.sha, all, shown: all.filter(e => e && e.poster && String(e.date || '') >= today) };
}

function admEvents_(from) {
  const shown = admEventList_().shown;
  admSend_(from, !shown.length ? 'אין עכשיו אירועים באתר.'
    : ['*אירועים באתר*'].concat(shown.map((e, i) => `${i + 1}. ${e.title} (עד ${admDay_(e.date)})`), ['למחיקה: אתר אירוע מחק 1']).join('\n'));
}

function admEventRemove_(from, n) {
  const shown = admEventList_().shown;
  if (!shown.length) return admSend_(from, 'אין עכשיו אירועים באתר.');
  const e = shown[n ? n - 1 : shown.length === 1 ? 0 : -1];
  if (!e) return admSend_(from, (n ? `אין אירוע מספר ${n}.` : 'איזה אירוע למחוק?') + '\n' + shown.map((x, i) => `${i + 1}. ${x.title} (עד ${admDay_(x.date)})`).join('\n') + '\nלמשל: אתר אירוע מחק 1');
  admAsk_(from, { kind: 'event-del', poster: e.poster, label: e.title }, ['*מחיקת אירוע מהאתר*', `${e.title} (עד ${admDay_(e.date)})`], 'האירוע והפוסטר שלו יימחקו מהאתר.');
}

function admEventDelete_(from, p) {
  const st = admEventList_();
  if (!st.all.some(e => e.poster === p.poster)) return admSend_(from, 'האירוע הזה כבר לא באתר.');
  putFile_(st.token, CONFIG.eventsJson, JSON.stringify(st.all.filter(e => e.poster !== p.poster), null, 2) + '\n', 'Event removed from WhatsApp', st.sha);
  try {   // הפוסטר עצמו: בלי הרשומה הוא כבר לא מוצג, והמחיקה שלו היא ניקיון
    const probe = UrlFetchApp.fetch(`${ghUrl_(p.poster)}?ref=${CONFIG.branch}`, { headers: ghHeaders_(st.token), muteHttpExceptions: true });
    if (probe.getResponseCode() === 200) UrlFetchApp.fetch(ghUrl_(p.poster), { method: 'delete', headers: ghHeaders_(st.token), contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ message: 'Event poster removed from WhatsApp', branch: CONFIG.branch, sha: JSON.parse(probe.getContentText()).sha }) });
  } catch (e) { Logger.log('poster delete failed: %s', e); }
  admSend_(from, `מוחק: ${p.label}. אכתוב כשזה יורד מהאתר (2 עד 3 דקות).`);
  admQueue_({ to: from, field: 'media:del:' + p.poster, label: p.label, gone: p.poster, tries: 0 });
  admMail_(from, `נמחק אירוע: ${p.label}`, 'האירוע והפוסטר שלו נמחקו מהאתר.');
}

/** בדיקה מול האתר החי אחרי העלאת קובץ או מחיקת אירוע. הדוח לוועד הוא אותו דוח של העלאה במייל. */
function admVerifyMedia_(j, left) {
  j.tries = (j.tries || 0) + 1;
  const again = j.tries < ADMIN.verifyTries;
  if (j.gone) {
    const list = fetchJson_(`${CONFIG.siteUrl}/${CONFIG.eventsJson}`);
    if (Array.isArray(list) && !list.some(e => e.poster === j.gone)) return admSend_(j.to, `✅ ירד מהאתר: ${j.label}.\n${CONFIG.siteUrl}`);
    return again ? left.push(j) : admSend_(j.to, `⚠️ האירוע נמחק, אבל האתר עדיין מציג אותו: ${j.label}. בדרך כלל זה מסתדר לבד תוך כמה דקות.`);
  }
  const [subject, body, pending] = buildReport_(PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN'), j.u);
  if (pending && again) return left.push(j);
  const lines = body.split('\n'), a = lines.findIndex(l => l.startsWith('הקובץ שהועלה')), b = lines.findIndex(l => l.startsWith('לבדיקה בעין'));
  admSend_(j.to, [subject].concat(lines.slice(a + 1, b < 0 ? lines.length : b).filter(Boolean), [CONFIG.siteUrl]).join('\n'));
  try { sendReport_(subject, body); } catch (e) { Logger.log('admin mail failed: %s', e); }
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
    if (j.u || j.gone) return admVerifyMedia_(j, left);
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

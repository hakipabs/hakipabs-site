// Scenario tests for cards.gs (form replies become congregant cards). All names, numbers and dates are fictional.
window.runCardsTests = function (pageCards) {
  const results = [];
  const check = (name, cond, info) => results.push({ name: 'cards: ' + name, ok: !!cond, info: cond ? '' : String(JSON.stringify(info)).slice(0, 700) });
  const props = PropertiesService.getScriptProperties();
  const forget = () => Object.keys(__cache).forEach(k => delete __cache[k]);

  // The headings as they are in the live responses sheet: the order is historic, and two questions about mail exist
  const HEAD = ['חותמת זמן', 'שם מלא', 'שם לעלייה לתורה (שם עברי ושם האב, למשל: יעקב בן אברהם)', 'כהן / לוי / ישראל', 'טלפון נייד', 'מייל (רשות)',
    'באיזה מניין שחרית אתה מתפלל בשבת?', 'כמה פעמים אתה בבית הכנסת בשבת?', 'יש לך בנים? (בכל גיל)'];
  for (let i = 1; i <= 10; i++) HEAD.push(`בן ${i}: שם לעלייה (למשל: משה בן יעקב)`, `בן ${i}: תאריך לידה`, `בן ${i}: נולד אחרי השקיעה?`);
  for (let i = 1; i <= 8; i++) HEAD.push(`יארצייט ${i}: שם הנפטר/ת (למשל: אברהם בן יצחק)`, `יארצייט ${i}: קרבה (אבא, אמא, סבא...)`, `יארצייט ${i}: תאריך פטירה עברי (למשל: ט"ו בשבט)`);
  HEAD.push('הסכמה', 'כתובת אימייל', 'פרשת בר המצווה שלך (רשות)', 'משהו שהגבאים צריכים לדעת? (רשות)', 'חבר עמותה?');
  for (let i = 1; i <= 10; i++) HEAD.push(`בן ${i}: פרשת שבת בר המצווה (אם לא ידוע, כתבו: לא ידוע)`);
  HEAD.push('תאריך לידה', 'נשוי?', 'שם מלא של האישה', 'שם האישה לברכה (למשל: רבקה בת אברהם)', 'תאריך לידה של האישה (רשות)');
  const day = s => new Date(s + 'T00:00:00+02:00');
  const reply = o => {
    const row = HEAD.map(() => '');
    Object.keys(o).forEach(k => { const i = HEAD.findIndex(h => h === k || h.startsWith(k + ':') || h.startsWith(k + ' (') || (k.includes(':') && h.startsWith(k))); if (i < 0) throw new Error('no heading ' + k); row[i] = o[k]; });
    __books.form1['Form Responses 1']._data.push(row);
  };
  const objs = n => { const d = __books.aly1[n]._data; return d.slice(1).map(r => Object.fromEntries(d[0].map((h, i) => [h, r[i] === undefined ? '' : String(r[i])]))); };
  const people = () => objs('מתפללים'), dates = () => objs('תאריכים');
  const log = () => __books.aly1['יומן']._data.slice(1);
  const cell = (tabName, row, h, v) => { const d = __books.aly1[tabName]._data; d[row][d[0].indexOf(h)] = v; };

  // 1. The Hebrew calendar, against the browser's own
  const intl = new Intl.DateTimeFormat('en-u-ca-hebrew', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });
  const EN = { Tishri: 'תשרי', Heshvan: 'חשוון', Kislev: 'כסלו', Tevet: 'טבת', Shevat: 'שבט', Adar: 'אדר', 'Adar I': "אדר א'", 'Adar II': "אדר ב'",
    Nisan: 'ניסן', Iyar: 'אייר', Sivan: 'סיוון', Tamuz: 'תמוז', Av: 'אב', Elul: 'אלול' };
  const bad = [];
  let count = 0;
  for (let t = Date.UTC(1925, 0, 1); t < Date.UTC(2075, 0, 1); t += 86400000 * 3, count++) {
    const ymd = new Date(t).toISOString().slice(0, 10), h = hebOf_(ymd);
    const p = Object.fromEntries(intl.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    if (!h || h.d !== Number(p.day) || h.m !== EN[p.month] || h.y !== parseInt(p.year, 10) || hebNth_(h, 0) !== ymd) bad.push([ymd, h, p.day + ' ' + p.month + ' ' + p.year]);
  }
  check(`Hebrew dates of 150 years match the browser (${count} days, both ways)`, count > 18000 && !bad.length, bad.slice(0, 5));
  const nth = (y, m, d) => { const g = hebOf_(hebNth_({ y, m, d }, 13)); return `${g.d} ${g.m} ${g.y}`; };
  check('born in Adar, bar mitzvah in a leap year: Adar II', nth(5771, "אדר א'", 5) === "5 אדר א' 5784" && nth(5770, 'אדר', 5) === '5 אדר 5783' && nth(5766, 'אדר', 5) === "5 אדר ב' 5779", [nth(5771, "אדר א'", 5), nth(5766, 'אדר', 5)]);
  check('born in Adar I or II, bar mitzvah in a plain year: Adar', nth(5768, "אדר ב'", 7) === '7 אדר 5781' && nth(5768, "אדר א'", 7) === '7 אדר 5781', nth(5768, "אדר ב'", 7));

  // 2. Reading what people write
  const heb = s => { const h = cardHebParse_(s); return h ? cardHebText_(h) : null; };
  const good = { 'ט"ו בשבט': 'ט"ו שבט', 'טו שבט': 'ט"ו שבט', '15 בשבט': 'ט"ו שבט', 'ט״ז בתמוז תשפ״ד': 'ט"ז תמוז', "כ' כסלו": "כ' כסלו", "ג' תשרי": "ג' תשרי", "ג' תשרי תש\"פ": "ג' תשרי",
    'כ"ג באדר ב\'': "כ\"ג אדר ב'", 'י"ד אדר א תשפד': "י\"ד אדר א'", 'ל בחשון': "ל' חשוון", 'י באב': "י' אב", 'ט באב התשנ"ט': "ט' אב", 'כט אלול': 'כ"ט אלול', 'ז אדר': "ז' אדר", 'ח מנחם אב': "ח' אב", 'ו לחודש סיון': "ו' סיוון", "א' באייר 5750": "א' אייר" };
  const wrong = Object.keys(good).filter(k => heb(k) !== good[k]);
  check('Hebrew dates as people write them', !wrong.length, wrong.map(k => [k, heb(k)]));
  const junk = ['12.3.2019', 'שבט', 'לא זוכר', 'ל"ב בשבט', "ל' בטבת", 'שבת חנוכה', '', 'ראש חודש אייר', '0 שבט', 'אב שבט'];
  check('what is not a Hebrew date is not guessed', junk.every(s => heb(s) === null), junk.map(s => [s, heb(s)]));
  const par = { 'פרשת נח': 'נח', 'נח': 'נח', 'חוקת': 'חקת', 'שבת פרשת תצווה': 'תצוה', 'פנחס': 'פינחס', 'וירא': 'וירא', 'ויקרא': 'ויקרא', 'מטות־מסעי': 'מטות מסעי', 'מטות-מסעי': 'מטות מסעי', 'פרשת שלח־לך': 'שלח', 'לך לך': 'לך לך',
    'כי תישא': 'כי תשא', 'נשא': 'נשא', 'ניצבים': 'נצבים', 'בחקתי': 'בחוקותי', 'בהעלתך': 'בהעלותך', 'קורח': 'קרח', 'שמות': 'שמות', 'שמיני': 'שמיני', 'בא': 'בא', 'בלק': 'בלק' };
  const wp = Object.keys(par).filter(k => cardParsha_(k) !== par[k]);
  check('parsha names in several spellings', !wp.length, wp.map(k => [k, cardParsha_(k)]));
  check('every parsha is found by its own name only', CARD_PARSHIYOT_.every(p => cardParsha_(p) === p), CARD_PARSHIYOT_.filter(p => cardParsha_(p) !== p));
  check('not a parsha', ['שבת חנוכה', 'לא ידוע', '', 'דוד'].every(s => cardParsha_(s) === ''), 0);
  check('"unknown" in several ways', ['לא ידוע', 'לא יודע', 'לא זוכר בדיוק', 'אני לא יודע', '', '?', '-', 'אין'].every(cardUnknown_) && !['נח', 'לך לך', 'ואתחנן'].some(cardUnknown_), 0);

  const yr = { 5745: 'תשמ"ה', 5750: 'תש"ן', 5744: 'תשמ"ד', 5700: 'ת"ש', 5715: 'תשט"ו', 5776: 'תשע"ו', 5720: 'תש"ך', 5698: 'תרצ"ח', 5787: 'תשפ"ז', 5775: 'תשע"ה' };
  check('Hebrew years, written and read back', Object.keys(yr).every(y => hebYearText_(Number(y)) === yr[y]) &&
    Array.from({ length: 200 }, (_, i) => 5600 + i).every(y => hebYearParse_(hebYearText_(y).replace(/["']/g, '')) === y), Object.keys(yr).map(y => hebYearText_(Number(y))));
  const birth = s => { const h = cardBirth_(s); return h ? cardBirthText_(h) : null; };
  const births = { 'ט"ו בשבט תשמ"ה': 'ט"ו שבט תשמ"ה', 'טו שבט ה\'תשמ"ה': 'ט"ו שבט תשמ"ה', '15 שבט 5745': 'ט"ו שבט תשמ"ה', '4.8.1985': 'י"ז אב תשמ"ה', '1985-08-04': 'י"ז אב תשמ"ה', "ה' אדר א' תשמ\"ד": "ה' אדר א' תשמ\"ד",
    'ט"ו שבט': null, "ה' אדר תשמ\"ד": null, "ה' אדר א' תשמ\"ה": null, "ל' חשוון תשמ\"ה": null, 'לא יודע': null, '': null };
  check('birth dates in the sheet: Hebrew with a year, or civil', Object.keys(births).every(k => birth(k) === births[k]), Object.keys(births).map(k => [k, birth(k)]));

  // 3. Setup
  __typedSheets = true;
  __resetSheets(ALY_TABS_, 'aly1');
  __resetSheets({ a: ['גיליון1', ['שם מלא']], f: ['Form Responses 1', HEAD] }, 'form1');
  props.setProperty('ALIYOT_SHEET_ID', 'aly1');
  props.setProperty('MEMBERS_SHEET_ID', '');
  props.setProperty('CARDS_DONE_UNTIL', '');
  __triggers.length = 0; __sent.length = 0; forget();
  let err = '';
  try { setupCards(); } catch (e) { err = String(e); }
  check('setup without the responses sheet stops, and changes nothing', /MEMBERS_SHEET_ID/.test(err) && !__triggers.length && !__books.aly1['מתפללים'], err);
  cardsSync();
  check('the trigger without setup does nothing', !__books.aly1['מתפללים'] && !log().length, log());

  __hebcalDown = false; __fetched.length = 0;
  __hebcalItems = [{ date: '2009-07-18', category: 'parashat', hebrew: 'פרשת מטות־מסעי' }];
  // born 25 Tamuz 5756 = 12.7.1996; the 13th Hebrew birthday is 17.7.2009, a Friday
  reply({ 'חותמת זמן': new Date('2026-10-31T22:04:33+02:00'), 'שם מלא': 'ראובן ישראלי', 'שם לעלייה לתורה': 'ראובן בן יעקב', 'כהן / לוי / ישראל': 'לוי', 'טלפון נייד': '050-3330001', 'מייל': 'old@example.com',
    'באיזה מניין שחרית אתה מתפלל בשבת?': "מניין ב' (8:00 הודו, היכל)", 'בן 1: שם': 'שמעון בן ראובן', 'בן 1: תאריך לידה': day('1996-07-12'), 'יארצייט 1: שם': 'יעקב בן יצחק', 'יארצייט 1: קרבה': 'אבא', 'יארצייט 1: תאריך': 'ט"ו בשבט' });
  props.setProperty('MEMBERS_SHEET_ID', 'form1');
  __triggers.push({ fn: 'aliyotTick', how: 'x' });
  setupCards(); setupCards();
  check('setup twice: one trigger on the form, one a day, and the other triggers stay', JSON.stringify(__triggers.map(t => t.fn + ' ' + t.how)) === '["aliyotTick x","cardsSync form:form1","cardsSync daily:4"]', __triggers);
  let p = people()[0], d = dates();
  check('an old reply, from before the new questions, becomes one card', people().length === 1 && p['מספר'] === '1' && p['שם מלא'] === 'ראובן ישראלי' && p['טלפון'] === '0503330001' && p['מניין'] === "מניין ב'" && p['מייל'] === 'old@example.com' &&
    p['נשוי'] === '' && p['תאריך לידה'] === '' && p['עודכן מהטופס'] === '2026-10-31 22:04', p);
  const head = () => __books.aly1['מתפללים']._data[0];
  check('the WhatsApp column sits right after the phone, with a link that opens a chat', head().indexOf('וואטסאפ') === head().indexOf('טלפון') + 1 && head().filter(h => h === 'וואטסאפ').length === 1 && p['וואטסאפ'] === 'https://wa.me/972503330001', [head(), p]);
  const raw = (n, h) => { const t = __books.aly1[n]._data; return t[1][t[0].indexOf(h)]; };
  check('phone and dates are kept as text, with the leading 0', raw('מתפללים', 'טלפון') === '0503330001' && raw('תאריכים', 'תאריך לידה') === 'כ"ה תמוז תשנ"ו' && raw('מתפללים', 'מספר') === '1', [raw('מתפללים', 'טלפון'), raw('תאריכים', 'תאריך לידה')]);
  cell('מתפללים', 1, 'טלפון', 503330001); cardsSync();
  check('a phone that lost its 0 gets it back', raw('מתפללים', 'טלפון') === '0503330001', raw('מתפללים', 'טלפון'));
  check('its dates: the son and the yahrzeit, linked by number', d.length === 2 && d.every(x => x['מספר מתפלל'] === '1' && x['מתפלל'] === 'ראובן ישראלי' && x['מקור'] === 'טופס'), d);
  check('no parsha: worked out from the birth date, and marked for checking', d[0]['סוג'] === 'בר מצווה' && d[0]['פרשה'] === 'מטות מסעי' && d[0]['תאריך לידה'] === 'כ"ה תמוז תשנ"ו' && d[0]['תאריך עברי'] === 'כ"ה תמוז' && d[0]['לבדיקה'] === CARD_NOTE_.calc, d[0]);
  check('Hebcal is asked about a Shabbat, never about a birth date', __fetched.length === 1 && __fetched[0].includes('start=2009-07-18&end=2009-07-18') && !__fetched[0].includes('1996'), __fetched);
  check('yahrzeit: relation and a clean Hebrew date, nothing to check', d[1]['סוג'] === 'יארצייט' && d[1]['של מי'] === 'יעקב בן יצחק' && d[1]['קרבה'] === 'אבא' && d[1]['תאריך עברי'] === 'ט"ו שבט' && d[1]['לבדיקה'] === '', d[1]);
  check('nothing is sent on WhatsApp', !__sent.length, __sent);

  // 4. By hand, then a new reply by the same person
  cell('מתפללים', 1, 'שמות נוספים', 'רובי ישראלי'); cell('מתפללים', 1, 'הערות הוועד', 'קורא בתורה'); cell('מתפללים', 1, 'שם מלא', 'ראובן ישראלי (רובי)');
  __books.aly1['תאריכים']._data.push(['', 'ראובן ישראלי (רובי)', 'יארצייט', 'סבתא רבקה', '', 'משהו באדר', '', '', '', 'ידני', '']);
  cardsSync();
  check('a hand edit survives the next run, and an old reply is not read again', people().length === 1 && people()[0]['שם מלא'] === 'ראובן ישראלי (רובי)', people());
  d = dates();
  check('a row added by hand gets its number, and an unreadable date is marked', d.length === 3 && d[2]['מספר מתפלל'] === '1' && d[2]['לבדיקה'] === CARD_NOTE_.heb, d[2]);
  cell('תאריכים', 3, 'תאריך עברי', "ז' אדר"); cell('תאריכים', 1, 'לבדיקה', '');
  cardsSync(); d = dates();
  check('fixed by hand: the mark is cleared; confirmed parsha: the mark does not come back', d[2]['לבדיקה'] === '' && d[2]['תאריך עברי'] === "ז' אדר" && d[0]['לבדיקה'] === '' && d[0]['פרשה'] === 'מטות מסעי', d);

  __hebcalItems = [{ date: '1993-05-22', category: 'parashat', hebrew: 'פרשת במדבר' }];
  const full = { 'חותמת זמן': new Date('2026-12-28T09:00:00+02:00'), 'שם מלא': 'ראובן ישראלי', 'שם לעלייה לתורה': 'ראובן בן יעקב', 'כהן / לוי / ישראל': 'לוי', 'טלפון נייד': 503330001, 'כתובת אימייל': 'new@example.com',
    'באיזה מניין שחרית אתה מתפלל בשבת?': 'משתנה, פעם כאן ופעם כאן', 'חבר עמותה?': 'כן', 'תאריך לידה': day('1980-05-14'), 'פרשת בר המצווה שלך': 'פרשת במדבר', 'נשוי?': 'כן', 'שם מלא של האישה': 'לאה ישראלי',
    'שם האישה לברכה': 'לאה בת אברהם', 'תאריך לידה של האישה': day('1982-01-01'), 'בן 1: שם': 'שמעון בן ראובן', 'בן 1: תאריך לידה': day('1996-07-12'), 'בן 1: פרשת': 'שבת חנוכה',
    'בן 2: שם': 'לוי בן ראובן', 'בן 2: תאריך לידה': day('2015-03-01'), 'בן 2: פרשת': 'תצווה', 'יארצייט 1: שם': 'יעקב בן יצחק', 'יארצייט 1: תאריך': 'בערך בחנוכה' };
  reply(full);
  cardsSync();
  p = people()[0]; d = dates();
  check('a second reply updates the same card', people().length === 1 && p['מספר'] === '1' && p['מייל'] === 'new@example.com' && p['מניין'] === 'משתנה' && p['חבר עמותה'] === 'כן', people());
  check('birth date and the wife\'s details', p['תאריך לידה'] === 'כ"ח אייר תש"ם' && p['נשוי'] === 'כן' && p['שם האישה'] === 'לאה ישראלי' && p['שם האישה לברכה'] === 'לאה בת אברהם' && p['תאריך לידה של האישה'] === "ו' טבת תשמ\"ב", p);
  check('the hand-only columns stay', p['שמות נוספים'] === 'רובי ישראלי' && p['הערות הוועד'] === 'קורא בתורה', p);
  check('dates from the form are replaced, the one added by hand stays', d.length === 5 && d.filter(x => x['מקור'] === 'ידני').length === 1 && d.filter(x => x['של מי'] === 'שמעון בן ראובן').length === 1, d);
  const by = who => d.find(x => x['של מי'] === who);
  check('his own bar mitzvah: the parsha he gave, no mark', by('ראובן בן יעקב')['פרשה'] === 'במדבר' && by('ראובן בן יעקב')['קרבה'] === 'המתפלל עצמו' && by('ראובן בן יעקב')['לבדיקה'] === '', d);
  check('a stated parsha is written in its usual spelling', by('לוי בן ראובן')['פרשה'] === 'תצוה' && by('לוי בן ראובן')['לבדיקה'] === '', d);
  check('what is not a parsha stays as written, marked', by('שמעון בן ראובן')['פרשה'] === 'שבת חנוכה' && by('שמעון בן ראובן')['לבדיקה'] === CARD_NOTE_.parsha, d);
  check('an unreadable yahrzeit stays as written, marked', by('יעקב בן יצחק')['תאריך עברי'] === 'בערך בחנוכה' && by('יעקב בן יצחק')['לבדיקה'] === CARD_NOTE_.heb, d);

  reply({ 'חותמת זמן': new Date('2026-12-28T10:00:00+02:00'), 'שם מלא': 'ראובן ישראלי', 'טלפון נייד': '0503330001', 'נשוי?': 'לא' });
  cardsSync(); p = people()[0];
  check('a question left empty does not erase the card; "not married" clears the wife\'s details', p['שם לעלייה'] === 'ראובן בן יעקב' && p['תאריך לידה'] === 'כ"ח אייר תש"ם' && p['נשוי'] === 'לא' && !p['שם האישה'] && !p['שם האישה לברכה'] && !p['תאריך לידה של האישה'], p);

  // 5. Who is who
  reply({ 'חותמת זמן': new Date('2026-12-28T11:00:00+02:00'), 'שם מלא': 'שמעון ישראלי', 'טלפון נייד': '0503330001' });
  reply({ 'חותמת זמן': new Date('2026-12-28T12:00:00+02:00'), 'שם מלא': 'ראובן ישראלי', 'טלפון נייד': '0503330002' });
  cardsSync();
  check('a son with the same phone, and a namesake with another phone, get their own cards', JSON.stringify(people().map(x => x['מספר'])) === '["1","2","3"]' && people()[1]['שם מלא'] === 'שמעון ישראלי', people());
  __books.aly1['מתפללים']._data.push(['', 'יהודה כהן']);
  cardsSync();
  check('a person added by hand gets a number, and no link while there is no phone', people()[3]['מספר'] === '4' && people()[3]['וואטסאפ'] === '', people()[3]);
  reply({ 'חותמת זמן': new Date('2026-12-28T13:00:00+02:00'), 'שם מלא': 'יהודה  כהן', 'טלפון נייד': '0503330004' });
  cardsSync();
  check('and his reply fills the same card, with the link', people().length === 4 && people()[3]['טלפון'] === '0503330004' && people()[3]['וואטסאפ'] === 'https://wa.me/972503330004', people());
  cell('מתפללים', 4, 'טלפון', '02-5550100'); cell('מתפללים', 1, 'וואטסאפ', 'typed by hand');
  cardsSync();
  check('a landline gets no link, and a link changed by hand is put back', people()[3]['וואטסאפ'] === '' && people()[0]['וואטסאפ'] === 'https://wa.me/972503330001', people());
  { const t = __books.aly1['מתפללים']._data, c = t[0].indexOf('וואטסאפ'); t.forEach(r => r.splice(c, 1)); }
  cardsSync();
  check('a deleted WhatsApp column comes back after the phone, filled', head().indexOf('וואטסאפ') === head().indexOf('טלפון') + 1 && people()[1]['וואטסאפ'] === 'https://wa.me/972503330001' && people()[3]['וואטסאפ'] === '' && people()[3]['מייל'] === '', [head(), people()]);
  __books.aly1['מתפללים']._data.splice(3, 1);
  cardsSync();
  check('a deleted card does not come back', people().length === 3, people());

  // 6. Trouble
  reply({ 'חותמת זמן': new Date('2026-12-28T14:00:00+02:00'), 'שם מלא': '=HYPERLINK("x")', 'טלפון נייד': '0503330005', 'תאריך לידה': day('1996-07-12') });
  forget(); __hebcalDown = true;
  cardsSync(); d = dates();
  check('text that looks like a formula is defused', people()[3]['שם מלא'].startsWith('HYPERLINK'), people()[3]);
  let row = d[d.length - 1];
  check('no answer from Hebcal: the card is kept, the parsha waits', row['פרשה'] === '' && row['לבדיקה'] === CARD_NOTE_.later, row);
  __hebcalDown = false; __hebcalItems = [{ date: '2009-07-18', category: 'holiday', hebrew: 'שבת חול המועד' }]; forget();
  cardsSync(); d = dates(); row = d[d.length - 1];
  check('a Shabbat of a holiday has no parsha, and the note says so', row['פרשה'] === '' && row['לבדיקה'] === CARD_NOTE_.holiday, row);
  __hebcalItems = [{ date: '2009-07-18', category: 'parashat', hebrew: 'פרשת מטות־מסעי' }]; forget();
  cardsSync(); d = dates(); row = d[d.length - 1];
  check('the next run fills it', row['פרשה'] === 'מטות מסעי' && row['לבדיקה'] === CARD_NOTE_.calc, row);
  cell('תאריכים', d.length, 'לבדיקה', 'דיברתי איתו'); cardsSync(); d = dates();
  check('a note written by hand is not touched', d[d.length - 1]['לבדיקה'] === 'דיברתי איתו', d[d.length - 1]);

  __maxRows = __books.aly1['מתפללים']._data.length;
  reply({ 'חותמת זמן': new Date('2026-12-28T14:30:00+02:00'), 'שם מלא': 'זבולון לוי', 'טלפון נייד': '0503330009' });
  cardsSync(); __maxRows = 0;
  check('a full sheet gets another row', people().some(x => x['שם מלא'] === 'זבולון לוי'), log());

  // Columns moved around: read by heading
  const ppl = __books.aly1['מתפללים']._data;
  ppl.forEach(r => { while (r.length < CARD.people[1].length) r.push(''); r.reverse(); });
  reply({ 'חותמת זמן': new Date('2026-12-28T15:00:00+02:00'), 'שם מלא': 'גד לוי', 'טלפון נייד': '0503330006' });
  cardsSync();
  check('columns in another order still work', people().find(x => x['שם מלא'] === 'גד לוי')['טלפון'] === '0503330006', people());
  const at = ppl[0].indexOf('טלפון'); ppl[0][at] = 'נייד';
  reply({ 'חותמת זמן': new Date('2026-12-28T16:00:00+02:00'), 'שם מלא': 'אשר לוי', 'טלפון נייד': '0503330007' });
  const n = people().length; cardsSync();
  check('a renamed heading stops the run and is logged', people().length === n && log().some(r => /חסרות הכותרות: טלפון/.test(r[3])), log());
  ppl[0][at] = 'טלפון'; cardsSync();
  check('and once it is back, the waiting reply is read', people().some(x => x['שם מלא'] === 'אשר לוי'), people());

  // A responses sheet kept in another time zone: the day of a date answer does not move
  __bookTz = 'Asia/Tokyo';
  reply({ 'חותמת זמן': new Date('2026-12-28T17:00:00+02:00'), 'שם מלא': 'דן לוי', 'טלפון נייד': '0503330008', 'תאריך לידה': new Date('1990-06-10T00:00:00+09:00') });
  cardsSync(); __bookTz = '';
  check('a birth date is read in the time zone of the responses sheet', people().find(x => x['שם מלא'] === 'דן לוי')['תאריך לידה'] === 'י"ז סיוון תש"ן', people().slice(-1));

  // 7. The page on the site: doPost -> cardIntake_
  const fresh7 = () => {
    __resetSheets(ALY_TABS_, 'aly1'); __resetSheets({ f: ['Form Responses 1', HEAD] }, 'form1');
    // the live sheet, set up before the column of the haftara existed
    __books.aly1['מתפללים'] = undefined; delete __books.aly1['מתפללים'];
    const was = CARD.dates[1]; CARD.dates[1] = was.filter(h => h !== 'הפטרה'); cardTab_('dates'); CARD.dates[1] = was;
    props.setProperty('CARDS_DONE_UNTIL', ''); __triggers.length = 0; __hebcalItems = [{ date: '2009-07-18', category: 'parashat', hebrew: 'פרשת מטות־מסעי' }]; forget(); setupCards(); __sent.length = 0;
  };
  const post = card => JSON.parse(doPost({ postData: { contents: JSON.stringify({ k: 'k123', op: 'card', card }) } }).text);
  const me = o => Object.assign({ part: 'me', name: 'ראובן ישראלי', phone: '050-3330001', aliya: 'ראובן בן יעקב', tribe: 'לוי', birth: { d: 25, m: 'תמוז', y: 5756 }, minyan: "מניין ב'", attend: 'לפעמים', assoc: 'ההורים חברים', married: 'לא', consent: true }, o);
  const them = o => Object.assign({ part: 'dates', name: 'ראובן ישראלי', phone: '0503330001', consent: true, own: { parsha: '', haftara: '' }, family: [], yahrzeits: [] }, o);
  fresh7();
  check('setup adds the haftara column to a sheet from before it', __books.aly1['תאריכים']._data[0].slice(-1)[0] === 'הפטרה' && __books.aly1['תאריכים']._data[0].length === CARD.dates[1].length, __books.aly1['תאריכים']._data[0]);
  let r7 = post(me());
  p = people()[0]; d = dates();
  check('page, my details: a card, and my bar mitzvah worked out from the Hebrew date', r7.ok === true && p['תאריך לידה'] === 'כ"ה תמוז תשנ"ו' && p['טלפון'] === '0503330001' && p['חבר עמותה'] === 'ההורים חברים' && d.length === 1 &&
    d[0]['קרבה'] === 'המתפלל עצמו' && d[0]['של מי'] === 'ראובן בן יעקב' && d[0]['פרשה'] === 'מטות מסעי' && d[0]['לבדיקה'] === CARD_NOTE_.calc, [r7, p, d]);
  check('saving from the page does not skip replies of the old form', !props.getProperty('CARDS_DONE_UNTIL'), 0);
  check('the log says who saved a card, without its details', log().some(r => r[2] === 'כרטיס מתפלל נשמר מהאתר' && r[3] === 'הפרטים שלי' && r[4] === 'ראובן ישראלי') && !log().some(r => /תמוז|יעקב|@/.test(r.join(' '))), log());
  r7 = post(them({ own: { parsha: 'במדבר', haftara: 'מחר חודש (ערב ראש חודש)' }, family: [{ rel: 'בן', name: 'שמעון בן ראובן', birth: { d: 10, m: 'אדר', y: 5775 }, parsha: 'תצוה', haftara: 'זכור' }], yahrzeits: [{ name: 'יעקב בן יצחק', rel: 'אבא', day: { d: 15, m: 'שבט' } }] }));
  d = dates();
  check('page, dates: my parsha and haftara go on the row that was there', r7.ok && people().length === 1 && d.length === 3 && d[0]['פרשה'] === 'במדבר' && d[0]['הפטרה'] === 'מחר חודש (ערב ראש חודש)' && d[0]['לבדיקה'] === '' && d[0]['תאריך לידה'] === 'כ"ה תמוז תשנ"ו', d);
  check('page, dates: a son and a yahrzeit', d[1]['של מי'] === 'שמעון בן ראובן' && d[1]['תאריך לידה'] === "י' אדר תשע\"ה" && d[1]['פרשה'] === 'תצוה' && d[1]['הפטרה'] === 'זכור' && d[2]['תאריך עברי'] === 'ט"ו שבט' && d[2]['קרבה'] === 'אבא' && !d[2]['לבדיקה'], d);
  post(them({ yahrzeits: [{ name: 'רחל בת לאה', rel: 'סבתא', day: { d: 3, m: "אדר ב'" } }] }));
  post(them({ family: [{ rel: 'בן', name: 'שמעון  בן ראובן', birth: { d: 11, m: 'אדר', y: 5775 }, parsha: '', haftara: '' }] }));
  d = dates();
  check('sending again adds or updates, and never removes', d.length === 4 && d[1]['תאריך לידה'] === 'י"א אדר תשע"ה' && d[1]['פרשה'] === 'תצוה' && d[1]['הפטרה'] === 'זכור' && d[3]['תאריך עברי'] === "ג' אדר ב'", d);
  post(me({ birth: { d: 1, m: 'ניסן', y: 5750 } })); d = dates();
  check('a corrected birth date keeps the parsha he gave', d[0]['פרשה'] === 'במדבר' && d[0]['תאריך לידה'] === "א' ניסן תש\"ן" && people()[0]['תאריך לידה'] === "א' ניסן תש\"ן", d[0]);
  check('the names on the cards are known when the gabbaim write down olim', ['ראובן ישראלי', 'ראובן בן יעקב', 'שמעון בן ראובן'].every(n => alyMatch_(n, alyKnown_('')).known) && !alyMatch_('יעקב בן יצחק', alyKnown_('')).known, Object.keys(alyKnown_('')));

  fresh7();
  post(them({ own: { parsha: '', haftara: 'שקלים' } })); d = dates();
  check('dates first, without a card: a card with a name and a phone, and the row waits', people().length === 1 && people()[0]['שם מלא'] === 'ראובן ישראלי' && d.length === 1 && d[0]['של מי'] === 'ראובן ישראלי' && d[0]['לבדיקה'] === CARD_NOTE_.noParsha, d);
  post(me()); d = dates();
  check('my details later complete that row', people().length === 1 && d.length === 1 && d[0]['של מי'] === 'ראובן בן יעקב' && d[0]['פרשה'] === 'מטות מסעי' && d[0]['הפטרה'] === 'שקלים', d);
  __hebcalItems = [{ date: '2008-07-19', category: 'parashat', hebrew: 'פרשת בלק' }]; forget();
  post(me({ birth: { d: 11, m: 'תמוז', y: 5755 } })); d = dates();
  check('a parsha we worked out is worked out again when the birth date changes', d[0]['פרשה'] === 'בלק' && d[0]['לבדיקה'] === CARD_NOTE_.calc, d);
  __hebcalDown = true; forget();
  r7 = post(them({ family: [{ rel: 'בן', name: 'לוי בן ראובן', birth: { d: 1, m: 'ניסן', y: 5750 } }] }));
  check('no answer from Hebcal: saved, and the parsha waits', r7.ok && dates()[1]['לבדיקה'] === CARD_NOTE_.later, [r7, dates()]);
  __hebcalDown = false;

  fresh7();
  r7 = post(me({ birth: null, attend: '', assoc: '', married: '' })); p = people()[0];
  check('only what is a must: a card is saved, without an empty date row', r7.ok && p['כהן/לוי/ישראל'] === 'לוי' && !p['תאריך לידה'] && !p['נשוי'] && !dates().length, [r7, p, dates()]);
  r7 = post(them({ family: [{ rel: 'חתן', name: 'דן בן יוסף' }, { rel: 'אבא', name: 'יעקב בן אברהם' }, { rel: 'חם', name: 'משה בן עמרם', parsha: 'נח', haftara: 'זכור', birth: { d: 10, m: 'אדר', y: 5715 } }, { rel: 'בן', name: 'שמעון בן ראובן' }] })); d = dates();
  check('a son-in-law, a father and a father-in-law: the name is enough, nothing waits for a check, and of the fathers only the name is kept', r7.ok && d.map(x => x['קרבה']).join() === 'חתן,אבא,חם,בן' && d.slice(0, 3).every(x => !x['לבדיקה']) && !d[2]['פרשה'] && !d[2]['הפטרה'] && !d[2]['תאריך לידה'] && d[3]['לבדיקה'] === CARD_NOTE_.noParsha, d);
  check('and their names are known when olim are written down', ['דן בן יוסף', 'יעקב בן אברהם', 'משה בן עמרם'].every(n => alyMatch_(n, alyKnown_('')).known), 0);
  post(them({ family: [{ rel: 'חתן', name: 'דן בן יוסף', parsha: 'בלק' }] })); d = dates();
  check('a parsha sent later goes on the same row', d.length === 4 && d[0]['פרשה'] === 'בלק', d);
  post(me()); post(me({ attend: '', married: '', birth: null })); p = people()[0];
  check('sending again with blanks does not erase', p['נוכחות'] === 'לפעמים' && p['נשוי'] === 'לא' && p['תאריך לידה'] === 'כ"ה תמוז תשנ"ו', p);

  const blank = { update: true, aliya: '', tribe: '', minyan: '', attend: '', assoc: '', married: '', birth: null };
  r7 = post(me(Object.assign({}, blank, { mail: 'a@example.com' }))); p = people()[0];
  check('an update with one detail changes only that', r7.ok && people().length === 1 && p['מייל'] === 'a@example.com' && p['שם לעלייה'] === 'ראובן בן יעקב' && p['מניין'] === "מניין ב'" && dates().length === 5, [r7, p, dates()]);
  check('an update with nothing in it is refused', post(me(blank)).field === 'empty', 0);

  const rows7 = () => people().length + ':' + dates().length, was7 = rows7();
  const refuse = { part: me({ part: 'x' }), name: me({ name: ' ' }), phone: me({ phone: '050-12345' }), consent: me({ consent: 'yes' }), tribe: me({ tribe: 'אחר' }), birth: me({ birth: { d: 5, m: 'אדר', y: 5744 } }), married: me({ married: 'אולי' }), wifeBirth: me({ married: 'כן', wifeBirth: { d: 5, m: 'אדר', y: 5744 } }),
    mail: me({ mail: 'abc' }), minyan: me({ minyan: '' }), aliya: me({ aliya: '==' }), family: them({ family: [{ rel: 'בן', name: 'דן', birth: { d: 30, m: 'טבת', y: 5770 } }] }), yahrzeits: them({ yahrzeits: [{ name: 'דן', day: { d: 31, m: 'שבט' } }] }), empty: them({}) };
  const got = Object.keys(refuse).filter(k => { const x = post(refuse[k]); return x.ok !== false || x.error !== 'bad' || x.field !== k; });
  check('what is missing or wrong is refused, by field, and nothing is written', !got.length && rows7() === was7, got.map(k => [k, post(refuse[k])]));
  const future = post(me({ birth: { d: 29, m: 'אלול', y: hebOf_(cardYmd_(new Date())).y } })), many = post(them({ family: Array(21).fill({ rel: 'בן', name: 'דן בן דן' }) })), odd = post(them({ family: [{ rel: 'שכן', name: 'דן בן דן' }] }));
  check('a birth date in the future, too many rows, or no object at all', future.field === 'birth' && many.field === 'family' && odd.field === 'family' && [null, 'x', [], 5].every(x => post(x).ok === false) && rows7() === was7, [future, many]);
  post(me({ name: '=IMPORTXML("x")', phone: '0503330002' }));
  check('text that looks like a formula is defused here too', people().some(x => x['שם מלא'].startsWith('IMPORTXML')), people());
  check('without the key nothing is saved', doPost({ postData: { contents: JSON.stringify({ k: 'no', op: 'card', card: me() }) } }).text === 'forbidden', 0);
  __cache['card:' + Utilities.formatDate(new Date(), ALIYOT.tz, 'yyyy-MM-dd HH')] = String(CARD.perHour);
  check('too many in an hour: asked to come back later', post(me()).error === 'busy', 0);
  forget();
  check('nothing is sent on WhatsApp from the page', !__sent.length, __sent);

  // 8. What the real page sent (collected by run_tests.py from card.html) is accepted as it is
  if (pageCards) {
    fresh7();
    const ans = pageCards.map(post); p = people()[0]; d = dates();
    check('the real page: both parts are accepted', ans.length === 3 && ans.every(x => x.ok), ans);
    check('the real page: the card', p['שם מלא'] === 'ראובן ישראלי' && p['תאריך לידה'] === 'י"ז אב תשמ"ה' && p['מניין'] === "מניין א'" && people().length === 1 && p['שם לעלייה'] === 'ראובן בן יעקב' && p['שם האישה לברכה'] === 'לאה בת אברהם' && p['חבר עמותה'] === 'ההורים חברים' && !p['תאריך לידה של האישה'], p);
    check('the real page: the dates', d.length === 7 && d[0]['פרשה'] === 'נח' && d[0]['הפטרה'] === 'מחר חודש (ערב ראש חודש)' && d[1]['תאריך לידה'] === "ה' אדר א' תשע\"ד" && d[2]['של מי'] === 'לוי בן ראובן' && d[3]['קרבה'] === 'חתן' && d[4]['של מי'] === 'יעקב בן אברהם' && d[5]['קרבה'] === 'חם' && d[6]['תאריך עברי'] === 'ט"ו שבט' && d[6]['קרבה'] === 'אבא', d);
  }

  // 9. The dates reach the gabbaim before Shabbat
  fresh7();
  const G1 = '972502220001', G2 = '972502220002', SH9 = '2027-01-16', A9 = "מניין א'", B9 = "מניין ב'";
  const realNow = window.alyNow_, at9 = iso => { const x = new Date(iso); window.alyNow_ = () => x; return x; };
  const cal9 = [{ date: '2027-01-09', category: 'parashat', hebrew: 'פרשת וארא' }, { date: SH9, category: 'parashat', hebrew: 'פרשת בא' }, { date: '2027-01-23', category: 'parashat', hebrew: 'פרשת בשלח' }];
  __hebcalItems = cal9; __shabbatJson = null; forget(); props.setProperty('CARD_DATES_TOLD', '');
  __books.aly1['גבאים']._data.push(['דוד כהן', G1, A9], ['יוסי ישראלי', G2, B9]);
  const pt = cardTable_('people'), dt = cardTable_('dates');
  const man = (id, name, minyan, o) => pt.add(Object.assign({ 'מספר': id, 'שם מלא': name, 'מניין': minyan }, o));
  const yahr = (id, who, rel, heb) => dt.add({ 'מספר מתפלל': id, 'מתפלל': '', 'סוג': 'יארצייט', 'של מי': who, 'קרבה': rel, 'תאריך עברי': heb, 'מקור': 'טופס' });
  const barm = (id, who, rel, parsha, birth, o) => dt.add(Object.assign({ 'מספר מתפלל': id, 'מתפלל': '', 'סוג': 'בר מצווה', 'של מי': who, 'קרבה': rel, 'פרשה': parsha, 'תאריך לידה': birth || '', 'מקור': 'טופס' }, o));
  man('1', 'ראובן כהן', A9, { 'שם לעלייה': 'ראובן בן יעקב', 'טלפון': '050-0000011' }); man('2', 'שמעון לוי', B9, { 'טלפון': '0500000012' }); man('3', 'לוי ישראלי', 'משתנה', { 'שמות נוספים': 'לייבי ישראלי, לייבל ישראלי' }); man('4', 'דן גד', A9);
  yahr('1', 'יעקב בן משה', 'אבא', 'י"א שבט'); yahr('1', 'רחל בת לאה', 'אמא', "ח' שבט"); yahr('1', 'משה בן דן', 'סבא', "ז' שבט"); yahr('2', 'יוסף בן דן', '', 'י"ד שבט');
  barm('1', 'ראובן בן יעקב', 'המתפלל עצמו', 'בא', "ט' שבט תש\"ן", { 'הפטרה': 'מחר חודש' });
  barm('2', 'יוסף בן שמעון', 'בן', 'חוקת', ''); barm('2', 'נועם בן שמעון', 'בן', 'בא', "ח' שבט תשפ\"ב"); barm('3', 'גד בן לוי', 'בן', 'בא', "ו' שבט תשע\"ד", { 'לבדיקה': CARD_NOTE_.calc }); barm('4', 'אשר בן נפתלי', 'חם', 'בא', "ט' שבט תשט\"ו", { 'לבדיקה': CARD_NOTE_.calc }); barm('4', 'גדעון בן יואש', 'אבא', 'בא');
  const oleh = (ymd, label, what, name) => __books.aly1['עליות']._data.push(['1', ymd, label, A9, what, name, '', '', '']);
  oleh('2026-12-26', 'פרשת ויחי', 'שלישי', 'הרב ראובן כהן'); oleh('2026-12-19', 'פרשת ויגש', 'כהן', 'ראובן כהן'); oleh('2027-01-02', 'פרשת שמות', 'גלילה', 'ראובן כהן'); oleh('2027-01-02', 'פרשת שמות', 'שישי', 'לייבי משה ישראלי');
  at9('2027-01-14T19:00:00+02:00');
  const due9 = cardDue_(SH9, 'פרשת בא'), of9 = n => due9.find(x => x.name === n) || { lines: [] };
  check('due: a yahrzeit on Shabbat or in the six days after it, not the day before', of9('ראובן כהן').lines.length === 3 && !JSON.stringify(due9).includes('משה בן דן'), [hebOf_(SH9), due9]);
  check('due: how a yahrzeit is written', of9('ראובן כהן').lines[0] === '🕯 יארצייט: יעקב בן משה (אבא), י"א שבט, יום שלישי 19.1' && of9('ראובן כהן').lines[1] === "🕯 יארצייט: רחל בת לאה (אמא), ח' שבט, בשבת עצמה" && of9('שמעון לוי').lines.join() === '🕯 יארצייט: יוסף בן דן, י"ד שבט, יום שישי 22.1', due9);
  check('due: his own bar mitzvah Shabbat, with the haftara', of9('ראובן כהן').lines[2] === '📖 יום השנה לבר המצווה שלו, פרשת בא, הפטרה: מחר חודש', due9);
  check('due: a small child, another parsha, a father and a father-in-law are not shown', !/נועם|יוסף בן שמעון|אשר|גדעון/.test(JSON.stringify(due9)) && due9.length === 3, due9);
  check('due: a son who turns 13 now, with a parsha nobody approved', of9('לוי ישראלי').lines.join() === '🎉 חוגג עכשיו בר מצווה: גד בן לוי (בן), פרשת בא (הפרשה חושבה מתאריך הלידה ועוד לא אושרה)', due9);
  const row9 = (rel, parsha, birth) => ({ get: h => ({ 'סוג': 'בר מצווה', 'של מי': 'חגי בן נתן', 'קרבה': rel, 'פרשה': parsha, 'תאריך לידה': birth || '' })[h] || '' });
  const kid9 = ymd => cardBarLine_(row9('בן', 'נח', 'ב\' חשוון תשע"ה'), ymd, ['נח']);
  check('a boy who is not 13 yet: silent in the years before, "now" in his year, an anniversary after it',
    kid9('2025-10-25') === '' && kid9('2026-10-17') === '' && kid9('2027-11-06') === '🎉 חוגג עכשיו בר מצווה: חגי בן נתן (בן), פרשת נח' && kid9('2028-10-28') === '📖 יום השנה לבר המצווה: חגי בן נתן (בן), פרשת נח',
    ['2025-10-25', '2026-10-17', '2027-11-06', '2028-10-28'].map(kid9).concat(hebNth_({ y: 5775, m: 'חשוון', d: 2 }, 13)));
  check('a son with a parsha and no birth date: the gabbai is asked to find out; a son-in-law is a grown man',
    cardBarLine_(row9('בן', 'בא'), SH9, ['בא']) === '📖 שבת בר המצווה: חגי בן נתן (בן), פרשת בא. אין תאריך לידה: לברר אם כבר חגג' && cardBarLine_(row9('חתן', 'בא'), SH9, ['בא']) === '📖 יום השנה לבר המצווה: חגי בן נתן (חתן), פרשת בא', cardBarLine_(row9('בן', 'בא'), SH9, ['בא']));
  check('due: the last aliyah, by any name on the card; rolling the Torah is not an aliyah', of9('ראובן כהן').last === 'פרשת ויחי (26.12.26)' && of9('לוי ישראלי').last === 'פרשת שמות (2.1), נרשם "לייבי משה ישראלי"' && of9('שמעון לוי').last === '', due9);
  check('due: with no name for the Shabbat only yahrzeits are shown', cardDue_(SH9, '').every(x => x.lines.every(l => l.startsWith('🕯'))) && cardDue_(SH9, '').length === 2, cardDue_(SH9, ''));
  cardCheck_({});
  check('the old note on a father-in-law is gone, and the one on a son stays', cardTable_('dates').rows.filter(r => r.get('של מי') === 'אשר בן נפתלי' || r.get('של מי') === 'גד בן לוי').map(r => r.get('לבדיקה')).join('|') === CARD_NOTE_.calc + '|', 0);
  const on9 = (heb, ymd) => cardOnDay_(cardHebParse_(heb), ymd);
  check('Adar: in a leap year plain Adar is shown in both, and Adar I and II only in their own', on9("ז' אדר", '2027-02-14') && on9("ז' אדר", '2027-03-16') && on9("ז' אדר א'", '2027-02-14') && !on9("ז' אדר א'", '2027-03-16') && !on9("ז' אדר ב'", '2027-02-14'), [hebOf_('2027-02-14'), hebOf_('2027-03-16')]);
  const plain7 = hebNth_({ y: 5788, m: 'אדר', d: 7 }, 0);
  check('Adar: in a plain year all of them are in Adar', ["ז' אדר", "ז' אדר א'", "ז' אדר ב'"].every(x => on9(x, plain7)), plain7);
  const kis = [5780, 5781, 5782, 5783, 5784, 5785, 5786, 5787, 5788, 5789, 5790].map(y => { const n = hebMonths_(y).find(m => m[0] === 'כסלו')[1], first = hebNth_({ y, m: 'טבת', d: 1 }, 0); return [n, on9("ל' כסלו", first), on9("ל' כסלו", alyAddDays_(first, -1))]; });
  check('the 30th of a month that has 29 days this year: the first of the next', kis.some(x => x[0] === 29) && kis.every(x => (x[0] === 29 ? x[1] && !x[2] : !x[1] && x[2])), kis);
  check('a double parsha is found by either of its names, and the other way round', cardParts_('מטות מסעי').join() === 'מטות,מסעי' && cardParts_('לך לך').join() === 'לך לך' && cardParts_('כי תבוא').length === 1 && cardParts_('אחרי מות קדושים').join() === 'אחרי מות,קדושים' && !cardParts_('').length, 0);

  const par9 = m => m.template.components[0].parameters.map(x => x.text), to9 = n => __sent.filter(x => x.to === n), txt9 = n => to9(n).map(m => m.text.body).join('\n\n');
  __sent.length = 0;
  check('dates: nothing before Thursday evening', reqTick_(at9('2027-01-13T12:00:00+02:00')) === 'quiet' && reqTick_(at9('2027-01-14T19:50:00+02:00')) === 'quiet' && !__sent.length, __sent);
  check('dates: Thursday 20:00, with no request at all', reqTick_(at9('2027-01-14T20:00:00+02:00')) === 'done' && __sent.length === 2 && JSON.stringify(par9(to9(G1)[0])) === JSON.stringify(['דוד', 'פרשת בא (16.1)', A9, '4 מועדים מהכרטיסים']) && par9(to9(G2)[0])[3] === '2 מועדים מהכרטיסים', __sent.map(x => x.template && par9(x)));
  check('dates: the clock does not create the requests tab', !__books.aly1['בקשות'], 0);
  __sent.length = 0; yahr('4', 'נחום בן דן', '', "י' שבט");
  check('dates: sent once, also when a card comes in afterwards', reqTick_(at9('2027-01-14T20:10:00+02:00')) === 'none' && reqTick_(at9('2027-01-15T09:00:00+02:00')) === 'none' && !__sent.length, __sent);
  const tap9 = (from, payload) => doPost({ postData: { contents: JSON.stringify({ k: 'k123', payload: { entry: [{ changes: [{ value: { contacts: [], messages: [{ id: 'd' + Math.random(), from, type: 'button', button: { payload, text: 'x' } }] } }] }] } }) } }).text;
  check('dates: the button shows them, with the new one', tap9(G1, 'r:show:' + SH9) === 'handled' && txt9(G1).startsWith('*מועדים מהכרטיסים · שבת פרשת בא (16.1)*\n\n*ראובן כהן*\n🕯 יארצייט: יעקב בן משה (אבא)') && /עלה לאחרונה: פרשת ויחי/.test(txt9(G1)) && txt9(G1).includes('*דן גד*') && !txt9(G1).includes('שמעון לוי') && txt9(G1).includes('אין בקשות לשבת הזו'), txt9(G1));
  check('dates: a WhatsApp link under a person with a phone, and no empty line without one', /\*ראובן כהן\*\n(?:.+\n)+עלה לאחרונה: [^\n]+\n💬 https:\/\/wa\.me\/972500000011\n\n/.test(txt9(G1)) && /\*דן גד\*\n[^\n]+\nעלה לאחרונה: [^\n]+\n\n/.test(txt9(G1)) && (txt9(G1).match(/wa\.me/g) || []).length === 1, txt9(G1));
  check('dates: the list ends with a link to the cards tab, where the personal notes are', txt9(G1).endsWith('\n\n📋 כרטיסי המתפללים, עם ההודעות האישיות לגבאים:\nhttps://docs.google.com/spreadsheets/d/aly1/edit#gid=' + __books.aly1['מתפללים'].getSheetId()), txt9(G1));
  __sent.length = 0; tap9(G2, 'r:show:' + SH9);
  check('dates: the other minyan sees its own, and who prays in both', txt9(G2).includes('*שמעון לוי*') && txt9(G2).includes('*לוי ישראלי*') && !txt9(G2).includes('ראובן כהן') && txt9(G2).includes('עלה לאחרונה: לא מצאתי ברישום'), txt9(G2));
  __sent.length = 0; tap9('972503330009', 'r:show:' + SH9);
  check('dates: only a gabbai sees them', /רק לגבאים/.test(txt9('972503330009')) && !/יארצייט|docs\.google/.test(txt9('972503330009')), txt9('972503330009'));
  // together with a request, and a request that comes after the dates
  props.setProperty('CARD_DATES_TOLD', ''); __sent.length = 0;
  const ask9 = (id, mn) => reqTab_().appendRow([id, '', SH9, 'פרשת בא', mn, 'שמחה', 'דן לוי', '972503330002', 'דן בן משה', 'הולדת בת', 'פתוחה', '', '']);
  ask9(1, A9);
  check('one message for the requests and the dates', reqTick_(at9('2027-01-14T20:00:00+02:00')) === 'done' && to9(G1).length === 1 && par9(to9(G1)[0])[3] === 'בקשה אחת, 5 מועדים מהכרטיסים', __sent.map(par9));
  __sent.length = 0; ask9(2, B9);
  check('a request after the dates is an update, without the dates again', reqTick_(at9('2027-01-15T09:00:00+02:00')) === 'done' && __sent.length === 1 && par9(to9(G2)[0])[3] === 'בקשה חדשה אחת', __sent.map(par9));
  props.setProperty('CARD_DATES_TOLD', ''); __sent.length = 0; __failFor[G1 + ':template'] = 132001;
  reqTick_(at9('2027-01-15T09:10:00+02:00')); delete __failFor[G1 + ':template']; __sent.length = 0;
  check('dates: a minyan whose send failed is tried again, the other is not', reqTick_(at9('2027-01-15T09:20:00+02:00')) === 'done' && __sent.length === 1 && to9(G1).length === 1, __sent.map(x => x.to));
  const head9 = __books.aly1['תאריכים']._data[0], was9 = head9[2];
  props.setProperty('CARD_DATES_TOLD', ''); head9[2] = 'אחר'; __sent.length = 0; ask9(3, A9);
  const before9 = log().length;
  check('a broken dates tab does not stop the requests, and is logged once', reqTick_(at9('2027-01-15T09:30:00+02:00')) === 'done' && par9(to9(G1)[0])[3] === 'בקשה חדשה אחת' && (reqTick_(at9('2027-01-15T09:40:00+02:00')), log().slice(before9).filter(r => r[2] === 'שגיאה במועדים מהכרטיסים').length === 1), log().slice(before9));
  head9[2] = was9;

  // 10. Mazal tov from the weekly page of the site
  const joyAt = ymd => { forget(); return cardSimchot_(ymd); };
  const page9 = (items, pdf) => { window.__shabbatJson = { source_pdf: pdf || 'בא-2027-01-13.pdf', mazal_tov: { items } }; };
  man('5', 'אביחי בן דוד', B9); man('6', 'נעם אלמוג', 'משתנה');
  page9(['למשפחת בן-דוד (הרב אביחי ונעה ) להולדת הנכדה, בת ל צבי וירדן. יהי רצון שיזכו לגדלה', 'לחיה ושמעון לוי להולדת הנין, בן ליוני ויעל', 'למשפחת כהן לאירוסי דוד עם טל גד.', 'לרות אלמוג לקראת נישואי הבן', 'למשפחת זמיר להולדת הבת', 'לרינה וגדי שקד להולדת הנכד, בן לראובן כהן', 'למשה ישראלי לרגל היכנסו לעול מצוות']);
  const joy9 = joyAt(SH9), j9 = i => joy9[i] || {};
  check('mazal tov: a family with first names in brackets is found by its card', j9(0).minyan === B9 && j9(0).note.startsWith("אביחי בן דוד (מניין ב'), עלה לאחרונה:") && j9(0).text === 'למשפחת בן-דוד (הרב אביחי ונעה) להולדת הנכדה, בת לצבי וירדן', j9(0));
  check('mazal tov: a couple, found by the first name and the family name', j9(1).minyan === B9 && j9(1).note.startsWith('שמעון לוי'), j9(1));
  check('mazal tov: a WhatsApp link only for who was found for sure', j9(1).note.endsWith('\n💬 https://wa.me/972500000012') && j9(5).note.includes('https://wa.me/972500000011') && !j9(2).note.includes('wa.me'), [j9(1), j9(2), j9(5)]);
  check('mazal tov: only the family name is a hint, for everyone; the groom is not taken for a member', j9(2).minyan === '' && j9(2).note.startsWith('אולי: ') && j9(2).note.includes('ראובן כהן') && !j9(2).note.includes('דן גד'), j9(2));
  check('mazal tov: a member with no fixed minyan, and a family nobody knows, go to everyone', j9(3).minyan === '' && j9(3).note === 'אולי: נעם אלמוג' && j9(4).minyan === '' && j9(4).note === 'לא מצאתי באיזה מניין', [j9(3), j9(4)]);
  check('mazal tov: a grandfather named later in the text is found too', j9(5).minyan === A9 && j9(5).note.startsWith('ראובן כהן'), j9(5));
  check('mazal tov: a name that is only in the record of olim does not decide the minyan', (oleh('2027-01-09', 'פרשת וארא', 'שני', 'גדי שקד'), page9(['לרינה וגדי שקד להולדת הנכד']), joyAt(SH9)[0].minyan === '' && joyAt(SH9)[0].note === "אולי: גדי שקד (מניין א')"), joyAt(SH9));
  page9(['למשפחות זמיר ואלמוג להולדת הנכד, בן לנריה ויהודית', 'למשפחות בן-דוד וזמיר להולדת הנכדה']);
  check('mazal tov: "למשפחות" names several families, and each is a hint', joyAt(SH9)[0].minyan === '' && joyAt(SH9)[0].note === 'אולי: נעם אלמוג' && joyAt(SH9)[1].minyan === '' && joyAt(SH9)[1].note === "אולי: אביחי בן דוד (מניין ב')", joyAt(SH9));
  const gab9 = __books.aly1['גבאים']._data, gabWas9 = gab9.map(r => r[2]);
  gab9.forEach(r => { r[2] = String(r[2]).replace(/'/g, ''); }); page9(['לחיה ושמעון לוי להולדת הנין', 'למשפחת כהן להולדת הבת']);
  check('mazal tov: the minyan is found also when the gabbaim tab writes it without the apostrophe', joyAt(SH9)[0].minyan === 'מניין ב' && joyAt(SH9)[0].note.startsWith('שמעון לוי (מניין ב)') && joyAt(SH9)[1].note.includes('ראובן כהן (מניין א)'), joyAt(SH9));
  gab9.forEach((r, i) => { r[2] = gabWas9[i]; }); forget();
  page9(['למשפחת זמיר להולדת הבת'], 'וארא-2027-01-06.pdf');
  check('mazal tov: last week\'s page is not used, and neither is a page without a date', !joyAt(SH9).length && (page9(['למשפחת זמיר'], 'בא.pdf'), !joyAt(SH9).length), joyAt(SH9));
  props.setProperty('CARD_DATES_TOLD', JSON.stringify({ ymd: SH9, minyanim: [A9, B9] })); __sent.length = 0; ['1', '2', '3'].forEach(id => reqRows_().filter(r => r.id === id).forEach(r => reqSet_(r, 'seen', r.status)));
  forget(); const idle9 = reqTick_(at9('2027-01-15T09:00:00+02:00'));
  page9(['לשמעון לוי להולדת הבן', 'למשפחת זמיר להולדת הבת']); forget();
  check('mazal tov: a page that came late is sent when it is there, by minyan', idle9 === 'none' && reqTick_(at9('2027-01-15T09:10:00+02:00')) === 'done' && par9(to9(G1)[0])[3] === 'ברכת מזל טוב אחת מהדף השבועי' && par9(to9(G2)[0])[3] === '2 ברכות מזל טוב מהדף השבועי', [idle9, __sent.map(par9)]);
  __sent.length = 0;
  check('mazal tov: sent once', reqTick_(at9('2027-01-15T09:20:00+02:00')) === 'none' && !__sent.length, __sent);
  tap9(G1, 'r:show:' + SH9);
  check('mazal tov: in the list, after the dates', txt9(G1).includes('*מזל טוב מהדף השבועי · שבת פרשת בא (16.1)*\n\n🎉 למשפחת זמיר להולדת הבת\nלא מצאתי באיזה מניין') && !txt9(G1).includes('לשמעון לוי') && txt9(G1).indexOf('מועדים מהכרטיסים') < txt9(G1).indexOf('מזל טוב'), txt9(G1));
  __shabbatJson = { source_pdf: 'בא-2027-01-13.pdf', mazal_tov: { items: 'x' } };
  check('mazal tov: a page in another shape is no greeting, and no error', !joyAt(SH9).length, 0);
  __shabbatJson = null; forget();
  window.alyNow_ = realNow; props.setProperty('CARD_DATES_TOLD', '');

  props.setProperty('MEMBERS_SHEET_ID', ''); props.setProperty('CARDS_DONE_UNTIL', ''); props.setProperty('ALIYOT_SHEET_ID', '');
  __typedSheets = false; __hebcalItems = []; __triggers.length = 0; __sent.length = 0; forget();
  return results;
};

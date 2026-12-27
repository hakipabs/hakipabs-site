// Scenario tests for cards.gs (form replies become congregant cards). All names, numbers and dates are fictional.
window.runCardsTests = function () {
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
  const raw = (n, h) => { const t = __books.aly1[n]._data; return t[1][t[0].indexOf(h)]; };
  check('phone and dates are kept as text, with the leading 0', raw('מתפללים', 'טלפון') === '0503330001' && raw('תאריכים', 'תאריך לידה') === '1996-07-12' && raw('מתפללים', 'מספר') === '1', [raw('מתפללים', 'טלפון'), raw('תאריכים', 'תאריך לידה')]);
  cell('מתפללים', 1, 'טלפון', 503330001); cardsSync();
  check('a phone that lost its 0 gets it back', raw('מתפללים', 'טלפון') === '0503330001', raw('מתפללים', 'טלפון'));
  check('its dates: the son and the yahrzeit, linked by number', d.length === 2 && d.every(x => x['מספר מתפלל'] === '1' && x['מתפלל'] === 'ראובן ישראלי' && x['מקור'] === 'טופס'), d);
  check('no parsha: worked out from the birth date, and marked for checking', d[0]['סוג'] === 'בר מצווה' && d[0]['פרשה'] === 'מטות מסעי' && d[0]['תאריך לידה'] === '1996-07-12' && d[0]['תאריך עברי'] === 'כ"ה תמוז' && d[0]['לבדיקה'] === CARD_NOTE_.calc, d[0]);
  check('Hebcal is asked about a Shabbat, never about a birth date', __fetched.length === 1 && __fetched[0].includes('start=2009-07-18&end=2009-07-18') && !__fetched[0].includes('1996'), __fetched);
  check('yahrzeit: relation and a clean Hebrew date, nothing to check', d[1]['סוג'] === 'יארצייט' && d[1]['של מי'] === 'יעקב בן יצחק' && d[1]['קרבה'] === 'אבא' && d[1]['תאריך עברי'] === 'ט"ו שבט' && d[1]['לבדיקה'] === '', d[1]);
  check('nothing is sent on WhatsApp', !__sent.length, __sent);

  // 4. By hand, then a new reply by the same person
  cell('מתפללים', 1, 'שמות נוספים', 'רובי ישראלי'); cell('מתפללים', 1, 'הערות הוועד', 'קורא בתורה'); cell('מתפללים', 1, 'שם מלא', 'ראובן ישראלי (רובי)');
  __books.aly1['תאריכים']._data.push(['', 'ראובן ישראלי (רובי)', 'יארצייט', 'סבתא רבקה', '', 'משהו באדר', '', '', 'ידני', '']);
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
  check('birth date and the wife\'s details', p['תאריך לידה'] === '1980-05-14' && p['נשוי'] === 'כן' && p['שם האישה'] === 'לאה ישראלי' && p['שם האישה לברכה'] === 'לאה בת אברהם' && p['תאריך לידה של האישה'] === '1982-01-01', p);
  check('the hand-only columns stay', p['שמות נוספים'] === 'רובי ישראלי' && p['הערות הוועד'] === 'קורא בתורה', p);
  check('dates from the form are replaced, the one added by hand stays', d.length === 5 && d.filter(x => x['מקור'] === 'ידני').length === 1 && d.filter(x => x['של מי'] === 'שמעון בן ראובן').length === 1, d);
  const by = who => d.find(x => x['של מי'] === who);
  check('his own bar mitzvah: the parsha he gave, no mark', by('ראובן בן יעקב')['פרשה'] === 'במדבר' && by('ראובן בן יעקב')['קרבה'] === 'המתפלל עצמו' && by('ראובן בן יעקב')['לבדיקה'] === '', d);
  check('a stated parsha is written in its usual spelling', by('לוי בן ראובן')['פרשה'] === 'תצוה' && by('לוי בן ראובן')['לבדיקה'] === '', d);
  check('what is not a parsha stays as written, marked', by('שמעון בן ראובן')['פרשה'] === 'שבת חנוכה' && by('שמעון בן ראובן')['לבדיקה'] === CARD_NOTE_.parsha, d);
  check('an unreadable yahrzeit stays as written, marked', by('יעקב בן יצחק')['תאריך עברי'] === 'בערך בחנוכה' && by('יעקב בן יצחק')['לבדיקה'] === CARD_NOTE_.heb, d);

  reply({ 'חותמת זמן': new Date('2026-12-28T10:00:00+02:00'), 'שם מלא': 'ראובן ישראלי', 'טלפון נייד': '0503330001', 'נשוי?': 'לא' });
  cardsSync(); p = people()[0];
  check('a question left empty does not erase the card; "not married" clears the wife\'s details', p['שם לעלייה'] === 'ראובן בן יעקב' && p['תאריך לידה'] === '1980-05-14' && p['נשוי'] === 'לא' && !p['שם האישה'] && !p['שם האישה לברכה'] && !p['תאריך לידה של האישה'], p);

  // 5. Who is who
  reply({ 'חותמת זמן': new Date('2026-12-28T11:00:00+02:00'), 'שם מלא': 'שמעון ישראלי', 'טלפון נייד': '0503330001' });
  reply({ 'חותמת זמן': new Date('2026-12-28T12:00:00+02:00'), 'שם מלא': 'ראובן ישראלי', 'טלפון נייד': '0503330002' });
  cardsSync();
  check('a son with the same phone, and a namesake with another phone, get their own cards', JSON.stringify(people().map(x => x['מספר'])) === '["1","2","3"]' && people()[1]['שם מלא'] === 'שמעון ישראלי', people());
  __books.aly1['מתפללים']._data.push(['', 'יהודה כהן']);
  cardsSync();
  check('a person added by hand gets a number', people()[3]['מספר'] === '4', people()[3]);
  reply({ 'חותמת זמן': new Date('2026-12-28T13:00:00+02:00'), 'שם מלא': 'יהודה  כהן', 'טלפון נייד': '0503330004' });
  cardsSync();
  check('and his reply fills the same card', people().length === 4 && people()[3]['טלפון'] === '0503330004', people());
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
  check('a birth date is read in the time zone of the responses sheet', people().find(x => x['שם מלא'] === 'דן לוי')['תאריך לידה'] === '1990-06-10', people().slice(-1));

  props.setProperty('MEMBERS_SHEET_ID', ''); props.setProperty('CARDS_DONE_UNTIL', ''); props.setProperty('ALIYOT_SHEET_ID', '');
  __typedSheets = false; __hebcalItems = []; __triggers.length = 0; __sent.length = 0; forget();
  return results;
};

"""Run the hesed bot tests in Edge (no Node needed): python test/run_tests.py"""
import pathlib, re, sys
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent
# The one Worker of the synagogue number (info bot + router). Looked up in the repo layout, then next to this folder.
WORKER = next(p for p in (ROOT.parent / "whatsapp-bot" / "worker.js", ROOT.parent / "site" / "tools" / "whatsapp-bot" / "worker.js") if p.exists())

PAGE = ROOT.parent.parent / "card.html"   # the page of the site that fills the cards


def card_page(browser):
    """Fill card.html like a person on a phone. Returns (results, the two cards it sent)."""
    results, sent, answers = [], [], []
    check = lambda name, ok, info="": results.append({"name": "card page: " + name, "ok": bool(ok), "info": "" if ok else str(info)[:600]})
    pg = browser.new_page(viewport={"width": 375, "height": 800})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "content-type"}

    def api(route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=cors)
        sent.append(route.request.post_data_json)
        if answers:
            a = answers.pop(0)
            return route.abort() if a is None else route.fulfill(status=400, json=a, headers=cors)
        route.fulfill(json={"ok": True}, headers=cors)

    pg.route(re.compile(r"workers\.dev/card$"), api)
    pg.route(re.compile(r"fonts\.g|wa\.js"), lambda r: r.abort())
    pg.goto(PAGE.as_uri())
    err = lambda key: pg.locator(f"#form [data-f='{key}'] .err").first.text_content() if pg.locator(f"#form [data-f='{key}'] .err").count() else ""
    day = lambda f, d, m, y=None: [f.locator("select[aria-label='יום']").select_option(str(d)), f.locator("select[aria-label='חודש']").select_option(m)] + ([f.locator("select[aria-label='שנה']").select_option(str(y))] if y else [])

    pg.click("#go")
    check("an empty form is not sent, and every required field says so", not sent and all(err(k) for k in ("name", "phone", "aliya", "tribe", "minyan", "consent")) and pg.locator(".err").count() == 6, pg.locator(".err").count())
    check("the first field with a problem gets the focus", pg.evaluate("document.activeElement.id") == "name")
    pg.fill("#name", "ראובן ישראלי"); pg.fill("#phone", "050-333000"); pg.fill("#aliya", "ראובן בן יעקב"); pg.check("#consent")
    for name, v in (("tribe", "לוי"), ("minyan", "מניין ב'"), ("attend", "לפעמים"), ("assoc", "ההורים חברים"), ("married", "כן")):
        pg.locator(f"input[name={name}][value=\"{v}\"]").check()
    check("married: the wife's details open on the same page", pg.is_visible("#wife-name"))
    birth = pg.locator("[data-f=birth]").first
    day(birth, 5, "אדר", 5744); pg.click("#go")
    check("Adar in a leap year asks which Adar; a short phone is caught, and the wife's name is not a must", "מעוברת" in err("birth") and err("phone") and not err("wife") and not err("wifeBirth") and not sent, [err("birth"), err("phone")])
    day(birth, 30, "חשוון", 5745); pg.click("#go")
    check("a day that month did not have", "לא היה ל'" in err("birth"), err("birth"))
    day(birth, 5, "אדר ב'", 5745)
    check("a year with one Adar corrects itself, and the civil date is shown", birth.locator("select[aria-label='חודש']").input_value() == "אדר" and "26 בפברואר 1985" in birth.locator(".told").text_content(), birth.locator(".told").text_content())
    birth.locator(".link").click()
    birth.locator("select[aria-label='יום לועזי']").select_option("3"); birth.locator("select[aria-label='חודש לועזי']").select_option("8"); birth.locator("select[aria-label='שנה לועזית']").select_option("1985")
    before = birth.locator(".told").text_content(); birth.locator("input[type=checkbox]").check(); after = birth.locator(".told").text_content()
    check("a civil date is turned into a Hebrew one, and after sunset it is the next day", before.startswith('ט"ז אב תשמ"ה') and after.startswith('י"ז אב תשמ"ה'), [before, after])
    pg.fill("#phone", "050-3330001"); pg.fill("#wife-name", "לאה ישראלי"); pg.fill("#wifeBless", "לאה בת אברהם")
    answers.append(None); pg.click("#go"); pg.wait_for_selector("#fail:not([hidden])")
    check("no connection: a message, and what was filled in stays", "עדיין כאן" in pg.text_content("#fail") and pg.input_value("#name") == "ראובן ישראלי" and pg.is_enabled("#go"))
    answers.append({"ok": False, "error": "busy"}); pg.click("#go"); pg.wait_for_function("document.getElementById('fail').textContent.includes('כמה דקות')")
    sent.clear(); pg.click("#go"); pg.wait_for_selector("#done:not([hidden])")
    check("saved, with a way on to the second part", len(sent) == 1 and "נשמרו" in pg.text_content("#done-h") and pg.is_hidden("#form"), sent)

    pg.click("#done-next")
    check("the second part keeps the name and the phone", pg.is_visible("#own") and pg.is_hidden("#p-me") and pg.input_value("#phone") == "050-3330001")
    pg.click("#go")
    check("nothing filled in: not sent", len(sent) == 1 and "עוד לא מילאתם" in pg.text_content("#fail"), pg.text_content("#fail"))
    own = pg.locator("#own select"); own.nth(0).select_option("נח"); own.nth(1).select_option("מחר חודש (ערב ראש חודש)")
    add = lambda rel: pg.click(f"#add-family [data-rel='{rel}']")
    for i, (name, d, m, y) in enumerate((("שמעון בן ראובן", 5, "אדר א'", 5774), ("טעות", 1, "ניסן", 5770), ("לוי בן ראובן", 1, "ניסן", 5782))):
        add("בן"); it = pg.locator("#family .item").nth(i); it.locator("input[type=text]").fill(name); day(it, d, m, y)
    pg.locator("#family .item").nth(1).locator(".top button").click()
    for i, (rel, name) in enumerate((("חתן", "דן בן יוסף"), ("אבא", "יעקב בן אברהם"), ("חם", "משה בן עמרם"))):
        add(rel); pg.locator("#family .item").nth(2 + i).locator("input[type=text]").fill(name)
    heads = pg.locator("#family h3").all_text_contents()
    check("a son that was removed is gone, and the numbers close up; one of a kind has no number", heads == ["בן 1", "בן 2", "חתן", "אבא", "חם"], heads)
    asks = [pg.locator("#family .item").nth(i).locator("select").count() > 0 for i in range(5)]
    check("a father and a father-in-law are asked only for the name", asks == [True, True, True, False, False], asks)
    pg.click("#add-yahr"); it = pg.locator("#yahrzeits .item").first; day(it, 30, "אדר"); pg.click("#go")
    check("a yahrzeit without a name, on a day that does not exist", err("day") and "צריך לכתוב שם" in it.locator(".err").first.text_content() and len(sent) == 1, err("day"))
    it.locator("input[type=text]").fill("יעקב בן יצחק"); day(it, 15, "שבט"); it.locator("[data-f=rel] select").select_option("אבא")
    pg.click("#go"); pg.wait_for_selector("#done:not([hidden])")
    check("the second part is saved, and nothing more is asked", len(sent) == 2 and pg.is_hidden("#done-next"), sent[1:])
    check("the end says how to come back and update", "עדכון כרטיס שכבר מילאתי" in pg.text_content("#done-p"), pg.text_content("#done-p"))
    pg.goto(PAGE.as_uri()); pg.reload(); pg.fill("#name", "ראובן ישראלי"); pg.fill("#phone", "050-3330001"); pg.check("#consent")
    shown = pg.is_visible("#how"); pg.locator("input[name=mode][value=update]").check(); pg.click("#go")
    check("an update explains itself, and an empty one is not sent", not shown and pg.is_visible("#how") and "מה לעדכן" in pg.text_content("#fail") and not pg.locator(".err").count() and len(sent) == 2, pg.text_content("#fail"))
    pg.locator("input[name=minyan][value=\"מניין א'\"]").check(); pg.click("#go"); pg.wait_for_selector("#done:not([hidden])")
    check("an update sends only what changed", len(sent) == 3 and sent[2]["update"] is True and sent[2]["minyan"] == "מניין א'" and not sent[2]["aliya"] and not sent[2]["birth"] and "הכרטיס עודכן" in pg.text_content("#done-p"), sent[2:])
    pg.goto(PAGE.as_uri() + "#dates"); pg.reload()
    add("בן"); wide = pg.evaluate("[document.documentElement.scrollWidth, innerWidth]")
    check("a link straight to the dates; no sideways scrolling on a phone", pg.is_visible("#own") and wide[0] <= wide[1], wide)
    gs = (ROOT / "cards.gs").read_text(encoding="utf-8"); html = PAGE.read_text(encoding="utf-8")
    flat = lambda s: re.sub(r"\s+", " ", s)
    names = ("hebLeap_", "hebElapsed_", "hebNewYear_", "hebMonths_", "hebOf_", "hebNth_", "hebYearText_", "cardHebText_")
    code = {n: re.search(rf"^(const {n} = .*;|function {n}\([\s\S]*?^\}})$", gs, re.M).group(1) for n in names}
    check("the page and cards.gs hold the same calendar code", all(flat(c) in flat(html) for c in code.values()), [n for n, c in code.items() if flat(c) not in flat(html)])
    lists = re.search(r"const CARD_PARSHIYOT_ = \(([\s\S]*?)\)\.split", gs).group(1)
    ours = set("".join(re.findall(r"'([^']*)'", lists)).split(",")); theirs = set(pg.locator("#own select").nth(0).locator("optgroup option").evaluate_all("o => o.map(x => x.value)"))
    check("the page offers exactly the parshiyot that cards.gs knows", ours == theirs, ours ^ theirs)
    check("no script errors", not errors, errors)
    pg.close()
    return results, sent


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    blank = HERE / "blank.html"
    blank.write_text("<!doctype html><meta charset=utf-8><title>t</title>", encoding="utf-8")
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge")
        pg = b.new_page()
        errors = []
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.goto(blank.as_uri())
        for f in (HERE / "fakes.js", ROOT / "hesed.gs", ROOT / "aliyot.gs", ROOT / "requests.gs", ROOT / "cards.gs", HERE / "tests.js", HERE / "aliyot_tests.js", HERE / "requests_tests.js", HERE / "cards_tests.js", HERE / "worker_tests.js"):
            pg.add_script_tag(content=f.read_text(encoding="utf-8"))
        if errors:
            print("LOAD ERRORS:", errors); return 1
        page_results, page_cards = card_page(b)
        results = pg.evaluate("runTests()")
        results += pg.evaluate("runAliyotTests()")
        results += pg.evaluate("runRequestsTests()")
        results += pg.evaluate("cards => runCardsTests(cards)", page_cards)
        results += pg.evaluate("src => runWorkerTests(src)", WORKER.read_text(encoding="utf-8"))
        results += page_results
        b.close()
    bad = [r for r in results if not r["ok"]]
    for r in results:
        print(("PASS " if r["ok"] else "FAIL ") + r["name"] + ("" if r["ok"] else "\n     " + r["info"]))
    print(f"\n{len(results) - len(bad)}/{len(results)} passed")
    blank.unlink(missing_ok=True)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

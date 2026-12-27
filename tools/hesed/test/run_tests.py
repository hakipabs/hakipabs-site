"""Run the hesed bot tests in Edge (no Node needed): python test/run_tests.py"""
import pathlib, sys
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).parent
ROOT = HERE.parent
# The one Worker of the synagogue number (info bot + router). Looked up in the repo layout, then next to this folder.
WORKER = next(p for p in (ROOT.parent / "whatsapp-bot" / "worker.js", ROOT.parent / "site" / "tools" / "whatsapp-bot" / "worker.js") if p.exists())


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
        results = pg.evaluate("runTests()")
        results += pg.evaluate("runAliyotTests()")
        results += pg.evaluate("runRequestsTests()")
        results += pg.evaluate("runCardsTests()")
        results += pg.evaluate("src => runWorkerTests(src)", WORKER.read_text(encoding="utf-8"))
        b.close()
    bad = [r for r in results if not r["ok"]]
    for r in results:
        print(("PASS " if r["ok"] else "FAIL ") + r["name"] + ("" if r["ok"] else "\n     " + r["info"]))
    print(f"\n{len(results) - len(bad)}/{len(results)} passed")
    blank.unlink(missing_ok=True)
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

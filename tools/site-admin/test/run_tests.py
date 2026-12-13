"""Run the site admin tests in Edge (no Node needed): python tools/site-admin/test/run_tests.py

Three parts: the weekly script's override handling (plain Python), the Apps Script module against in-memory
GitHub and Meta with the real weekly script standing in for the Action, and the real Worker in front of it."""
import pathlib, sys
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
TOOLS = HERE.parents[1]
sys.path.insert(0, str(HERE))
import test_overrides   # noqa: E402


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    results = test_overrides.run()
    blank = HERE / "blank.html"
    blank.write_text("<!doctype html><meta charset=utf-8><title>t</title>", encoding="utf-8")
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="msedge")
            pg = b.new_page()
            errors = []
            pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.goto(blank.as_uri())
            pg.expose_function("applyBySheetScript", test_overrides.apply_for_js)
            for f in (TOOLS / "hesed" / "test" / "fakes.js", TOOLS / "gmail-to-github.gs", TOOLS / "site-admin" / "site-admin.gs", HERE / "tests.js"):
                pg.add_script_tag(content=f.read_text(encoding="utf-8"))
            if errors:
                print("LOAD ERRORS:", errors); return 1
            results += pg.evaluate("runAdminTests()")
            results += pg.evaluate("src => runAdminWorkerTests(src)", (TOOLS / "whatsapp-bot" / "worker.js").read_text(encoding="utf-8"))
            if errors:
                print("PAGE ERRORS:", errors); return 1
            b.close()
    finally:
        blank.unlink(missing_ok=True)
    bad = [r for r in results if not r["ok"]]
    for r in results:
        print(("PASS " if r["ok"] else "FAIL ") + r["name"] + ("" if r["ok"] else "\n     " + r["info"]))
    print(f"\n{len(results) - len(bad)}/{len(results)} passed")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())

"""The weekly script's side of a site change: apply, undo, and what it must refuse.
Run through run_tests.py, or alone: python tools/site-admin/test/test_overrides.py"""
import copy, json, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "scripts"))
import update_shabbat as u   # noqa: E402

PDF = "sheet-a.pdf"


def sample():
    return {
        "source_pdf": PDF, "parasha": "פרשת בדיקה", "candles": "16:16", "havdala": "17:18", "rabbeinu_tam": "17:50",
        "note": "במוצאי שבת מתחילים לבקש \"ותן טל ומטר\"", "weekday_mincha": "16:30", "kids_tefila": "10:15",
        "friday": [["מנחה וקב\"ש בהיכל", "16:21"], ["שחרית א' בביהמ\"ד", "7:00"]],
        "shabbat": [["מנחה ד'", "16:00"], ["ערבית א'", "17:18"]],
        "weekday_shacharit": [{"name": "מניין ג'", "time": "6:30"}],
        "weekday_arvit": [{"name": "מניין א'", "time": "17:00"}, {"name": "מניין ב'", "time": "18:45"}],
    }


def run():
    out = []
    check = lambda name, ok, info="": out.append({"name": "overrides: " + name, "ok": bool(ok), "info": str(info)[:400]})
    o = lambda field, value, sheet=PDF: {"field": field, "value": value, "sheet": sheet}

    d = u.apply_overrides(sample(), [o("weekday_mincha", "16:25"), o("shabbat|ערבית א'", "17:20"),
                                     o("weekday_arvit|מניין ב'", "18:50"), o("friday|שחרית א' בביהמ\"ד", "7:15"),
                                     o("weekday_shacharit|מניין ג'", "6:35"), o("kids_tefila", "10:30")])
    check("a plain time", d["weekday_mincha"] == "16:25", d)
    check("a Shabbat row", d["shabbat"][1] == ["ערבית א'", "17:20"] and d["shabbat"][0] == ["מנחה ד'", "16:00"], d["shabbat"])
    check("a Friday row", d["friday"][1][1] == "7:15", d["friday"])
    check("weekday minyan rows", d["weekday_arvit"][1]["time"] == "18:50" and d["weekday_arvit"][0]["time"] == "17:00"
          and d["weekday_shacharit"][0]["time"] == "6:35", d)
    check("the sheet's own values are kept", d["overridden"] == {"weekday_mincha": "16:30", "shabbat|ערבית א'": "17:18",
          "weekday_arvit|מניין ב'": "18:45", "friday|שחרית א' בביהמ\"ד": "7:00", "weekday_shacharit|מניין ג'": "6:30",
          "kids_tefila": "10:15"}, d["overridden"])
    check("undo restores the sheet exactly", u.unapply_overrides(d) == sample(), d)

    d = u.apply_overrides(sample(), [o("note", "הקידוש בחסות הקהילה")])
    check("a notice is added to the sheet's note", d["note"] == sample()["note"] + " · הקידוש בחסות הקהילה", d["note"])
    e = sample(); e["note"] = ""
    check("a notice alone when the sheet has no note", u.apply_overrides(e, [o("note", "שלום")])["note"] == "שלום")
    check("the notice is removed on undo", u.unapply_overrides(d)["note"] == sample()["note"], d["note"])

    refused = [o("candles", "25:00"), o("havdala", "17:1"), o("weekday_mincha", "<b>16:25</b>"), o("note", "x" * 201),
               o("parasha", "12:00"), o("source_pdf", "12:00"), o("friday|אין שורה כזו", "12:00"), o("zmanim|שקיעת החמה", "12:00"),
               o("weekday_mincha", "16:25", "last-week.pdf"), o("weekday_mincha", ""), "junk", None, {"value": "12:00"}]
    d = u.apply_overrides(sample(), refused)
    check("bad times, unknown fields and another sheet's entries change nothing", d == sample(), d)
    check("no marker when nothing applied", "overridden" not in d)
    check("a broken file is ignored", u.apply_overrides(sample(), {"not": "a list"}) == sample())

    # A second run with the same correction still knows the sheet's value (the base is not lost)
    d = u.apply_overrides(sample(), [o("weekday_mincha", "16:25")])
    d2 = u.apply_overrides(u.unapply_overrides(copy.deepcopy(d)), [o("weekday_mincha", "16:20")])
    check("replacing a correction keeps the sheet's value", d2["weekday_mincha"] == "16:20" and d2["overridden"] == {"weekday_mincha": "16:30"}, d2)

    # A new sheet arrives: main() merges old and found, then applies; last week's correction must die
    old = u.unapply_overrides(copy.deepcopy(d))
    new = u.apply_overrides({**old, "weekday_mincha": "16:35", "source_pdf": "sheet-b.pdf"}, [o("weekday_mincha", "16:25")])
    check("a new weekly sheet ends the correction", new["weekday_mincha"] == "16:35" and "overridden" not in new, new)
    # The parser misses the field on the new sheet: the kept value is the sheet's, not the correction
    new = u.apply_overrides({**old, "source_pdf": "sheet-b.pdf"}, [o("weekday_mincha", "16:25")])
    check("a missed field falls back to the sheet's value, not to the correction", new["weekday_mincha"] == "16:30", new)
    return out


def apply_for_js(shabbat, overrides):
    """Used by run_tests.py: the file the bot wrote, applied by the real weekly script."""
    return u.apply_overrides(u.unapply_overrides(copy.deepcopy(shabbat)), overrides)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    res = run()
    for r in res: print(("PASS " if r["ok"] else "FAIL ") + r["name"] + ("" if r["ok"] else "\n     " + r["info"]))
    bad = [r for r in res if not r["ok"]]
    print(f"\n{len(res) - len(bad)}/{len(res)} passed")
    sys.exit(1 if bad else 0)

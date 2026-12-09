#!/usr/bin/env python3
"""Prueft, welche Inhaltsdateien photoframe_server.py ausliefert.

  * Das Quiz kommt aus common/quiz.json (ein Quiz fuer beide Bildschirme) --
    mint2/quiz.json und die Beispiele werden nicht mehr gelesen;
  * fehlt common/quiz.json, ist das Quiz leer, ohne Rueckfall;
  * mint2/news.json und mint2/recurring.json kommen zu den gemeinsamen
    Meldungen dazu, bei gleicher id gewinnt common/.

Aufruf:  python3 system/bin/test_server_inhalte.py
"""
import json
import os
import sys
import tempfile
from pathlib import Path

work = Path(tempfile.mkdtemp(prefix="frame-server-test-"))
os.environ["HOME"] = str(work)  # kiosk_common schreibt sein Log unter ~/state
data = work / "frame-data"
(data / "common").mkdir(parents=True)
(data / "mint2").mkdir(parents=True)
os.environ["FRAME_DATA_DIR"] = str(data)

sys.path.insert(0, str(Path(__file__).resolve().parent))
import photoframe_server as srv  # noqa: E402

fails = []


def check(name, cond, detail=""):
    print(("PASS  " if cond else "FAIL  ") + name + (f" -- {detail}" if detail else ""))
    if not cond:
        fails.append(name)


def schreiben(rel, doc):
    (data / rel).write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")


# 1. Ohne common/quiz.json: leer, auch wenn mint2/quiz.json noch liegt
schreiben("mint2/quiz.json", {"schema_version": 1, "items": [{"id": "alt", "question": "alt?", "answer": "a"}]})
quiz = srv.content_payload()["quiz"]
check("ohne common/quiz.json ist das Quiz leer", quiz.get("items") == [], f"{quiz}")

# 2. Mit common/quiz.json: genau dieses
gemeinsam = {"schema_version": 1, "items": [
    {"id": "q", "question": "Hauptstadt der Tuerkei?", "answer": "Ankara",
     "options": ["Istanbul", "Ankara", "Izmir"]}]}
schreiben("common/quiz.json", gemeinsam)
quiz = srv.content_payload()["quiz"]
check("Quiz aus common/quiz.json", quiz == gemeinsam, f"{quiz}")

# 3. Meldungen: common plus mint2, common gewinnt bei gleicher id
schreiben("common/news.json", {"items": [{"id": "gemeinsam", "bubble": "beide"},
                                         {"id": "doppelt", "bubble": "aus common"}]})
schreiben("common/suggestions.json", {"items": [{"id": "fueller", "bubble": "f"}]})
schreiben("mint2/news.json", {"items": [{"id": "nur_rahmen", "bubble": "nur hier"},
                                        {"id": "doppelt", "bubble": "aus mint2"}]})
schreiben("mint2/recurring.json", {"items": [{"id": "routine_rahmen", "type": "daily", "bubble": "r"}]})
items = srv.content_payload()["news"]["items"]
ids = [i["id"] for i in items]
check("mint2/news.json kommt dazu", "nur_rahmen" in ids, f"{ids}")
check("mint2/recurring.json kommt dazu", "routine_rahmen" in ids, f"{ids}")
check("gleiche id: common gewinnt",
      [i["bubble"] for i in items if i["id"] == "doppelt"] == ["aus common"], f"{items}")
check("Wichtigkeit: mint2-Meldungen sind news",
      all(i["importance"] == "news" for i in items if i["id"] in ("nur_rahmen", "routine_rahmen")))
check("Fueller bleiben filler", [i["importance"] for i in items if i["id"] == "fueller"] == ["filler"])

# 4. Ohne mint2-Dateien laeuft alles wie bisher
(data / "mint2" / "news.json").unlink()
(data / "mint2" / "recurring.json").unlink()
ids = [i["id"] for i in srv.content_payload()["news"]["items"]]
check("ohne mint2-Dateien nur common", ids == ["gemeinsam", "doppelt", "fueller"], f"{ids}")

print("\nFAILED:", fails if fails else "keine")
sys.exit(1 if fails else 0)

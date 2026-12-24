# Linux Mint Photo Frame Kiosk

Schlanker Linux-Mint-Kiosk fuer einen digitalen Bilderrahmen:

- Fotos kommen privat aus einem OneDrive-Ordner.
- Textmeldungen kommen aus einem Google-Drive-Ordner, den der Content-Agent
  direkt beschreiben kann.
- Firefox zeigt lokal eine Fotoframe-Webapp im Kiosk-Modus.
- Ein Watchdog haelt Browser, Fullscreen, Display und Remote-Neustart stabil.

Git enthaelt nur Code, Setup und Beispiele. Private Inhalte bleiben in der Cloud.

## Zielbild

Beide Clouds tragen denselben Baum `KioskContent`, aber jede besitzt nur einen
Teil davon. Was der Rahmen von wo holt:

```text
KioskContent/
  common/                      <- Google Drive
    news.json
    suggestions.json
    recurring.json
    quiz.json                  <- ein Quiz fuer beide Bildschirme
    archive/
      news-archiv.json
  mint2/
    config.json                <- Google Drive
    info-images.json           <- Google Drive (die Liste)
    news.json                  <- Google Drive, optional: Text nur fuer den Rahmen
    recurring.json             <- Google Drive, optional
    photos/                    <- OneDrive
      ferien-01.jpg
      familie-02.jpg
    info/                      <- OneDrive (die Bilder, die die Liste nennt)
      pommes.png
      arzttermin.png
    command/                   <- OneDrive
      neustart.txt
```

Text steht in Google Drive, weil der Content-Agent dort lesen **und** schreiben
kann; er kennt damit jederzeit den aktuellen Stand der Dateien. Fotos bleiben in
OneDrive, weil sie vom Telefon direkt dorthin hochgeladen werden.

Die beiden Kopierlaeufe fassen getrennte Pfade an, koennen sich also nicht
gegenseitig ueberschreiben. Der OneDrive-Lauf ist per `--filter` auf Bilder und
Befehle beschraenkt: eine alte `news.json`, die noch in OneDrive liegt, wird
schlicht nie kopiert. (`--include` neben `--exclude` waere hier falsch — rclone
wertet die zwei in unbestimmter Reihenfolge aus.) `mint1/` holt der Rahmen von keiner der beiden Quellen —
das gehoert dem Telefon-Kiosk.

Lokal landet beides im selben Verzeichnis:

```text
/home/<user>/frame-data/
  common/
  mint2/
```

Die lokale Webapp liest dann nur noch lokale Dateien ueber einen kleinen Server:

```text
http://127.0.0.1:8765/
```

## Installation auf Mint

Einmalig **zwei** rclone-Remotes konfigurieren. Die Namen sind nicht frei
waehlbar, das Sync-Skript sucht genau nach diesen:

```bash
rclone config
# Name: thusis
# Type: Microsoft OneDrive

rclone config
# Name: gdrive
# Type: Google Drive
# Konto: das Google-Konto, in dem KioskContent liegt
```

Pruefen, dass beide da sind — das Skript erkennt einen Remote nur bei exakt
diesem Namen:

```bash
rclone listremotes
# gdrive:
# thusis:
```

Fehlt einer, laeuft der Rahmen trotzdem weiter: der fehlende Lauf wird mit einer
WARN-Zeile in `~/state/kiosk.log` uebersprungen, der andere kopiert normal.
Ohne `gdrive:` sieht der Rahmen allerdings keine Textaenderungen mehr.

Wichtig: Auf dem Windows-Arbeitsgeraet gibt es mehrere OneDrives. Fuer diesen
Kiosk zaehlt nur das Kiosk-OneDrive auf dem Mint-Geraet. Andere OneDrives
(Arbeit, privat) nicht fuer KioskContent verwenden.

Wenn der Kiosk bereits installiert ist und Firefox/Fullscreen das Terminal verdeckt:

```bash
maintenance 10
# falls die Shell den Befehl noch nicht kennt:
~/.local/bin/maintenance 10
```

Das stoppt Browser und Watchdog fuer 10 Minuten. Der lokale Server und der Sync laufen weiter. Vorzeitig wieder starten:

```bash
maintenance off
```

Falls `maintenance` auf einem alten Stand noch nicht existiert:

```bash
systemctl --user stop linuxmintphotoframe-watchdog.service
pkill -TERM -f "$HOME/.mozilla/firefox-photoframe" || true
```

Dann deployen:

```bash
cd /tmp
rm -rf linuxmintphotoframe
git clone https://github.com/Lioninside/linuxmintphotoframe.git
cd linuxmintphotoframe
bash system/bin/kiosk_setup.sh
```

## Code und Doku aktualisieren

`~/linuxmintphotoframe` ist eine installierte Kopie, kein Git-Checkout. Darum
funktioniert dort kein `git pull`. Updates laufen wie ein frisches Deploy:

```bash
cd /tmp
rm -rf linuxmintphotoframe
git clone https://github.com/Lioninside/linuxmintphotoframe.git
cd linuxmintphotoframe
bash system/bin/kiosk_setup.sh
```

Das Setup startet Server, Watchdog, Browser und Sync-Timer danach **neu**,
nicht nur `enable --now`. Ohne das behielten die langlaufenden Dienste ihren
alten Code, obwohl die Dateien schon ersetzt waren — das Setup meldete Erfolg,
und auf dem Schirm aenderte sich nichts. Firefox gehoert dazu: er liest
`app.js` und `styles.css` beim Seitenstart.

Das Setup behaelt `~/.config/linuxmintphotoframe/env` bei. Die Cloud-Konfiguration,
lokale Daten unter `~/frame-data` und die rclone-Anmeldung bleiben erhalten.

Das Setup schreibt bei Bedarf:

```text
~/.config/linuxmintphotoframe/env
```

Standardwerte:

```bash
FRAME_DATA_DIR=/home/<user>/frame-data
RCLONE_SOURCE=thusis:KioskContent
RCLONE_TEXT_SOURCE=gdrive:KioskContent
PHOTOFRAME_PORT=8765
DISPLAY_OUTPUT=
DISPLAY_MODE=
TEXT_SYNC_MIN_INTERVAL_SEC=1800
```

Eine **bereits vorhandene** env-Datei ruehrt das Setup nicht an, dort fehlen die
zwei neuen Zeilen also weiterhin. Das ist in Ordnung: das Sync-Skript setzt
dieselben Werte selbst ein, wenn sie fehlen. Eintragen muss man sie nur, wenn
der Drive-Ordner woanders liegt oder der Takt anders sein soll.

### Warum Drive seltener als OneDrive abgefragt wird

Der Timer laeuft alle zwei Minuten, damit neue Fotos und `neustart.txt` schnell
ankommen. Google Drive wird dabei hoechstens alle `TEXT_SYNC_MIN_INTERVAL_SEC`
Sekunden angefasst (Vorgabe 30 Minuten), festgehalten in
`~/state/text-sync-last`.

Der Grund ist Googles Kontingent: ohne eigene `client_id` meldet sich rclone mit
einer OAuth-Kennung an, die sich alle rclone-Nutzer weltweit teilen. Alle zwei
Minuten reicht, um in `403 Quota exceeded ... Requests per minute` zu laufen —
beobachtet am 28.09.2026. Text aendert sich hoechstens woechentlich, halbstuendlich
ist also reichlich.

Der Zeitstempel wird **vor** dem Kopieren gesetzt, nicht danach. Ein gescheiterter
Drive-Lauf wartet damit ebenfalls das Intervall ab, statt alle zwei Minuten gegen
ein erschoepftes Kontingent zu laufen.

Fuer einen Lauf von Hand, der nicht warten soll:

```bash
bash ~/linuxmintphotoframe/system/bin/onedrive_sync.sh --force
```

Wer das Kontingent ganz loswerden will, legt bei Google eine eigene `client_id`
an und traegt sie mit `rclone config` beim Remote `gdrive` ein.

Wenn ein rclone-Remote anders heisst, die passende Zeile dort anpassen und
danach:

```bash
systemctl --user restart linuxmintphotoframe-sync.service
systemctl --user restart linuxmintphotoframe-server.service
```

### Ordner initialisieren oder migrieren

> **Achtung, haeufigster Fehlgriff.** Der Baum `KioskContent` existiert in
> beiden Clouds, aber jede besitzt nur einen Teil. Wer eine JSON-Datei nach
> **OneDrive** legt, legt sie an einen Ort, den der Sync fuer Text gar nicht
> mehr liest — ohne Fehlermeldung, ohne Log-Eintrag. Die Datei liegt dann
> einfach da, und der Rahmen zeigt weiter den alten Stand.
>
> Bis 28.09.2026 stand hier genau das: `rclone copyto ... thusis:.../quiz.json`.
> Falls das jemand ausgefuehrt hat, liegen die Textdateien noch in OneDrive und
> gehoeren nach Drive verschoben — siehe unten.

**Textdateien nach Google Drive:**

```bash
rclone mkdir gdrive:KioskContent/common
rclone mkdir gdrive:KioskContent/common/archive
rclone mkdir gdrive:KioskContent/mint2
rclone mkdir gdrive:KioskContent/mint2/command

rclone copyto ~/linuxmintphotoframe/examples/config.json gdrive:KioskContent/mint2/config.json
rclone copyto ~/linuxmintphotoframe/examples/info-images.json gdrive:KioskContent/mint2/info-images.json
# Nur falls common/news.json bzw. common/quiz.json noch nicht durch Mint1/PAC existieren:
if ! rclone lsf gdrive:KioskContent/common | grep -qx 'quiz.json'; then
  rclone copyto ~/linuxmintphotoframe/examples/quiz.json gdrive:KioskContent/common/quiz.json
fi
if ! rclone lsf gdrive:KioskContent/common | grep -qx 'news.json'; then
  rclone copyto ~/linuxmintphotoframe/examples/news.json gdrive:KioskContent/common/news.json
fi
```

**Bilder und Befehle nach OneDrive:**

```bash
rclone mkdir thusis:KioskContent/mint2/photos
rclone mkdir thusis:KioskContent/mint2/info
rclone mkdir thusis:KioskContent/mint2/command
```

Pruefen — beide Seiten, sonst sieht man nur die Haelfte:

```bash
rclone lsf -R gdrive:KioskContent | sort
rclone lsf -R thusis:KioskContent | sort
bash ~/linuxmintphotoframe/system/bin/onedrive_sync.sh --force
ls -la ~/frame-data ~/frame-data/common ~/frame-data/mint2
```

#### Textdateien aus OneDrive nach Drive holen

Wenn `quiz.json`, `config.json`, `info-images.json` oder `common/*.json` noch
in OneDrive liegen — aus dem alten Ordner `Fotoframe` oder aus der frueheren
Fassung dieser Anleitung:

```bash
rclone copyto thusis:KioskContent/mint2/config.json      gdrive:KioskContent/mint2/config.json
rclone copyto thusis:KioskContent/mint2/info-images.json gdrive:KioskContent/mint2/info-images.json
rclone copyto thusis:KioskContent/mint2/quiz.json        gdrive:KioskContent/mint2/quiz.json
rclone copy   thusis:KioskContent/common                 gdrive:KioskContent/common
```

Die OneDrive-Fassungen danach loeschen. Solange sie liegenbleiben, sind sie
harmlos — kopiert werden sie nie —, aber sie sehen bei einem Blick in OneDrive
aus wie der gueltige Stand, und genau daran ist die alte Architektur
gescheitert.

Aus dem alten Ordner `Fotoframe`, falls es ihn noch gibt:

```bash
rclone copyto thusis:Fotoframe/config.json      gdrive:KioskContent/mint2/config.json
rclone copyto thusis:Fotoframe/info-images.json gdrive:KioskContent/mint2/info-images.json
rclone copyto thusis:Fotoframe/quiz.json        gdrive:KioskContent/mint2/quiz.json
rclone copy   thusis:Fotoframe/photos           thusis:KioskContent/mint2/photos
rclone copy   thusis:Fotoframe/info             thusis:KioskContent/mint2/info

if ! rclone lsf gdrive:KioskContent/common | grep -qx 'news.json'; then
  rclone copyto thusis:Fotoframe/news.json gdrive:KioskContent/common/news.json
fi
```

Nach erfolgreicher Migration kann die alte lokale Root-Struktur auf Mint
aufgeraeumt werden. Erst ausfuehren, wenn `kiosk_healthcheck.sh` fuer
`common/*` und `mint2/*` gruen ist:

```bash
legacy="$HOME/state/legacy-frame-data-$(date +%Y%m%d_%H%M%S)"
mkdir -p "$legacy"

for path in config.json news.json info-images.json quiz.json photos info command; do
  if [ -e "$HOME/frame-data/$path" ]; then
    mv "$HOME/frame-data/$path" "$legacy/"
  fi
done

bash ~/linuxmintphotoframe/system/bin/onedrive_sync.sh
bash ~/linuxmintphotoframe/system/bin/kiosk_healthcheck.sh
```

Das betrifft nur lokale Altdateien. Inhalte im Kiosk-OneDrive bleiben dabei
unangetastet.

## Inhalte aktualisieren

Normale Mini-Updates werden **nicht** auf dem Mint-PC gepflegt. Der Mint ist
Laufzeitgeraet und spiegelt nur. Mint-Terminal/AnyDesk wird nur fuer Setup,
Migration, Diagnose, Healthcheck, Sync-Test oder Neustart verwendet.

Entscheidend ist, **in welcher Cloud** eine Datei bearbeitet wird. Wer die
falsche erwischt, aendert etwas, das nie kopiert wird — ohne Fehlermeldung.

Im **Kiosk-OneDrive**, ueber OneDrive Web oder das Telefon:

```text
mint2/photos/          Fotos
mint2/info/*.png       die Info-Bilder selbst
mint2/command/         neustart.txt und andere Befehle
```

In **Google Drive** (`KioskContent`), direkt vom Content-Agenten:

```text
common/news.json
common/suggestions.json
common/recurring.json
common/quiz.json         ein Quiz fuer beide Bildschirme
mint2/news.json          optional: Text nur fuer den Rahmen
mint2/recurring.json     optional: Routinen nur fuer den Rahmen
mint2/info-images.json   die Liste, die die PNGs oben nennt
mint2/config.json
```

`mint2/news.json` und `mint2/recurring.json` haben dasselbe Format wie die
Dateien in `common/` und kommen zu ihnen dazu; bei gleicher `id` gewinnt
`common/`.

`mint2/info-images.json` und `mint2/info/` gehoeren inhaltlich zusammen, liegen
aber bewusst getrennt: die Liste ist Text und damit Drive, die Bilder sind
Bilder und damit OneDrive. Ein neues Info-Bild braucht deshalb beides.

Der Mint synchronisiert alle zwei Minuten. Die Anzeige prueft den lokalen Stand
regelmaessig und braucht normalerweise keinen Neustart.

Manueller Sync-Test auf Mint, nur zur Kontrolle nach einer Aenderung:

```bash
bash ~/linuxmintphotoframe/system/bin/onedrive_sync.sh
tail -50 ~/state/rclone.log
ls -la ~/frame-data
ls -la ~/frame-data/mint2/photos
```

Selbsttest der Zwei-Quellen-Logik, ohne Netz und ohne echte Remotes:

```bash
bash ~/linuxmintphotoframe/system/bin/test_sync.sh
python3 ~/linuxmintphotoframe/system/bin/test_fernbefehle.py
```

Der erste prueft die Zwei-Quellen-Logik gegen ein gefaelschtes rclone, der
zweite die beiden Fernbefehle gegen lokale Befehlsdateien. Beide brauchen
weder Netz noch echte Remotes und fassen nichts ausserhalb eines temporaeren
Verzeichnisses an.

## Inhalte pflegen (Agent)

Die Anleitung fuer Inhalte -- Dateiformate, Regeln, Prompts, Fallstricke --
steht **nur** im privaten Repo `Lioninside/personal-access-centre`
(`CLAUDE.md`). Dieses Repo ist oeffentlich und enthaelt bewusst keine
Inhaltsanleitung, keine Konten und keine Namen: drei Kopien derselben Regeln
sind schon einmal auseinandergelaufen (die README verbot `variants` in
`common/`, die gueltige Anleitung empfiehlt sie; die README sagte "keine
Antwortoptionen", der Rahmen kann sie).

Die Abschnitte unten beschreiben, **was der Rahmen tut** -- nicht, wie man
Inhalte schreibt.


## Textmeldungen

Beispiel `common/news.json`:

```json
{
  "schema_version": 1,
  "items": [
    {
      "id": "besuch_anna_vorschau_2026_10_02",
      "valid_from": "2026-09-30",
      "valid_until": "2026-10-01",
      "bubble": "Am Freitag kommt Anna zu Besuch. Vielleicht geht ihr zusammen spazieren.",
      "button_label": null,
      "action": { "type": "none" },
      "neutral_only": false
    },
    {
      "id": "besuch_anna_heute_2026_10_02",
      "valid_from": "2026-10-02",
      "valid_until": "2026-10-02",
      "bubble": "Heute kommt Anna zu Besuch. Viel Spass zusammen.",
      "button_label": null,
      "action": { "type": "none" },
      "neutral_only": false
    }
  ]
}
```

Alte Mint2-Eintraege mit `text` oder `variants` funktionieren lokal weiterhin
als Fallback. Neue Eintraege in `common/` sollten aber bewusst beim gemeinsamen
`bubble`-Format bleiben.

## Info-Bilder

Ein Infobild ist ein PNG, das der Rahmen statt eines Fotos zeigt. Es besteht
immer aus **zwei Haelften in zwei Clouds**: der Liste
`mint2/info-images.json` in Google Drive und der Bilddatei unter
`mint2/info/` in OneDrive. Im Feld `image` steht nur der Dateiname. Fehlt eine
Haelfte, passiert nichts — wortlos.

### Ohne caption laeuft das Bild formatfuellend

Steht der Text schon im Bild, lass `caption` weg. Dann fuellt das PNG den
ganzen Schirm.

Mit caption bleibt es eine Karte in der Mitte: `max-width: 1240px`,
`max-height: 66vh`. Ein 1920x1080-PNG landet damit bei 1240x698 — 65 % der
Breite, und der Text im Bild schrumpft mit. Die vom Rahmen gerenderte caption
dagegen laeuft mit rund 140 px ueber die volle Breite.

Faustregel: **Text im Bild → keine caption. Bild rein bildlich → caption.**
Beides zusammen ist moeglich, macht den Text im Bild aber klein.

Laedt der Rahmen ein Bild nicht (Tippfehler im Namen, PNG noch nicht
synchronisiert), faellt nur das Bild weg: gibt es eine caption, zeigt er den
Text allein — "Heute kommt die Reinigung" stimmt als Satz weiterhin. Erst wenn
beides fehlt, ueberspringt er den Eintrag und zeigt weiter Fotos. Ohne caption
waere es sonst ein schwarzer Bildschirm, bei `priority` so lange wie der
Eintrag gilt.

Ein einmal gescheitertes Bild bleibt nur bis zum naechsten Inhaltsabruf
uebersprungen (`content_reload_seconds`), nicht bis zum Browser-Neustart —
der haeufigste Grund ist ein Sync, der noch laeuft, und der ist zwei Minuten
spaeter durch.

### Wochentage und Uhrzeiten

Infobilder verstehen dieselben Wiederholungsregeln wie `recurring.json`:
`type` `weekly` mit `day_of_week`, `daily`, oder `annual` mit `month`/`day`.
Dazu `after_time`/`before_time`; ein Fenster ueber Mitternacht
(`22:00`–`01:00`) ist erlaubt.

Alternativ ein einmaliger Termin ueber `valid_from`/`valid_until`, hier auch
mit Uhrzeit (`2026-09-25T08:00:00`) — diese Datei liest nur der Rahmen, der
Datum plus Zeit korrekt auswertet. In der geteilten `common/news.json` gilt
das **nicht**, siehe CLAUDE.md im PAC-Repo.

### priority ist ein Schalter, kein Regler

`false` — das Bild reiht sich in den normalen Takt ein, zwischendurch laufen
Fotos weiter. `every_minutes` setzt eine Mindestpause fuer diesen Eintrag,
`duration_sec` die Standzeit.

`true` — der Rahmen zeigt **nichts anderes mehr**: keine Fotos, kein Quiz,
keine Livecam, nur die Prioritaets-Eintraege im Wechsel alle
`priority_rotation_seconds`. Das ist ein Anschlagbrett. Ohne enges Zeitfenster
sieht die Benutzerin nie wieder ein Foto, und am Bildschirm sieht das nicht
nach einem Fehler aus.

### Beispiel

```json
{
  "id": "pommes_freitag",
  "_text": "Heute gibt es Pommes Frites.",
  "image": "pommes.png",
  "type": "weekly",
  "day_of_week": "friday",
  "after_time": "15:00",
  "before_time": "19:00",
  "priority": false,
  "every_minutes": 60,
  "duration_sec": 30
}
```

`_text` wertet der Rahmen nicht aus. Es steht dort, weil ohne caption sonst
niemand sieht, was auf dem Bild steht, ohne es zu oeffnen.

## Anzeige-Tuning

Die wichtigsten Takt- und Lesbarkeitswerte liegen in **Google Drive**:

```text
KioskContent/mint2/config.json
```

Empfohlene Werte fuer den Sony-TV und Sehbehinderung:

```json
{
  "photo_seconds": 45,
  "interstitial_every_minutes": 5,
  "interstitial_duration_seconds": 40,
  "quiz_every_minutes": 10,
  "quiz_block_size": 3,
  "quiz_question_seconds": 12,
  "quiz_answer_seconds": 8
}
```

Hinweise:

- `photo_seconds`: hoeher = ruhigere Slideshow.
- `interstitial_every_minutes`: niedriger = News/Suggestions erscheinen haeufiger.
- Quiz wird vollflaechig dunkelblau mit sehr grosser weisser Schrift angezeigt.
- News/Suggestions werden wie Quiz vollflaechig dunkelblau mit sehr grosser
  weisser Schrift angezeigt. Das Foto im Hintergrund wird dabei ausgeblendet.

Bei bestehenden Installationen die vorhandene `config.json` in Google Drive anpassen.
Das Setup ersetzt sie nicht automatisch, damit lokale Einstellungen erhalten bleiben.

## Wartungsmodus

Fuer AnyDesk-Administration ohne stoerenden Fullscreen:

```bash
maintenance 10
```

Das stoppt Firefox-Kiosk und Watchdog fuer 10 Minuten und startet danach
automatisch wieder. Der Sync bleibt aktiv. Sofort zurueck zum Kiosk:

```bash
maintenance off
```

## Spielmodus

Fuer Besuch, bedient vom Admin vor Ort oder ueber AnyDesk. Einmalig, und spaeter
fuer neue Fassungen, die Spiele holen:

```bash
spiel install
```

Danach mit `Strg+Alt+T` ein Terminal oeffnen und das Menue starten:

```bash
spiel
```

Das haelt Kiosk und Watchdog an. Nach jedem Spiel kommt das Menue wieder; `0`,
`Strg+C` oder das Schliessen des Terminals fuehren zurueck zum Rahmen. Von
selbst kommt er zurueck, wenn im Menue 15 Minuten nichts eingegeben wird oder
ein Spiel knapp 4 Stunden laeuft. Waehrend des Spielens bleiben `neustart.txt`
und `update.txt` liegen und wirken erst danach.

Die Liste steht in `system/games/spiele.conf`, eine Zeile pro Spiel; Spiele aus
Git liegen in `~/spiele/`. Die Ausgabe
des letzten Spiels steht in `~/state/spiel.log`.

## Livecam Greifensee

Die Livecam ist bewusst konservativ geloest: nur ein direktes JPG, kein schweres
Webcam-Portal im Kiosk. Standard:

```json
{
  "livecam_enabled": true,
  "livecam_url": "https://www.greifenseewetter.ch/Kamera/greifensee2.jpg",
  "livecam_every_minutes": 45,
  "livecam_duration_seconds": 35,
  "livecam_min_refresh_minutes": 15
}
```

Damit wird nicht laufend ein neues Bild geladen. Wenn die Kamera stoert:
`livecam_enabled` in `config.json` auf `false` setzen.

## Quizfragen

Datei in **Google Drive**: `KioskContent/common/quiz.json` -- ein Quiz fuer
beide Bildschirme, der PAC zeigt dieselben Fragen mit drei Antworten. Ohne die
Datei bleibt das Quiz leer; `mint2/quiz.json` wird nicht mehr gelesen. Wie man Fragen
schreibt, steht in der Inhaltsanleitung (siehe oben); hier nur, was der Rahmen
daraus macht.

```json
{
  "schema_version": 1,
  "items": [
    { "id": "hauptstadt_frankreich",
      "question": "Was ist die Hauptstadt von Frankreich?",
      "answer": "Paris" },
    { "id": "sempach_jahr",
      "question": "In welchem Jahr fand die Schlacht bei Sempach statt?",
      "answer": "1386",
      "options": ["1315", "1386", "1476"] }
  ]
}
```

Zeiten und Umfang aus `config.json`:

```json
{
  "quiz_enabled": true,
  "quiz_every_minutes": 10,
  "quiz_block_size": 3,
  "quiz_question_seconds": 12,
  "quiz_choice_seconds": 22,
  "quiz_answer_seconds": 8
}
```

Alle `quiz_every_minutes` kommt ein Block von `quiz_block_size` Fragen, danach
laeuft wieder der Bilderrahmen.

- **Ohne `options`:** die Frage erscheint allein (`quiz_question_seconds`),
  dann die Antwort (`quiz_answer_seconds`).
- **Mit `options`** (genau drei verschiedene Texte, einer gleich `answer`):
  Frage und A, B, C stehen gemeinsam auf dem Schirm
  (`quiz_choice_seconds`). Dann blenden die falschen Zeilen aus, die richtige
  bleibt an ihrer Stelle stehen, gruen und mit Haekchen
  (`quiz_answer_seconds`). Die Reihenfolge wird bei jedem Zeigen gemischt.
  Ist die Liste fehlerhaft, laeuft die Frage still als Frage ohne Optionen.

## Speicherschutz

Der Kiosk loescht keine Fotos automatisch. Stattdessen prueft der Sync vor jedem
rclone-Lauf den freien Speicher auf dem Laufwerk von `FRAME_DATA_DIR`.

Standardwerte:

```bash
DISK_WARN_FREE_MB=10240      # Warnung unter 10 GB frei
DISK_MIN_SYNC_FREE_MB=3072   # Sync stoppt unter 3 GB frei
RCLONE_LOG_MAX_BYTES=2000000 # rclone.log wird ab ca. 2 MB gekuerzt
RCLONE_LOG_KEEP_LINES=2000   # letzte rclone-Logzeilen behalten
```

Wenn zu wenig Speicher frei ist, bleibt der bestehende lokale Datenbestand
unveraendert. Neue Inhalte werden dann aus keiner der beiden Quellen mehr
nachgeladen, bis wieder Platz frei ist.

Pruefen:

```bash
df -h ~ ~/frame-data
du -sh ~/frame-data ~/frame-data/common ~/frame-data/mint2/photos ~/state
bash ~/linuxmintphotoframe/system/bin/kiosk_healthcheck.sh
```

## Neustart aus der Ferne

Zwei Fernbefehle, derselbe Mechanismus: eine Datei, deren **Inhalt eine Marke
ist, kein Befehl**. Der Watchdog vergleicht sie mit einem Stempel in `~/state`
und handelt nur bei einem *neuen* Wert. Die Marke wird nie ausgefuehrt, die
Datei muss also nicht geloescht werden, und ein liegengebliebener Befehl kann
keine Schleife ausloesen.

| Datei | Cloud | Tut | Kommt an in |
|---|---|---|---|
| `mint2/command/neustart.txt` | OneDrive | startet den Rechner neu | ~2 Min. |
| `mint2/command/update.txt` | Google Drive | holt `main` und rollt ihn aus | bis 30 Min. |

Die Datei aendern — irgendein neuer Text, ein Datum genuegt — loest es einmal
aus.

**Warum sie in verschiedenen Clouds liegen.** `neustart.txt` ist der letzte Weg
in die Maschine, wenn sonst nichts mehr geht; er darf nicht am selben Strang
haengen wie der Weg, den ein kaputtes Deploy zerstoeren kann, und bleibt
ausserdem von der Drive-Drossel verschont. `update.txt` liegt in Drive, weil
dorthin auch ein Agent schreiben kann — ein Deploy laesst sich damit aus einem
Chat ausloesen.

**Was das Update tut**, in `photoframe_selfupdate.sh`:

1. Sich selbst aus einer `/tmp`-Kopie in einer **eigenen transienten Unit**
   neu starten (`systemd-run --user`). Zwei getrennte Gruende, siehe unten.
2. Frisch nach `/tmp` klonen. `~/linuxmintphotoframe` ist kein Checkout, hier
   gibt es kein `git pull`.
3. `test_sync.sh` und `test_fernbefehle.py` im Klon laufen lassen. Schlaegt
   einer fehl, wird nichts ausgerollt — die laufende Installation bleibt
   unberuehrt.
4. Erst dann `kiosk_setup.sh` aus dem Klon, und ganz zuletzt der Watchdog.

Alles landet in `~/state/kiosk.log`, die Details in `~/state/selfupdate.log`.

**Warum eine eigene Unit und nicht bloss `setsid`.** `kiosk_setup.sh` startet
die User-Dienste neu, darunter den Watchdog — und der Watchdog hat das Deploy
gestartet. `systemctl restart` raeumt die **ganze Cgroup** der Unit ab,
`KillMode` steht per Voreinstellung auf `control-group`. `setsid` loest die
Prozessgruppe, nicht die Cgroup; ein `setsid`-Kind des Watchdogs stirbt also
mitten in der Installation: kein Log, kein `frame-version.txt`, ein
`/tmp`-Klon, den niemand wegraeumt, und beim naechsten Versuch faengt alles von
vorn an. Von Hand gestartet faellt das nie auf — dann haengt das Deploy an der
Login-Session. Der Fehler griff **nur** auf dem Weg, fuer den das Skript da
ist. `systemd-run --user` gibt ihm eine eigene Cgroup, die das ueberlebt. Als
zweiter Riegel setzt `photoframe_selfupdate.sh`
`FRAME_SETUP_WATCHDOG_RESTART=defer`; `kiosk_setup.sh` laesst den Watchdog dann
aus, und das Skript startet ihn selbst, sobald das Setup durch ist. Von Hand
aufgerufen ist die Variable leer und alles laeuft wie bisher.

Die `/tmp`-Kopie ist der zweite, davon unabhaengige Grund: `kiosk_setup.sh`
spielt den ganzen Baum per `cp -a` ueber `~/linuxmintphotoframe`, also auch
ueber die Datei, die bash gerade liest.

**Nichts darf auf eine Eingabe warten oder unbegrenzt dauern.** Das Skript
haelt die Sperre, an der der Neustart-Weg haengt. `GIT_TERMINAL_PROMPT=0` und
Verwandte verhindern, dass git ein Passwortfenster aufmacht; `mit_frist`
begrenzt Klon (300 s), Tests (300 s) und Setup (900 s).

**Eine Marke wird nie fuer nichts verbraucht.** Der Stempel wird *vor* dem
Handeln geschrieben, damit ein Schreibfehler keine Schleife ausloest. Laesst
sich das Deploy dann aber gar nicht starten, gaelte dieselbe Marke nie wieder
als neu — das Update waere still verloren. Der Watchdog nimmt den Stempel
darum zurueck und versucht es beim naechsten Durchlauf erneut. Aus demselben
Grund liest er waehrend eines laufenden Deploys **keine** der beiden Marken.

**Warum die neue Oberflaeche ueberhaupt sichtbar wird.** Firefox wird hier per
`setsid -f` gestartet und haengt in keiner systemd-Unit. Ein
`systemctl --user restart …-browser.service` ruft darum nur den Starter erneut
auf; der sieht "laeuft schon", holt das Fenster nach vorn — und die *Seite*
wird nie neu geladen. Einen naechtlichen Neustart gibt es auf dem Rahmen
nicht, die alte `app.js` blieb also beliebig lange stehen. Der Server liefert
deshalb in `/api/content` ein `app_version` (Fingerabdruck von `index.html`,
`app.js`, `styles.css`); aendert es sich, laedt die Seite sich beim naechsten
Inhaltsabruf selbst neu — innerhalb von `content_reload_seconds`, ohne
schwarzes Bild und ohne dass jemand Firefox abschiessen muss.

Liegen beide Marken gleichzeitig neu an, **wartet der Neustart auf das
Deploy**. Die zwei Aufrufe zu ordnen genuegt dafuer nicht: das Deploy laeuft
abgekoppelt weiter, ein Neustart direkt danach faellt also mitten in die
Installation. Solange `photoframe_selfupdate.sh` seine Sperrdatei haelt, wird
die Neustart-Marke darum gar nicht erst gelesen; sie bleibt liegen und greift
beim naechsten Durchlauf.

Nach `UPDATE_WAIT_MAX_SEC` (600 s, in `kiosk_watchdog.py`) gewinnt der Neustart
trotzdem, mit einer WARN-Zeile. Er ist der letzte Weg in die Maschine, und ein
haengendes Deploy darf ihn nicht auf Dauer verstellen.

Von Hand, ohne auf den Sync zu warten:

```bash
bash ~/linuxmintphotoframe/system/bin/photoframe_selfupdate.sh
```

Der Inhalt muss sich aendern, z.B.:

```text
2026-09-22 18:35 test1
```

Der Watchdog merkt sich die letzte Marke in `~/state/neustart_zuletzt.txt`.
Gleicher Inhalt loest keinen zweiten Neustart aus.

## Diagnose

Healthcheck:

```bash
bash ~/linuxmintphotoframe/system/bin/kiosk_healthcheck.sh
```

Log:

```bash
tail -100 ~/state/kiosk.log
```

Services:

```bash
systemctl --user status linuxmintphotoframe-server
systemctl --user status linuxmintphotoframe-watchdog
systemctl --user status linuxmintphotoframe-sync.timer
```

## Designentscheidungen

- Fotos bleiben privat in OneDrive und werden lokal gespiegelt.
- Die Webapp laeuft lokal, nicht auf einem oeffentlichen Webspace.
- Das GitHub-Repo enthaelt keine privaten Fotos oder echten Alltagsmeldungen.
- Intervallsteuerung passiert nach Minuten, nicht nach Anzahl Fotos. Das ist
  einfacher und robuster.
- Der Kiosk hat keine lokale Bedienung. Der Browser startet automatisch; es gibt
  kein Overlay mit Klick-Knopf.

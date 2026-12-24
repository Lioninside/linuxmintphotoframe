#!/usr/bin/env bash
# Selbsttest fuer spiel.sh und maintenance.sh, ohne systemd, Bildschirm oder
# echte Spiele. Alles laeuft in temporaeren HOMEs gegen Attrappen.
#
# Aufruf:  bash system/bin/test_spiel.sh
set -uo pipefail

BIN="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARBEIT="$(mktemp -d)"
trap 'rm -rf "${ARBEIT}"' EXIT
FEHLER=0
unset SPIEL_MAX MENUE_WARTEN_SEC

mkdir -p "${ARBEIT}/fake"
# Wie systemd: wer die Unit stoppt, in der er selbst laeuft, wird beendet.
cat > "${ARBEIT}/fake/systemctl" <<'F'
#!/bin/bash
echo "systemctl $*" >> "${FAKE_CALLS}"
if [[ "$*" == *" stop "*"maintenance-resume.service"* && -n "${IN_RESUME_UNIT:-}" ]]; then
    kill -TERM "${PPID}"
fi
exit 0
F
cat > "${ARBEIT}/fake/systemd-run" <<'F'
#!/bin/bash
echo "systemd-run $*" >> "${FAKE_CALLS}"
exit "${FAKE_RUN_RC:-0}"
F
printf '#!/bin/bash\nexit 0\n' > "${ARBEIT}/fake/pkill"
printf '#!/bin/bash\necho "sudo $*" >> "${FAKE_CALLS}"\n' > "${ARBEIT}/fake/sudo"
printf '#!/bin/bash\necho "kurz $*" >> "${FAKE_CALLS}"\n' > "${ARBEIT}/fake/fake-kurz"
printf '#!/bin/bash\necho $$ > "${HOME}/spiel.pid"\nexec sleep 60\n' > "${ARBEIT}/fake/fake-lang"
chmod +x "${ARBEIT}/fake/"*
cat > "${ARBEIT}/spiele.conf" <<'F'
# Kommentar
Kurz | paket-kurz | fake-kurz --voll bild
Lang | paket-lang | fake-lang
Fehlt | paket-fehlt | fake-gibt-es-nicht
F
export PATH="${ARBEIT}/fake:${PATH}" SPIELE_CONF="${ARBEIT}/spiele.conf"

neu() { export HOME="${ARBEIT}/$1" FAKE_CALLS="${ARBEIT}/$1.calls"; mkdir -p "${HOME}/state"; : > "${FAKE_CALLS}"; }
pruefe() {
    if "${@:2}"; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s\n' "$1"; FEHLER=$((FEHLER + 1)); fi
}
hat() { grep -q -- "$1" "${FAKE_CALLS}"; }
hat_nicht() { ! hat "$1"; }
anzahl() { [[ "$(grep -c -- "$1" "${FAKE_CALLS}")" == "$2" ]]; }
rahmen_laeuft() { tail -1 "${FAKE_CALLS}" | grep -q 'restart linuxmintphotoframe-watchdog'; }
tot() { ! kill -0 "$1" 2>/dev/null; }
warte_auf() { local i; for i in {1..50}; do [[ -s "$1" ]] && return 0; sleep 0.1; done; return 1; }

neu timer
IN_RESUME_UNIT=1 bash "${BIN}/maintenance.sh" off >/dev/null 2>&1
pruefe "Ablauf des Wartungstimers startet den Kiosk" rahmen_laeuft

neu menue
printf '1\n3\nx\n99\n1\n0\n' | bash "${BIN}/spiel.sh" > "${HOME}/aus" 2>&1
pruefe "Kiosk wird angehalten" hat 'stop linuxmintphotoframe-watchdog'
pruefe "zwei Spiele nacheinander, mit Argumenten" anzahl 'kurz --voll bild' 2
pruefe "Timer wird pro Spiel neu gestellt" anzahl 'systemd-run' 3
pruefe "fehlendes Spiel verweist auf install" grep -q 'spiel install' "${HOME}/aus"
pruefe "Rahmen erst am Schluss zurueck" anzahl 'restart linuxmintphotoframe-watchdog' 1
pruefe "0 fuehrt zurueck zum Rahmen" rahmen_laeuft

neu ablauf
sleep 5 | MENUE_WARTEN_SEC=1 bash "${BIN}/spiel.sh" >/dev/null 2>&1
pruefe "vergessenes Menue fuehrt zurueck" rahmen_laeuft

neu dauer
printf '2\n1\n' | SPIEL_MAX=1s bash "${BIN}/spiel.sh" >/dev/null 2>&1
pruefe "Hoechstdauer fuehrt zurueck" rahmen_laeuft
pruefe "danach kein weiteres Spiel" hat_nicht 'kurz'

for signal in HUP TERM; do
    neu "signal${signal}"
    mkfifo "${HOME}/ein"
    bash "${BIN}/spiel.sh" < "${HOME}/ein" >/dev/null 2>&1 &
    pid=$!
    exec 8> "${HOME}/ein"
    echo 2 >&8
    pruefe "${signal}: Spiel laeuft" warte_auf "${HOME}/spiel.pid"
    if [[ "${signal}" == HUP ]]; then
        bash "${BIN}/spiel.sh" </dev/null >/dev/null 2>&1
        pruefe "zweiter Aufruf wird abgelehnt" test "$?" = 1
        pruefe "... und startet den Kiosk nicht" hat_nicht 'restart'
    fi
    kill -"${signal}" "${pid}"; wait "${pid}"
    exec 8>&-
    pruefe "${signal}: Spiel beendet" tot "$(cat "${HOME}/spiel.pid")"
    pruefe "${signal}: Rahmen zurueck" rahmen_laeuft
done

neu update
( flock 7; bash "${BIN}/spiel.sh" </dev/null >/dev/null 2>&1; echo $? > "${HOME}/rc" ) 7>"${HOME}/state/photoframe-selfupdate.lock"
pruefe "waehrend eines Updates abgelehnt" grep -qx 1 "${HOME}/rc"
pruefe "... und der Kiosk bleibt unberuehrt" test ! -s "${FAKE_CALLS}"

neu keinpause
printf '1\n' | FAKE_RUN_RC=1 bash "${BIN}/spiel.sh" >/dev/null 2>&1
pruefe "ohne Timer kein Spiel" hat_nicht 'kurz'

neu install
bash "${BIN}/spiel.sh" install </dev/null >/dev/null 2>&1
pruefe "installiert nur Fehlendes" hat 'sudo apt-get install -y paket-fehlt$'
pruefe "danach Rahmen zurueck" rahmen_laeuft

# Spiele aus Git: holen, starten, aktualisieren
neu git
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.org \
    GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.org
quelle="${ARBEIT}/repos/gitspiel"
spiel_version() {
    printf '#!/bin/bash\necho "%s $*" >> "${FAKE_CALLS}"\n' "$1" > "${quelle}/gitspiel"
    chmod +x "${quelle}/gitspiel"
    git -C "${quelle}" add -A && git -C "${quelle}" commit -qm "$1"
}
git init -q "${quelle}"; spiel_version eins
printf 'Weg | git:%s/repos/gibt-es-nicht | weg\nGit | git:%s | gitspiel --los\n' "${ARBEIT}" "file://${quelle}" > "${ARBEIT}/git.conf"
git_lauf() { SPIELE_CONF="${ARBEIT}/git.conf" bash "${BIN}/spiel.sh" "$@" > "${HOME}/aus" 2>&1; }
git_lauf install </dev/null
pruefe "fehlendes Repo wird gemeldet" grep -q 'Nicht geklappt: gibt-es-nicht' "${HOME}/aus"
pruefe "ohne apt-Paket kein sudo" hat_nicht sudo
pruefe "danach Rahmen zurueck" rahmen_laeuft
git_lauf <<< $'2\n0'
pruefe "Spiel aus Git startet" hat 'eins --los'
spiel_version zwei
git_lauf install </dev/null; git_lauf <<< $'2\n0'
pruefe "install aktualisiert" hat 'zwei --los'

ln -s "${BIN}/spiel.sh" "${ARBEIT}/spiel"
neu link
( unset SPIELE_CONF; printf '0\n' | bash "${ARBEIT}/spiel" > "${HOME}/aus" 2>&1 )
pruefe "ueber den Symlink mit der echten Liste" grep -q Malraten "${HOME}/aus"

if (( FEHLER )); then printf '\n%d Fehler\n' "${FEHLER}"; exit 1; fi
printf '\nAlles in Ordnung\n'

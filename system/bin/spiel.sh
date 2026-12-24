#!/usr/bin/env bash
# Spielmodus: Kiosk anhalten, Spiele aus einem Menue starten, danach zurueck.
#
# Gedacht fuer den Admin vor Ort (Tastatur) oder ueber AnyDesk. Angehalten und
# wieder gestartet wird der Kiosk ausschliesslich ueber maintenance.sh.
#
# Drei Wege fuehren zurueck zum Rahmen, damit er nie stehen bleibt:
#   * das Menue beenden, Strg+C oder das Terminal schliessen (trap)
#   * im Menue laenger nichts eingeben, oder ein Spiel laeuft zu lange
#   * als Netz darunter der Timer von maintenance.sh; bei jedem Spielstart
#     wird er neu gestellt. Ein Neustart des Rechners startet ohnehin den Kiosk.

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
MAINTENANCE="${SCRIPT_DIR}/maintenance.sh"
SPIELE_CONF="${SPIELE_CONF:-${SCRIPT_DIR}/../games/spiele.conf}"
STATE_DIR="${HOME}/state"
LOG_FILE="${STATE_DIR}/kiosk.log"

# Das Spiel endet vor dem Timer, sonst legte sich der Kiosk ueber ein Spiel,
# das im Hintergrund mit Ton weiterliefe.
PAUSE_MINUTEN=240
SPIEL_MAX="${SPIEL_MAX:-235m}"
MENUE_WARTEN_SEC="${MENUE_WARTEN_SEC:-900}"

# Debian legt Spiele nach /usr/games; das fehlt je nach Terminal im PATH.
export PATH="${PATH}:/usr/games:/usr/local/games"
# Spiele aus Git: der Startbefehl liegt zuoberst in ihrem Ordner.
SPIELE_DIR="${HOME}/spiele"
for ordner in "${SPIELE_DIR}"/*/; do
    [[ -d "${ordner}" ]] && PATH+=":${ordner%/}"
done
export DISPLAY="${DISPLAY:-:0}"

mkdir -p "${STATE_DIR}"

ts() { date "+%Y-%m-%dT%H:%M:%S"; }
log() { printf '%s | spiel | %s | %s\n' "$(ts)" "$1" "$2" >> "${LOG_FILE}" 2>/dev/null || true; }

NAMEN=(); PAKETE=(); BEFEHLE=()
SPIEL_PID=""

trimmen() {
    local s="$1"
    s="${s#"${s%%[![:space:]]*}"}"
    printf '%s' "${s%"${s##*[![:space:]]}"}"
}

liste_lesen() {
    local name paket befehl
    while IFS='|' read -r name paket befehl || [[ -n "${name}" ]]; do
        name="$(trimmen "${name}")"
        [[ -z "${name}" || "${name}" == \#* ]] && continue
        paket="$(trimmen "${paket}")"
        befehl="$(trimmen "${befehl}")"
        if [[ -z "${paket}" || -z "${befehl}" ]]; then
            printf 'Unvollstaendige Zeile uebersprungen: %s\n' "${name}" >&2
            continue
        fi
        NAMEN+=("${name}"); PAKETE+=("${paket}"); BEFEHLE+=("${befehl}")
    done < "${SPIELE_CONF}"
    (( ${#NAMEN[@]} > 0 ))
}

installiert() { command -v "${1%% *}" >/dev/null 2>&1; }

pausieren() {
    if ! bash "${MAINTENANCE}" "${PAUSE_MINUTEN}" 9>&- >/dev/null; then
        printf 'Der Kiosk liess sich nicht anhalten.\n' >&2
        return 1
    fi
}

spiel_beenden() {
    [[ -n "${SPIEL_PID}" ]] || return 0
    # timeout gibt das Signal an das Spiel und dessen Kinder weiter.
    kill -TERM "${SPIEL_PID}" 2>/dev/null || true
    wait "${SPIEL_PID}" 2>/dev/null || true
    SPIEL_PID=""
}

zurueck_zum_rahmen() {
    # Ab hier nicht mehr unterbrechen lassen: der Watchdog steht noch.
    trap '' INT TERM HUP
    trap - EXIT
    spiel_beenden
    if bash "${MAINTENANCE}" off 9>&- >/dev/null; then
        log "INFO" "Spielmodus beendet"
        printf 'Der Bilderrahmen laeuft wieder.\n' 2>/dev/null || true
    else
        log "ERROR" "Kiosk liess sich nach dem Spielen nicht starten"
        printf 'Kiosk nicht gestartet. Nochmals versuchen: maintenance off\n' >&2 2>/dev/null || true
        exit 1
    fi
}

spiel_starten() {
    local nr="$1" rc
    local -a befehl
    IFS=' ' read -r -a befehl <<< "${BEFEHLE[nr]}"
    if ! installiert "${BEFEHLE[nr]}"; then
        printf 'Noch nicht installiert. Zuerst: spiel install\n'
        return 0
    fi
    pausieren || return 1
    log "INFO" "Spiel gestartet: ${NAMEN[nr]}"
    printf '%s laeuft. Das Menue kommt nach dem Spiel wieder.\n' "${NAMEN[nr]}"
    # Im Hintergrund mit `wait`: bash fuehrt einen trap sonst erst aus, wenn
    # das Spiel zu Ende ist -- das Terminal zu schliessen bliebe wirkungslos.
    timeout --kill-after=10 "${SPIEL_MAX}" "${befehl[@]}" \
        </dev/null >"${STATE_DIR}/spiel.log" 2>&1 9>&- &
    SPIEL_PID=$!
    wait "${SPIEL_PID}"
    rc=$?
    SPIEL_PID=""
    log "INFO" "Spiel beendet: ${NAMEN[nr]} (Exit ${rc})"
    if (( rc == 124 || rc == 137 )); then
        log "WARN" "Hoechstdauer ${SPIEL_MAX} erreicht"
        exit 0
    fi
    if (( rc != 0 )); then
        printf 'Das Spiel endete mit Fehler %s. Details: %s\n' "${rc}" "${STATE_DIR}/spiel.log"
    fi
    return 0
}

menue() {
    local i wahl hinweis
    while true; do
        printf '\nSpiele\n'
        for i in "${!NAMEN[@]}"; do
            hinweis=""
            installiert "${BEFEHLE[i]}" || hinweis="  [nicht installiert]"
            printf '  %d) %s%s\n' "$((i + 1))" "${NAMEN[i]}" "${hinweis}"
        done
        printf '  0) Zurueck zum Bilderrahmen\n'
        # Auch Eingabeende und Zeitablauf fuehren zurueck.
        if ! IFS= read -r -t "${MENUE_WARTEN_SEC}" -p 'Nummer: ' wahl; then
            printf '\n'
            return 0
        fi
        wahl="$(trimmen "${wahl}")"
        [[ "${wahl}" == "0" ]] && return 0
        if [[ "${wahl}" =~ ^[1-9][0-9]?$ ]] && (( wahl <= ${#NAMEN[@]} )); then
            spiel_starten "$((wahl - 1))" || return 1
        else
            printf 'Bitte eine Nummer aus der Liste eingeben.\n'
        fi
    done
}

# git_holen <adresse>  -- holen oder auf den neusten Stand bringen
git_holen() {
    local adresse="$1" name ziel
    name="$(basename "${adresse}" .git)"
    ziel="${SPIELE_DIR}/${name}"
    printf 'Hole %s ...\n' "${name}"
    mkdir -p "${SPIELE_DIR}"
    # Ohne Rueckfrage: fehlt ein Repo, fragte git sonst nach einem Passwort.
    if [[ -d "${ziel}/.git" ]]; then
        GIT_TERMINAL_PROMPT=0 git -C "${ziel}" pull --quiet --ff-only
    else
        GIT_TERMINAL_PROMPT=0 git clone --quiet --depth 1 "${adresse}" "${ziel}"
    fi || { printf 'Nicht geklappt: %s\n' "${name}" >&2; return 1; }
}

installieren() {
    local i rc=0
    local -a fehlend=()
    for i in "${!NAMEN[@]}"; do
        if [[ "${PAKETE[i]}" == git:* ]]; then
            git_holen "${PAKETE[i]#git:}" || rc=1
        elif ! installiert "${BEFEHLE[i]}"; then
            fehlend+=("${PAKETE[i]}")
        fi
    done
    if (( ${#fehlend[@]} > 0 )); then
        printf 'Installiere: %s\n' "${fehlend[*]}"
        sudo apt-get update && sudo apt-get install -y "${fehlend[@]}" || rc=1
    fi
    (( rc == 0 )) && printf 'Alle Spiele sind auf dem neusten Stand.\n'
    return "${rc}"
}

usage() {
    cat <<USAGE
Aufruf:
  spiel            Kiosk anhalten und Spielmenue zeigen
  spiel install    Spiele holen oder aktualisieren
USAGE
}

case "${1:-}" in
    ""|install) ;;
    -h|--help|help) usage; exit 0 ;;
    *) usage >&2; exit 2 ;;
esac

if ! liste_lesen; then
    printf 'Keine Spiele in %s\n' "${SPIELE_CONF}" >&2
    exit 1
fi

exec 9>"${STATE_DIR}/spiel.lock"
if ! flock -n 9; then
    printf 'Der Spielmodus laeuft schon in einem anderen Terminal.\n' >&2
    exit 1
fi

# Ein laufendes Update startete den Kiosk mitten im Spiel neu.
if ! flock -n "${STATE_DIR}/photoframe-selfupdate.lock" true; then
    printf 'Gerade laeuft ein Update. Bitte in ein paar Minuten nochmals.\n' >&2
    exit 1
fi

# Die Traps stehen vor dem Anhalten: Strg+C dazwischen liesse den Kiosk sonst aus.
trap zurueck_zum_rahmen EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

# Auch beim Installieren: der Watchdog holt Firefox sonst alle 30 Sekunden
# ueber die Passwortabfrage.
pausieren || exit 1
log "INFO" "Spielmodus gestartet"

if [[ "${1:-}" == "install" ]]; then
    installieren
else
    menue
fi
exit $?

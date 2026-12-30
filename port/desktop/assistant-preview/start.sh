#!/bin/bash
set -euo pipefail
umask 077
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
export LABORCONTROL_DESKTOP_DATA_HOME="$here/profile"
export XDG_DATA_HOME="$LABORCONTROL_DESKTOP_DATA_HOME"
export XDG_CONFIG_HOME="$here/profile/config"
export XDG_CACHE_HOME="$here/profile/cache"
if [[ -L "$here/profile" || -L "$here/profile/LaborControl" ]]; then
    echo "Для тестовой базы нужна отдельная папка profile без ссылок." >&2
    exit 1
fi
db="$here/profile/LaborControl/labor_control.json"
if [[ -L "$db" ]]; then
    echo "Нельзя использовать ссылку на другую базу." >&2
    exit 1
fi
if [[ ${1:-} != --check && ${1:-} != --version && ! -e "$db" ]]; then
    mkdir -p -- "$(dirname -- "$db")"
    tmp=$(mktemp "$here/profile/LaborControl/.initial-XXXXXX")
    trap 'rm -f -- "$tmp"' EXIT
    cat "$here/.runtime/training.json" > "$tmp"
    ln -- "$tmp" "$db"
    rm -- "$tmp"
    trap - EXIT
fi
exec "$here/.runtime/laborcontrol-desktop" "$@"

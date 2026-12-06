#!/bin/bash

# electron-builder's after-remove.tpl without the /usr/bin/${executable} link,
# which after-install.tpl no longer creates. The profile goes only on a real
# removal: an rpm upgrade runs the old package's %postun ($1 = 1) after the new
# package's %post has installed the profile again.

APPARMOR_PROFILE_DEST='/etc/apparmor.d/${executable}'

# Stop the desktop server services still running from the files this package
# replaced or removed; each starts again from the new files when its user opens
# the app. SIGTERM lets the server stop its OpenCode cleanly. A service names
# itself OpenChamber Server, so its command line is that title (or still
# carries --title= before Node rewrites it).
stop_server_services() {
  for exe_link in /proc/[0-9]*/exe; do
    pid=${exe_link#/proc/}
    pid=${pid%/exe}
    target=$(readlink "$exe_link" 2>/dev/null) || continue
    case "$target" in
      '/opt/${sanitizedProductName}/'*) ;;
      *) continue ;;
    esac
    if tr '\0' '\n' < "/proc/$pid/cmdline" 2>/dev/null | grep -qx -e 'OpenChamber Server' -e '--title=OpenChamber Server'; then
      kill -TERM "$pid" 2>/dev/null || true
    fi
  done
}

case "$1" in
  0|remove|purge)
    stop_server_services
    if [ -f "$APPARMOR_PROFILE_DEST" ]; then
      rm -f "$APPARMOR_PROFILE_DEST"
    fi
    ;;
esac

#!/usr/bin/env bash
# Only run from live.sh in its private mount and network namespaces.
set -eu
[[ $HOME == /tmp/opencode/extension.* && $fixture_uid != 0 ]]
ssh-keygen -q -N '' -t ed25519 -f "$HOME/host"
ssh-keygen -q -N '' -t ed25519 -f "$HOME/client"
ssh-keygen -q -N '' -t ed25519 -f "$HOME/untrusted"
cat > "$HOME/serve" <<'EOF'
#!/bin/sh
case "$SSH_ORIGINAL_COMMAND" in
  "git-upload-pack '/org/quiet-panel.git'"|"git-upload-pack 'org/quiet-panel.git'")
    exec /usr/bin/git-upload-pack "${0%/*}/org/quiet-panel.git" ;;
  *) exit 1 ;;
esac
EOF
chmod 700 "$HOME/serve"
cat > "$HOME/sshd.conf" <<EOF
ListenAddress 11.0.0.1
LogLevel ERROR
Port 22
Port 2222
UsePAM no
PasswordAuthentication no
KbdInteractiveAuthentication no
DisableForwarding yes
PermitTTY no
AllowUsers $fixture_user
# The disposable key lives below /tmp in this mount namespace.
StrictModes no
AuthorizedKeysFile $HOME/client.pub
HostKey $HOME/host
PidFile $HOME/sshd.pid
ForceCommand $HOME/serve
EOF

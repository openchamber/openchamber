# Plugin pane entry points

Use this port from `mobile-app`, `guest-hosts`, `work-status-extension-section`, and `extension-block-frame`. Both original export names resolve directly to the native `plugin-pane` unit, which must be present when this branch is integrated.

The native bundle does not download a separate React chunk when opening a pane, so web chunk recovery and its fallback have no native equivalent here. Extension startup failures still belong to the pane or the calling surface's error UI. The original module has no direct tests.

# core: Let an app quit without installing the update that waits for it

`installOnQuit` arms an installation that runs once the app's run has ended, and nothing takes it back. An app that is told to end by a signal has little time: the system may kill it halfway through.

`restart::discard_at_exit()` drops the armed installation, and any armed later. The windows still close and storage is still written, as on any quit.

OpenChamber calls it when SIGINT, SIGTERM or SIGHUP ends the app.

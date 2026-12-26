# Refused addresses in the log without their query

When the engine refused a picture, video, sound or web page, it wrote the whole address into the app's log. OpenChamber's file addresses carry `oc_url_token` in the query, so the token ended up there. The message now leaves out the query, the fragment, the user name and the password: `the video /api/fs/raw?… is not granted`.

The same holds for a picture or a sound that fails to load, such as `http://127.0.0.1:4100/a.png?…: HTTP 404`, for a refused redirect, for a video or its poster that fails on macOS, Linux and Windows, and for a page a web view may not open. An address that cannot be read and has an `@` shows only its scheme, because a bare `/` or `?` in a password hides where the password ends.

The advice in the message still comes from the full address. The refusals of `fetch` and WebSockets are not changed.

Run `loop engine-test nsh-core --features shader,declarations --lib shown_without`, `loop engine-test nsh-core --features shader,declarations --lib a_failed_video` and `loop engine-test nsh-core --features shader,declarations --lib refusals_name`, and `loop engine-test nsh-core --features shader,declarations,loader --lib a_failed_picture`.

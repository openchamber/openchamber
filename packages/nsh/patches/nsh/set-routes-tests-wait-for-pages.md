# The `setRoutes` tests wait for the app's pages

Both tests took half a second without a batch as the end of the app's work, from the moment it started. Building the app's runtime can take longer than that when many tests run at once, so they ended before the first frame and failed with an empty list. They now wait for the first pages as the tests beside them do, and only then for half a second of silence, which still catches a page made a second time.

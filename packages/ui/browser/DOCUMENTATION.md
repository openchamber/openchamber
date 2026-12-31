# Browser and server compatibility

The browser build can run against a separately built server. Keep account endpoint selection and repository binding validation independent of server imports. When changing the account URL rules or the provider ID and binding formats, check both sides of the contract.

The development proxy rewrites `Origin` to the API origin only for pages listed in `OPENCHAMBER_DEV_PROXY_ORIGINS`. Forward every other origin unchanged for the server to reject. Apply the same rule to HTTP and WebSocket requests.

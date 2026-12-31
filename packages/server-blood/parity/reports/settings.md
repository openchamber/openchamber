# settings: old server at ee5b826bb2 against `now`

Search: 10518 requests to each server, 31554 in all, 428 s, 74 a second. Old against old: 66888 requests to each, 0 differences.

| Address | Result | Requests | Own causes | Causes shared by most addresses | Old handler reached |
|---|---|---|---|---|---|
| `GET /api/config/settings` | differs | 1134 | 3 | 12 | 98% of lines |
| `PUT /api/config/settings` | differs | 1674 | 12 | 11 | 83% of lines |
| `GET /api/behavior/settings` | differs | 408 | 1 | 12 | 82% of lines |
| `PUT /api/behavior/settings` | differs | 455 | 4 | 10 | 82% of lines |
| `GET /api/config/skills-catalog-settings` | differs | 396 | 0 | 12 | 82% of lines |
| `PUT /api/config/skills-catalog-settings` | differs | 515 | 5 | 11 | 82% of lines |
| `GET /api/config/model-visibility` | differs | 404 | 0 | 12 | 83% of lines |
| `PUT /api/config/model-visibility` | differs | 463 | 4 | 11 | 87% of lines |
| `GET /api/config/provider-account-switch/{provider}` | differs | 555 | 2 | 12 | 75% of lines |
| `PUT /api/config/provider-account-switch/{provider}` | differs | 549 | 10 | 11 | 87% of lines |
| `GET /api/config/provider-icon/{provider}` | differs | 449 | 2 | 12 | 88% of lines |
| `PUT /api/config/provider-icon/{provider}` | differs | 506 | 10 | 11 | 93% of lines |
| `GET /api/openchamber/settings/capability` | differs | 451 | 1 | 12 | 100% of lines |
| `GET /api/openchamber/settings/config-view` | differs | 379 | 0 | 12 | 70% of lines |
| `GET /api/openchamber/settings/catalog/model` | differs | 424 | 0 | 12 | 94% of lines |
| `GET /api/openchamber/settings/catalog/model/default` | differs | 409 | 1 | 12 | 94% of lines |
| `GET /api/openchamber/settings/catalog/provider` | differs | 347 | 0 | 12 | 94% of lines |
| `GET /api/openchamber/settings/catalog/provider/{provider}` | differs | 720 | 4 | 12 | 94% of lines |

## 66 causes

1. **answer.outboundProxySupported boolean -> boolean**
   - `GET /api/config/settings`
   - old `true`, new `false`
   - 1 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBACw9k2I`
2. **answer.outboundProxySupported nothing -> boolean**
   - `PUT /api/config/settings {}`
   - old `nothing`, new `false`
   - 1 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYBEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAA37BUE`
3. **header content-security-policy: frame-ancestors 'self' openchamber-ui://app capacitor://loca -> nothing**
   - `PUT /api/behavior/settings {}`
   - old `frame-ancestors 'self' openchamber-ui://app capacitor://localhost https://localhost`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYDEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAE52KQc`
4. **header cache-control: nothing -> no-store**
   - `GET /api/behavior/settings`
   - old `nothing`, new `no-store`
   - 17 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYCEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAG-wvyQ`
5. **header access-control-allow-origin: nothing -> openchamber-ui://app**
   - `GET /api/config/settings`
   - old `nothing`, new `openchamber-ui://app`
   - 2 addresses, replay `tpbt1_VFBCVAEBz7P08wTdCl4BAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAPSUWUg`
6. **header etag: <etag> -> nothing**
   - `GET /api/behavior/settings`
   - old `<etag>`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBz7P08wTdCl4BAAABAAYCEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBALcZdQ4`
7. **header referrer-policy: same-origin -> nothing**
   - `GET /api/config/settings`
   - old `same-origin`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBv2PvXojxv7cBAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBADbTrXA`
8. **header vary: Accept-Encoding -> nothing**
   - `GET /api/config/settings`
   - old `Accept-Encoding`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEByTAk72sBDykBAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAG-0NEA`
9. **header x-content-type-options: nosniff -> nothing**
   - `GET /api/config/settings`
   - old `nosniff`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBdFYAc21z8LUBAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAAXyrvU`
10. **header x-robots-tag: noindex, nofollow -> nothing**
   - `GET /api/config/settings`
   - old `noindex, nofollow`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBs5YFlK7dshkBAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAG_sOzM`
11. **a refusal in other words: plain text -> JSON**
   - `GET /api/config/settings as none`
   - old `"Authentication required"`, new `{"error":"Client authentication required","locked":true,"clientAuthRequired":true}`
   - 18 addresses, replay `tpbt1_VFBCVAEBVskOcx9AC8IBAAABAAcAEgAAAgAAEAABAgABBQAAAgAAAgAFAAAHAwEBAwMCAwUBAQYBAATAaKg`
12. **a blank {provider}: the new server answers 404**
   - `GET /api/config/provider-account-switch/%20`
   - old `200 {"enabled":false}`, new `404 {"error":"Not found"}`
   - 5 addresses, replay `tpbt1_VFBCVAEBVskOcx9AC8IBAAABAAcIEgABAgAAEAAFEAAAAgAAAgAAAgAFAAAHAwECAwQBAwUBAQYBAOCm_UA`
13. **foreign origin: the new server answers 403**
   - `GET /api/config/settings as foreign origin`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `403 {"error":"Cross-origin request denied"}`
   - 12 addresses, replay `tpbt1_VFBCVAEB001lsY11TcABAAABAAcAEgAAAgAAEAABAgADBQAAAgAAAgAFAAAHAwEBAwMCAwUBAQYBALPnBwY`
14. **a refusal in other words: a page -> plain text**
   - `PUT /api/config/skills-catalog-settings null`
   - old `"<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>SyntaxError: Unexpected token &#39;n&#39;, &…`, new `"Bad Request"`
   - 4 addresses, replay `tpbt1_VFBCVAEBelPlKdQ3posBAAABAAcFEgAAAgAAEAAAAgABAgADEgAAAgAFAAAHAwEBAwMBAwQCAQYBABTni0M`
15. **header set-cookie: oc_ui_session_<port>=; Path=/; HttpOnly; SameSite=Strict; Ma -> nothing**
   - `GET /api/config/settings as none`
   - old `oc_ui_session_<port>=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBelPlKdQ3posBAAABAAcAEgAAAgAAEAABAgABBQAAAgAAAgAFAAAHAwEBAwMCAwUBAQYBAFDfbl0`
16. **a refusal in other words: a page -> JSON**
   - `PUT /api/config/provider-account-switch/openai null`
   - old `"<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>SyntaxError: Unexpected token &#39;n&#39;, &…`, new `{"error":"Invalid provider setting"}`
   - 6 addresses, replay `tpbt1_VFBCVAEBelPlKdQ3posBAAABAAcJEgAAAgAAEAAAAgABAgADEgAAAgAFAAAHAwEBAwMBAwQCAQYBAAiQkdA`
17. **an encoded slash in {provider}: the new server answers 400**
   - `GET /api/config/provider-account-switch/a%2Fb`
   - old `200 {"enabled":false}`, new `400 "Bad Request\n"`
   - 5 addresses, replay `tpbt1_VFBCVAEBRkHvjfuy1yoBAAABAAYIEgAAAgAGEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAFHJgng`
18. **no origin: the new server answers 401**
   - `GET /api/config/settings as no origin`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `401 {"error":"Client authentication required","locked":true,"clientAuthRequired":true}`
   - 18 addresses, replay `tpbt1_VFBCVAEBhH3ABskdry0BAAABAAgAEgABAgAAEAAAEAABAgAEBQAAAgAAAgAFAAAIAwECAwQCAwYBAQcBAJu6l_8`
19. **a method the address does not have: asks OpenCode something else**
   - `PATCH /api/config/settings {}`
   - old `PATCH /api/config/settings {}`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEB18LvmhFWFkQBAAABAAcAEgAAAgAAEAAAAgABAgAPEgAAAgAFAAAHAwEBAwMBAwQCAQYBACPG80A`
20. **no JSON type: the new server answers 415**
   - `PUT /api/config/settings`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `415 {"error":"Expected application/json"}`
   - 6 addresses, replay `tpbt1_VFBCVAEBgMUFb_dy8vwBAAABAAgBEgAAAgAAEAABAgAABQABAgABEgAAAgAFAAAIAwEBAwMCAwUCAQcBAMlitJo`
21. **a refusal in other words: plain text -> plain text, PUT /api/config/provider-account-switch/{provider} 400**
   - `PUT /api/config/provider-account-switch/a%2Fb {}`
   - old `"Bad Request"`, new `"Bad Request\n"`
   - 1 addresses, replay `tpbt1_VFBCVAEBjgFeuhgLCBEBAAABAAYJEgAAAgAGEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAPrzgx4`
22. **file.smallModelVariant saved at nothing -> string**
   - `PUT /api/config/settings {"smallModelVariant":true}`
   - old `nothing`, new `"<now ms>"`
   - 1 addresses, replay `tpbt1_VFBCVAEBIAgzCU1A_RwBAAABAAwBEgAAAgAAEAAAAgAAAgABAgAA9QIAAIACAAECALUC9QIAAIACAAACAAcAAAwDAQEDAwEDBAEBBQcCBQMCCAMA4SQ09w`
23. **empty body: the new server answers 400**
   - `PUT /api/config/settings `
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `400 {"error":"Invalid JSON"}`
   - 1 addresses, replay `tpbt1_VFBCVAEBLuFeAIMnzkcBAAABAAgBEgAAAgAAEAABAgAABQABAgACEgAAAgAFAAAIAwEBAwMCAwUCAQcBAAqd3lU`
24. **header content-security-policy: default-src 'none' -> nothing**
   - `PUT /api/config/settings null`
   - old `default-src 'none'`, new `nothing`
   - 6 addresses, replay `tpbt1_VFBCVAEBLuFeAIMnzkcBAAABAAgBEgAAAgAAEAABAgAABQABAgADEgAAAgAFAAAIAwEBAwMCAwUCAQcBAH9OLm0`
25. **PUT /api/config/settings (values the old server saves): answered -> 403** (2 settings: desktopLanAccessEnabled, desktopUiPassword)
   - `PUT /api/config/settings {"desktopUiPassword":"0"}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `403 {"error":"Desktop window required"}`
   - 0 addresses, replay `tpbt1_VFBCVAEBOG9LXkM_CRUBAAABAAkBEgAAAgAAEAAAAgAAAgABAgBW9QIAFYACAAACAAYAAAkDAQEDAwEDBAEBBQQCBQMAvdtxUA`
26. **file.chatsDefaultVariant saved at nothing -> string**
   - `PUT /api/config/settings {"chatsDefaultVariant":""}`
   - old `nothing`, new `"<now ms>"`
   - 0 addresses, replay `tpbt1_VFBCVAEBOG9LXkM_CRUBAAABAA8BEgAAAgAAEAAAAgAAAgABAgAA9QIAAIACAAECACv1AgCpAYACAAECAJwB9QIAswGAAgAAAgAIAAAPAwEBAwMBAwQBAQUKAgUDAggDAgsDAA1Cj2c`
27. **file.customProviderIcons object -> nothing**
   - `PUT /api/config/provider-icon/openai {"icon":null}`
   - old `{}`, new `nothing`
   - 1 addresses, replay `tpbt1_VFBCVAEBs1GexOeLqSkBAAABAAkLEgAAAgAAEAAAAgAAAgABAgAA9QIAPoACAAACAAYAAAkDAQEDAwEDBAEBBQQCBQMA0EpeGw`
28. **file.customProviderIcons saved at string -> nothing**
   - `PUT /api/config/provider-icon/openai {"icon":null}`
   - old `"<now ms>"`, new `nothing`
   - 1 addresses, replay `tpbt1_VFBCVAEBDn1TyqiS3dsBAAABAAkLEgAAAgAAEAAAAgAAAgABAgAA9QIAVYACAAACAAYAAAkDAQEDAwEDBAEBBQQCBQMAdBNGxQ`
29. **file.followUpBehavior string -> string**
   - `PUT /api/config/settings {"followUpBehavior":"STEER"}`
   - old `"queue"`, new `"STEER"`
   - 0 addresses, replay `tpbt1_VFBCVAEBRHEQIiklzroBAAABABUBEgAAAgAAEAAAAgAAAgABAgAA9QIAAIACAAECAAD1AgAAgAIAAQIAAPUCAACAAgABAgAA9QIAAIACAAECAHn1AgAKgAIAAAIACgAAFQMBAQMDAQMEAQEFEAIFAwIIAwILAwIOAwIRAwC62G8E`
30. **a method the address does not have: the new server answers 404**
   - `PATCH /api/config/settings as none {}`
   - old `401 "Authentication required"`, new `404 {"error":"Not found"}`
   - 5 addresses, replay `tpbt1_VFBCVAEBINXkdMfutQgBAAABAAgAEgAAAgAAEAABAgABBQABAgAPEgAAAgAFAAAIAwEBAwMCAwUCAQcBAOsZibs`
31. **a blank {provider}: asks OpenCode something else**
   - `PATCH /api/config/provider-account-switch/%20 {}`
   - old `PATCH /api/config/provider-account-switch/%20 {}`, new `nothing`
   - 1 addresses, replay `tpbt1_VFBCVAEBINXkdMfutQgBAAABAAgIEgABAgAAEAAFEAAAAgABAgAPEgAAAgAFAAAIAwECAwQBAwUCAQcBANZ_p2Q`
32. **header content-type: nothing -> text/plain**
   - `PUT /api/config/skills-catalog-settings {"skillCatalogs":[]}`
   - old `nothing`, new `text/plain`
   - 1 addresses, replay `tpbt1_VFBCVAEBgQamoPGXG8wBAAABAAkFEgAAAgAAEAAAAgAAAgABAgAA9QIAlAGAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDAAkeBR0`
33. **answer.lastSelectedModel string -> string** (48 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, fallbackModel, fallbackVariant, fileEditorVimMappings, followUpBehavior, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, lastSelectedModel, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"lastSelectedModel":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay `tpbt1_VFBCVAEBop22Cwj5vi0BAAABAAkBEgAAAgAAEAAAAgAAAgABAgChAfUCAEqAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDANxZeHE`
34. **file.walkthroughModelVariant saved at nothing -> string**
   - `PUT /api/config/settings {"walkthroughModelVariant":true}`
   - old `nothing`, new `"<now ms>"`
   - 1 addresses, replay `tpbt1_VFBCVAEBLmI7IjpmQn4BAAABAAkBEgAAAgAAEAAAAgAAAgABAgDmAvUCAACAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDAGR3V48`
35. **answer.inputBarOffset nothing -> number**
   - `PUT /api/config/settings {"inputBarOffset":9}`
   - old `nothing`, new `9`
   - 0 addresses, replay `tpbt1_VFBCVAEBpl7m5c7L4DwBAAABAAkBEgAAAgAAEAAAAgAAAgABAgCOAfUCAAmAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDAAYwDxQ`
36. **a refusal in other words: plain text -> plain text, PUT /api/config/provider-icon/{provider} 400**
   - `PUT /api/config/provider-icon/a%2Fb {}`
   - old `"Bad Request"`, new `"Bad Request\n"`
   - 1 addresses, replay `tpbt1_VFBCVAEBglrffcC6TVgBAAABAAYLEgAAAgAGEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAA1sKIM`
37. **a value the old server ignores: the new server answers 401**
   - `PUT /api/config/settings {"skillCatalogs":[{"label":"C","source":"https://x"}]}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `401 {"error":"Authentication required"}`
   - 0 addresses, replay `tpbt1_VFBCVAEBrW3IVw5x1OcBAAABABIBEgAAAgAAEAAAAgAAAgABAgAA9QIAAIACAAECAAD1AgAAgAIAAQIAAPUCAACAAgABAgCyAvUCAHCAAgAAAgAJAAASAwEBAwMBAwQBAQUNAgUDAggDAgsDAg4DAK7qhyo`
38. **file.accountSwitchProviders list -> nothing**
   - `PUT /api/config/provider-account-switch/openai {"enabled":false}`
   - old `[]`, new `nothing`
   - 1 addresses, replay `tpbt1_VFBCVAEBCrpoyMx5rKwBAAABAAoJEgAAAgAAEAAAAgABAgAAEgABAgAA9QIAQYACAAACAAYAAAoDAQEDAwEDBAIBBgQCBgMAShz0oA`
39. **byte order mark: the new server answers 400**
   - `PUT /api/config/skills-catalog-settings ﻿{"skillCatalogs":[]}`
   - old `204 ""`, new `400 {"error":"Invalid JSON"}`
   - 4 addresses, replay `tpbt1_VFBCVAEB9_gHS96d_lwBAAABAAoFEgAAAgAAEAAAAgABAgAJEgABAgAA9QIAOIACAAACAAYAAAoDAQEDAwEDBAIBBgQCBgMAfy12JQ`
40. **answer.notificationTemplates differs inside**
   - `PUT /api/config/settings {"notificationTemplates":{"completion":null}}`
   - old `nothing`, new `{"title":"","message":""}`
   - 1 addresses, replay `tpbt1_VFBCVAEBN4ES1uKcXbABAAABAAoBEgAAAgAAEAAAAgABAgAAEgABAgDGAfUCABKAAgAAAgAGAAAKAwEBAwMBAwQCAQYEAgYDAPc1-zg`
41. **PUT /api/config/settings (values the old server saves): answered -> 400** (8 settings: agentControlToolEnabled, agentRenderToolEnabled, agentWorkflowAutoApprove, agentWorkflowAutoApproveLeads, agentWorkflowToolEnabled, managedRemoteTunnelPresetTokens, managedRemoteTunnelPresets, permissionAutoAccept)
   - `PUT /api/config/settings {"managedRemoteTunnelPresetTokens":{"a":"tok"}}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `400 {"error":"Invalid or unsupported setting"}`
   - 0 addresses, replay `tpbt1_VFBCVAEBI3xG6oZQ0VsBAAABAAkBEgAAAgAAEAAAAgAAAgABAgCtAfUCAByAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDAHDLx7k`
42. **file.accountSwitchProviders saved at string -> nothing**
   - `PUT /api/config/provider-account-switch/openai {"enabled":false}`
   - old `"<now ms>"`, new `nothing`
   - 1 addresses, replay `tpbt1_VFBCVAEBm7kOcPfLwKsBAAABAAkJEgAAAgAAEAAAAgAAAgABAgAA9QIA4wGAAgAAAgAGAAAJAwEBAwMBAwQBAQUEAgUDAL84eAs`
43. **file.activityRenderMode string -> string** (2 settings: activityRenderMode, followUpBehavior)
   - `PUT /api/config/settings {"activityRenderMode":"text"}`
   - old `"grouped"`, new `"text"`
   - 0 addresses, replay ``
44. **file.keepEarlierReplies boolean -> nothing**
   - `PUT /api/config/settings {"activityRenderMode":"text"}`
   - old `true`, new `nothing`
   - 0 addresses, replay ``
45. **file.keepEarlierReplies saved at string -> nothing**
   - `PUT /api/config/settings {"activityRenderMode":"text"}`
   - old `"<now ms>"`, new `nothing`
   - 0 addresses, replay ``
46. **answer.notificationTemplates list -> object**
   - `PUT /api/config/settings {"notificationTemplates":[]}`
   - old `[]`, new `{"completion":{"title":"","message":""},"error":{"title":"","message":""},"question":{"title":"","message":""},"subtask":{"title":"","message":""},"workDone":{"…`
   - 0 addresses, replay ``
47. **file.mobileKeyboardMode nothing -> string**
   - `PUT /api/config/settings {"mobileKeyboardMode":"native"}`
   - old `nothing`, new `"native"`
   - 0 addresses, replay ``
48. **answer.lightThemeId string -> string** (2 settings: darkThemeId, lightThemeId)
   - `PUT /api/config/settings {"lightThemeId":"﻿"}`
   - old `"﻿"`, new `"openchamber-light"`
   - 0 addresses, replay ``
49. **file.gitChangesViewModeExplicit boolean -> nothing**
   - `PUT /api/config/settings {"gitChangesViewMode":" tree "}`
   - old `true`, new `nothing`
   - 0 addresses, replay ``
50. **file.gitChangesViewModeExplicit saved at string -> nothing**
   - `PUT /api/config/settings {"gitChangesViewMode":" tree "}`
   - old `"<now ms>"`, new `nothing`
   - 0 addresses, replay ``
51. **answer.managedLocalTunnelConfigPath string -> string** (6 settings: followUpBehavior, homeDirectory, lastDirectory, managedLocalTunnelConfigPath, managedRemoteTunnelHostname, opencodeBinary)
   - `PUT /api/config/settings {"managedLocalTunnelConfigPath":"~/x"}`
   - old `"/p/home/x"`, new `"/p/data/x"`
   - 1 addresses, replay ``
52. **answer.gitChangesViewMode string -> string**
   - `PUT /api/config/settings {"gitChangesViewMode":" flat "}`
   - old `"flat"`, new `"tree"`
   - 0 addresses, replay ``
53. **answer.gitChangesViewModeExplicit boolean -> boolean**
   - `PUT /api/config/settings {"gitChangesViewMode":" flat "}`
   - old `true`, new `false`
   - 0 addresses, replay ``
54. **answer.terminalFontSize number -> number**
   - `PUT /api/config/settings {"terminalFontSize":100000}`
   - old `32`, new `52`
   - 0 addresses, replay ``
55. **answer.managedRemoteTunnelHostname string -> string** (2 settings: followUpBehavior, managedRemoteTunnelHostname)
   - `PUT /api/config/settings {"managedRemoteTunnelHostname":"1"}`
   - old `"0.0.0.1"`, new `"1"`
   - 0 addresses, replay ``
56. **answer.summaryThreshold number -> number** (4 settings: maxLastMessageLength, summaryLength, summaryThreshold, terminalFontSize)
   - `PUT /api/config/settings {"summaryThreshold":1e+21}`
   - old `1e+21`, new `9007199254740992`
   - 0 addresses, replay ``
57. **answer.managedRemoteTunnelHostname string -> nothing** (2 settings: followUpBehavior, managedRemoteTunnelHostname)
   - `PUT /api/config/settings {"managedRemoteTunnelHostname":"Ünï😀\u0000\n"}`
   - old `"xn--n-nga1bx7750b"`, new `nothing`
   - 0 addresses, replay ``
58. **answer.machinePreviewDomain string -> string** (48 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, fallbackModel, fallbackVariant, fileEditorVimMappings, followUpBehavior, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, machinePreviewDomain, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"machinePreviewDomain":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay ``
59. **answer.managedRemoteTunnelSelectedPresetId string -> string** (48 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, fallbackModel, fallbackVariant, fileEditorVimMappings, followUpBehavior, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, managedRemoteTunnelSelectedPresetId, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"managedRemoteTunnelSelectedPresetId":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay ``
60. **file.managedRemoteTunnelToken string -> string** (48 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, fallbackModel, fallbackVariant, fileEditorVimMappings, followUpBehavior, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, managedRemoteTunnelToken, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"managedRemoteTunnelToken":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay ``
61. **file.lightThemeId string -> string** (48 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, fallbackModel, fallbackVariant, fileEditorVimMappings, followUpBehavior, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, lightThemeId, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"lightThemeId":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay ``
62. **a value the old server ignores: the new server answers 400**
   - `PUT /api/config/settings {"a":1,"a":2}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","projects":[{"id":"path_L3AvcHJvamVjdA","path":"…`, new `400 {"error":"Invalid or unsupported setting"}`
   - 1 addresses, replay `tpbt1_VFBCVAEBa2HY94OYR1gBAAABAAcBEgAAAgAAEAAAAgABAgAKEgAAAgAFAAAHAwEBAwMBAwQCAQYBAHsY_Uk`
63. **a value the old server ignores: the new server answers 200** (372 settings: accountSwitchProviders, activeProjectId, activityRenderMode, addedAt, agentActionsToolEnabled, agentBrowserSharesLogins, agentControlToolEnabled, agentImageModel, agentImageToolEnabled, agentKnowledgeToolEnabled, agentMemoryDreamingEnabled, agentMemoryDreamingModel, agentMemoryDreamingVariant, agentMemoryFeatureAvailable, agentMemoryToolEnabled, agentMemoryViewedAt, agentNotifyToolEnabled, agentRenderToolEnabled, agentScheduleToolEnabled, agentSecretToolEnabled, agentTerminalToolEnabled, agentUsageToolEnabled, agentWebToolEnabled, agentWorkflowAutoApprove, agentWorkflowAutoApproveLeads, agentWorkflowFeatureAvailable, agentWorkflowToolEnabled, allowPromptingSubagentSessions, alwaysShowScrollbars, attachmentSaveMode, autoCreateWorktree, autoDeleteAfterDays, autoDeleteEnabled, autoDeleteLastRunAt, autoIncludesLocal, autoSaveEnabled, browserProvider, chatFontSize, chatLineHeight, chatRenderMode, chatWidth, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, codeBlockLineWrap, collapsedModelProviders, collapsibleThinkingBlocks, collapsibleUserMessages, color, confirmFileTreeMove, contextEditorTreeVisible, contextEditorTreeWidth, contextEditorVisible, contextPanelByDirectory, contextRailHiddenSurfaces, contextRailOrder, contextSurfaceZones, contextZoneExpandedChatSizes, contextZoneSizes, copyMessagesAsPlainText, cornerRadius, customMonoFont, customProviderIcons, customProviderLogos, customUiFont, darkThemeId, defaultAgent, defaultFileViewerPreview, defaultGitIdentityId, defaultModel, defaultVariant, desktopDefaultHostId, desktopHosts, desktopInstallId, desktopKeepAwakeEnabled, desktopKeepAwakeMode, desktopKeepServerRunning, desktopLanAccessActive, desktopLanAccessBlockedReason, desktopLanAccessEnabled, desktopLinuxNativeFrame, desktopLocalPort, desktopMacMenuBarEnabled, desktopMinimizeToTrayEnabled, desktopSplashColors, desktopSshInstances, desktopUiPassword, desktopUpdateChannel, desktopWindowControlsPosition, desktopWindowControlsStyle, ...)
   - `PUT /api/config/settings {"managedLocalTunnelConfigPath":"0"}`
   - old `500 {"error":"Failed to save settings"}`, new `200 {"notifyOnSubtasks":true,"notifyOnCompletion":true,"notifyOnPullRequests":true,"notifyOnError":true,"notifyOnQuestion":true,"notifyOnSubagentErrors":false,"noti…`
   - 0 addresses, replay `tpbt1_VFBCVAEBIdCEUQMIx2ABAAABAAkBEgAAAgAAEAAAAgAAAgABAgCrAfUCALcBgAIAAAIABgAACQMBAQMDAQMEAQEFBAIFAwDm2GHU`
64. **PUT /api/config/settings (values the old server saves): answered -> 501**
   - `PUT /api/config/settings {"outboundProxyUrl":"http://proxy.examplex"}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","outboundProxyUrl":"http://proxy.examplex","proj…`, new `501 {"error":"This server runtime cannot apply a saved outbound proxy. Configure the launch environment instead."}`
   - 0 addresses, replay `tpbt1_VFBCVAEBa6qmc-0nhNYBAAABAAkBEgAAAgAAEAAAAgAAAgABAgDVAfUCAMIBgAIAAAIABgAACQMBAQMDAQMEAQEFBAIFAwBonZvV`
65. **array: the new server answers 400**
   - `PUT /api/config/settings []`
   - old `500 {"error":"Failed to save settings"}`, new `400 {"error":"Expected a settings object"}`
   - 0 addresses, replay `tpbt1_VFBCVAEBe41lFWJ5vSwBAAABAAgBEgAAAgAAEAABAgAABQABAgAEEgAAAgAFAAAIAwEBAwMCAwUCAQcBAPy5TC0`
66. **key twice: the new server answers 400**
   - `PUT /api/behavior/settings {"globalBehaviorPrompt":"x","globalBehaviorPrompt":"x"}`
   - old `204 ""`, new `400 {"error":"Invalid behavior settings"}`
   - 0 addresses, replay `tpbt1_VFBCVAEB1VaZPXIXVwIBAAABAAoDEgAAAgAAEAAAAgABAgAKEgABAgAA9QIACoACAAACAAYAAAoDAQEDAwEDBAIBBgQCBgMA0N7jpA`

## Lines of the old handlers no request reached

A `~` marks a line that was reached, with a branch on it that was not.

- `GET /api/config/settings`: opencode/routes.ts:126~,127,128,129; settings/settings-helpers.ts:78~,79~,80~,307~,313~,331~,391,404,1145,1146~,1220,1238,1263,1264,1265,1266,1267,1268
- `PUT /api/config/settings`: opencode/routes.ts:305~,306,307,317~,318,319; settings/settings-helpers.ts:78~,79~,80~,307~,313~,331~,391,404,1145,1146~,1220,1238,1263,1264,1265,1266,1267,1268; settings/settings-runtime.ts:74~,76~,135~,137~,138~,139~,140~,141~,156~,157~,160~,161,162,163,164,165,166,168,172~,173,174,177~,179~,180,181,182,183,184,185,186,187,189,192~,193,194,196,197,198,200,201,202,203,205,206,207,209,212~,215,216,217,218,219,220,221,223,224,225,227,228,229,231,232,233,235,236,238,239,241,242,244,245,246,247,249,252~,253,254,255,257,258,259,260,261,262,264,265,266,267,271,272,273,274,279~,280,281,283,285,286,287,288,289,290,291,292,294,297,298,299,300,301,304,308~,309,310,312,313,314,315,317,318,321,322,323,324,325,327,328,329,332,333,334,335,336,337,338,339,342~,343,344,345,346,348,349,350,351,353,354,355,358,359,360,366,367,368,369,370,371,373,374,375,380~,382,391~,394,395,396,406,407,415,416~,422~,423,432,435,436,437,438,439,441,443,445,446,447,448,449,450,451,452,453,454,455,456,457,458,461,463,464,465,466,469,470,471,472,473,474,475,476,477,478,479,480,483,486,487,488,489,490,491,495,496,497,498,499,500,503,504,505,506,507,508,509,512,513,514,515,516,517,520,521,522,523,524,528,529,530,531,532,533,534,536,537,538,539,540,541,542,543,544,545,546,547,548,549,550,554,555,556,560~,565~,573,574,579~,583,584,596,597,598,600,604,615~,617,622~,624,636,647~,651~,652,653,654,655,656,658~,663~,665~,672~,673,674,677~,678,679,680,682,683,684,691~,694~,698~,699,700,702,703,704,705,706,707,708,709,710,711,712,715,716,718,719,727,728,730,731,732,739,740,741,742,745~,769,776~,777,792,795~,799,800,801,804,805,808~,809,810,811,812,814,817~,818,819,820,823,824,825,859,860,864~,865,866,867,868,870,875,876,881,882,886~,887,888,889,890,891,893,905,906,910~,932~,944~,951~,952,953,959~,961~,963~,971~,973~,978~,982,983,984,993~,995~,1019~,1033~,1035~,1046~,1047,1048,1049,1051~,1056~; settings/settings-files.ts:50~,52~,53,54,55,56,57,58,59~,67~,68,69,70,71,72~,73,74~,85~,86~,119~,123~,129~,130,131~,132~,133,134~,137~,138~,139,140~,146~,147,148~,162~,163,164~,190~,191~,192,193,194~,201~,202~,217~,264~,265,266~,271~,272,273~; settings/settings-file-state.ts:59~,62~,63,69,73~,89~,90,91,92,93,94,95,96,98,110,111,112,113,114,120~,126~,128~,129,130,136,137,138,139,140,142,151~,152,157~,158~,180~,181,182,187~,189,190,197~,212~,217~,218~,222~,225~,226~,239~,240,241,243~,255~,256~,267~,269~,270,271,272,274; settings/settings-normalization-runtime.ts:9~,60~,72,77~,78~,79,98,107~,108~,112~,117~,126,138~,143,147,166,174,175,176,178,186~,189~,191~,192~,194,196~,198,201~,202~,203~,204~,205~,207,210~,211~,212~,222~,223~,224~,225~,226~,227~,229~,231~,234,235~,236,237,238,239,240,241,242,243,244,249,253,263~,267~,268,269,279,280,281,292~,297,298,299,308~,310,311,312,323,326,333,408,409,410,413,414,415,418,438~,458~,470~; settings/settings-projects.ts:31~,32,33,34,35,36,37,43~,46~,50~,55,56,57,58,60,75~,91~,93~,97~,103,104,105,108,109~,110,115~,116,117,118,119,120,121,129~,130~,143~,146~,147,148,157~,158,159,164~,177~,178~,179~,180,181,182,184~,194~,195,196,199~,200,201,209~; settings/settings-sidebar.ts:32~,33,34,35,40~,41,42,43,44,45,46,47,48,49; settings/settings-dictation.ts:23,25; settings/settings-changes-view.ts:21,22,23; settings/settings-migrated-reader.ts:25~,40~; settings/settings-exclusive-save.ts:42~,53,65,66,67; settings/settings-reconciliation.ts:32~,33,43,44,45,72,74~,75~,76~,79~,80,82~,83~,85~,86~,88~,90,91,92,93,94,95,99,100,104,105,106,109~,114~,115~,116~,117~,118~,119~,121,122,123~,127~,131~,132~,133,134,135,136,137,140~,141~,144~,145~,164
- `GET /api/behavior/settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31,32,41,42,51~
- `PUT /api/behavior/settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31,32,41,42,51~
- `GET /api/config/skills-catalog-settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31,32,41,42,51~
- `PUT /api/config/skills-catalog-settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31,32,41,42,51~
- `GET /api/config/model-visibility`: settings/model-visibility.ts:18
- `PUT /api/config/model-visibility`: settings/model-visibility.ts:29~,33
- `GET /api/config/provider-account-switch/{provider}`: settings/provider-account-switch.ts:12~,16
- `PUT /api/config/provider-account-switch/{provider}`: settings/provider-account-switch.ts:22~,31
- `GET /api/config/provider-icon/{provider}`: appearance/provider-icon-routes.ts:18
- `PUT /api/config/provider-icon/{provider}`: appearance/provider-icon-routes.ts:33
- `GET /api/openchamber/settings/config-view`: opencode/machine-config-view.ts:55~,57,58
- `GET /api/openchamber/settings/catalog/model`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/model/default`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/provider`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/provider/{provider}`: opencode/machine-catalog-view.ts:21~,28~

## Not compared

- header `date`: clock
- header `connection`: transport
- header `keep-alive`: transport
- header `transfer-encoding`: transport
- header `content-length`: the body itself is compared
- header `x-powered-by`: names Express
- files `\.sqlite(-shm|-wal)?$|^message-search`: databases of other groups
- files `^logs\/|^run\/|^bin\/|^plugins\/|^runtime-bridge\.json$`: files of the running process
- files `\.lock(\.\d+)?$|\.last-good$|\.sock$|\.tmp-|\.tmp$`: locks, sockets, backups and unfinished writes
- the order of keys in JSON, only the presence of an ETag and not its value
- requests at the same moment, a paired computer or phone as the caller, enterprise mode, the desktop launch, macOS and Windows
- requests to the internet: only those to OpenCode are recorded
- seen but did not come back: file guest-plugin-secret-bindings.json: written -> not written; a value the old server ignores: the new server answers 403

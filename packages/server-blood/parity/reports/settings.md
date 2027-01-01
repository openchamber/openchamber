# settings: old server at ee5b826bb2 against `blood`

Search: 13081 requests to each server, 39243 in all, 301 s, 130 a second. Old against old: 36673 requests to each, 0 differences, 2 that did not come back.

| Address | Result | Requests | Own causes | Causes shared by most addresses | Old handler reached |
|---|---|---|---|---|---|
| `GET /api/config/settings` | differs | 1328 | 3 | 2 | 98% of lines |
| `PUT /api/config/settings` | differs | 1302 | 3 | 2 | 81% of lines |
| `GET /api/behavior/settings` | differs | 533 | 0 | 2 | 78% of lines |
| `PUT /api/behavior/settings` | differs | 478 | 0 | 2 | 78% of lines |
| `GET /api/config/skills-catalog-settings` | differs | 692 | 0 | 2 | 78% of lines |
| `PUT /api/config/skills-catalog-settings` | differs | 619 | 0 | 2 | 78% of lines |
| `GET /api/config/model-visibility` | differs | 684 | 0 | 2 | 83% of lines |
| `PUT /api/config/model-visibility` | differs | 669 | 0 | 2 | 87% of lines |
| `GET /api/config/provider-account-switch/{provider}` | differs | 605 | 1 | 2 | 75% of lines |
| `PUT /api/config/provider-account-switch/{provider}` | differs | 789 | 9 | 2 | 87% of lines |
| `GET /api/config/provider-icon/{provider}` | differs | 749 | 1 | 2 | 88% of lines |
| `PUT /api/config/provider-icon/{provider}` | differs | 566 | 8 | 2 | 93% of lines |
| `GET /api/openchamber/settings/capability` | differs | 565 | 0 | 2 | 100% of lines |
| `GET /api/openchamber/settings/config-view` | differs | 632 | 0 | 2 | 60% of lines |
| `GET /api/openchamber/settings/catalog/model` | differs | 495 | 0 | 2 | 94% of lines |
| `GET /api/openchamber/settings/catalog/model/default` | differs | 540 | 0 | 2 | 94% of lines |
| `GET /api/openchamber/settings/catalog/provider` | differs | 603 | 0 | 2 | 94% of lines |
| `GET /api/openchamber/settings/catalog/provider/{provider}` | differs | 947 | 1 | 2 | 94% of lines |

## 22 causes

1. **answer.outboundProxySupported boolean -> boolean**
   - `GET /api/config/settings`
   - old `true`, new `false`
   - 1 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYAEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBACw9k2I`
2. **answer.outboundProxySupported nothing -> boolean**
   - `PUT /api/config/settings {}`
   - old `nothing`, new `false`
   - 1 addresses, replay `tpbt1_VFBCVAEByODDhtZcFCABAAABAAYBEgAAAgAAEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAA37BUE`
3. **an encoded slash in {provider}: the new server answers 400**
   - `GET /api/config/provider-account-switch/..%2Fx`
   - old `200 {"enabled":false}`, new `400 "Bad Request\n"`
   - 5 addresses, replay `tpbt1_VFBCVAEBz7P08wTdCl4BAAABAAYIEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBADOXArg`
4. **a refusal in other words: plain text -> plain text, PUT /api/config/provider-account-switch/{provider} 400**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `"Bad Request"`, new `"Bad Request\n"`
   - 1 addresses, replay `tpbt1_VFBCVAEBz7P08wTdCl4BAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBABJRlJs`
5. **a method the address does not have: asks OpenCode something else**
   - `PATCH /api/config/settings {}`
   - old `PATCH /api/config/settings {}`, new `nothing`
   - 18 addresses, replay `tpbt1_VFBCVAEBNyzkVcFZykABAAABAAcAEgAAAgAAEAAAAgABAgAPEgAAAgAFAAAHAwEBAwMBAwQCAQYBAP_u74c`
6. **header etag: nothing -> <etag>**
   - `PATCH /api/config/settings {}`
   - old `nothing`, new `<etag>`
   - 18 addresses, replay `tpbt1_VFBCVAEB3sbuEM1luwwBAAABAAcAEgAAAgAAEAAAAgABAgAPEgAAAgAFAAAHAwEBAwMBAwQCAQYBAP8d5HM`
7. **header content-security-policy: frame-ancestors 'self' openchamber-ui://app capacitor://loca -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `frame-ancestors 'self' openchamber-ui://app capacitor://localhost https://localhost`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBAqAZyXBH5FgBAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAD0ntRk`
8. **a refusal in other words: plain text -> plain text, PUT /api/config/provider-icon/{provider} 400**
   - `PUT /api/config/provider-icon/..%2Fx {}`
   - old `"Bad Request"`, new `"Bad Request\n"`
   - 1 addresses, replay `tpbt1_VFBCVAEBG9D5et9YPMYBAAABAAYLEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAJejZMw`
9. **header etag: <etag> -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `<etag>`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBG9D5et9YPMYBAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBANQuSIo`
10. **a refusal in other words: a page -> plain text**
   - `PUT /api/config/provider-account-switch/..%2Fx null`
   - old `"<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>SyntaxError: Unexpected token &#39;n&#39;, &…`, new `"Bad Request\n"`
   - 1 addresses, replay `tpbt1_VFBCVAEBG9D5et9YPMYBAAABAAcJEgAAAgAHEAAAAgABAgADEgAAAgAFAAAHAwEBAwMBAwQCAQYBAAs-yfM`
11. **answer.sttKeyProvider string -> string**
   - `PUT /api/config/settings {"sttKeyProvider":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 2 addresses, replay `tpbt1_VFBCVAEBLjwbRZUDLEwBAAABAAwBEgAAAgAAEAAAAgAAAgABAgC6AvUCAMUBgAIAAQIAAPUCAACAAgAAAgAHAAAMAwEBAwMBAwQBAQUHAgUDAggDAB85n4Q`
12. **answer.sttLanguage string -> string**
   - `PUT /api/config/settings {"sttLanguage":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 1 addresses, replay `tpbt1_VFBCVAEBLjwbRZUDLEwBAAABAAwBEgAAAgAAEAAAAgAAAgABAgAA9QIAAIACAAECALsC9QIAxQGAAgAAAgAHAAAMAwEBAwMBAwQBAQUHAgUDAggDAHn5bvo`
13. **header referrer-policy: same-origin -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `same-origin`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBzEdMJ3J0KxEBAAABAAcJEgABAgAAEAAHEAAAAgAAAgAAAgAFAAAHAwECAwQBAwUBAQYBAMPy9Ls`
14. **PUT /api/config/settings (values the old server saves): answered -> 501**
   - `PUT /api/config/settings {"outboundProxyUrl":""}`
   - old `200 {"locale":"uk","lightThemeId":"openchamber-light","darkThemeId":"openchamber-dark","lastDirectory":"/p/project","outboundProxyUrl":"","projects":[{"id":"path_L3…`, new `501 {"error":"This server runtime cannot apply a saved outbound proxy. Configure the launch environment instead."}`
   - 0 addresses, replay ``
15. **answer.lastSelectedModel string -> string** (52 settings: agentMemoryDreamingVariant, browserProvider, chatsDefaultAgent, chatsDefaultModel, chatsDefaultVariant, customMonoFont, customUiFont, darkThemeId, defaultAgent, defaultGitIdentityId, defaultModel, defaultVariant, desktopUiPassword, fallbackModel, fallbackVariant, fileEditorVimMappings, githubClientId, githubScopes, gitlabClientId, globalBehaviorPrompt, homeDirectory, lastDirectory, lastSelectedModel, lightThemeId, machinePreviewDomain, managedRemoteTunnelSelectedPresetId, managedRemoteTunnelToken, monoFont, nodeProjectsRoot, openCodeUpdateToastDismissedVersion, openInAppId, opencodeBinary, pwaAppName, responseStyleCustomInstructions, selectionApprovalText, smallModelOverride, smallModelVariant, sttEndpointPath, sttKeyProvider, sttLanguage, sttLocalModel, sttModel, sttOpencodeModel, sttPrompt, sttServerUrl, themeId, titleModelOverride, titleModelVariant, uiFont, walkthroughModelOverride, walkthroughModelVariant, zenModel)
   - `PUT /api/config/settings {"lastSelectedModel":"\ud83d"}`
   - old `"\ud83d"`, new `"�"`
   - 0 addresses, replay ``
16. **header vary: Accept-Encoding -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `Accept-Encoding`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBNss0_atgl9gBAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAMBAAEo`
17. **header x-content-type-options: nosniff -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `nosniff`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBGTLL_FxgAIMBAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBALdTAqY`
18. **a method the address does not have: the new server answers 404**
   - `PATCH /api/config/settings as none {}`
   - old `401 "Authentication required"`, new `404 {"error":"Not found"}`
   - 1 addresses, replay `tpbt1_VFBCVAEBkognfiUT4S4BAAABAAgAEgAAAgAAEAABAgABBQABAgAPEgAAAgAFAAAIAwEBAwMCAwUCAQcBAFZ2gdk`
19. **header x-robots-tag: noindex, nofollow -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx {}`
   - old `noindex, nofollow`, new `nothing`
   - 2 addresses, replay `tpbt1_VFBCVAEBgMUFb_dy8vwBAAABAAYJEgAAAgAHEAAAAgAAAgAAAgAFAAAGAwEBAwMBAwQBAQUBAGp1yIQ`
20. **header content-security-policy: default-src 'none' -> nothing**
   - `PUT /api/config/provider-account-switch/..%2Fx null`
   - old `default-src 'none'`, new `nothing`
   - 0 addresses, replay `tpbt1_VFBCVAEBc-tCcJdg1M0BAAABAAcJEgAAAgAHEAAAAgABAgADEgAAAgAFAAAHAwEBAwMBAwQCAQYBAHWnBes`
21. **none: the new server answers 401**
   - `PUT /api/config/settings as none null`
   - old `400 "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>SyntaxError: Unexpected token &#39;n&#39;, &…`, new `401 "Authentication required"`
   - 0 addresses, replay `tpbt1_VFBCVAEBR1fNctW6U1UBAAABAAgBEgAAAgAAEAABAgABBQABAgADEgAAAgAFAAAIAwEBAwMCAwUCAQcBAJACrHY`
22. **wrong cookie: the new server answers 401**
   - `PUT /api/config/settings as wrong cookie null`
   - old `400 "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>SyntaxError: Unexpected token &#39;n&#39;, &…`, new `401 "Authentication required"`
   - 0 addresses, replay `tpbt1_VFBCVAEBR1fNctW6U1UBAAABAAgBEgAAAgAAEAABAgACBQABAgADEgAAAgAFAAAIAwEBAwMCAwUCAQcBAI2Ch-g`

## Lines of the old handlers no request reached

A `~` marks a line that was reached, with a branch on it that was not.

- `GET /api/config/settings`: opencode/routes.ts:126~,127~,128,129,130; settings/settings-helpers.ts:78~,79~,80~,307~,313~,331~,391,404,591~,841~,849~,853~,867~,1145,1146~,1220,1263,1264,1265,1266,1267,1268
- `PUT /api/config/settings`: opencode/routes.ts:305~,306,307,313~,314,315,317~,318,319; settings/settings-helpers.ts:78~,79~,80~,307~,313~,331~,391,404,591~,841~,849~,853~,867~,1145,1146~,1220,1263,1264,1265,1266,1267,1268; settings/settings-runtime.ts:74~,76~,135~,137~,138~,139~,140~,141~,156~,157~,160~,161,162,163,164,165,166,168,169,170,172~,173,174,175,177~,179~,180,181,182,183,184,185,186,187,189,190,192~,193,194,196,197,198,200,201,202,203,205,206,207,209,210,212~,215,216,217,218,219,220,221,223,224,225,227,228,229,231,232,233,235,236,238,239,241,242,244,245,246,247,249,250,252~,253,254,255,257,258,259,260,261,262,264,265,266,267,268,271,272,273,274,276,277,279~,280,281,283,285,286,287,288,289,290,291,292,294,295,297,298,299,300,301,302,304,306,308~,309,310,312,313,314,315,317,318,321,322,323,324,325,327,328,329,330,332,333,334,335,336,337,338,339,340,342~,343,344,345,346,348,349,350,351,353,354,355,358,359,360,361,366,367,368,369,370,371,372,373,374,375,380~,382,391~,394,395,396,406~,407,408,415,416~,422~,423,430~,432,433,435,436,437,438,439,441,443,445,446,447,448,449,450,451,452,453,454,455,456,457,458,461,463,464,465,466,467,469,470,471,472,473,474,475,476,477,478,479,480,483,484,486,487,488,489,490,491,492,493,495,496,497,498,499,500,503,504,505,506,507,508,509,510,512,513,514,515,516,517,520,521,522,523,524,528,529,530,531,532,533,534,536,537,538,539,540,541,542,543,544,545,546,547,548,549,550,554,555,556,560~,565~,573,574,579~,583~,584,585,596~,597,598,600,601,604,615~,617,620,622~,624,634,636~,637~,639~,640,641,642,647~,649,651~,652,653,654,655,656,658~,663~,665~,667~,672~,673,674,675,677~,678,679,680,682,683,684,685,691~,694~,698~,699,700,702,703,704,705,706,707,708,709,710,711,712,715,716,718,719,720,727,728,730,731,732,739,740,741,742,745~,792,795~,799,800,801,804,805,808~,809,810,811,812,814,815~,817~,818,819,820,823,824,825,859,860,864~,865,866,867,868,870,875,876,881,882,886~,887,888,889,890,891,893,905,906,910~,932~,944~,951~,952,953,959~,961~,963~,965~,966,967,971~,973~,978~,982,983,984,993~,995~,1019~,1033~,1035~,1046~,1047,1048,1049,1051~,1056~; settings/settings-files.ts:50~,52~,53,54,55,56,57,58,59~,67~,68,69,70,71,72~,73,74~,85~,86~,119~,123~,129~,130,131~,132~,133,134~,137~,138~,139,140~,146~,147,148~,162~,163,164~,190~,191~,192,193,194~,217~,264~,265,266~,271~,272,273~; settings/settings-file-state.ts:59~,62~,63,69,73~,89~,90,91,92,93,94,95,96,97,98,99,110,111,112,113,114,120~,126~,128~,129,130,136,137,138,139,140,142,143,151~,152,157~,158~,180~,181~,182,183,187~,189~,190,191,197~,212~,217~,218~,222~,225~,226~,227~,239~,240,241,242,243~,255~,256~,267~,269~,270,271,272,273,274; settings/settings-normalization-runtime.ts:9~,60~,72,77~,78~,79,98,107~,108~,112~,117~,126,138~,143,147,166,174,175,176,178,186~,189~,191~,192~,194,196~,198,201~,202~,203~,204~,205~,207,210~,211~,212~,222~,223~,224~,225~,226~,227~,229~,231~,234,235~,236,237,238,239,240,241,242,243,244,249,253,263~,267~,268,269,271,279,280,281,292~,297,298,299,308~,310,311,312,323,326,333,408,409,410,413,414,415,418,419,438~,458~,470~; settings/settings-projects.ts:31~,32,33,34,35,36,37,43~,46~,50~,55,56,57,58,60,75~,91~,93~,97~,103,104,105,108,109~,110,115~,116,117,118,119,120,121,122,124~,125,126,127,128,129,130,131,132,133,143~,146~,147,148,157~,158,159,162~,163~,164~,177~,178~,179~,180,181,182,184~,190~,191,192,194~,195,196,198,199,200,201,203,204,205,209~; settings/settings-session-limits.ts:66; settings/settings-sidebar.ts:32~,33,34,35,42~,43~,44,45,46,47,48~; settings/settings-dictation.ts:23,25; settings/settings-changes-view.ts:21,22,23; settings/settings-migrated-reader.ts:25~,39~,40~; settings/settings-exclusive-save.ts:42~,53,65~,66,67,68; settings/settings-reconciliation.ts:32~,33,34~,42~,43,44,45,67~,72,74~,75~,76~,79~,80,82~,83~,85~,86~,88~,90,91,92,93,94,95,98~,99,100,102~,103,104,105,106,109,114~,115~,116~,117~,118~,119~,121,122,123~,127~,131~,132~,133~,134,135,136,137,138,140~,141~,144~,145~,152~,164
- `GET /api/behavior/settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31~,32,33,41~,42,43,51~
- `PUT /api/behavior/settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31~,32,33,41~,42,43,51~
- `GET /api/config/skills-catalog-settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31~,32,33,41~,42,43,51~
- `PUT /api/config/skills-catalog-settings`: opencode/settings-projections.ts:13~,14,15,16,17,30~,31~,32,33,41~,42,43,51~
- `GET /api/config/model-visibility`: settings/model-visibility.ts:18~
- `PUT /api/config/model-visibility`: settings/model-visibility.ts:29~,33~
- `GET /api/config/provider-account-switch/{provider}`: settings/provider-account-switch.ts:12~,16~
- `PUT /api/config/provider-account-switch/{provider}`: settings/provider-account-switch.ts:22~,31~
- `GET /api/config/provider-icon/{provider}`: appearance/provider-icon-routes.ts:18~
- `PUT /api/config/provider-icon/{provider}`: appearance/provider-icon-routes.ts:33~
- `GET /api/openchamber/settings/config-view`: opencode/machine-config-view.ts:55~,57~,58,59
- `GET /api/openchamber/settings/catalog/model`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/model/default`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/provider`: opencode/machine-catalog-view.ts:21~,28~
- `GET /api/openchamber/settings/catalog/provider/{provider}`: opencode/machine-catalog-view.ts:21~,28~

## Deliberate differences

- A JSON body with `null` (or broken JSON) and no valid sign-in: the old server answers 400 with its error page, Blood answers 401. Blood does not parse a stranger's body before refusing the request. Accepted requests: `PUT /api/config/settings null` as none and with a wrong cookie.
- A lone UTF-16 surrogate (`\ud83d`, half an emoji) in a string setting: the old server saves the surrogate, Blood saves U+FFFD. Blood strings are always valid UTF-8. Seen in `sttKeyProvider`, `sttLanguage` and `lastSelectedModel`.

## Pending outside this change

- Proxy: `GET /api/config/settings` answers `outboundProxySupported: false` where the old server answers `true`; `PUT /api/config/settings` with `outboundProxyUrl` answers 501 and saves nothing. Both follow the off switch `ocsettings.OUTBOUND_PROXY_SAVE` and go away with the proxy change.
- Router (`domains/http/app/router.blood`, proxy session): `..%2Fx` in `{provider}` is refused before the handler because an encoded-slash sub-segment ends in `.`: `GET /api/config/provider-account-switch/..%2Fx`, `GET /api/config/provider-icon/..%2Fx`, `PUT /api/config/provider-account-switch/..%2Fx` with `{}` or `null`, `PUT /api/config/provider-icon/..%2Fx` with `{}` (also catalog provider with `..%2Fx`). Missing methods on all 18 settings addresses, e.g. `PATCH /api/config/settings {}` and `PATCH /api/config/settings as none {}`, still answer 404/ask OpenCode differently instead of the old 405/401 pass-through.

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
- seen but did not come back: file guest-plugin-secret-bindings.json: written -> not written

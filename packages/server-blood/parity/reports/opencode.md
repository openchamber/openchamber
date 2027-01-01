# OpenCode configuration and lifecycle

137 addresses, 11931 requests in 981 scenes. Written by `opencode/report.ts`.

| Method | Address | Requests | Asked by | Old answers | Differences |
|---|---|---|---|---|---|
| GET | `/api/config/machine-classification` | 23 | owner, device, hub, none | 200 ×21, 400 ×1, 401 ×1 | none |
| PUT | `/api/config/machine-classification/classifier` | 21 | owner, device, hub, none | 200 ×13, 400 ×6, 401 ×1, 413 ×1 | none |
| DELETE | `/api/config/machine-classification/classifier/custom` | 5 | owner, device, hub, none | 200 ×4, 401 ×1 | none |
| PUT | `/api/config/machine-classification/classifier/custom` | 23 | owner, device, hub, none | 200 ×9, 400 ×13, 401 ×1 | none |
| DELETE | `/api/config/machine-classification/classifier/gemini` | 5 | owner, device, hub, none | 200 ×4, 401 ×1 | none |
| PUT | `/api/config/machine-classification/classifier/gemini` | 10 | owner, device, hub, none | 200 ×4, 400 ×5, 401 ×1 | none |
| PUT | `/api/config/machine-classification/classifier/gemini/model` | 8 | owner, device, hub, none | 200 ×5, 400 ×2, 401 ×1 | none |
| POST | `/api/config/machine-classification/classifier/test` | 34 | owner, device, hub, none | 200 ×31, 400 ×2, 401 ×1 | none |
| DELETE | `/api/config/machine-classification/token` | 6 | owner, device, hub, none | 200 ×5, 401 ×1 | none |
| PUT | `/api/config/machine-classification/token` | 12 | owner, device, hub, none | 200 ×5, 400 ×5, 401 ×1, 413 ×1 | none |
| PUT | `/api/routing/classifier` | 21 | owner, device, hub, none | 200 ×12, 400 ×6, 401 ×1, 403 ×1, 413 ×1 | none |
| DELETE | `/api/routing/classifier/custom` | 5 | owner, device, hub, none | 200 ×3, 401 ×1, 403 ×1 | none |
| PUT | `/api/routing/classifier/custom` | 23 | owner, device, hub, none | 200 ×8, 400 ×13, 401 ×1, 403 ×1 | none |
| DELETE | `/api/routing/classifier/gemini` | 5 | owner, device, hub, none | 200 ×3, 401 ×1, 403 ×1 | none |
| PUT | `/api/routing/classifier/gemini` | 10 | owner, device, hub, none | 200 ×3, 400 ×5, 401 ×1, 403 ×1 | none |
| PUT | `/api/routing/classifier/gemini/model` | 8 | owner, device, hub, none | 200 ×4, 400 ×2, 401 ×1, 403 ×1 | none |
| POST | `/api/routing/classifier/test` | 34 | owner, device, hub, none | 200 ×30, 400 ×2, 401 ×1, 403 ×1 | none |
| DELETE | `/api/routing/token` | 6 | owner, device, hub, none | 200 ×4, 401 ×1, 403 ×1 | none |
| PUT | `/api/routing/token` | 12 | owner, device, hub, none | 200 ×4, 400 ×5, 401 ×1, 403 ×1, 413 ×1 | none |
| GET | `/api/behavior/agents-md` | 57 | owner, device, hub, none | 200 ×49, 401 ×5, 404 ×3 | none |
| PUT | `/api/behavior/agents-md` | 21 | owner, device, hub, none | 200 ×15, 401 ×1, 409 ×3, 413 ×2 | none |
| GET | `/api/behavior/settings` | 55 | owner, device, hub, none | 200 ×48, 401 ×4, 404 ×3 | none |
| PUT | `/api/behavior/settings` | 32 | owner, device, hub, none | 204 ×17, 400 ×14, 401 ×1 | none |
| DELETE | `/api/config/agents/{}` | 190 | owner, device, hub, none | 200 ×53, 400 ×19, 401 ×1, 404 ×5, 500 ×112 | none |
| GET | `/api/config/agents/{}` | 293 | owner, device, hub, none | 200 ×215, 400 ×64, 401 ×4, 404 ×6, 500 ×4 | none |
| PATCH | `/api/config/agents/{}` | 785 | owner, device, hub, none | 200 ×767, 400 ×10, 401 ×1, 404 ×3, 500 ×4 | none |
| POST | `/api/config/agents/{}` | 589 | owner, device, hub, none | 200 ×552, 400 ×13, 401 ×1, 404 ×3, 500 ×20 | none |
| GET | `/api/config/agents/{}/config` | 1059 | owner, device, hub, none | 200 ×1028, 400 ×20, 401 ×4, 404 ×3, 500 ×4 | none |
| GET | `/api/config/agents/{}/permissions` | 151 | owner, device, hub, none | 200 ×134, 400 ×12, 401 ×1, 500 ×4 | none |
| GET | `/api/config/command-configs` | 57 | owner, device, hub, none | 200 ×40, 400 ×10, 401 ×4, 404 ×3 | none |
| DELETE | `/api/config/commands/{}` | 121 | owner, device, hub, none | 200 ×37, 400 ×19, 401 ×1, 404 ×5, 500 ×59 | none |
| GET | `/api/config/commands/{}` | 115 | owner, device, hub, none | 200 ×94, 400 ×14, 401 ×4, 404 ×3 | none |
| PATCH | `/api/config/commands/{}` | 415 | owner, device, hub, none | 200 ×400, 400 ×10, 401 ×1, 404 ×3, 500 ×1 | none |
| POST | `/api/config/commands/{}` | 272 | owner, device, hub, none | 200 ×228, 400 ×13, 401 ×1, 404 ×3, 500 ×27 | none |
| GET | `/api/config/commands/{}/config` | 448 | owner, device, hub, none | 200 ×441, 400 ×6, 401 ×1 | none |
| PUT | `/api/config/compaction` | 34 | owner, device, hub, none | 200 ×22, 400 ×11, 401 ×1 | none |
| GET | `/api/config/disabled-agents` | 58 | owner, device, hub, none | 200 ×43, 400 ×8, 401 ×4, 404 ×3 | none |
| GET | `/api/config/external-opencode-plugin` | 63 | owner, device, hub, none | 200 ×58, 401 ×5 | none |
| DELETE | `/api/config/external-opencode-plugin/global-config` | 16 | owner, device, hub, none | 200 ×13, 401 ×1, 409 ×1, 500 ×1 | none |
| POST | `/api/config/external-opencode-plugin/global-config` | 17 | owner, device, hub, none | 200 ×14, 401 ×1, 409 ×1, 500 ×1 | none |
| GET | `/api/config/machine-mcp` | 54 | owner, device, hub, none | 200 ×39, 400 ×8, 401 ×4, 404 ×3 | none |
| GET | `/api/config/machine-mcp/{}` | 36 | owner, device, hub, none | 200 ×14, 401 ×1, 404 ×21 | none |
| GET | `/api/config/machine-plugins` | 67 | owner, device, hub, none | 200 ×50, 400 ×8, 401 ×6, 404 ×3 | none |
| GET | `/api/config/machine-plugins/entry/{}` | 32 | owner, device, hub, none | 200 ×11, 400 ×14, 401 ×1, 404 ×6 | none |
| GET | `/api/config/machine-plugins/file/{}` | 18 | owner, device, hub, none | 200 ×1, 401 ×1, 403 ×16 | none |
| GET | `/api/config/mcp` | 96 | owner, device, hub, none | 200 ×81, 400 ×8, 401 ×4, 404 ×3 | none |
| GET | `/api/config/mcp-apps` | 54 | owner, device, hub, none | 200 ×47, 401 ×4, 404 ×3 | none |
| PUT | `/api/config/mcp-apps` | 19 | owner, device, hub, none | 200 ×5, 400 ×13, 401 ×1 | none |
| DELETE | `/api/config/mcp/{}` | 104 | owner, device, hub, none | 200 ×13, 400 ×4, 401 ×1, 404 ×5, 500 ×81 | none |
| GET | `/api/config/mcp/{}` | 446 | owner, device, hub, none | 200 ×301, 400 ×8, 401 ×4, 404 ×131, 500 ×2 | none |
| PATCH | `/api/config/mcp/{}` | 542 | owner, device, hub, none | 200 ×371, 400 ×4, 401 ×1, 404 ×139, 500 ×27 | none |
| POST | `/api/config/mcp/{}` | 156 | owner, device, hub, none | 200 ×55, 400 ×6, 401 ×1, 404 ×3, 500 ×91 | none |
| GET | `/api/config/opencode-resolution` | 48 | owner, device, hub, none | 200 ×41, 401 ×4, 404 ×3 | none |
| GET | `/api/config/plugins` | 87 | owner, device, hub, none | 200 ×70, 400 ×8, 401 ×6, 404 ×3 | none |
| POST | `/api/config/plugins/entry` | 61 | owner, device, hub, none | 200 ×25, 400 ×29, 401 ×1, 409 ×1, 500 ×5 | none |
| DELETE | `/api/config/plugins/entry/{}` | 49 | owner, device, hub, none | 200 ×18, 400 ×17, 401 ×1, 404 ×13 | none |
| GET | `/api/config/plugins/entry/{}` | 70 | owner, device, hub, none | 200 ×29, 400 ×19, 401 ×1, 404 ×21 | none |
| PATCH | `/api/config/plugins/entry/{}` | 44 | owner, device, hub, none | 200 ×12, 400 ×20, 401 ×1, 404 ×9, 409 ×2 | none |
| PUT | `/api/config/plugins/entry/{}/enabled` | 33 | owner, device, hub, none | 200 ×8, 400 ×19, 401 ×1, 404 ×4, 409 ×1 | none |
| POST | `/api/config/plugins/file` | 42 | owner, device, hub, none | 200 ×12, 400 ×27, 401 ×1, 409 ×1, 500 ×1 | none |
| DELETE | `/api/config/plugins/file/{}` | 29 | owner, device, hub, none | 200 ×2, 400 ×18, 401 ×1, 404 ×8 | none |
| GET | `/api/config/plugins/file/{}` | 32 | owner, device, hub, none | 200 ×11, 400 ×12, 401 ×1, 403 ×5, 404 ×3 | none |
| PUT | `/api/config/plugins/file/{}` | 29 | owner, device, hub, none | 200 ×3, 400 ×18, 401 ×1, 404 ×6, 500 ×1 | none |
| PUT | `/api/config/plugins/file/{}/enabled` | 29 | owner, device, hub, none | 200 ×8, 400 ×16, 401 ×1, 404 ×3, 409 ×1 | none |
| GET | `/api/config/plugins/registry` | 86 | owner, device, hub, none | 200 ×69, 400 ×10, 401 ×4, 404 ×3 | none |
| GET | `/api/config/settings` | 49 | owner, device, hub, none | 200 ×42, 401 ×4, 403 ×3 | none |
| PUT | `/api/config/settings` | 14 | owner, device, hub, none | 200 ×12, 401 ×2 | none |
| GET | `/api/config/skill-mcp` | 54 | owner, device, hub, none | 200 ×47, 401 ×4, 404 ×3 | none |
| PUT | `/api/config/skill-mcp` | 19 | owner, device, hub, none | 200 ×5, 400 ×13, 401 ×1 | none |
| PUT | `/api/config/skill-switch` | 42 | owner, device, hub, none | 200 ×14, 400 ×27, 401 ×1 | none |
| GET | `/api/config/skills` | 94 | owner, device, hub, none | 200 ×75, 400 ×11, 401 ×5, 404 ×3 | none |
| GET | `/api/config/skills-catalog-settings` | 14 | owner, device, hub | 200 ×14 | none |
| PUT | `/api/config/skills-catalog-settings` | 25 | owner, hub | 204 ×7, 400 ×18 | none |
| DELETE | `/api/config/skills/{}` | 49 | owner, device, hub, none | 200 ×16, 400 ×10, 401 ×1, 404 ×3, 500 ×19 | none |
| GET | `/api/config/skills/{}` | 135 | owner, device, hub, none | 200 ×132, 400 ×1, 401 ×2 | none |
| PATCH | `/api/config/skills/{}` | 52 | owner, device, hub, none | 200 ×19, 400 ×5, 401 ×1, 404 ×1, 500 ×26 | none |
| POST | `/api/config/skills/{}` | 54 | owner, device, hub, none | 200 ×13, 400 ×7, 401 ×1, 404 ×3, 500 ×30 | none |
| DELETE | `/api/config/skills/{}/files/{}` | 26 | owner, device, hub, none | 200 ×7, 400 ×2, 401 ×1, 404 ×16 | none |
| GET | `/api/config/skills/{}/files/{}` | 31 | owner, device, hub, none | 200 ×4, 400 ×3, 401 ×1, 404 ×23 | none |
| PUT | `/api/config/skills/{}/files/{}` | 30 | owner, device, hub, none | 200 ×8, 400 ×4, 401 ×1, 404 ×16, 500 ×1 | none |
| GET | `/api/config/skills/catalog` | 52 | owner, device, hub, none | 200 ×37, 400 ×9, 401 ×3, 404 ×3 | none |
| GET | `/api/config/skills/catalog/identities` | 11 | owner, hub, none | 200 ×9, 401 ×1, 500 ×1 | none |
| GET | `/api/config/skills/catalog/source` | 24 | owner, hub | 200 ×5, 400 ×12, 401 ×3, 404 ×1, 500 ×3 | none |
| POST | `/api/config/skills/install` | 56 | owner, hub | 200 ×15, 400 ×35, 401 ×2, 409 ×4 | none |
| POST | `/api/config/skills/scan` | 55 | owner, device, hub, none | 200 ×12, 400 ×35, 401 ×6, 500 ×2 | none |
| GET | `/api/config/snippets` | 192 | owner, device, hub, none | 200 ×177, 400 ×8, 401 ×4, 404 ×3 | none |
| DELETE | `/api/config/snippets/{}` | 95 | owner, device, hub, none | 200 ×14, 400 ×47, 401 ×1, 404 ×33 | none |
| GET | `/api/config/snippets/{}` | 65 | owner, device, hub, none | 200 ×24, 400 ×24, 401 ×1, 404 ×16 | none |
| PATCH | `/api/config/snippets/{}` | 199 | owner, device, hub, none | 200 ×73, 400 ×30, 401 ×1, 404 ×46, 409 ×1, 500 ×48 | none |
| POST | `/api/config/snippets/{}` | 206 | owner, device, hub, none | 200 ×109, 400 ×29, 401 ×1, 404 ×3, 409 ×16, 500 ×48 | none |
| POST | `/api/config/snippets/expand` | 166 | owner, device, hub, none | 200 ×154, 400 ×4, 401 ×1, 500 ×7 | none |
| GET | `/api/config/video-model` | 60 | owner, device, hub, none | 200 ×50, 401 ×4, 404 ×3, 500 ×3 | none |
| PUT | `/api/config/video-model` | 38 | owner, device, hub, none | 200 ×7, 400 ×27, 401 ×1, 500 ×3 | none |
| PUT | `/api/config/warming` | 23 | owner, device, hub, none | 200 ×8, 400 ×14, 401 ×1 | none |
| GET | `/api/config/websearch` | 82 | owner, device, hub, none | 200 ×63, 401 ×5, 404 ×10, 500 ×4 | none |
| PUT | `/api/config/websearch` | 48 | owner, device, hub, none | 200 ×18, 400 ×27, 401 ×1, 404 ×1, 409 ×1 | none |
| GET | `/api/event` | 8 | owner, device, hub, none | 200 ×6, 401 ×2 | none |
| GET | `/api/global/event` | 4 | owner, device, hub, none | 200 ×3, 401 ×1 | none |
| POST | `/api/integration/{}/connect/oauth` | 89 | owner, device, hub, none | 200 ×51, 400 ×2, 401 ×4, 403 ×18, 404 ×2, 409 ×1, 418 ×3, 502 ×5, 503 ×3 | none |
| DELETE | `/api/integration/{}/connect/oauth/{}` | 21 | owner, device, hub, none | 200 ×12, 401 ×2, 403 ×6, 404 ×1 | none |
| POST | `/api/integration/{}/connect/oauth/{}/callback` | 57 | owner, device, hub, none | 204 ×2, 400 ×16, 401 ×2, 403 ×6, 404 ×1, 410 ×27, 502 ×3 | none |
| GET | `/api/mcp/oauth/{}/callback` | 30 | owner, device, hub, none | 200 ×6, 400 ×22, 502 ×2 | none |
| GET | `/api/model` | 17 | owner, device, hub, none | 200 ×4, 401 ×1, 403 ×12 | none |
| GET | `/api/model/default` | 11 | owner, device, hub, none | 200 ×4, 401 ×1, 403 ×6 | none |
| GET | `/api/openchamber/settings/capability` | 14 | owner, device, hub, none | 200 ×6, 401 ×2, 403 ×6 | none |
| GET | `/api/openchamber/settings/catalog/model` | 10 | owner, hub | 200 ×2, 403 ×6, 502 ×1, 503 ×1 | none |
| GET | `/api/openchamber/settings/catalog/model/default` | 12 | owner, device, hub | 200 ×4, 403 ×6, 500 ×1, 502 ×1 | none |
| GET | `/api/openchamber/settings/catalog/provider` | 11 | owner, hub | 200 ×3, 403 ×6, 500 ×1, 502 ×1 | none |
| GET | `/api/openchamber/settings/catalog/provider/{}` | 19 | owner, hub | 200 ×4, 403 ×6, 404 ×1, 502 ×8 | none |
| GET | `/api/openchamber/settings/config-view` | 24 | owner, device, hub, none | 200 ×7, 401 ×1, 403 ×6, 500 ×2, 502 ×8 | none |
| GET | `/api/opencode/compatibility` | 10 | owner, device, hub, none | 200 ×9, 401 ×1 | none |
| GET | `/api/opencode/health` | 48 | owner, device, hub, none | 200 ×41, 401 ×4, 404 ×3 | none |
| POST | `/api/opencode/install-v2` | - | - | - | not compared here |
| ALL | `/api/opencode/trust` | 507 | owner, device, hub, none | 200 ×273, 400 ×58, 401 ×5, 404 ×3, 405 ×13, 409 ×155 | none |
| POST | `/api/opencode/upgrade` | - | - | - | not compared here |
| GET | `/api/opencode/upgrade-status` | 4 | owner, device, hub, none | 200 ×3, 401 ×1 | none |
| GET | `/api/opencode/version` | 48 | owner, device, hub, none | 200 ×41, 401 ×4, 404 ×3 | none |
| GET | `/api/provider` | 42 | owner, device, hub, none | 200 ×11, 401 ×1, 403 ×30 | none |
| PUT | `/api/provider` | 75 | owner, device, hub, none | 200 ×13, 400 ×60, 401 ×1, 500 ×1 | none |
| GET | `/api/provider/{}` | 23 | owner, device, hub, none | 200 ×10, 401 ×1, 403 ×12 | none |
| DELETE | `/api/provider/{}/auth` | 57 | owner, device, hub, none | 200 ×22, 400 ×6, 401 ×1, 404 ×1, 409 ×26, 500 ×1 | none |
| PUT | `/api/provider/{}/disabled` | 45 | owner, device, hub, none | 200 ×10, 400 ×33, 401 ×1, 404 ×1 | none |
| GET | `/api/provider/{}/labels/machine` | 103 | owner, device, hub, none | 200 ×43, 401 ×4, 404 ×56 | none |
| GET | `/api/provider/{}/removal-check` | 80 | owner, device, hub, none | 200 ×63, 401 ×4, 404 ×11, 409 ×2 | none |
| GET | `/api/provider/{}/source` | 202 | owner, device, hub, none | 200 ×135, 400 ×56, 401 ×5, 404 ×6 | none |
| GET | `/api/provider/{}/source/machine` | 92 | owner, device, hub, none | 200 ×76, 400 ×9, 401 ×4, 404 ×3 | none |
| POST | `/api/provider/accounts/{}/renew` | 19 | owner, device, hub, none | 200 ×16, 400 ×1, 401 ×1, 404 ×1 | none |
| POST | `/api/provider/create/machine` | 119 | owner, device, hub, none | 200 ×3, 400 ×97, 401 ×2, 404 ×1, 409 ×8, 410 ×8 | none |
| GET | `/api/provider/disabled` | 67 | owner, device, hub, none | 200 ×57, 401 ×7, 404 ×3 | none |
| POST | `/api/provider/discover-models` | 78 | owner, device, hub, none | 200 ×14, 400 ×38, 401 ×7, 502 ×19 | none |
| POST | `/api/provider/discover-models/machine` | 62 | owner, device, hub, none | 200 ×11, 400 ×28, 401 ×2, 404 ×1, 422 ×5, 502 ×15 | none |
| POST | `/api/provider/edit-connection/machine` | 54 | owner, device, hub, none | 204 ×2, 400 ×39, 401 ×1, 409 ×12 | none |
| POST | `/api/provider/edit/machine` | 53 | owner, device, hub, none | 204 ×7, 400 ×29, 401 ×1, 409 ×16 | none |
| GET | `/api/session` | 18 | owner, device, hub, none | 200 ×15, 401 ×3 | none |
| GET | `/api/session/{}` | 28 | owner, device, hub, none | 200 ×18, 401 ×4, 404 ×3, 500 ×3 | none |
| GET | `/api/session/{}/message` | 24 | owner, device, hub, none | 200 ×21, 401 ×3 | none |
| GET | `/api/session/{}/message/{}` | 28 | owner, device, hub, none | 200 ×24, 401 ×4 | none |

## Processes, plugins and long waits

`opencode/life.ts` starts both servers with the same stand-in for the OpenCode program: 593 observations of start, stop, restart, crash, a program that does not answer, the agent tools through the real OpenCode plugin with a user who answers, waits longer than five minutes, chats cut short by a restart and an event stream that falls silent. The list of accepted differences is empty.

After a stop, an interrupt or a restart neither server leaves an OpenCode behind. After SIGKILL of the server OpenCode lives on in both, and the next start adopts it.

`POST /api/opencode/install-v2` and `POST /api/opencode/upgrade` have no row of requests above: they start programs, so `opencode/life.ts` plays them.

Time until OpenCode is ready, median. Linux is one machine with 3 runs of each on 1 January 2027, macOS is one machine measured through the app. Windows is one x64 machine with nothing else running for Blood, 3 runs of each, and with other tests beside it for the old server, so compare those rows with care.

| System | Profile | Old | Blood |
|---|---|---|---|
| Linux | new | 3890 ms | 2077 ms |
| Linux | used before | 4277 ms | 1602 ms |
| macOS | new | 1862 ms | 784 ms |
| macOS | used before | 1618 ms | 601 and 587 ms |
| Windows | new | 40 to 50 s | 5.7 to 6.0 s |
| Windows | used before | 48 to 55 s | 4.6 to 4.8 s |

## Different on purpose

- An extra policy denies the agent tools edits in `speech-models`. The configuration addresses can still write there, as before.
- Once OpenCode loads plugin code of other people, the tools of the private channel are off. The old server left them on.

## Kept as it was, and worth a decision

- Another machine reads the settings of providers, keys written there included, any chat and every event of this one.
- The token of the tools address lies in a file of the profile with mode 0600, so any program of the same user can call the agent tools.

## Not compared

- A real OpenCode program, a real installation or upgrade of it, and anything that needs the internet: a successful plugin lookup, GitHub stars.
- The request table and the process scenes on Windows and macOS. On macOS a chat after the start and after a reload, the time above and the empty process list after a stop were checked by hand, on Windows also through `openchamber` and a restart of the server. On Windows both servers also answered a chat through an OpenCode that already ran and left it running, and Blood named the reason when its own was missing, had no Node or ended at once.
- Chats of OpenCode 1 on Windows and macOS.
- `OPENCODE_HOST` on macOS and `OPENCHAMBER_OPENCODE_HOSTNAME` on Windows and macOS: the code is the one Linux runs, nobody ran it there.
- Signing in to a provider with a client certificate. Blood answers `client_certificate`.
- Names with an unfinished escape such as `broken%`. The HTTP library refuses them first.
- Redirects of the plugin registry and proxied answers over 2 MB. Blood does not follow the first and refuses the second.
- Switching between the bundled and an own program without a restart of OpenChamber, which does not move the private tools channel.
- Backpressure of a slow window, and the five minutes environment values are kept: read in the code only.
- The bridge address when the server listens on one concrete address.

## Small differences left

- Blood names itself `openchamber-server/dev` in its own requests when it is not a released build.
- The text of a failed Git download differs: each side repeats its own Git. The comparison masks it, status and kind are the same.
- Blood reads a skill repository itself first and falls back to the Git of the user, so a mirror set in the Git configuration is used only when the original address cannot be read.
- With the start of OpenCode switched off, Blood reports the missing program at once; the old server waits up to 20 seconds first.

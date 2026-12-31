# Сервер: чат, ліди, автоматизації, моделі й голоси, Git, запуск із пакета

Стан на 31.12.2026. Міра повноти: старий сервер `packages/web/server` у коміті `ee5b826bb2`.

## Чим перевірено

- `check`, `lint` і генерація `server.main` проходять в обох збірках: з акаунтом і без нього.
- Усі 294 цілі `blood test` (серверні файли й домени) проходять. Довгий тест перенесення сесії в дерево двічі сягнув межі 30 с, тому його поділено на три, перевірки в ньому ті самі.
- Живих запитів до запущеного сервера з цього стану я не робив. Усе нижче доведено тестами, якщо не сказано інше.

## Зроблено

- **Чат:** відповідь на дозвіл, закриття форми, команда через `!`, генерація тексту коміту, відповідь ліду з картки. Великі вкладення в повідомленні, черзі й чернетці. Стан повторної спроби, події дерев і сесій у кожному вікні. Дії чату на сервері без пароля.
- **Ліди й цілі:** ціль, що починається з повідомлення черги. Чати в робочих деревах. Сесії іншої машини показуються під своїм лідом. Очікування сесій інших машин.
- **Автоматизації:** власник може схвалити workflow, який запропонувала сесія агента. Події й вебхуки чекають у черзі, коли досягнуто `meta.concurrency`. Запуск у режимі лише читання. Очікування PR читає поточний акаунт хоста, `gh` або `glab`.
- **Моделі:** ключі квоти, скидання ліміту, відʼєднання, перейменування й поновлення акаунтів провайдерів, локальні голоси.
- **Налаштування:** 54 ключі, які сервер відхиляв, зберігаються й читаються назад. Значення, які відхиляє старий сервер, далі відпадають. Токен тунелю не показується.
- **Git і запуск:** зміни Git у відкритих проєктах і деревах без ручної змінної, blame, Initialize Git, `/api/system/*`, підтвердження теки як проєкту, розширення з будь-якої теки запуску. Запис Git у деревах давав 403, виправлено.
- **Простори:** поведінка сервера всередині простору (зупинка за бездіяльністю, режим нового чату, назва завдання) і події підготовки.

## У дереві, але без живої перевірки

- Очікування PR зі справжніми GitHub і GitLab, справжній вебхук.
- Голоси на Mac через MLX.
- Поведінка всередині справжнього контейнера.
- Усе зі списку «Зроблено» на встановленому пакеті.

## Не працює або не почато

- Ізольовані простори вмикає лише ручна змінна. Розбір у `../unfinished/server-a/README.md`.
- Вебпошук у налаштуваннях дає 404, якщо сервер не сам запустив OpenCode.
- Run now для завдання в архівній сесії відмовляє, а старий сервер спершу повертає її з архіву.
- Для цих адрес коду не було, і нового не писали:
  - `DELETE /api/config/external-opencode-plugin/global-config`
  - `POST /api/config/external-opencode-plugin/global-config`
  - `DELETE /api/debug/location`
  - `PUT /api/environment`
  - `GET /api/environment/claude-sign-in`
  - `GET /api/experimental/blob/{id}/content`
  - `GET /api/experimental/flag`
  - `GET /api/experimental/generate/video/{id}`
  - `POST /api/experimental/mcp/{id}/app/call`
  - `POST /api/experimental/mcp/{id}/app/resource`
  - `GET /api/experimental/session/stats`
  - `DELETE /api/experimental/session/{id}/instructions/entries/{id}`
  - `PUT /api/experimental/session/{id}/instructions/entries/{id}`
  - `POST /api/fs/reverted-folders/remove`
  - `POST /api/openchamber/agent-tool/lead-review`
  - `POST /api/openchamber/permission-evaluate`
  - `POST /api/plugin/check`
  - `POST /api/plugin/update`
  - `POST /api/provider/create/machine`
  - `POST /api/provider/discover-models`
  - `POST /api/provider/discover-models/machine`
  - `POST /api/provider/edit-connection/machine`
  - `POST /api/provider/edit/machine`
  - `GET /api/provider/{id}`
  - `GET /api/session/{id}/diff`
  - `DELETE /api/session/{id}/inbox/{id}`
  - `POST /api/session/{id}/move`
  - `GET /api/session/{id}/permission/{id}`
  - `DELETE /api/shell/{id}`
  - `GET /api/shell/{id}/output`
  - `GET /api/skill`
  - `POST /api/stt/transcribe`
  - `POST /api/system/shutdown`
  - `POST /api/text/summarize`
  - `POST /api/voice/token`
  - `GET /api/zen/models`
- Подій немає: `watch-changed`, `session-archived`, `source-control.activity`, `routing.decision`, `routing.safety-skipped`, `browser-provider-reset`, `guest-plugin-options-changed`, `guest-service-event`.
- Набори віддаленого тунелю (`managedRemoteTunnelPresets`) і їхні токени через налаштування не зберігаються.

## Налаштування, які зберігаються, але сервер на них не реагує

Знайдено пошуком читачів у коді, не запуском: автоочищення сесій і термін зберігання, `worktreeArchiveOnDoneEnabled`, `machinePreviewDomain`, `agentWebToolEnabled`, `agentActionsToolEnabled`, `agentMemoryDreamingEnabled` і його варіант, усі `stt*`, `useGlobalOpenCodeService`.

## Адреси OpenCode: що викинути, що лишити

Міра: старий сервер `ee5b826bb2`. Усе під `/api`, чого він не обробив, іде одним проксі в OpenCode (`packages/web/server/lib/opencode/proxy.ts`, останні `app.use`). Blood пропускає перелік (`ocproxy.candidate`, `ocproxy.writable`), а решту переписує по одній. Складено з коду, запуском не перевірено.

### Викинути після появи загального проксі

Старий сервер цих адрес сам не обробляє взагалі.

- GET: `/api/agent`, `/api/command`, `/api/location`, `/api/mcp`, `/api/form`, `/api/permission/request`, `/api/plugin`, `/api/shell`, `/api/vcs`, `/api/websearch/provider`, `/api/integration`, `/api/integration/{id}`, `/api/integration/{id}/connect/command/{id}`, `/api/experimental/job`, `/api/session/{id}/inbox`.
- POST: `/api/session/{id}/shell`, `generate`, `synthetic`, `background`, `interrupt`, `fork`, `view`, `revert/stage`, `revert/commit`, `revert/conversation-only`, `permission/{id}/reply`; `/api/experimental/job/{id}/cancel`, `/api/experimental/mcp/{name}/connect` і `disconnect`, `/api/experimental/fs/write`, `/api/experimental/fs/watch`, `/api/debug/heap-dump`.
- PATCH і DELETE: `/api/session/{id}`, `/api/credential/{id}`; DELETE: `/api/session/{id}/revert`, `/api/session/{id}/form/{id}`, `/api/experimental/fs/watch`, `/api/integration/{id}/connect/command/{id}`.

Для запису в сесію (`shell`, `synthetic`, `prompt`, `command`, `compact`) старий сервер має ще спільний замок на час перенесення сесії між машинами (`machine-work/move-participant.ts`). Це захист перед проксі, а не окремі маршрути.

### Лишити тільки те, що старий сервер додає

| Адреса | Що додає |
|---|---|
| `GET /api/session` і `/api/session/{id}` | архів, непрочитане, власний стан, приховані сесії, сесії просторів |
| `GET /api/session/active` | прибирає приховані сесії та тихе стиснення |
| `GET /api/session/{id}/message`, `/message/{id}` | відповіді сторінок у чаті |
| `POST /api/session` | канонічна тека |
| `POST /api/session/{id}/prompt`, `command`, `form/{id}/reply` | вибір моделі Auto перед надсиланням |
| `POST /api/session/{id}/compact` | тихе стиснення |
| `POST /api/session/{id}/move` | тека призначення й довіра до неї |
| `GET /api/config` | прибирає секрети плагінів розширень, іншій машині 403 |
| `GET /api/provider`, `/api/provider/{id}`, `/api/model`, `/api/model/default` | іншій машині 403 |
| `POST /api/credential/{id}/activate` | перемикання акаунта з розширеннями |
| список `/api/credential` | завжди 403 |
| `/api/integration/{id}/connect/...` | відмова в режимі підприємства, OAuth через адресу сервера |
| `POST /api/vcs/init` | відмова для домашньої теки й запиту без теки |
| `/api/event`, `/api/global/event` | власний потік подій |

Простий пошук за збігом адрес плутає з ними й адреси самого OpenChamber: `/api/config/{agents,commands,skills,mcp,plugins,snippets}/...`, `machine-*`, `model-visibility`, `provider-icon`, `themes/catalog`, `/api/provider/{id}/source`, `disabled`, `accounts/{id}/renew`. Старий сервер реєструє їх масивами й обгортками, яких розбір не бачить. Їх викидати не можна.

### Права, які треба перевірити до загального проксі

1. Хто проходить: власник, вхід у браузері, спарений пристрій, інша машина. Розширення й агент не повинні отримати загальний проксі. Старий сервер ставить `requireApiAuth` перед ним.
2. Тека. Старий сервер її не обмежує, Blood пускає лише підтверджені проєкти, теки чатів і власні дерева. Це різниця, яку має вирішити Богдан. Поки її не вирішено, сесію за ID перевіряти за текою, в якій вона насправді є.
3. Довіра до проєкту перед кожною адресою, що запускає код. У старому сервері це `openCodeTrust.refusalFor` перед проксі.
4. Заголовки: прибрати вхідні cookie та authorization, поставити власний підпис OpenCode, відхилити чужий Origin.
5. Приховані сесії й чужі ID не розкривати ні даними, ні різницею між 403 і 404.
6. Винятки з таблиці вище мають спрацьовувати до проксі для будь-якого запису шляху: інший регістр, кінцева риска, закодовані `/` і `..`.
7. Простір і супутник: там частина маршрутів вимкнена навмисно.
8. Межа розміру тіла, тайм-аути й розрив клієнта.
9. Невідома адреса самого OpenChamber має дати 404, а не піти в OpenCode.

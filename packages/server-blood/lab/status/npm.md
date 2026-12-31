# npm: стан на 31.12.2026

Пробну пару Stable 2.11.2 і Canary 2.11.3-canary.20261231.1 зібрано, встановлено без мережі й імпортовано (приватна, Linux x64). JS і рідний модуль були з дерева 31.12, **сам сервер усередині старіший**, з ранку 31.12. Архіви не збережено: пару збирає `lab/npm/pair.sh`.

## Рахунок шляхів проти 2.12.1 (cc3aa12a9)

| Що | Скільки |
|---|---|
| Відсутні шляхи, імена чи змінені ресурси | 0 з 3356 (JS 1659, типи 1686, ресурси 11), у Stable і Canary. У парі 32 був 81 |
| JS-шляхи без розбіжностей у тестах 2.12.1 | 990 |
| Поводяться інакше, бо так робить новіший main (ee5b826bb2) або цей тест падає й на самому main | 19 |
| Поводяться інакше, у main інакше | 19 |
| Перевірено лише імпорт, імена й типи; тести 2.12.1 не імпортують їх напряму | 631 |

Метод: 935 файлів тестів cc3aa12a9 поруч із його власною збіркою і поруч із нашою. На еталоні проходить 16 960 тестів. На нашій падали 129: 73 через новіший main, 55 власні розбіжності, 1 через Relay (виправлено, після правки проходить). Повний прогін був до правки Relay; після неї повторено лише relay, nodes і node-self. Для тестів `@opencode/client` лишали зовнішнім, інакше їхні підміни не діють; у самій парі він вбудований.

Опублікований npm 2.12.1 старший за cc3aa12a9 на 103 коміти. Проти нього всі 1622 JS-шляхи є, але бракує 21 імені у 8 модулях (`status-delivery`, `team-standing`, `fs/routes`, `brief-document`, `brief-entry`, `guidance`, `watch/contracts`, `watch/store`), усі прибрав сам main.

19 шляхів із власними розбіжностями (55 тестів):
- `package-manager` 10, `git/routes` 7 (з них 4: помилка 500 правильна, але не пишеться в журнал сервера; 3 падають на підміненій бібліотеці, причину не встановлено), `guests/updates` 6, `node-self/project-files` 3, `opencode/proxy` 4, `guests/service` 2, `guests/storage` 1, `git/blame` 1, `source-control/file-lock` 1, `account-sync/adapters/extensions` 1. Більшість цих тестів підміняє внутрішні виклики Node, яких рідний код не робить. Розібрано по коду лише частину.
- `git/network-operations` 2: відмовляє на обліковому записі без поля `mode`.
- `quota/providers/copilot` 8, `cursor` 1, `minimax-coding-plan` 1: на пошкодженій відповіді постачальника показує помилку, а не порожній ліміт.
- `session-todos/routes` 3: інший текст у журналі. `source-control/pat-account-auth` 1: інший текст помилки. `settings/settings-helpers` 1: старе поле `nodeAgentSlots`. `spaces/labels` 1 (файл contracts.types: версія масивом), `github/gh-cli-credential` 1.

Дефекти, які знайшло це порівняння й які виправлено в `distribution/npm/subpaths`:
- `git-network-transport.ts`: fetch, pull, push і clone з обліковим записом падали, якщо програма не передала `redactionSecrets`. `git-network-audit.ts`: падіння на журналі аудиту, який нічого не повертає.
- `lib/spaces/tools.ts`: ізольовані простори не знаходили версію OpenCode у встановленому пакеті.
- `lib/relay/relay-socket.ts`: адреса IPv6 з інтерфейсом у `NO_PROXY` ламала підключення.
- `lib/relay/client-handshake.ts`: Relay губив `Set-Cookie`. Новий клієнтський код за замовчуванням вмикає стислий канал, де сервер цей заголовок відкидає. Модуль сервера стислого каналу тепер не просить.
- `auth-cookie.ts`: зламаний шлях у типах.

## Зроблено й перевірено

Для наборів npm: SHA збігається з деревом або дерево новіше; пара збирається, всі модулі імпортуються у Stable і Canary, типи споживача проходять.

| Набір | Чим перевірено |
|---|---|
| cuts/npm-0500 | Замінено новішим деревом, пара й порівняння |
| cuts/npm271 | Те саме |
| cuts/npm271-closed | Те саме |
| cuts/npm-tree-fixes | Те саме |
| cuts/npm-tail-fixes | Пара й порівняння |
| cuts/npm-env-shared | Пара й порівняння |
| cuts/npm-forge-strict | Пара, строгі типи |
| cuts/npm-machines-compat | Пара, тести nodes і node-self повторено після правки Relay |
| cuts/npm-session-compat | Пара й порівняння |
| cuts/npm-webmanifest | Збирачі файла не вимагають. Дороблено `restore-outputs.sh` і його тест, 9 з 9 |
| cuts/npm-modules/auto-review | Пара й порівняння |
| cuts/npm-modules/check-lifecycle | Лише журнал перевірки core-lifecycle, вносити нічого |
| cuts/npm-modules/check-settings | Лише журнал перевірки settings, вносити нічого |
| cuts/npm-modules/core-lifecycle | Пара й порівняння |
| cuts/npm-modules/core-routes | Пара й порівняння |
| cuts/npm-modules/core-session | Пара й порівняння |
| cuts/npm-modules/lead-modules | Пара й порівняння, відмінності як у main |
| cuts/npm-modules/server-env | Лише журнал, замінено server-env-fix |
| cuts/npm-modules/server-env-rollback | Копія для відкату, вносити не треба |
| cuts/npm-modules/settings | Пара й порівняння, одна розбіжність (`nodeAgentSlots`) |
| cuts/npm-modules/settings-land | Копія для відкату settings, вносити не треба |
| cuts/npm-modules/trackers | Пара й порівняння |
| cuts/npm2-pair32 | Попередня пара, замінена новою |
| cuts/npm2-pair-control | Журнал перевірки пари 32 |
| cuts/npm2-pair-devices | Журнал перевірки пари 32 |
| cuts/npm2-pair-sessions | Журнал перевірки пари 32 |
| npm-split-20261230 | Стара пара 2.11.2 і 2.11.3, замінена |
| npmcount0500 | Лічильник правил якості коду, не продукт |

## Внесено, але не перевірено

| Набір | Стан | Наступний крок |
|---|---|---|
| cuts/npm-dictation-server | Правку входу внесено, серверний тест пройшов (без входу 401). На встановленій парі не запускали: сервер у ній старий | `final.sh` набору на парі з новим сервером |
| cuts/npm-index-start | Режим лише API внесено (`headless.blood` і 4 рядки), тест пройшов після двох правок типів. `node build/server/index.js` із пари не запускали | `run.sh` набору на парі з новим сервером |
| cuts/npm-platform-guard | Код у дереві, тест вибору компонента 2 з 2, звичайне встановлення працює. Встановлення з пошкодженим архівом і оновлення з 2.12.1 не запускали | `matrix.mjs` та `update-2121.mjs` набору |
| cuts/npm-modules/self-update | Модулі в дереві, тести 2.12.1 без розбіжностей. Справжнього оновлення пакета не робили | `self-update/final.sh`, далі оновлення на локальному реєстрі |
| cuts/npm-modules/server-env-fix | Код у дереві, `durable.blood` з того часу змінили інші. Доказ автора від попередньої версії | Повторити `proof` на новому сервері |
| cuts/npm-modules/shell-env-fix | Код у дереві, `environment.blood` з того часу змінили інші | Повторити `evidence/run.sh` на новому сервері |
| cuts/npm-modules/helper-env-fix | Вніс Сервер Б | macOS і Windows: команди в `handoff.txt` |

## Не внесено

| Набір | Де | Чого бракує | Наступний крок |
|---|---|---|---|
| cuts/npm-launch-gates | [unfinished/npm](../unfinished/npm/README.md) | Коду в наборі немає. Дозвіл змін Git у звичайному запуску вже є в `access.blood` (`git_opened`, не моє). Ізольованих просторів у звичайному запуску немає | Пункти 3-6 HANDOFF, перевірка зі справжнім контейнером |
| cuts/npm-system-routes | [unfinished/npm](../unfinished/npm/README.md) | Коду в наборі немає. Маршрути написані в `system.blood` і `project_confirm.blood` іншими, з пакета їх не запускали | Порівняти з main на встановленій парі |
| cuts/npm2-pair-voice | [unfinished/npm](../unfinished/npm/README.md) | Голоси `mlx` і `qwenMlx` на Mac не перевірено, немає пакета darwin-arm64 | Зібрати на Mac, виконати `check-mac.mjs` |

## Пара на новому сервері

Пару Stable і Canary на остаточному сервері не збирали. Порядок і команди: [lab/npm](../npm/DOCUMENTATION.md).

`check-function-length.mjs` не виконано: я викликав його без потрібних залежностей. Пакети macOS, Windows і Linux arm64 не збирали.

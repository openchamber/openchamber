# opencode: additional focused Blood tests

`packages/server-blood/parity/daily.sh opencode` still plays the recorded scenes of `parity/cases/opencode.jsonl` and `parity/cases/opencode-life.json` with the TypeScript player and its OpenCode stand-ins, as before.
`server/parity_opencode_tests.blood` is an additional focused set of Blood tests: one named check for each deliberate fault of this group in `parity/mutants.tsv`. It does not replay the scenes and does not replace the player.

## Deliberate faults

| Fault | Additional Blood check |
|---|---|
| `config_backup_lost` | `parity opencode config backup keeps a copy before writing` |
| `plugin_conflict_code` | `parity opencode plugin file conflict uses the 409 code` |
| `plugin_source_open_to_hub` | `parity opencode plugin source is refused on this server` |
| `skill_path_escape` | `parity opencode skill file path escape is refused` |
| `provider_id_taken` | `parity opencode provider id taken answers 409` |
| `trust_gate_open` | `parity opencode trust gate answers 403 for an untrusted folder` |
| `oauth_port_order` | `parity opencode oauth assignments keep ports in order` |
| `oauth_public_origin` | `parity opencode oauth origin reads the forwarded proto` |
| `chat_list_machines` | `parity opencode chat list keeps local sessions without machines` |
| `chat_list_tag` | `parity opencode chat list tag keeps the weak mark` |
| `restart_pause` | `parity opencode restart pause starts at five seconds` |
| `program_path` | `parity opencode program path includes its own folder` |
| `workflow_answer_allowed` | `parity opencode workflow answer stays denied in a custom config` |
| `own_question_untrusted` | `parity opencode own question about an untrusted folder stays local` |
| `agent_ask_dropped` | `parity opencode agent ask stays alive while its call is in the map` |
| `tools_unshaped` | `parity opencode managed plugin keeps the tool shape guard` |
| `restart_forgets_chats` | `parity opencode restart resume grace is one minute` |
| `silence_kept` | `parity opencode silent feed is ended when patience runs out` |

## Scene map

All recorded scenes stay in `cases/opencode.jsonl` and `cases/opencode-life.json` and are still played by `daily.sh opencode` with its OpenCode stand-ins. The table lists additional focused and existing Blood tests that exercise the same behavior beside the scenes.

| Scene | Additional Blood checks |
|---|---|
| `folder spellings` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder spellings of a required folder` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/agents/one` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/agents/one/config` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/commands/one` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/disabled-agents` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/command-configs?name=one` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/mcp` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/mcp/one` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/machine-mcp` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/snippets` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/plugins` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/machine-plugins` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/plugins/registry` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/skills` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/skills/catalog` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/websearch` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/mcp-apps` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/skill-mcp` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/video-model` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/behavior/agents-md` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/behavior/settings` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/settings` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/provider/stub/source` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/provider/stub/source/machine` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/provider/stub/removal-check` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/provider/disabled` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/provider/stub/labels/machine` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/config/opencode-resolution` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/config/external-opencode-plugin` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder of /api/opencode/health` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/opencode/version` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `folder of /api/opencode/trust` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `folder by caller` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `agents read` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents read jsonc` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file {` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file []` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file null` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file ""` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file {"agents":[]}` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file {"agents":{"x":null}}` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file {"agents":{"x":"text"}}` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents over a strange file {"agent":5}` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents names` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create with scope "user"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create with scope "project"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create with scope "global"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create with scope null` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create with scope 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field description` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field mode` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field model` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field prompt` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field system` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field temperature` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field permission` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field permissions` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field tools` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field steps` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field color` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field hidden` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field disable` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field custom` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents create field request` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change declared` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change new` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change in/folder2` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `agents change empty` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change nofront` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change bad` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change crlf` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change off` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change mode1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change mode2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change local` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change second` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change in/folder` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `agents change mine` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 18` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 19` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 20` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 21` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 22` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 23` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 24` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 25` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 26` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 27` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 28` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 29` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 30` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 31` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 32` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 33` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 34` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 35` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 36` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 37` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 38` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 39` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 40` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 41` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 42` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 43` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change full by 44` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 18` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 19` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 20` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 21` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 22` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 23` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 24` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 25` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 26` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 27` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 28` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 29` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 30` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 31` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 32` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 33` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 34` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 35` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 36` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 37` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 38` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 39` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 40` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 41` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 42` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 43` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change modern by 44` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 18` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 19` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 20` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 21` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 22` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 23` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 24` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 25` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 26` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 27` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 28` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 29` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 30` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 31` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 32` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 33` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 34` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 35` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 36` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 37` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 38` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 39` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 40` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 41` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 42` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 43` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change legacy by 44` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 18` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 19` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 20` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 21` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 22` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 23` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 24` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 25` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 26` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 27` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 28` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 29` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 30` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 31` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 32` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 33` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 34` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 35` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 36` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 37` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 38` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 39` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 40` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 41` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 42` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 43` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents change build by 44` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete full` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete declared` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete new` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete in/folder2` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `agents delete empty` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete nofront` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete bad` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete crlf` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete off` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete mode1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete mode2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete local` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete legacy` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete second` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete modern` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete in/folder` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `agents delete mine` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete build` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete plan` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete general` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete explore` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents delete nothing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents bodies` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `agents project without a folder` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `commands read` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands names` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create with scope "user"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create with scope "project"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create with scope "global"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create with scope null` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field description` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field template` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field agent` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field model` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field subtask` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands create field extra` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change ship by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change old by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change deep/er by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change local by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change bad by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change legacy by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change modern by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change a/b by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change init by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 0` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 1` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 2` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 3` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 4` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 5` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 6` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 8` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 9` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 10` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 11` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 12` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 13` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 14` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 15` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 16` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands change nothing by 17` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete ship` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete old` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete deep/er` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete local` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete bad` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete legacy` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete modern` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete a/b` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete init` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands delete nothing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `commands bodies` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `mcp read` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp names` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp create 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change old by 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change web by 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change grouped by 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change noauth by 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 16` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 17` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 18` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 19` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 20` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 21` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 22` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 23` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 24` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 25` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 26` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 27` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 28` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp change none by 29` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp delete old` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp delete web` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp delete grouped` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp delete mine` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp delete none` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file {` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file []` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file {"mcp":[]}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file {"mcp":{"x":null,"y":"s"}}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file {"mcp":5}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp over a strange file {"mcp":{"servers":[]}}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `mcp bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `snippets read` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets expand bodies` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets names` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets create with scope "global"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets create with scope "project"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets create with scope "user"` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets create with scope 7` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets create with scope null` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets field content` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets field aliases` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets field description` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets field name` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets change` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `snippets bodies` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `plugins read and ids` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins ids and files read` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins registry lookup` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins create bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins entry changes` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins switches` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins switches overridden` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over an unreadable config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins files read and write` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins legacy array migration` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins jsonc config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file {` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file []` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file null` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file ""` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file {"plugin":5}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file {"plugins":"x"}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file {"plugins":[null,1,"",["ok",5],{"package":5}]}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins over a strange file {"plugins":[["tuple-only"]]}` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins raw bodies entry` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins raw bodies entry id` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins raw bodies file` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `plugins raw bodies file id` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills list and sources` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills detail names` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode rows` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode machineOnly builtins` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers null` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers object` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers string` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers array` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers failure` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills opencode answers empty list` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills switch requests` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills switch existing policies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills create requests` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills create broken bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills update and rename` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills update broken bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills files read write delete` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills delete requests` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills catalog and identities` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills catalog settings schema` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills catalog stored credentials` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills scan errors` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills install errors` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills from a repository` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `skills broken identities store` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers disabled reads` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers source reads` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine source and checks` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers source credentials` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers source with errors` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers save invalid bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers save valid requests` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers save merge existing` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers save stored credential` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers disabled switches` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers removal and delete auth` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers delete additional source` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers discovery errors` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine discovery` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine labels` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine label edits` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine endpoint edits` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine create invalid one` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine create invalid two` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine create fresh` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine create retired and stored` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers machine create broken config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch reads` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch opencode documents` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch opencode odd` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch opencode failure` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch writes` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers websearch project override write` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers warming compaction experimental` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers flags over strange config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers flags over invalid config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers video model` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers video model states` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers video model true` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers video model invalid config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers video model invalid video` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers agents md` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers agents md absent` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers behavior settings` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers icons` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers account switch` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view documents` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view odd` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view invalid document` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view failed` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings config view text` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings catalog custom` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings catalog odd shapes` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers settings catalog failed` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers external plugin bridge` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers external plugin already listed` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers external plugin invalid config` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers external plugin jsonc` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `providers external plugin config directory` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust project with plugin commands mcp` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust empty project can be accepted` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust invalid config file` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust stored fingerprints` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust corrupt store` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust raw bodies` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust questions` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document empty` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document blank` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document comment` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document object` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document null` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document list` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document text` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document broken` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document commas` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document trailing` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document bom` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document tail` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document quotes` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document open` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document plugins` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document plugin section` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document mcp` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document mcp timeout` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document commands` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document commands off` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document shell` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document relative shell` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document no shell` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document tokens` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document permissions` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document permission word` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust document harmless` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user document "{broken"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user document ""` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user document "﻿{\"permission\":{\"bash\":\"ask\"}}"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user document "[]"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 7` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 8` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 9` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 10` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 11` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 12` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 13` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 14` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust script 15` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent plain` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent crlf` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent colon` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent broken` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent broken quiet` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent none` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent open` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent word` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent empty` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent list` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent merged` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent bracket` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust agent tag` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent plain` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent crlf` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent colon` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent broken` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent broken quiet` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent none` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent open` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent word` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent empty` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent list` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent merged` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent bracket` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust user agent tag` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust levels` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust links` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust worktree "gitdir: /p/repo/.git/worktrees/w\n"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust worktree "gitdir:/p/repo/.git/worktrees/w"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust worktree "nothing"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust worktree "gitdir: /p/gone"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust worktree "gitdir: ../repo/.git/worktrees/w\r\n"` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust saved server made` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust saved server untrusted` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust approved` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust approved server` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust stops OpenCode 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust stops OpenCode 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust stops OpenCode 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust store` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `trust store version` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine callback` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine callback closed` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine callback refused` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine callback moved` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address https` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address another host` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address no port` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address user` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address hash` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine address none` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine finished meanwhile` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine status fails` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine expired` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine by code` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine refused` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth machine odd answer` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp own address` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp own address without state` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp own address refused` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp broken store` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp store without assignments` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp address of the user` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp nothing set` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp prepares an address` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp keeps other addresses` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp keeps addresses in order` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 0` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 2` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 3` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 4` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 5` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp seen at address 6` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp sign-in switched off` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp local server` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp unknown server` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp not an MCP server` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `oauth mcp integration missing` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `discovery answers /api/provider/discover-models` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `discovery answers /api/provider/discover-models/machine?machineOnly=1` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider labels saved` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider address saved` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider address copied` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider address defined elsewhere` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider created` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider created and connected` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider creation refused by OpenCode` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `provider removed with its accounts` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `sessions read` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `events begin` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address as owner` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address as device` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address as hub` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address as none` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name team%2Fsome` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name team/some` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name two%20words` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name a%252Fb` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name %2e%2e` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name %D1%84` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address with the name xxxxxxxxxxxxxxxxxxxx` | server/parity_opencode_tests.blood: chat listing and tag checks; server/event_move_tests.blood; server/node_view_tests.blood |
| `every address for an untrusted folder by query as owner` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `every address for an untrusted folder by header as owner` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `every address for an untrusted folder by location as owner` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `every address for an untrusted folder by query as hub` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `every address for an untrusted folder by header as hub` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `every address for an untrusted folder by location as hub` | server/parity_opencode_tests.blood: configuration/route checks; server/opencode_start_tests.blood; server/provider_accounts_tests.blood; server/local_plugin_tests.blood |
| `settings saved by callers` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier read /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier token /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier source /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier gemini /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier custom /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier try /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier broken files /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier odd addresses /api/routing` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier read /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier token /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier source /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier gemini /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier custom /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier try /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier broken files /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |
| `classifier odd addresses /api/config/machine-classification` | server/parity_opencode_tests.blood: focused OpenCode config/lifecycle checks; existing server OpenCode tests |

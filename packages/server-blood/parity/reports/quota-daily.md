# quota: additional focused Blood tests

`packages/server-blood/parity/daily.sh quota` still plays the recorded scenes of `parity/cases/quota.jsonl` with the TypeScript player and its network stand-ins, as before.
`server/parity_quota_tests.blood` is an additional focused set of Blood tests: one named check for each deliberate fault of this group in `parity/mutants.tsv`. It does not replay the scenes and does not replace the player.

## Deliberate faults

| Fault | Additional Blood check |
|---|---|
| `chat_state_twice` | `parity quota chat activity reaches notice streams once` |
| `limit_share_flipped` | `parity quota neuralwatt reports used over included` |
| `spend_tools_unasked` | `parity quota usage stats keeps the requested tools filter` |
| `visibility_without_session` | `parity quota push visibility without a session cookie is refused` |
| `dead_phone_kept` | `parity quota dead phone token is pruned when no browser failed` |

## Scene map

All recorded scenes stay in `cases/quota.jsonl` and are still played by `daily.sh quota` with its network stand-ins. The table lists additional focused and existing Blood tests that exercise the same behavior beside the scenes.

| Scene | Area | Additional Blood checks |
|---|---|---|
| `roles/0 by owner` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/1 by device` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/2 by hub` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/3 by nobody` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/4 by a wrong key` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/5 by the session beside a device key` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/6 by the session beside another machine` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/7 by the session beside a wrong key` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/8 by the session beside another scheme` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `roles/9 by a wrong session` | callers/push visibility | server/parity_quota_tests.blood: push visibility without a session cookie; caller refusals |
| `notices/0 ready, as it comes` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/1 ready of a subagent, as it comes` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/2 error, as it comes` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/3 question, as it comes` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/4 permission, as it comes` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/5 ready, in Ukrainian` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/6 ready, own words` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/7 question with plan mode` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/8 a question answered at once` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/9 a question answered later` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/10 a permission given at once` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/11 a permission given later` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/12 seen before the next turn` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/13 a message sent after it` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/14 the next turn clears it` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/15 seeing the chat clears its subagents` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/16 waiting for a subagent` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/17 a phone is open, hidden-only` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/18 work at the computer, phones stay quiet` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/19 work at the computer, phones ring` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/20 the browser service says 410` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/21 the relay answers about a dead token` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/22 several phones` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/23 the relay is silent` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/24 the answer: waits, told both` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/25 the answer: done, told both` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/26 goal, over its budget` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/27 goal, done` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/28 review, clean` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/29 review, a failed turn` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/30 a plugin notice` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/31 odd plugin notices` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/32 own status for another machine` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/33 browsers of private addresses` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/34 a second project` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/35 a second project, events without a folder` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/36 a device loses its access` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `notices/37 quiet again` | notices/push | server/parity_quota_tests.blood: chat activity streams once; dead phone pruned without browser failure |
| `updates/0 checks` | updates | existing server quota/push tests |
| `updates/1 canary of the server` | updates | existing server quota/push tests |
| `updates/2 checks through the proxy` | updates | existing server quota/push tests |
| `updates/3 checks without the service through the proxy` | updates | existing server quota/push tests |
| `updates/4 canary of a phone through the proxy` | updates | existing server quota/push tests |
| `updates/5 canary of a phone without the mirror through the proxy` | updates | existing server quota/push tests |
| `updates/6 release notes through the proxy` | updates | existing server quota/push tests |
| `updates/7 canary of the server through the proxy` | updates | existing server quota/push tests |
| `updates/8 a registry of its own through the proxy` | updates | existing server quota/push tests |
| `updates/9 asked with , no service` | updates | existing server quota/push tests |
| `updates/10 asked with appType=web&reportUsage=false` | updates | existing server quota/push tests |
| `updates/11 asked with appType=web&reportUsage=TRUE, no service` | updates | existing server quota/push tests |
| `updates/12 asked with appType=vscode&platform=x&arch=x` | updates | existing server quota/push tests |
| `updates/13 asked with appType=web&currentVersion=9.1.0, no service` | updates | existing server quota/push tests |
| `updates/14 asked with appType=vscode&currentVersion=unknown` | updates | existing server quota/push tests |
| `updates/15 asked with appType=web&instanceMode=remote, no service` | updates | existing server quota/push tests |
| `updates/16 asked with appType=web&currentVersion=9.0.0-beta.1` | updates | existing server quota/push tests |
| `updates/17 asked by "Mozilla/5.0 (iPhone)"` | updates | existing server quota/push tests |
| `updates/18 the full notes answers 404` | updates | existing server quota/push tests |
| `updates/19 service answers 500` | updates | existing server quota/push tests |
| `updates/20 no notes at all, 500` | updates | existing server quota/push tests |
| `updates/21 the floor answers 204` | updates | existing server quota/push tests |
| `updates/22 npm answers not JSON` | updates | existing server quota/push tests |
| `updates/23 notes from the second place, not JSON` | updates | existing server quota/push tests |
| `updates/24 GitHub answers nothing` | updates | existing server quota/push tests |
| `updates/25 the full notes answers null` | updates | existing server quota/push tests |
| `updates/26 service answers a list` | updates | existing server quota/push tests |
| `updates/27 no notes at all, a list` | updates | existing server quota/push tests |
| `updates/28 the floor answers an empty object` | updates | existing server quota/push tests |
| `updates/29 npm answers a text` | updates | existing server quota/push tests |
| `updates/30 notes from the second place, a text` | updates | existing server quota/push tests |
| `updates/31 GitHub answers a cut line` | updates | existing server quota/push tests |
| `updates/32 the full notes answers a redirect` | updates | existing server quota/push tests |
| `updates/33 the service says older` | updates | existing server quota/push tests |
| `updates/34 the service says odd words` | updates | existing server quota/push tests |
| `updates/35 npm says a broken latest` | updates | existing server quota/push tests |
| `updates/36 OpenCode floor ">99.0.0"` | updates | existing server quota/push tests |
| `updates/37 OpenCode floor 7` | updates | existing server quota/push tests |
| `updates/38 notes asked with version=9.1.0&since=9.1.0` | updates | existing server quota/push tests |
| `updates/39 notes asked with version=9.1.0&version=9.0.0` | updates | existing server quota/push tests |
| `updates/40 checks for others` | updates | existing server quota/push tests |
| `updates/41 npm login by a broken address` | updates | existing server quota/push tests |
| `updates/42 a dead proxy` | updates | existing server quota/push tests |
| `keys/0 plain: nobody signed in` | keys | existing server quota/push tests |
| `keys/1 plain: Claude in home` | keys | existing server quota/push tests |
| `keys/2 plain: Claude in service` | keys | existing server quota/push tests |
| `keys/3 plain: Claude in launch, old` | keys | existing server quota/push tests |
| `keys/4 plain: Claude in home, old without a renewal` | keys | existing server quota/push tests |
| `keys/5 plain: Claude in relative, empty` | keys | existing server quota/push tests |
| `keys/6 plain: refused with 401` | keys | existing server quota/push tests |
| `keys/7 plain: service.json is {` | keys | existing server quota/push tests |
| `keys/8 plain: service.json is {"env":{"CLAUDE_CONFIG_DIR":""}}` | keys | existing server quota/push tests |
| `keys/9 plain: Codex in launch, no account` | keys | existing server quota/push tests |
| `keys/10 plain: Codex in home and in OpenCode` | keys | existing server quota/push tests |
| `keys/11 plain: Codex in relative` | keys | existing server quota/push tests |
| `keys/12 plain: Codex in relative, broken` | keys | existing server quota/push tests |
| `keys/13 plain: Cursor with a saved login, good` | keys | existing server quota/push tests |
| `keys/14 plain: Cursor with a token file, refused once` | keys | existing server quota/push tests |
| `keys/15 plain: Cursor with a renewal file, signed out` | keys | existing server quota/push tests |
| `keys/16 plain: Cursor with empty files, good` | keys | existing server quota/push tests |
| `keys/17 plain: Zhipu key is with spaces` | keys | existing server quota/push tests |
| `keys/18 plain: Zhipu key is an odd variable` | keys | existing server quota/push tests |
| `keys/19 plain: Zhipu key is a file nearby` | keys | existing server quota/push tests |
| `keys/20 plain: Zhipu key is an empty file name` | keys | existing server quota/push tests |
| `keys/21 plain: Zhipu key under zhipu` | keys | existing server quota/push tests |
| `keys/22 plain: a key of another provider in the config` | keys | existing server quota/push tests |
| `usage/0 nothing kept` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/1 ways to ask for days` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/2 kept projects under one name` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/3 a kept file that is broken` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/4 a kept file of another version` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/5 a kept file with odd numbers` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/6 first sync` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/7 sync without projects` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/8 sync over what is kept` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/9 sync from another time zone` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/10 sync without an answer` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/11 sync with broken projects` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/12 sync without stats` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/13 sync without sessions` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/14 sync with models of several kinds` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/15 sync of a session that moved` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/16 sync of a session that moved` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/17 sync of a session that moved, a subagent` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/18 sync of a session that moved, read before` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/19 sync of a session that moved, read before, a subagent` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/20 sync of a session that moved without an answer` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/21 sync of a session that moved and went` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/22 a session whose owner is unknown` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/23 a session of a project nobody lists` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/24 a session in two projects` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/25 a known chat spent` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/26 an unknown chat spent` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/27 a chat nobody has` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/28 a chat moved` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/29 an event without a chat` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/30 an event that costs nothing` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/31 a chat moved during the count` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/32 two at once` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `usage/33 callers` | usage history | server/parity_quota_tests.blood: usage stats keeps tools filter; server/quota_tests.blood |
| `logins/0 no logins` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/1 claude with a key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/2 claude-agent with an empty key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/3 claude-code with an empty sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/4 cline-pass with an old sign-in that cannot be renewed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/5 openai twice` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/6 chatgpt with a sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/7 cursor with a blank key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/8 deepinfra with an old sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/9 deep-infra switched off` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/10 deepseek with a key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/11 exe-dev with an empty key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/12 hyper with an empty sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/13 zai-coding-plan with an old sign-in that cannot be renewed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/14 zai twice` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/15 zhipuai-coding-plan with a sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/16 zhipuai with a blank key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/17 zhipu with an old sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/18 kimi-code-plan-cn switched off` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/19 kimi with a key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/20 kimi-code-plan-global with an empty key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/21 openrouter with an empty sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/22 nano-gpt with an old sign-in that cannot be renewed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/23 nanogpt twice` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/24 github-copilot with a sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/25 copilot with a blank key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/26 minimax-coding-plan with an old sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/27 minimax-cn-coding-plan switched off` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/28 ollamacloud with a key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/29 wafer with an empty key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/30 wafer-ai with an empty sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/31 wafer_ai with an old sign-in that cannot be renewed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/32 wafer.ai twice` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/33 opencode-go with a sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/34 neuralwatt with a blank key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/35 kilo with an old sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/36 kilocode switched off` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/37 zenmux with a key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/38 xai with an empty key` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/39 mistral with an empty sign-in` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/40 somebody-else with an old sign-in that cannot be renewed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `logins/41 anthropic, two accounts refused with 403` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/0 claude, weekly and model grants with successful claim: use {"kind":"weekly"}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/1 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 an empty body` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/2 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[0].group "12.5"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/3 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[0].scope 99.995` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/4 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[1].group "x"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/5 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[1].is_active gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/6 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].group 0.30000000000000004` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/7 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].scope.model.id gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/8 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].is_active null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/9 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.next_grant_id 0` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/10 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].starts_at 0` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/11 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].clears[1] "12.5"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/12 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].id ""` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/13 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[1].ends_at null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/14 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[1].paused 0.30000000000000004` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/15 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/profile status 402` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/16 claude, weekly and model grants with successful claim: GET api.anthropic.com/api/oauth/profile .organization.uuid gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/17 claude, weekly and model grants with successful claim: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits status 401` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/18 claude, weekly and model grants with successful claim: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits .result 0` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/19 claude, weekly and model grants with successful claim: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits .cleared[0] "x"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/20 claude, weekly and model grants with successful claim: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits code reset` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/21 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 a refusal by access` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/22 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[0].kind 99.995` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/23 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[0].scope ""` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/24 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[1].group gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/25 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[1].scope 0` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/26 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].group null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/27 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].scope []` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/28 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .limits[2].scope.surface "12.5"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/29 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.eligible 0.30000000000000004` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/30 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].resets_left 0` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/31 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].clears[0] null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/32 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[0].id 0.30000000000000004` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/33 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[1].clears gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/34 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/usage?cedar_ember=1 .cedar_ember.grants[1].usable_now ""` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/35 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/profile status 201` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/36 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/profile .organization gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/37 claude, session and waiting model grants: GET api.anthropic.com/api/oauth/profile .account.uuid 99.995` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/38 claude, session and waiting model grants: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits a cut line` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/39 claude, session and waiting model grants: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits .cleared[0] null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/40 claude, session and waiting model grants: POST api.anthropic.com/api/organizations/0b7c2a55-3f6e-4d0a-9c1b-2f4e6a8c0d11/reset_rate_limits code nothing_to_reset` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/41 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/usage status 408` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/42 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/usage .account_id 99.995` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/43 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/usage .rate_limit.primary_window.used_percent 0.30000000000000004` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/44 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/usage .rate_limit_reset_credits.available_count "x"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/45 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits a cut line` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/46 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits[0].reset_type null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/47 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits[1].id gone` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/48 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits[1].granted_at ""` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/49 codex, available reset credits dated by nearest expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits[2].status null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/50 codex, available reset credits dated by nearest expiry: POST chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume status 403` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/51 codex, available reset credits dated by nearest expiry: POST chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume .code "x"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/52 codex, available reset credits dated by nearest expiry: POST chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume code nothing_to_reset` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/53 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/usage null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/54 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/usage .rate_limit {}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/55 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/usage .rate_limit.primary_window.reset_at null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/56 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits status 503` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/57 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits {}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/58 codex, one reset credit without expiry: GET chatgpt.com/backend-api/wham/rate-limit-reset-credits .credits[0].status 99.995` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/59 codex, one reset credit without expiry: POST chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume a refusal by access` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/60 codex, one reset credit without expiry: POST chatgpt.com/backend-api/wham/rate-limit-reset-credits/consume .windows_reset "x"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/61 codex, no list of logins` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/62 gift, good` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `resets/63 gift, status 503` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/0 exe-dev, saved, checked, removed` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/1 exe-dev, odd {}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/2 exe-dev, a file with "[]"` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/3 exe-dev, POST exe.dev/exec status 401` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/4 exe-dev, saved, POST exe.dev/exec status 408` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/5 exe-dev, POST exe.dev/exec a refusal by access` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/6 exe-dev, saved, POST exe.dev/exec not JSON` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/7 exe-dev, POST exe.dev/exec an empty object` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/8 zenmux, odd {"platformApiKey":"a\r"}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/9 zenmux, a file with {"platformApiKey":null}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/10 zenmux, saved, GET zenmux.ai/api/v1/management/payg/balance status 204` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/11 zenmux, GET zenmux.ai/api/v1/management/payg/balance status 404` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/12 zenmux, saved, GET zenmux.ai/api/v1/management/payg/balance status 503` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/13 zenmux, GET zenmux.ai/api/v1/management/payg/balance a limit with nonsense` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/14 zenmux, saved, GET zenmux.ai/api/v1/management/payg/balance a list` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/15 cursor, extra fields and spaces` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/16 cursor, a file with {"accessToken":1,"refreshToken":2}` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/17 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage status 204` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/18 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage status 403` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/19 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage status 503` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/20 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage a limit with a date` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/21 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage a list` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/22 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo status 201` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/23 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo status 403` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/24 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo status 500` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/25 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo a limit with a date` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/26 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/27 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance status 201` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/28 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance status 402` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/29 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance status 500` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/30 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance a limit with seconds` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/31 cursor, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance null` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/32 cursor, saved, POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance a cut line` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/33 cursor, POST api2.cursor.sh/oauth/token status 402` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/34 cursor, saved, POST api2.cursor.sh/oauth/token status 429` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/35 cursor, POST api2.cursor.sh/oauth/token a limit with seconds` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/36 cursor, saved, POST api2.cursor.sh/oauth/token an empty body` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/37 cursor, POST api2.cursor.sh/oauth/token a cut line` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/38 cursor renewal, old, status 401` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/39 cursor renewal, only a renewal, status 408` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/40 cursor renewal, old, a refusal by access` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/41 cursor renewal, only a renewal, not JSON` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/42 cursor renewal, old, an empty object` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/43 cursor renewal, only a renewal, a sign-out with 401` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/44 unknown __proto__` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/45 budgets, console go meters and billing balance, nothing` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/46 budgets, console go-plus partial meters with zero balance, no budgets, no answers` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/47 budgets, console go-teams without balance amount, no budgets` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `saved/48 budgets, api key usage endpoint fallback, without a plan, no answers` | logins/resets/saved keys | server/quota_oauth_tests.blood; server/quota_credentials_tests.blood |
| `providers/0 claude, limits session weekly model and extra usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/1 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .limits[0].group gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/2 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .limits[1].kind gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/3 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .limits[1].is_active null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/4 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .limits[2].scope gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/5 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .limits[2].is_active 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/6 claude, limits session weekly model and extra usage: GET api.anthropic.com/api/oauth/usage .spend.limit.currency 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/7 claude, legacy five hour and seven day windows: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/8 claude, legacy five hour and seven day windows: GET api.anthropic.com/api/oauth/usage a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/9 claude, legacy five hour and seven day windows: GET api.anthropic.com/api/oauth/usage .seven_day.resets_at "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/10 claude, legacy five hour and seven day windows: GET api.anthropic.com/api/oauth/usage .spend.limit gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/11 claude, limits with euro extra usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/12 claude, limits with euro extra usage: GET api.anthropic.com/api/oauth/usage status 429` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/13 claude, limits with euro extra usage: GET api.anthropic.com/api/oauth/usage .limits[0].resets_at null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/14 claude, limits with euro extra usage: GET api.anthropic.com/api/oauth/usage .limits[1].scope "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/15 claude, limits with euro extra usage: GET api.anthropic.com/api/oauth/usage .spend.limit.currency null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/16 cline-pass, five hour weekly monthly windows: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/17 cline-pass, five hour weekly monthly windows: GET api.cline.bot/api/v1/users/me/plan/usage-limits an empty body` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/18 cline-pass, five hour weekly monthly windows: GET api.cline.bot/api/v1/users/me/plan/usage-limits .data.limits[1].type gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/19 cline-pass, five hour weekly monthly windows: GET api.cline.bot/api/v1/users/me/plan/usage-limits .data.limits[2].percentUsed 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/20 cline-pass, numeric string percentages: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/21 cline-pass, numeric string percentages: GET api.cline.bot/api/v1/users/me/plan/usage-limits an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/22 cline-pass, numeric string percentages: GET api.cline.bot/api/v1/users/me/plan/usage-limits .data.limits[1].type "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/23 cline-pass, numeric string percentages: GET api.cline.bot/api/v1/users/me/plan/usage-limits .success 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/24 codex, plus five hour weekly windows and credit balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/25 codex, plus five hour weekly windows and credit balance: GET chatgpt.com/backend-api/wham/usage .email gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/26 codex, plus five hour weekly windows and credit balance: GET chatgpt.com/backend-api/wham/usage .rate_limit.primary_window.limit_window_seconds "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/27 codex, plus five hour weekly windows and credit balance: GET chatgpt.com/backend-api/wham/usage .credits.balance gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/28 codex, business usd spend control: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/29 codex, business usd spend control: GET chatgpt.com/backend-api/wham/usage a string` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/30 codex, business usd spend control: GET chatgpt.com/backend-api/wham/usage .credits.has_credits 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/31 codex, business usd spend control: GET chatgpt.com/backend-api/wham/usage .spend_control.individual_limit.limit "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/32 codex, weekly only window and unlimited credits: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/33 codex, weekly only window and unlimited credits: GET chatgpt.com/backend-api/wham/usage status 204` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/34 codex, weekly only window and unlimited credits: GET chatgpt.com/backend-api/wham/usage .plan_type 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/35 codex, weekly only window and unlimited credits: GET chatgpt.com/backend-api/wham/usage .credits gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/36 codex, credits spend control in credits: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/37 codex, credits spend control in credits: GET chatgpt.com/backend-api/wham/usage an empty body` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/38 codex, credits spend control in credits: GET chatgpt.com/backend-api/wham/usage .credits.balance "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/39 codex, credits spend control in credits: GET chatgpt.com/backend-api/wham/usage .spend_control.individual_limit.used ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/40 cursor, pro plan with credits balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/41 cursor, pro plan with credits balance: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage status 404` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/42 cursor, pro plan with credits balance: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage .planUsage.totalPercentUsed 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/43 cursor, pro plan with credits balance: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage .planUsage.remaining 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/44 cursor, pro plan with credits balance: POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo .planInfo.planName "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/45 cursor, pro plan with credits balance: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/46 cursor, pro plan with credits balance: POST api2.cursor.sh/oauth/token a redirect` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/47 cursor, enterprise request limits and team spend: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/48 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/49 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo status 500` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/50 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo .planInfo.billingCycleEnd 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/51 cursor, enterprise request limits and team spend: GET api2.cursor.sh/auth/full_stripe_profile status 402` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/52 cursor, enterprise request limits and team spend: GET api2.cursor.sh/auth/full_stripe_profile .membershipType ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/53 cursor, enterprise request limits and team spend: GET api2.cursor.sh/auth/usage .gpt-4o gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/54 cursor, enterprise request limits and team spend: GET api2.cursor.sh/auth/usage .gpt-4.maxRequestUsage "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/55 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetHardLimit .hardLimitPerUser 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/56 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetTeamSpend .teamMemberSpend[0].userId "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/57 cursor, enterprise request limits and team spend: POST api2.cursor.sh/aiserver.v1.DashboardService/GetMe a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/58 cursor, enterprise dashboard usage summary fallback: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/59 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/60 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCurrentPeriodUsage .displayThreshold null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/61 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetPlanInfo .planInfo.planName 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/62 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetCreditGrantsBalance a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/63 cursor, enterprise dashboard usage summary fallback: GET api2.cursor.sh/auth/full_stripe_profile .teamId 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/64 cursor, enterprise dashboard usage summary fallback: GET api2.cursor.sh/auth/usage not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/65 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetHardLimit status 401` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/66 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetTeamSpend status 204` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/67 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetMe status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/68 cursor, enterprise dashboard usage summary fallback: POST api2.cursor.sh/aiserver.v1.DashboardService/GetMe .email 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/69 cursor, enterprise dashboard usage summary fallback: GET cursor.com/api/usage-summary a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/70 cursor, enterprise dashboard usage summary fallback: GET cursor.com/api/usage-summary .individualUsage.overall.limit "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/71 deepinfra, ready credits minus recent usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/72 deepinfra, ready credits minus recent usage: GET api.deepinfra.com/v1/me?checklist=true status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/73 deepinfra, ready credits minus recent usage: GET api.deepinfra.com/v1/me?checklist=true .checklist.stripe_balance ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/74 deepinfra, blank recent usage counted as zero: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/75 deepinfra, blank recent usage counted as zero: GET api.deepinfra.com/v1/me?checklist=true a limit with nonsense` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/76 deepinfra, blank recent usage counted as zero: GET api.deepinfra.com/v1/me?checklist=true .checklist.limit 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/77 deepinfra, money owed when recent exceeds credit: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/78 deepinfra, money owed when recent exceeds credit: GET api.deepinfra.com/v1/me?checklist=true .checklist gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/79 deepseek, usd string balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/80 deepseek, usd string balance: GET api.deepseek.com/user/balance status 500` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/81 deepseek, usd string balance: GET api.deepseek.com/user/balance .balance_infos[0].total_balance ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/82 deepseek, cny string balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/83 deepseek, cny string balance: GET api.deepseek.com/user/balance a limit with seconds` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/84 deepseek, cny string balance: GET api.deepseek.com/user/balance .balance_infos[0].total_balance 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/85 deepseek, usd zero and positive cny: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/86 deepseek, usd zero and positive cny: GET api.deepseek.com/user/balance an empty body` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/87 deepseek, usd zero and positive cny: GET api.deepseek.com/user/balance .balance_infos[0].granted_balance ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/88 deepseek, usd zero and positive cny: GET api.deepseek.com/user/balance .balance_infos[1].granted_balance 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/89 deepseek, numeric usd balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/90 deepseek, numeric usd balance: GET api.deepseek.com/user/balance .is_available ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/91 deepseek, numeric usd balance: GET api.deepseek.com/user/balance .balance_infos[0].topped_up_balance 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/92 exe-dev, monthly credit allowance usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/93 exe-dev, monthly credit allowance usage: POST exe.dev/exec .allowance_spend_usd 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/94 exe-dev, monthly credit allowance usage: POST exe.dev/exec .period_start gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/95 exe-dev, zero spend on monthly allowance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/96 exe-dev, zero spend on monthly allowance: POST exe.dev/exec a refusal by access` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/97 exe-dev, zero spend on monthly allowance: POST exe.dev/exec .month "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/98 exe-dev, zero spend on monthly allowance: POST exe.dev/exec .total_requests 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/99 hyper, integer hypercredit balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/100 hyper, fractional string hypercredit balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/101 hyper, fractional string hypercredit balance: GET hyper.charm.land/v1/credits status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/102 zai-coding-plan, tokens limits with gift reset list: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/103 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/monitor/usage/quota/limit status 408` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/104 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/monitor/usage/quota/limit .success "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/105 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[0].percentage null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/106 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[1].percentage 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/107 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[2].percentage 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/108 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/109 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL .data.fiveHourResets[0].recordId ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/110 zai-coding-plan, tokens limits with gift reset list: GET api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL .data.fiveHourResets[2].expireTime ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/111 zai-coding-plan, credit limits with plan level and gift resets: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/112 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit status 204` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/113 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .msg 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/114 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[0].number 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/115 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[0].nextResetTime gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/116 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[1].usage 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/117 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .data.limits[2].type 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/118 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/monitor/usage/quota/limit .data.level 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/119 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL .success "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/120 zai-coding-plan, credit limits with plan level and gift resets: GET api.z.ai/api/biz/customer-package-reset/list?targetType=PERSONAL .data.fiveHourResets[0].grantType null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/121 zhipuai-coding-plan, credit limits with mcp tools window: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/122 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit status 503` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/123 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/124 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data.limits[0].usage "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/125 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data.limits[1].type 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/126 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data.limits[1].remaining gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/127 zhipuai-coding-plan, credit limits with mcp tools window: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data.limits[2].unit 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/128 zhipuai-coding-plan, legacy tokens limit: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/129 zhipuai-coding-plan, legacy tokens limit: GET open.bigmodel.cn/api/monitor/usage/quota/limit status 403` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/130 zhipuai-coding-plan, legacy tokens limit: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data []` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/131 zhipuai-coding-plan, legacy tokens limit: GET open.bigmodel.cn/api/monitor/usage/quota/limit .data.limits[0].percentage 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/132 zhipuai-coding-plan, team plan fallback after missing personal plan: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/133 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/monitor/usage/quota/limit .code 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/134 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/biz/customer/getCustomerInfo not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/135 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/biz/customer/getCustomerInfo .data.organizations[0].organizationId "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/136 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/biz/customer/getCustomerInfo .data.organizations[0].projects[1].projectType "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/137 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/monitor/usage/quota/limit?type=2 .msg gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/138 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/monitor/usage/quota/limit?type=2 .data.limits[0].unit "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/139 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/monitor/usage/quota/limit?type=2 .data.limits[1].unit 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/140 zhipuai-coding-plan, team plan fallback after missing personal plan: GET open.bigmodel.cn/api/monitor/usage/quota/limit?type=2 .data.limits[2].unit ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/141 kimi-for-coding, ratio usages five hour weekly monthly: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/142 kimi-for-coding, ratio usages five hour weekly monthly: GET api.kimi.com/coding/v1/usages status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/143 kimi-for-coding, ratio usages five hour weekly monthly: GET api.kimi.com/coding/v1/usages .limits[0].window.duration "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/144 kimi-for-coding, ratio usages five hour weekly monthly: GET api.kimi.com/coding/v1/usages .limits[0].detail.remaining 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/145 kimi-for-coding, ratio usages five hour weekly monthly: GET api.kimi.com/coding/v1/usages .usages.limit_7d.used_ratio "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/146 kimi-for-coding, ratio usages five hour weekly monthly: GET api.kimi.com/coding/v1/usages .usages.limit_month_code.used_ratio 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/147 kimi-for-coding, ratio usages five hour weekly monthly: GET api.moonshot.ai/v1/users/me/balance .status null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/148 kimi-for-coding, counted legacy usage and limits with remaining detail: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/149 kimi-for-coding, counted legacy usage and limits with remaining detail: GET api.kimi.com/coding/v1/usages an empty body` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/150 kimi-for-coding, counted legacy usage and limits with remaining detail: GET api.kimi.com/coding/v1/usages .limits[0].window null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/151 kimi-for-coding, counted legacy usage and limits with remaining detail: GET api.kimi.com/coding/v1/usages .limits[0].detail.remaining 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/152 kimi-for-coding, counted remaining only weekly usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/153 kimi-for-coding, counted remaining only weekly usage: GET api.kimi.com/coding/v1/usages .usage.limit null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/154 kimi-for-coding, zero five hour ratio with counted window: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/155 kimi-for-coding, zero five hour ratio with counted window: GET api.kimi.com/coding/v1/usages a redirect` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/156 kimi-for-coding, zero five hour ratio with counted window: GET api.kimi.com/coding/v1/usages .limits[0].detail gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/157 kimi-for-coding, zero five hour ratio with counted window: GET api.kimi.com/coding/v1/usages .usages []` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/158 openrouter, documented monthly cap and spending: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/159 openrouter, documented monthly cap and spending: GET openrouter.ai/api/v1/key status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/160 openrouter, documented monthly cap and spending: GET openrouter.ai/api/v1/key .data.limit "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/161 openrouter, documented monthly cap and spending: GET openrouter.ai/api/v1/key .data.usage_daily "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/162 openrouter, documented monthly cap and spending: GET openrouter.ai/api/v1/key .data.byok_usage_weekly "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/163 openrouter, documented monthly cap and spending: GET openrouter.ai/api/v1/key .data.creator_user_id ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/164 openrouter, daily cap with funded key counters: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/165 openrouter, daily cap with funded key counters: GET openrouter.ai/api/v1/key a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/166 openrouter, daily cap with funded key counters: GET openrouter.ai/api/v1/key .data.usage_monthly "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/167 openrouter, daily cap with funded key counters: GET openrouter.ai/api/v1/key .data.is_management_key "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/168 openrouter, uncapped monthly credits and byok spending: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/169 openrouter, uncapped monthly credits and byok spending: GET openrouter.ai/api/v1/key null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/170 openrouter, uncapped monthly credits and byok spending: GET openrouter.ai/api/v1/key .data.byok_usage_monthly ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/171 openrouter, weekly cap: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/172 openrouter, weekly cap: GET openrouter.ai/api/v1/key a limit with a date` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/173 openrouter, weekly cap: GET openrouter.ai/api/v1/key .data.usage_monthly 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/174 openrouter, lifetime key limit: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/175 openrouter, lifetime key limit: GET openrouter.ai/api/v1/key not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/176 openrouter, lifetime key limit: GET openrouter.ai/api/v1/key .data.usage_monthly 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/177 nano-gpt, daily and weekly token quotas: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/178 nano-gpt, daily and weekly token quotas: GET nano-gpt.com/api/subscription/v1/usage a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/179 nano-gpt, daily and weekly token quotas: GET nano-gpt.com/api/subscription/v1/usage .limits.weeklyInputTokens "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/180 nano-gpt, daily and weekly token quotas: GET nano-gpt.com/api/subscription/v1/usage .dailyInputTokens.limits.monthly null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/181 nano-gpt, daily and weekly token quotas: GET nano-gpt.com/api/subscription/v1/usage .weeklyInputTokens.used "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/182 nano-gpt, daily and weekly token quotas: GET nano-gpt.com/api/subscription/v1/usage .weeklyInputTokens.percentUsed 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/183 nano-gpt, weekly only subscription: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/184 nano-gpt, weekly only subscription: GET nano-gpt.com/api/subscription/v1/usage an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/185 nano-gpt, weekly only subscription: GET nano-gpt.com/api/subscription/v1/usage .weeklyInputTokens.used "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/186 nano-gpt, legacy daily and monthly windows in grace state: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/187 nano-gpt, legacy daily and monthly windows in grace state: GET nano-gpt.com/api/subscription/v1/usage .state "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/188 nano-gpt, legacy daily and monthly windows in grace state: GET nano-gpt.com/api/subscription/v1/usage .daily.limit "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/189 nano-gpt, legacy daily and monthly windows in grace state: GET nano-gpt.com/api/subscription/v1/usage .monthly null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/190 nano-gpt, legacy daily and monthly windows in grace state: GET nano-gpt.com/api/subscription/v1/usage .monthly.limits.monthly 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/191 nano-gpt, degraded quotas with unknown usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/192 nano-gpt, degraded quotas with unknown usage: GET nano-gpt.com/api/subscription/v1/usage a limit with a date` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/193 nano-gpt, degraded quotas with unknown usage: GET nano-gpt.com/api/subscription/v1/usage .dailyInputTokens gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/194 nano-gpt, degraded quotas with unknown usage: GET nano-gpt.com/api/subscription/v1/usage .weeklyInputTokens.used "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/195 github-copilot, business metered premium interactions: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/196 github-copilot, business metered premium interactions: GET api.github.com/copilot_internal/user a limit with seconds` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/197 github-copilot, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_reset_date 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/198 github-copilot, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.completions.remaining "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/199 github-copilot, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.quota_remaining 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/200 github-copilot, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.has_quota "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/201 github-copilot, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .copilot_plan ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/202 github-copilot, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.completions gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/203 github-copilot, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.overage_permitted 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/204 github-copilot, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.remaining 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/205 github-copilot, pro plus percent remaining fallback: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/206 github-copilot, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user a limit with nonsense` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/207 github-copilot, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.unlimited gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/208 github-copilot, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.has_quota gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/209 github-copilot, pro plus percent remaining fallback: GET api.ghe.example.com/copilot_internal/user .copilot_plan 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/210 github-copilot, pro plus percent remaining fallback: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.entitlement 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/211 github-copilot, max unlimited with credits used: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/212 github-copilot, max unlimited with credits used: GET api.github.com/copilot_internal/user status 403` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/213 github-copilot, max unlimited with credits used: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions {}` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/214 github-copilot, max unlimited with credits used: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.has_quota 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/215 github-copilot, max unlimited with credits used: GET api.ghe.example.com/copilot_internal/user .quota_reset_date null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/216 github-copilot, max unlimited with credits used: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.credits_used null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/217 github-copilot, free limited signup: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/218 github-copilot, free limited signup: GET api.github.com/copilot_internal/user an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/219 github-copilot, free limited signup: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.unlimited 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/220 github-copilot, free limited signup: GET api.ghe.example.com/copilot_internal/user a redirect` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/221 github-copilot, free limited signup: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/222 github-copilot-addon, business metered premium interactions: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/223 github-copilot-addon, business metered premium interactions: GET api.github.com/copilot_internal/user status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/224 github-copilot-addon, business metered premium interactions: GET api.github.com/copilot_internal/user .copilot_plan 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/225 github-copilot-addon, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.completions.entitlement gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/226 github-copilot-addon, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.percent_remaining ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/227 github-copilot-addon, business metered premium interactions: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.remaining 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/228 github-copilot-addon, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user a string` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/229 github-copilot-addon, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.chat null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/230 github-copilot-addon, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.overage_count gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/231 github-copilot-addon, business metered premium interactions: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.unlimited 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/232 github-copilot-addon, pro plus percent remaining fallback: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/233 github-copilot-addon, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/234 github-copilot-addon, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user .quota_reset_date gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/235 github-copilot-addon, pro plus percent remaining fallback: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.percent_remaining ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/236 github-copilot-addon, pro plus percent remaining fallback: GET api.ghe.example.com/copilot_internal/user not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/237 github-copilot-addon, pro plus percent remaining fallback: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.unlimited null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/238 github-copilot-addon, pro plus percent remaining fallback: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.has_quota null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/239 github-copilot-addon, max unlimited with credits used: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/240 github-copilot-addon, max unlimited with credits used: GET api.github.com/copilot_internal/user .copilot_plan 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/241 github-copilot-addon, max unlimited with credits used: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.remaining 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/242 github-copilot-addon, max unlimited with credits used: GET api.ghe.example.com/copilot_internal/user a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/243 github-copilot-addon, max unlimited with credits used: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.entitlement "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/244 github-copilot-addon, free limited signup: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/245 github-copilot-addon, free limited signup: GET api.github.com/copilot_internal/user status 429` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/246 github-copilot-addon, free limited signup: GET api.github.com/copilot_internal/user .quota_snapshots null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/247 github-copilot-addon, free limited signup: GET api.github.com/copilot_internal/user .quota_snapshots.premium_interactions.has_quota 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/248 github-copilot-addon, free limited signup: GET api.ghe.example.com/copilot_internal/user .can_signup_for_limited "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/249 github-copilot-addon, free limited signup: GET api.ghe.example.com/copilot_internal/user .quota_snapshots.premium_interactions.remaining "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/250 minimax-coding-plan, token plan meters with weekly window: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/251 minimax-coding-plan, token plan meters with weekly window: GET api.minimax.io/v1/token_plan/remains .base_resp null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/252 minimax-coding-plan, token plan meters with weekly window: GET api.minimax.io/v1/token_plan/remains .model_remains[0].current_interval_total_count 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/253 minimax-coding-plan, token plan meters with weekly window: GET api.minimax.io/v1/token_plan/remains .model_remains[0].remains_time null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/254 minimax-coding-plan, token plan meters with weekly window: GET api.minimax.io/v1/token_plan/remains .model_remains[0].weekly_start_time null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/255 minimax-coding-plan, legacy coding plan fallback counted usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/256 minimax-coding-plan, legacy coding plan fallback counted usage: GET api.minimax.io/v1/token_plan/remains an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/257 minimax-coding-plan, legacy coding plan fallback counted usage: GET api.minimax.io/v1/api/openplatform/coding_plan/remains a limit with nonsense` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/258 minimax-coding-plan, legacy coding plan fallback counted usage: GET api.minimax.io/v1/api/openplatform/coding_plan/remains .model_remains[0].model_name "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/259 minimax-coding-plan, legacy coding plan fallback counted usage: GET api.minimax.io/v1/api/openplatform/coding_plan/remains .model_remains[0].remains_time gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/260 minimax-coding-plan, legacy coding plan fallback counted usage: GET api.minimax.io/v1/api/openplatform/coding_plan/remains .model_remains[0].weekly_end_time 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/261 minimax-coding-plan, legacy coding plan percentage only: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/262 minimax-coding-plan, legacy coding plan percentage only: GET api.minimax.io/v1/token_plan/remains .base_resp.status_code null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/263 minimax-coding-plan, legacy coding plan percentage only: GET api.minimax.io/v1/api/openplatform/coding_plan/remains null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/264 minimax-coding-plan, legacy coding plan percentage only: GET api.minimax.io/v1/api/openplatform/coding_plan/remains .model_remains[0].current_interval_total_count gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/265 minimax-coding-plan, legacy coding plan percentage only: GET api.minimax.io/v1/api/openplatform/coding_plan/remains .model_remains[0].end_time "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/266 minimax-cn-coding-plan, token plan meters with weekly window: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/267 minimax-cn-coding-plan, token plan meters with weekly window: GET api.minimaxi.com/v1/token_plan/remains status 404` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/268 minimax-cn-coding-plan, token plan meters with weekly window: GET api.minimaxi.com/v1/token_plan/remains .model_remains null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/269 minimax-cn-coding-plan, token plan meters with weekly window: GET api.minimaxi.com/v1/token_plan/remains .model_remains[0].current_interval_status null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/270 minimax-cn-coding-plan, token plan meters with weekly window: GET api.minimaxi.com/v1/token_plan/remains .model_remains[0].current_weekly_usage_count 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/271 minimax-cn-coding-plan, legacy coding plan fallback counted usage: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/272 minimax-cn-coding-plan, legacy coding plan fallback counted usage: GET api.minimaxi.com/v1/token_plan/remains status 401` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/273 minimax-cn-coding-plan, legacy coding plan fallback counted usage: GET api.minimaxi.com/v1/token_plan/remains .base_resp.status_msg "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/274 minimax-cn-coding-plan, legacy coding plan fallback counted usage: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .base_resp.status_msg gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/275 minimax-cn-coding-plan, legacy coding plan fallback counted usage: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .model_remains[0].current_interval_status gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/276 minimax-cn-coding-plan, legacy coding plan fallback counted usage: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .model_remains[0].current_weekly_usage_count 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/277 minimax-cn-coding-plan, legacy coding plan percentage only: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/278 minimax-cn-coding-plan, legacy coding plan percentage only: GET api.minimaxi.com/v1/token_plan/remains status 503` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/279 minimax-cn-coding-plan, legacy coding plan percentage only: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/280 minimax-cn-coding-plan, legacy coding plan percentage only: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .base_resp.status_msg 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/281 minimax-cn-coding-plan, legacy coding plan percentage only: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .model_remains[0].current_interval_remaining_percent "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/282 minimax-cn-coding-plan, legacy coding plan percentage only: GET www.minimaxi.com/v1/api/openplatform/coding_plan/remains .model_remains[0].current_weekly_remaining_percent 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/283 ollama-cloud, monthly credit pool and purchased credits: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/284 ollama-cloud, monthly credit pool and purchased credits: GET ollama.com/api/balance .included {}` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/285 ollama-cloud, monthly credit pool and purchased credits: GET ollama.com/api/balance .purchased {}` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/286 ollama-cloud, monthly credit pool and purchased credits: POST ollama.com/api/me .Plan "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/287 ollama-cloud, legacy session and weekly percent limits: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/288 ollama-cloud, legacy session and weekly percent limits: GET ollama.com/api/balance .included.session.remaining_percent null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/289 ollama-cloud, legacy session and weekly percent limits: GET ollama.com/api/balance .purchased.balance_usd "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/290 ollama-cloud, monthly pool with string amounts: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/291 ollama-cloud, monthly pool with string amounts: GET ollama.com/api/balance status 204` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/292 ollama-cloud, monthly pool with string amounts: GET ollama.com/api/balance .included.balance_usd 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/293 ollama-cloud, monthly pool with string amounts: POST ollama.com/api/me status 402` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/294 wafer, five hour included request window: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/295 wafer, five hour included request window: GET pass.wafer.ai/v1/inference/quota status 500` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/296 wafer, five hour included request window: GET pass.wafer.ai/v1/inference/quota .current_period_used_percent gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/297 wafer, window with overage requests: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/298 wafer, window with overage requests: GET pass.wafer.ai/v1/inference/quota status 408` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/299 wafer, window with overage requests: GET pass.wafer.ai/v1/inference/quota .overage_request_count 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/300 opencode-go, console go meters and billing balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/301 opencode-go, console go meters and billing balance: GET opencode.ai/console/api/go/status status 403` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/302 opencode-go, console go meters and billing balance: GET opencode.ai/console/api/go/status .access.meters.fiveHour []` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/303 opencode-go, console go meters and billing balance: GET opencode.ai/console/api/go/status .access.meters.week.limitMicroCents 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/304 opencode-go, console go meters and billing balance: GET opencode.ai/console/api/billing/status status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/305 opencode-go, console go-plus partial meters with zero balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/306 opencode-go, console go-plus partial meters with zero balance: GET opencode.ai/console/api/go/status status 408` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/307 opencode-go, console go-plus partial meters with zero balance: GET opencode.ai/console/api/go/status .access.meters.fiveHour.resetsAt null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/308 opencode-go, console go-plus partial meters with zero balance: GET opencode.ai/console/api/go/status .access.meters.week.usedMicroCents gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/309 opencode-go, console go-plus partial meters with zero balance: GET opencode.ai/console/api/billing/status status 402` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/310 opencode-go, console go-teams without balance amount: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/311 opencode-go, console go-teams without balance amount: GET opencode.ai/console/api/go/status status 500` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/312 opencode-go, console go-teams without balance amount: GET opencode.ai/console/api/go/status .access.meters.fiveHour.resetsAt 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/313 opencode-go, console go-teams without balance amount: GET opencode.ai/console/api/go/status .access.meters.week.usedMicroCents ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/314 opencode-go, console go-teams without balance amount: GET opencode.ai/console/api/billing/status status 404` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/315 opencode-go, api key usage endpoint fallback: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/316 opencode-go, api key usage endpoint fallback: GET opencode.ai/console/api/go/status a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/317 opencode-go, api key usage endpoint fallback: GET opencode.ai/console/api/billing/status a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/318 opencode-go, api key usage endpoint fallback: GET opencode.ai/zen/go/v1/usage .usage.rolling.percent ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/319 opencode-go, api key usage endpoint fallback: GET opencode.ai/zen/go/v1/usage .usage.monthly.percent "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/320 opencode, console model usage and service account budgets: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/321 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=24h&page=1&pageSize=50 .items[0].model gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/322 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=24h&page=1&pageSize=50 .items[1].provider "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/323 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=24h&page=1&pageSize=50 .pageInfo.total "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/324 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=7d&page=1&pageSize=50 .items {}` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/325 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=7d&page=1&pageSize=50 .pageInfo.page "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/326 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 status 503` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/327 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 .items[0].totalRequests 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/328 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 .items[2].model 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/329 opencode, console model usage and service account budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 .pageInfo.pageSize 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/330 opencode, console model usage and service account budgets: GET opencode.ai/console/api/budgets/service-accounts/status a list` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/331 opencode, console model usage and service account budgets: GET opencode.ai/console/api/budgets/service-accounts/status [0].spentMicroCents gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/332 opencode, console model usage and service account budgets: GET opencode.ai/console/api/budgets/service-accounts/status [1].serviceAccountId 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/333 opencode, console model usage and service account budgets: GET opencode.ai/console/api/budgets/service-accounts/status [1] null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/334 opencode, zero request counts and empty budgets: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/335 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=24h&page=1&pageSize=50 .items[0].model 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/336 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=24h&page=1&pageSize=50 .pageInfo.pageSize 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/337 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=7d&page=1&pageSize=50 a string` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/338 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=7d&page=1&pageSize=50 .pageInfo.page gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/339 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 status 403` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/340 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 .items[0].provider 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/341 opencode, zero request counts and empty budgets: GET opencode.ai/console/api/usage/models?range=30d&page=1&pageSize=50 .pageInfo.total 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/342 neuralwatt, subscription and credits balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/343 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/344 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .balance.credits_remaining_usd 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/345 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .usage.lifetime.cost_usd "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/346 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .usage.current_month.tokens null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/347 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .subscription []` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/348 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .subscription.current_period_end "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/349 neuralwatt, subscription and credits balance: GET api.neuralwatt.com/v1/quota .subscription.kwh_reset_date "x"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/350 neuralwatt, subscription in overage without plan name: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/351 neuralwatt, subscription in overage without plan name: GET api.neuralwatt.com/v1/quota status 429` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/352 neuralwatt, subscription in overage without plan name: GET api.neuralwatt.com/v1/quota .subscription.plan 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/353 neuralwatt, subscription in overage without plan name: GET api.neuralwatt.com/v1/quota .subscription.in_overage ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/354 neuralwatt, subscription with monthly allowance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/355 neuralwatt, subscription with monthly allowance: GET api.neuralwatt.com/v1/quota a redirect` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/356 neuralwatt, subscription with monthly allowance: GET api.neuralwatt.com/v1/quota .subscription.status null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/357 neuralwatt, subscription with monthly allowance: GET api.neuralwatt.com/v1/quota .subscription.in_overage "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/358 neuralwatt, subscription with monthly allowance: GET api.neuralwatt.com/v1/quota .key.allowance.spent_usd null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/359 neuralwatt, weekly allowance with subscription null: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/360 neuralwatt, weekly allowance with subscription null: GET api.neuralwatt.com/v1/quota not JSON` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/361 neuralwatt, weekly allowance with subscription null: GET api.neuralwatt.com/v1/quota .key.name 99.995` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/362 neuralwatt, weekly allowance with subscription null: GET api.neuralwatt.com/v1/quota .key.allowance.reset_at gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/363 neuralwatt, blocked daily allowance and credits only fallback: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/364 neuralwatt, blocked daily allowance and credits only fallback: GET api.neuralwatt.com/v1/quota .balance.credits_remaining_usd "12.5"` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/365 neuralwatt, blocked daily allowance and credits only fallback: GET api.neuralwatt.com/v1/quota .key.allowance.period ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/366 neuralwatt, credits balance only: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/367 neuralwatt, credits balance only: GET api.neuralwatt.com/v1/quota status 500` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/368 neuralwatt, credits balance only: GET api.neuralwatt.com/v1/quota .key.name gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/369 kilo, numeric balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/370 kilo, numeric balance: GET api.kilo.ai/api/profile/balance an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/371 kilo, string balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/372 kilo, string balance: GET api.kilo.ai/api/profile/balance .balance 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/373 zenmux, documented payg balance: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/374 zenmux, documented payg balance: GET zenmux.ai/api/v1/management/payg/balance .data gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/375 zenmux, string total credits: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/376 zenmux, string total credits: GET zenmux.ai/api/v1/management/payg/balance status 201` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/377 zenmux, string total credits: GET zenmux.ai/api/v1/management/payg/balance .data.currency ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/378 xai, minimal protobuf fixed32 used percent: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/379 xai, framed grpc-web with trailer and reset time: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/380 xai, framed usage period only with zero percent: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/381 xai, framed usage period only with zero percent: POST grok.com/grok_api_v2.GrokBuildBilling/GetGrokCreditsConfig a refusal by access` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/382 mistral, pro plan euro vibe and api budgets: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/383 mistral, pro plan euro vibe and api budgets: GET api.mistral.ai/v1/billing/budget .vibe_budget {}` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/384 mistral, pro plan euro vibe and api budgets: GET api.mistral.ai/v1/billing/budget .vibe_budget.payg_enabled 0.30000000000000004` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/385 mistral, pro plan euro vibe and api budgets: GET api.mistral.ai/v1/billing/subscription status 400` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/386 mistral, pro plan euro vibe and api budgets: GET api.mistral.ai/v1/billing/subscription .vibe_payg_enabled gone` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/387 mistral, team plan usd vibe budget over limit payg: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/388 mistral, team plan usd vibe budget over limit payg: GET api.mistral.ai/v1/billing/budget a string` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/389 mistral, team plan usd vibe budget over limit payg: GET api.mistral.ai/v1/billing/budget .api_budget 0` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/390 mistral, team plan usd vibe budget over limit payg: GET api.mistral.ai/v1/billing/subscription .payg_enabled null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/391 mistral, free plan usd api budget only: good` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/392 mistral, free plan usd api budget only: GET api.mistral.ai/v1/billing/budget an empty object` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/393 mistral, free plan usd api budget only: GET api.mistral.ai/v1/billing/budget .api_budget.reset_at null` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `providers/394 mistral, free plan usd api budget only: GET api.mistral.ai/v1/billing/subscription .vibe_payg_enabled ""` | providers/quota answers | server/parity_quota_tests.blood: subscribed used over included; domains/ocquota/provider tests |
| `names/0 names: tunnel ngrok, 200` | names | existing server quota/push tests |
| `names/1 names: tunnel ngrok, 404` | names | existing server quota/push tests |
| `names/2 names: tunnel ngrok, 503` | names | existing server quota/push tests |
| `names/3 names: tunnel ngrok, nothing` | names | existing server quota/push tests |
| `names/4 names: tunnel cloudflare, 200` | names | existing server quota/push tests |
| `names/5 names: tunnel cloudflare, 404` | names | existing server quota/push tests |
| `names/6 names: tunnel cloudflare, 503` | names | existing server quota/push tests |
| `names/7 names: tunnel cloudflare, nothing` | names | existing server quota/push tests |
| `names/8 names: sign-in back to localhost/health` | names | existing server quota/push tests |
| `names/9 names: sign-in back to localhost/api/nothing-here` | names | existing server quota/push tests |
| `names/10 names: sign-in back to 127.0.0.1/health` | names | existing server quota/push tests |
| `names/11 names: sign-in back to 127.0.0.1/api/nothing-here` | names | existing server quota/push tests |
| `walks/0 walks: github, the text` | walks | existing server quota/push tests |
| `walks/1 walks: github, the files` | walks | existing server quota/push tests |
| `walks/2 walks: github, another context` | walks | existing server quota/push tests |
| `walks/3 walks: github, 401` | walks | existing server quota/push tests |
| `walks/4 walks: github, 403` | walks | existing server quota/push tests |
| `walks/5 walks: github, 404` | walks | existing server quota/push tests |
| `walks/6 walks: github, 500` | walks | existing server quota/push tests |
| `walks/7 walks: github, not a diff` | walks | existing server quota/push tests |
| `walks/8 walks: github, empty` | walks | existing server quota/push tests |
| `walks/9 walks: gitlab, the text` | walks | existing server quota/push tests |
| `walks/10 walks: gitlab, the files` | walks | existing server quota/push tests |
| `walks/11 walks: gitlab, another context` | walks | existing server quota/push tests |
| `walks/12 walks: gitlab, 401` | walks | existing server quota/push tests |
| `walks/13 walks: gitlab, 403` | walks | existing server quota/push tests |
| `walks/14 walks: gitlab, 404` | walks | existing server quota/push tests |
| `walks/15 walks: gitlab, 500` | walks | existing server quota/push tests |
| `walks/16 walks: gitlab, not a diff` | walks | existing server quota/push tests |
| `walks/17 walks: gitlab, empty` | walks | existing server quota/push tests |
| `walks/18 walks: gitea, the text` | walks | existing server quota/push tests |
| `walks/19 walks: gitea, the files` | walks | existing server quota/push tests |
| `walks/20 walks: gitea, another context` | walks | existing server quota/push tests |
| `walks/21 walks: gitea, 401` | walks | existing server quota/push tests |
| `walks/22 walks: gitea, 403` | walks | existing server quota/push tests |
| `walks/23 walks: gitea, 404` | walks | existing server quota/push tests |
| `walks/24 walks: gitea, 500` | walks | existing server quota/push tests |
| `walks/25 walks: gitea, not a diff` | walks | existing server quota/push tests |
| `walks/26 walks: gitea, empty` | walks | existing server quota/push tests |
| `walks/27 walks: forgejo, the text` | walks | existing server quota/push tests |
| `walks/28 walks: forgejo, the files` | walks | existing server quota/push tests |
| `walks/29 walks: forgejo, another context` | walks | existing server quota/push tests |
| `walks/30 walks: forgejo, 401` | walks | existing server quota/push tests |
| `walks/31 walks: forgejo, 403` | walks | existing server quota/push tests |
| `walks/32 walks: forgejo, 404` | walks | existing server quota/push tests |
| `walks/33 walks: forgejo, 500` | walks | existing server quota/push tests |
| `walks/34 walks: forgejo, not a diff` | walks | existing server quota/push tests |
| `walks/35 walks: forgejo, empty` | walks | existing server quota/push tests |
| `walks/36 walks: gerrit, the text` | walks | existing server quota/push tests |
| `walks/37 walks: gerrit, the files` | walks | existing server quota/push tests |
| `walks/38 walks: gerrit, another context` | walks | existing server quota/push tests |
| `walks/39 walks: gerrit, 401` | walks | existing server quota/push tests |
| `walks/40 walks: gerrit, 403` | walks | existing server quota/push tests |
| `walks/41 walks: gerrit, 404` | walks | existing server quota/push tests |
| `walks/42 walks: gerrit, 500` | walks | existing server quota/push tests |
| `walks/43 walks: gerrit, not a diff` | walks | existing server quota/push tests |
| `walks/44 walks: gerrit, empty` | walks | existing server quota/push tests |

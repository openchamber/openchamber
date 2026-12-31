import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const origin = 'https://forge.example';
const report = [];
for (const name of ['GitLab', 'Gitea', 'Gerrit']) {
  const api = await load(`${name.toLowerCase()}/repo`);
  const parse = api[`parse${name}RemoteUrl`];
  const resolveProjects = api[`resolve${name}${name === 'Gitea' ? 'Repos' : 'Projects'}FromDirectory`];
  for (const raw of ['git@FORGE.example:org/app.git', 'https://forge.example/a/group/repo.git', 'ssh://alias/org/app',
    'https://forge.example/project', 'ssh://forge.example:29418/p/fix.git', 'git+ssh://forge.example/team/tool.git',
    'https://forge.example/team%2Ftool.git', 'https://forge.example/org/app?x=1', 'git@forge.example:foo/../x',
    'https://user@forge.example/org/app', '', 'file:///org/app', 'https://forge.example/org/%XX']) {
    try { report.push(parse(raw, origin, { sshHosts: new Set(['ssh://alias/org/app']) })); }
    catch (error) { report.push(error.name); }
    if (name === 'GitLab') report.push(api.parseGitLabSshProjectPath(raw));
  }
  const remotes = [
    { name: 'origin', pushUrl: 'ssh://invalid/o/p', fetchUrl: `${origin}/org/app.git` },
    { name: 'upstream', pushUrl: '', fetchUrl: 'git@forge.example:Org/App.git' },
    { name: 'fork', pushUrl: '', fetchUrl: 'git@alias:me/app' },
  ];
  const deps = {
    getStatus: async (...args) => { report.push(args); return { current: 'dev', tracking: 'fork/main' }; },
    getRemotes: async () => remotes,
    sshHostReaches: async (...args) => { report.push(args); return args[0] === 'alias'; },
  };
  report.push(await resolveProjects('/project', origin, undefined, deps));
  report.push(await resolveProjects('/project', origin, 'origin', { ...deps, exactRemote: true }));
  if (name === 'GitLab') report.push(api.rankGitLabRemotes(remotes, ' upstream ', 'fork/dev'));
}
const ssh = await load('gitlab/ssh-address');
const session = {};
const result = {};
const resolver = ssh.projectResolverFor(session, async (...args) => { report.push(args); return result; });
assert.equal(ssh.rememberSessionSshUrl(session, 'ssh://other:22'), session);
assert.equal(await resolver('/project', origin, 'origin', { sshUrl: 'unused' }), result);
const auth = ssh.gitlabSshAddressAuth({ setSshUrl: async (...args) => report.push(args) });
assert(Object.isFrozen(auth));
await assert.rejects(auth.setSshUrl({ instance: origin, sshUrl: 'https://not-ssh.example' }),
  error => error.sourceControlResponse.body.code === 'INVALID_SSH_URL');
console.log(JSON.stringify(report));

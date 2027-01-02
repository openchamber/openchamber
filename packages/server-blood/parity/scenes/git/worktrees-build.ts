import type { Json, Step } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, put, del, sh } = repoSteps('{{repo}}');
const waitReady = (directory: string): Step => ({
  method: 'GET', path: '/api/git/worktrees/bootstrap-status', query: { directory },
  until: { field: 'status', in: ['ready'] },
});
const waitFailed = (directory: string): Step => ({
  method: 'GET', path: '/api/git/worktrees/bootstrap-status', query: { directory },
  until: { field: 'status', in: ['failed'] },
});
let createSerial = 0;
const createWt = (body: Json, keep: Record<string, string> = { wt: 'path', wtName: 'name' }, wait = 2.5): Step[] => {
  const name = `create-${++createSerial}`;
  return [
    { method: 'POST', path: '/api/git/worktrees', query: { directory: '{{repo}}' }, body, start: name },
    sh(`sleep ${wait}`),
    { join: name, keep },
  ];
};

const CLEAN_PROVENANCE = `node -e '
const fs=require("fs"),crypto=require("crypto"),cp=require("child_process"),path=require("path");
const root=process.argv[1], repo=path.join(root,"repo");
const sha=(s)=>crypto.createHash("sha256").update(s).digest("base64url");
const common=fs.realpathSync(cp.execFileSync("git",["-C",repo,"rev-parse","--path-format=absolute","--git-common-dir"]).toString().trim());
for (const file of ["/p/data/git-contributor-provenance.json","/p/data/git-contributor-provenance.json.lock","/p/data/repository-identities/"+sha(common)+".json"]) { try { fs.rmSync(file,{force:true}); } catch {} }
' "{{root}}"`;

export { CLEAN_PROVENANCE, createWt, del, get, post, put, sh, waitFailed, waitReady };

// The daily check of source control and trackers. Everything that is not a broken answer of a service, and
// every twelfth of those: they go through the same few rules, and all of them take half an hour.
import type { Scene } from '../scenes.ts';
import activity from './scm-activity.ts';
import hosts from './scm-ext-hosts.ts';
import trackers from './scm-ext-trackers.ts';
import enterprise from './scm-enterprise.ts';
import follow from './scm-follow.ts';
import gerrit from './scm-gerrit.ts';
import gitea from './scm-gitea.ts';
import github from './scm-github.ts';
import gitlab from './scm-gitlab.ts';
import linear from './scm-linear.ts';
import shared from './scm-shared.ts';
import uploads from './scm-uploads.ts';
import worktree from './scm-worktree.ts';

const thin = (list: Scene[]) => { let broken = 0; return list.filter((scene) => !/, (GET|POST|PUT|PATCH|DELETE) (https?:|\/)|: (no answer|limited|\d{3})$/.test(scene.name) || (broken += 1) % 12 === 0); };
export default [...shared, ...linear, ...trackers, ...hosts, ...follow, ...worktree, ...enterprise, ...activity, ...uploads, ...thin(gerrit), ...thin(gitlab), ...thin(gitea), ...thin(github)];

import { descriptor } from '../../descriptor.js';
import { isGitHubEnterpriseCloudHost } from './api-host.js';

function normalize(raw?: string) {
  const host = String(raw).trim().toLowerCase().replace(/\.$/, '');
  if (!host) return '';
  const parsed = URL.parse(host.includes('://') ? host : `https://${host}`);
  if (!parsed || parsed.protocol !== 'https:' || parsed.port || parsed.username || parsed.password ||
    parsed.search || parsed.hash || (parsed.pathname && parsed.pathname !== '/')) {
    throw new Error('GitHub instance must be an HTTPS origin');
  }
  return parsed.hostname.toLowerCase().replace(/\.$/, '');
}

const origin = (host: string) => new URL(`https://${host}`);
const managedHttpsInstances = (host: string) => host === 'github.com' || isGitHubEnterpriseCloudHost(host);
const noReplyEmail = (user?: { login?: string; id?: string | number } | null) =>
  user?.login && Number.isInteger(user.id) ? `${user.id}+${user.login}@users.noreply.github.com` : null;

export const githubDescriptor = descriptor({
  "id": "github",
  "label": "GitHub",
  "terminology": {
    "changeRequest": "pullRequest",
    "ci": "checks",
  },
  "referencePrefix": {
    "changeRequest": "#",
    "issue": "#",
  },
  "iconId": "github",
  "instance": {
    "form": "host",
    "defaultInstances": ["github.com"],
    normalize,
    origin,
  },
  "repositoryPath": "owner/name",
  "capabilities": {
    "projects": true,
    "issues": true,
    "changeRequests": true,
    "draftChangeRequests": true,
    "draftConversion": true,
    "merge": {
      "methods": ["merge", "squash", "rebase"],
    },
    "ci": true,
    "comments": true,
    "commentEdit": true,
    "reviews": true,
    "state": true,
    "labels": true,
    "reviewers": true,
    "reviewThreads": {
      "start": false,
      "reply": true,
      "resolve": true,
    },
    "reviewDismiss": "others",
    "reviewDrafts": {
      "fileComments": true,
    },
    "uploads": true,
    "stacks": true,
    "changeRequestPatch": true,
    "liveSummaries": true,
    "referencePicker": true,
    "multipleAccounts": true,
    "discussions": true,
  },
  "authMethods": {
    "device": true,
    "pat": true,
    "cli": {
      "tool": "gh",
    },
  },
  "transport": {
    "httpsUsername": {
      "kind": "fixed",
      "value": "x-access-token",
    },
    managedHttpsInstances,
    "appendDotGitToHttpsClone": false,
  },
  "urls": {
    "thread": {
      "hosts": ["github.com"],
      "pattern": /^\/([^/]+)\/([^/]+)\/(pull|issues|discussions)\/(\d+)(?:\/|$)/,
    },
  },
  "trackedItems": {
    "nestedOwners": false,
    "defaultInstance": "github.com",
    "batchLimit": 100,
  },
  "limits": {
    "commentMaxLength": 65536,
    "reviewerId": /^[^\0\r\n]{1,256}$/,
    "labelsMax": 100,
    "reviewersMax": 50,
  },
  "identity": {
    noReplyEmail,
  },
  "settings": [{
    "key": "instance",
    "type": "instance-url",
    "secret": false,
    "scope": "instance",
  }, {
    "key": "token",
    "type": "personal-access-token",
    "secret": true,
    "scope": "instance",
  }],
  "instances": {
    "legacyFlow": {
      "instance": "github.com",
      "kind": "github-com-device",
    },
  },
  "presentation": {
    "sharedNumberSpace": true,
    "abbreviation": "PR",
    "promptNoun": "pull request",
    "icon": {
      "sprite": "github",
      "filledSprite": "github-fill",
    },
    "instances": {
      "multiple": true,
      "allowLoopbackHttp": false,
      "allowPort": false,
      "reserved": ["github.com"],
      "placeholder": "https://github.example.com",
    },
    "cliTransport": true,
    "token": {
      "scopes": ["repo", "read:org", "workflow", "read:user", "user:email"],
      "createPath": "/settings/tokens",
    },
    "urls": {
      "changeRequest": ["/{owner}/{repo}/pull/{number}"],
      "issue": ["/{owner}/{repo}/issues/{number}"],
      "discussion": ["/{owner}/{repo}/discussions/{number}"],
      "commit": ["/{owner}/{repo}/commit/{sha}"],
      "user": ["/{user}"],
    },
    "features": {
      "referenceSearch": true,
      "referenceDetail": true,
      "listStatuses": true,
      "referencesAcross": true,
      "startThread": false,
      "authorCanReview": false,
      "projectUploads": true,
      "absoluteProjectUploads": true,
      "issueCloseReason": true,
      "issueAssignees": true,
      "issueCloseReasonWrite": true,
      "issueEdit": true,
      "baseChange": true,
      "updateBranch": true,
      "rebase": true,
      "changeRequestEdit": true,
      "commentEdit": true,
      "advancedSearch": true,
      "reviewDrafts": true,
      "reviewDraftFileComments": true,
      "changeRequestTemplates": [],
    },
  },
  "routeAliases": {
    "authAliasPrefix": "/api/github",
    "retiredGet": ["/pr/status", "/repo/upstream", "/repo/branches", "/issues/list", "/issues/get", "/issues/comments", "/pulls/list", "/pulls/context"],
    "retiredPost": ["/pr/create", "/pr/update", "/pr/merge", "/pr/ready"],
    "extraAuthAliases": {
      "/auth/gh-cli": "/auth/cli",
    },
  },
});

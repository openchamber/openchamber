import { descriptor } from '../../descriptor.js';
import { normalizeGiteaInstance as normalize } from './instance.js';

const origin = (instance: string) => new URL(instance);

export const giteaDescriptor = descriptor({
  "id": "gitea",
  "label": "Gitea",
  "terminology": {
    "changeRequest": "pullRequest",
    "ci": "checks",
  },
  "referencePrefix": {
    "changeRequest": "#",
    "issue": "#",
  },
  "iconId": "gitea",
  "instance": {
    "form": "origin",
    "defaultInstances": [],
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
      "reply": false,
      "resolve": false,
    },
    "reviewDismiss": "others",
    "reviewUndismiss": true,
    "reviewDrafts": {
      "fileComments": false,
    },
    "uploads": false,
    "stacks": false,
    "changeRequestPatch": true,
    "liveSummaries": true,
    "referencePicker": true,
    "multipleAccounts": true,
  },
  "authMethods": {
    "device": false,
    "pat": true,
    "cli": {
      "tool": "gt",
    },
  },
  "transport": {
    "httpsUsername": {
      "kind": "login",
    },
    "managedHttpsInstances": "any",
    "appendDotGitToHttpsClone": false,
  },
  "urls": {
    "thread": {
      "hosts": "any",
      "pattern": /^(\/[^/]+\/[^/]+\/(?:pulls|issues)\/\d+)(?:\/|$)/,
    },
  },
  "trackedItems": {
    "nestedOwners": false,
    "defaultInstance": null,
    "batchLimit": 50,
  },
  "limits": {
    "commentMaxLength": 65536,
    "reviewerId": /^\d+$/,
    "labelsMax": 100,
    "reviewersMax": 50,
  },
  "identity": {
    "noReplyEmail": null,
  },
  "settings": [{
    "key": "instance",
    "type": "instance-url",
    "secret": false,
    "scope": "instance",
  }, {
    "key": "sshUrl",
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
    "legacyFlow": null,
  },
  "presentation": {
    "sharedNumberSpace": true,
    "abbreviation": "PR",
    "promptNoun": "pull request",
    "icon": {
      "path": "M2 6h15v5.5a6.5 6.5 0 0 1-6.5 6.5h-2A6.5 6.5 0 0 1 2 11.5zM17 7h2.5a3.5 3.5 0 0 1 0 7H17v-2h2.5a1.5 1.5 0 0 0 0-3H17zM3 20h13v1.5H3z",
    },
    "instances": {
      "multiple": true,
      "allowLoopbackHttp": true,
      "allowPort": true,
      "reserved": [],
      "placeholder": "https://gitea.example.com",
    },
    "cliTransport": false,
    "token": {
      "scopes": ["write:repository", "write:issue", "read:user"],
      "createPath": "/user/settings/applications",
    },
    "urls": {
      "changeRequest": ["/{owner}/{repo}/pulls/{number}"],
      "issue": ["/{owner}/{repo}/issues/{number}"],
      "commit": ["/{owner}/{repo}/commit/{sha}"],
      "user": ["/{user}"],
    },
    "features": {
      "referenceSearch": false,
      "referenceDetail": false,
      "listStatuses": false,
      "referencesAcross": true,
      "startThread": false,
      "reviewDrafts": true,
      "reviewDraftFileComments": false,
      "authorCanReview": false,
      "projectUploads": false,
      "issueCloseReason": false,
      "issueAssignees": true,
      "issueEdit": true,
      "baseChange": true,
      "updateBranch": true,
      "rebase": false,
      "changeRequestEdit": true,
      "commentEdit": true,
      "changeRequestTemplates": [".gitea/pull_request_template.md", ".gitea/PULL_REQUEST_TEMPLATE.md", ".github/pull_request_template.md"],
    },
  },
});

import { descriptor } from '../../descriptor.js';
import { normalizeOriginInstance } from '../source-control/origin-instance.js';

const normalize = (value?: string) => normalizeOriginInstance(value, { label: 'GitLab', privateHttp: true });
const origin = (instance: string) => new URL(instance);

export const gitlabDescriptor = descriptor({
  "id": "gitlab",
  "label": "GitLab",
  "terminology": {
    "changeRequest": "mergeRequest",
    "ci": "pipeline",
  },
  "referencePrefix": {
    "changeRequest": "!",
    "issue": "#",
  },
  "iconId": "gitlab",
  "instance": {
    "form": "origin",
    "defaultInstances": ["https://gitlab.com"],
    normalize,
    origin,
  },
  "repositoryPath": "namespace/name",
  "capabilities": {
    "projects": true,
    "issues": true,
    "changeRequests": true,
    "draftChangeRequests": true,
    "draftConversion": true,
    "merge": {
      "methods": ["merge", "squash"],
    },
    "ci": true,
    "comments": true,
    "commentEdit": true,
    "reviews": true,
    "state": true,
    "labels": true,
    "reviewers": true,
    "reviewThreads": {
      "start": true,
      "reply": true,
      "resolve": true,
    },
    "reviewDismiss": "own",
    "reviewDrafts": {
      "fileComments": true,
    },
    "uploads": true,
    "stacks": true,
    "changeRequestPatch": true,
    "liveSummaries": true,
    "referencePicker": false,
    "multipleAccounts": true,
  },
  "authMethods": {
    "device": true,
    "pat": true,
    "cli": {
      "tool": "glab",
    },
  },
  "transport": {
    "httpsUsername": {
      "kind": "fixed",
      "value": "oauth2",
    },
    "managedHttpsInstances": "any",
    "appendDotGitToHttpsClone": true,
  },
  "urls": {
    "thread": {
      "hosts": "any",
      "pattern": /^(\/.+\/-\/(?:merge_requests|issues|work_items)\/\d+)(?:\/|$)/,
    },
  },
  "trackedItems": {
    "nestedOwners": true,
    "defaultInstance": null,
    "batchLimit": 50,
  },
  "limits": {
    "commentMaxLength": 1000000,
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
    "sharedNumberSpace": false,
    "abbreviation": "MR",
    "promptNoun": "merge request",
    "icon": {
      "sprite": "gitlab",
    },
    "instances": {
      "multiple": true,
      "allowLoopbackHttp": true,
      "allowPort": true,
      "reserved": [],
      "placeholder": "https://gitlab.example.com",
    },
    "cliTransport": false,
    "token": {
      "scopes": ["api"],
      "createPath": "/-/user_settings/personal_access_tokens",
    },
    "urls": {
      "changeRequest": ["/{namespace+}/{repo}/-/merge_requests/{number}"],
      "issue": ["/{namespace+}/{repo}/-/issues/{number}", "/{namespace+}/{repo}/-/work_items/{number}"],
      "commit": ["/{namespace+}/{repo}/-/commit/{sha}"],
      "user": ["/{user}"],
    },
    "features": {
      "referenceSearch": false,
      "referenceDetail": false,
      "listStatuses": false,
      "referencesAcross": false,
      "startThread": true,
      "reviewDrafts": true,
      "reviewDraftFileComments": true,
      "authorCanReview": true,
      "projectUploads": true,
      "issueCloseReason": false,
      "issueAssignees": true,
      "issueEdit": true,
      "baseChange": true,
      "updateBranch": false,
      "rebase": true,
      "changeRequestEdit": true,
      "commentEdit": true,
      "changeRequestTemplates": [".gitlab/merge_request_templates/Default.md"],
    },
  },
});

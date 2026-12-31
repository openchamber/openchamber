import { descriptor } from '../../descriptor.js';
import { normalizeGerritInstance as normalize } from './instance.js';

const origin = (instance: string) => new URL(instance);
function projectPathOfRemote({ protocol, path }: { protocol: string; path: string }) {
  const relative = path.replace(/^\/+/, '').replace(/\.git$/i, '');
  return protocol === 'http' || protocol === 'https' ? relative.replace(/^a\//, '') : relative;
}

export const gerritDescriptor = descriptor({
  "id": "gerrit",
  "label": "Gerrit",
  "terminology": {
    "changeRequest": "change",
    "ci": "checks",
  },
  "referencePrefix": {
    "changeRequest": "#",
    "issue": "#",
  },
  "iconId": "gerrit",
  "instance": {
    "form": "origin",
    "defaultInstances": [],
    normalize,
    origin,
  },
  "repositoryPath": "path",
  projectPathOfRemote,
  "capabilities": {
    "projects": true,
    "issues": false,
    "changeRequests": true,
    "draftChangeRequests": true,
    "draftConversion": true,
    "merge": {
      "methods": ["submit"],
    },
    "ci": false,
    "comments": true,
    "commentEdit": false,
    "reviews": true,
    "reviewModel": "votes",
    "revisions": true,
    "createVia": "push",
    "state": true,
    "labels": false,
    "reviewers": true,
    "reviewThreads": {
      "start": false,
      "reply": true,
      "resolve": false,
    },
    "reviewDrafts": {
      "fileComments": true,
    },
    "uploads": false,
    "stacks": true,
    "changeRequestPatch": true,
    "liveSummaries": true,
    "referencePicker": false,
    "multipleAccounts": true,
  },
  "authMethods": {
    "device": false,
    "pat": true,
    "cli": false,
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
      "pattern": /^(\/c\/[^+]+\/\+\/\d+)(?:\/|$)/,
    },
  },
  "trackedItems": {
    "nestedOwners": true,
    "defaultInstance": null,
    "batchLimit": 50,
  },
  "limits": {
    "commentMaxLength": 16384,
    "reviewerId": /^\d+$/,
    "labelsMax": 0,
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
    "key": "username",
    "type": "username",
    "secret": false,
    "scope": "instance",
  }, {
    "key": "token",
    "type": "http-password",
    "secret": true,
    "scope": "instance",
  }],
  "instances": {
    "legacyFlow": null,
  },
  "presentation": {
    "sharedNumberSpace": true,
    "abbreviation": "CL",
    "promptNoun": "change",
    "icon": {
      "path": "M5 2H13A3 3 0 0 1 16 5V6.5H14V5A1 1 0 0 0 13 4H5A1 1 0 0 0 4 5V13A1 1 0 0 0 5 14H6.5V16H5A3 3 0 0 1 2 13V5A3 3 0 0 1 5 2ZM11 8H19A3 3 0 0 1 22 11V19A3 3 0 0 1 19 22H11A3 3 0 0 1 8 19V11A3 3 0 0 1 11 8ZM11 10A1 1 0 0 0 10 11V19A1 1 0 0 0 11 20H19A1 1 0 0 0 20 19V11A1 1 0 0 0 19 10ZM12 12.25H18V13.75H12ZM14.25 15H15.75V16.25H17V17.75H15.75V19H14.25V17.75H13V16.25H14.25Z",
    },
    "instances": {
      "multiple": true,
      "allowLoopbackHttp": true,
      "allowPort": true,
      "reserved": [],
      "placeholder": "https://gerrit.example.com",
    },
    "cliTransport": false,
    "token": {
      "scopes": [],
      "createPath": "/settings/#HTTPCredentials",
    },
    "urls": {
      "changeRequest": ["/c/{project+}/+/{number}"],
      "issue": [],
    },
    "features": {
      "referenceSearch": false,
      "referenceDetail": false,
      "listStatuses": false,
      "referencesAcross": false,
      "startThread": false,
      "reviewDrafts": true,
      "reviewDraftFileComments": true,
      "authorCanReview": true,
      "projectUploads": false,
      "issueCloseReason": false,
      "commentEdit": false,
      "changeRequestTemplates": [],
      "branchHeads": false,
      "submitRequirements": true,
    },
  },
});

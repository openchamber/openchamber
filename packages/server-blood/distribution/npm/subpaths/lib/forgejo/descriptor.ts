import { descriptor } from '../../descriptor.js';
import { giteaDescriptor } from '../gitea/descriptor.js';
import { normalizeOriginInstance } from '../source-control/origin-instance.js';

const normalize = (value?: string) => normalizeOriginInstance(value, { label: 'Forgejo', privateHttp: true });
const origin = giteaDescriptor.instance.origin;

export const forgejoDescriptor = descriptor({
  "id": "forgejo",
  "label": "Forgejo",
  "terminology": giteaDescriptor.terminology,
  "referencePrefix": giteaDescriptor.referencePrefix,
  "iconId": "forgejo",
  "instance": {
    "form": "origin",
    "defaultInstances": ["https://codeberg.org"],
    normalize,
    origin,
  },
  "repositoryPath": "owner/name",
  "capabilities": giteaDescriptor.capabilities,
  "authMethods": {
    "device": false,
    "pat": true,
    "cli": false,
  },
  "transport": giteaDescriptor.transport,
  "urls": giteaDescriptor.urls,
  "trackedItems": giteaDescriptor.trackedItems,
  "limits": giteaDescriptor.limits,
  "identity": giteaDescriptor.identity,
  "settings": giteaDescriptor.settings,
  "instances": giteaDescriptor.instances,
  "presentation": {
    "sharedNumberSpace": true,
    "abbreviation": "PR",
    "promptNoun": "pull request",
    "icon": {
      "path": "M15.78 8.62c-0.86 0-1.6 0.47-2 1.17h-1.06c-1.27 0-2.43 0.42-3.38 1.13v-1.62c0-1.86 1.51-3.38 3.38-3.38H13.78c0.39 0.7 1.14 1.17 2 1.17 1.27 0 2.3-1.03 2.3-2.3S17.05 2.5 15.78 2.5c-0.86 0-1.6 0.47-2 1.17h-1.06c-3.11 0-5.63 2.53-5.63 5.63v7.9c-0.7 0.39-1.17 1.14-1.17 2 0 1.27 1.03 2.3 2.3 2.3s2.3-1.03 2.3-2.3c0-0.86-0.48-1.61-1.17-2v-1.78c0-1.86 1.51-3.38 3.38-3.38H13.78c0.39 0.7 1.14 1.17 2 1.17 1.27 0 2.3-1.03 2.3-2.3S17.05 8.62 15.78 8.62m0-4.77c0.52 0 0.95 0.42 0.95 0.95s-0.43 0.95-0.95 0.95c-0.52 0-0.95-0.42-0.95-0.95s0.43-0.95 0.95-0.95M8.22 20.15c-0.52 0-0.95-0.43-0.95-0.95 0-0.52 0.43-0.95 0.95-0.95s0.95 0.43 0.95 0.95c0 0.52-0.43 0.95-0.95 0.95m7.56-8.28c-0.52 0-0.95-0.42-0.95-0.95s0.43-0.95 0.95-0.95c0.52 0 0.95 0.42 0.95 0.95s-0.43 0.95-0.95 0.95",
    },
    "instances": {
      "multiple": true,
      "allowLoopbackHttp": true,
      "allowPort": true,
      "reserved": giteaDescriptor.presentation.instances.reserved,
      "placeholder": "https://forgejo.example.com",
    },
    "cliTransport": false,
    "token": giteaDescriptor.presentation.token,
    "urls": giteaDescriptor.presentation.urls,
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
      "changeRequestTemplates": ["PULL_REQUEST_TEMPLATE.md", "pull_request_template.md", ".forgejo/PULL_REQUEST_TEMPLATE.md", ".forgejo/pull_request_template.md", ".gitea/PULL_REQUEST_TEMPLATE.md", ".gitea/pull_request_template.md", ".github/PULL_REQUEST_TEMPLATE.md", ".github/pull_request_template.md"],
    },
  },
});

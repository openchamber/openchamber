import type { WalkthroughHunkRunProps } from "../../src/ui/walkthrough-hunk-run";

const fileDiffs = {
  "walkthrough-hunk-run-base": {
    "name": "src/settings.ts",
    "type": "change",
    "hunks": [
      {
        "collapsedBefore": 0,
        "splitLineCount": 1,
        "splitLineStart": 0,
        "unifiedLineCount": 2,
        "unifiedLineStart": 0,
        "additionCount": 1,
        "additionStart": 1,
        "additionLines": 1,
        "deletionCount": 1,
        "deletionStart": 1,
        "deletionLines": 1,
        "deletionLineIndex": 0,
        "additionLineIndex": 0,
        "hunkContent": [
          {
            "type": "change",
            "additions": 1,
            "deletions": 1,
            "additionLineIndex": 0,
            "deletionLineIndex": 0
          }
        ],
        "hunkSpecs": "@@ -1,1 +1,1 @@\n",
        "noEOFCRAdditions": false,
        "noEOFCRDeletions": false
      }
    ],
    "splitLineCount": 1,
    "unifiedLineCount": 2,
    "isPartial": true,
    "additionLines": [
      "const limit = 10;\n"
    ],
    "deletionLines": [
      "const limit = 5;\n"
    ],
    "additionCharacterCount": 18,
    "deletionCharacterCount": 17
  },
  "walkthrough-hunk-run-split": {
    "name": "src/settings.ts",
    "type": "change",
    "hunks": [
      {
        "collapsedBefore": 0,
        "splitLineCount": 1,
        "splitLineStart": 0,
        "unifiedLineCount": 2,
        "unifiedLineStart": 0,
        "additionCount": 1,
        "additionStart": 1,
        "additionLines": 1,
        "deletionCount": 1,
        "deletionStart": 1,
        "deletionLines": 1,
        "deletionLineIndex": 0,
        "additionLineIndex": 0,
        "hunkContent": [
          {
            "type": "change",
            "additions": 1,
            "deletions": 1,
            "additionLineIndex": 0,
            "deletionLineIndex": 0
          }
        ],
        "hunkSpecs": "@@ -1,1 +1,1 @@\n",
        "noEOFCRAdditions": false,
        "noEOFCRDeletions": false
      },
      {
        "collapsedBefore": 10,
        "splitLineCount": 1,
        "splitLineStart": 11,
        "unifiedLineCount": 2,
        "unifiedLineStart": 12,
        "additionCount": 1,
        "additionStart": 12,
        "additionLines": 1,
        "deletionCount": 1,
        "deletionStart": 12,
        "deletionLines": 1,
        "deletionLineIndex": 1,
        "additionLineIndex": 1,
        "hunkContent": [
          {
            "type": "change",
            "additions": 1,
            "deletions": 1,
            "additionLineIndex": 1,
            "deletionLineIndex": 1
          }
        ],
        "hunkSpecs": "@@ -12,1 +12,1 @@\n",
        "noEOFCRAdditions": false,
        "noEOFCRDeletions": false
      }
    ],
    "splitLineCount": 12,
    "unifiedLineCount": 14,
    "isPartial": true,
    "additionLines": [
      "const limit = 10;\n",
      "const timeout = 500;\n"
    ],
    "deletionLines": [
      "const limit = 5;\n",
      "const timeout = 250;\n"
    ],
    "additionCharacterCount": 39,
    "deletionCharacterCount": 38
  },
  "walkthrough-hunk-run-narrow": {
    "name": "src/settings/walkthrough/presentation/messageForTheCurrentReview.ts",
    "type": "change",
    "hunks": [
      {
        "collapsedBefore": 0,
        "splitLineCount": 1,
        "splitLineStart": 0,
        "unifiedLineCount": 2,
        "unifiedLineStart": 0,
        "additionCount": 1,
        "additionStart": 1,
        "additionLines": 1,
        "deletionCount": 1,
        "deletionStart": 1,
        "deletionLines": 1,
        "deletionLineIndex": 0,
        "additionLineIndex": 0,
        "hunkContent": [
          {
            "type": "change",
            "additions": 1,
            "deletions": 1,
            "additionLineIndex": 0,
            "deletionLineIndex": 0
          }
        ],
        "hunkSpecs": "@@ -1,1 +1,1 @@\n",
        "noEOFCRAdditions": false,
        "noEOFCRDeletions": false
      }
    ],
    "splitLineCount": 1,
    "unifiedLineCount": 2,
    "isPartial": true,
    "additionLines": [
      "const message = \"Review the latest changes before sharing this walkthrough with the rest of the team.\";\n"
    ],
    "deletionLines": [
      "const message = \"Review the latest changes.\";\n"
    ],
    "additionCharacterCount": 104,
    "deletionCharacterCount": 46
  },
  "walkthrough-hunk-run-rtl": {
    "name": "messages.fixture-data",
    "type": "change",
    "hunks": [
      {
        "collapsedBefore": 0,
        "splitLineCount": 1,
        "splitLineStart": 0,
        "unifiedLineCount": 2,
        "unifiedLineStart": 0,
        "additionCount": 1,
        "additionStart": 1,
        "additionLines": 1,
        "deletionCount": 1,
        "deletionStart": 1,
        "deletionLines": 1,
        "deletionLineIndex": 0,
        "additionLineIndex": 0,
        "hunkContent": [
          {
            "type": "change",
            "additions": 1,
            "deletions": 1,
            "additionLineIndex": 0,
            "deletionLineIndex": 0
          }
        ],
        "hunkSpecs": "@@ -1,1 +1,1 @@\n",
        "noEOFCRAdditions": false,
        "noEOFCRDeletions": false
      }
    ],
    "splitLineCount": 1,
    "unifiedLineCount": 2,
    "isPartial": true,
    "additionLines": [
      "راجع آخر التغييرات قبل المشاركة.\n"
    ],
    "deletionLines": [
      "راجع التغييرات.\n"
    ],
    "additionCharacterCount": 33,
    "deletionCharacterCount": 16
  }
} satisfies Record<string, NonNullable<WalkthroughHunkRunProps["fileDiff"]>>;

export const walkthroughHunkRunFileDiffs = new Map(Object.entries(fileDiffs));

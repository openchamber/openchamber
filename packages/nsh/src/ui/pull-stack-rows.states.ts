import type { PullRequestStack, PullRequestStackLayer } from "@/lib/api/types";

import type { PullStackRowsProps } from "./pull-stack-rows";

type PullStackRowsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  interactive: boolean;
  props: Omit<PullStackRowsProps, "onOpen" | "testID">;
};

function layer(number: number, title: string, state: PullRequestStackLayer["state"], draft = false): PullRequestStackLayer {
  return { number, title, state, draft, url: `https://example.com/pulls/${number}`, head: `change-${number}` };
}

const stack: PullRequestStack = {
  number: 7,
  base: "main",
  layers: [
    layer(101, "Update the schema", "merged", true),
    layer(102, "Draft the migration", "open", true),
    layer(103, "Try the alternate mapping", "closed", true),
    layer(104, "Apply the migration", "open"),
    layer(105, "Update the guide", "open"),
  ],
};

const props: PullStackRowsState["props"] = {
  stack,
  current: 104,
  numberLabel: (number) => `#${number}`,
  currentLook: { icon: "git-pull-request", color: "var(--pr-blocked)" },
};

export const pullStackRowsStates: readonly PullStackRowsState[] = [
  { id: "pull-stack-rows-base", width: 320, direction: "ltr", interactive: true, props },
  {
    id: "pull-stack-rows-custom-current",
    width: 320,
    direction: "ltr",
    interactive: true,
    props: { ...props, currentLook: { icon: "git-merge", color: "#215a8f" } },
  },
  {
    id: "pull-stack-rows-read-only",
    width: 320,
    direction: "ltr",
    interactive: false,
    props: { ...props, stack: { ...stack, layers: stack.layers.slice(3) } },
  },
  {
    id: "pull-stack-rows-current-zero",
    width: 320,
    direction: "ltr",
    interactive: true,
    props: { ...props, current: 0, stack: { ...stack, layers: stack.layers.slice(3) } },
  },
  {
    id: "pull-stack-rows-empty",
    width: 320,
    direction: "ltr",
    interactive: false,
    props: { ...props, stack: { number: null, base: "main", layers: [] } },
  },
  {
    id: "pull-stack-rows-narrow",
    width: 160,
    direction: "ltr",
    interactive: true,
    props: {
      ...props,
      stack: {
        number: null,
        base: "release/next-long-term-support-candidate",
        layers: [
          layer(104, "Apply the migration across all existing workspaces", "open"),
          layer(105, "Update the guide for projects using older configuration files", "open"),
        ],
      },
    },
  },
  {
    id: "pull-stack-rows-rtl",
    width: 320,
    direction: "rtl",
    interactive: true,
    props: {
      ...props,
      stack: {
        ...stack,
        layers: [
          layer(104, "تطبيق الترحيل في جميع مساحات العمل الحالية", "open"),
          layer(105, "تحديث الدليل للمشاريع التي تستخدم ملفات إعدادات قديمة", "open"),
        ],
      },
      numberLabel: (number) => `!${number}`,
    },
  },
];

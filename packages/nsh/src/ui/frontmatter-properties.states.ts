import type { Frontmatter } from "@/components/chat/markdown/frontmatter";

type FrontmatterPropertiesState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { frontmatter: Frontmatter };
};

export const frontmatterPropertiesRows: readonly (readonly FrontmatterPropertiesState[])[] = [
  [
    {
      id: "frontmatter-properties-base",
      width: 320,
      direction: "ltr",
      props: {
        frontmatter: {
          kind: "properties",
          properties: [
            { key: "title", value: { kind: "text", text: "Release plan" } },
            { key: "draft", value: { kind: "text", text: "true" } },
            { key: "tags", value: { kind: "list", items: ["docs", "release"] } },
            { key: "owner", value: { kind: "code", text: "name: Ana" } },
            { key: "empty", value: { kind: "text", text: "" } },
          ],
        },
      },
    },
    {
      id: "frontmatter-properties-narrow",
      width: 208,
      direction: "ltr",
      props: {
        frontmatter: {
          kind: "properties",
          properties: [
            {
              key: "Release notes summary",
              value: { kind: "text", text: "Planning\n  Draft note\n  Final note" },
            },
            { key: "tags", value: { kind: "list", items: ["changelog", "releases", "docs"] } },
            { key: "owner", value: { kind: "code", text: "name: Ana\nteam: Docs" } },
          ],
        },
      },
    },
    {
      id: "frontmatter-properties-rtl",
      width: 320,
      direction: "rtl",
      props: {
        frontmatter: {
          kind: "properties",
          properties: [
            { key: "title", value: { kind: "text", text: "خطة لإصدار الوثائق المترجمة" } },
            { key: "الوسوم", value: { kind: "list", items: ["وثائق", "release"] } },
            { key: "المؤلف", value: { kind: "code", text: "name: Ana\nteam: Docs" } },
          ],
        },
      },
    },
  ],
  [
    {
      id: "frontmatter-properties-raw-toml",
      width: 320,
      direction: "ltr",
      props: { frontmatter: { kind: "raw", text: 'title = "x"' } },
    },
    {
      id: "frontmatter-properties-raw-invalid-yaml",
      width: 208,
      direction: "ltr",
      props: { frontmatter: { kind: "raw", text: "key: [unclosed" } },
    },
    {
      id: "frontmatter-properties-raw-sequence",
      width: 320,
      direction: "rtl",
      props: { frontmatter: { kind: "raw", text: "- a\n- b" } },
    },
  ],
  [
    {
      id: "frontmatter-properties-empty",
      width: 320,
      direction: "ltr",
      props: { frontmatter: { kind: "properties", properties: [] } },
    },
    {
      id: "frontmatter-properties-empty-raw",
      width: 208,
      direction: "ltr",
      props: { frontmatter: { kind: "raw", text: "" } },
    },
    {
      id: "frontmatter-properties-empty-list",
      width: 320,
      direction: "ltr",
      props: {
        frontmatter: {
          kind: "properties",
          properties: [
            { key: "name", value: { kind: "text", text: "x" } },
            { key: "tags", value: { kind: "list", items: [] } },
          ],
        },
      },
    },
  ],
];

export const frontmatterPropertiesStates = frontmatterPropertiesRows.flat();

export type JsonSummaryFixtureData = null | boolean | number | string | JsonSummaryFixtureData[] | { [key: string]: JsonSummaryFixtureData };

type JsonSummaryViewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { data: JsonSummaryFixtureData };
};

export const summaryIssueUrl = "https://linear.app/openchamber/issue/OPE-266";
export const summaryLongValue = "x".repeat(120);
export const summaryEmojiValue = "😀".repeat(120);

export const jsonSummaryViewStates: readonly JsonSummaryViewState[] = [
  {
    id: "json-summary-view-nested", width: 330, direction: "ltr",
    props: { data: { outer: { result: { id: "model-1", name: "GPT-6.1", model: "GPT-6.1", provider: "OpenAI", enabled: true } } } },
  },
  {
    id: "json-summary-view-identity", width: 330, direction: "ltr",
    props: { data: { id: "OPE-266", title: "Refresh git status", url: summaryIssueUrl, relations: { blocks: [] } } },
  },
  {
    id: "json-summary-view-arrays", width: 330, direction: "ltr",
    props: { data: [[["inner"], []], { issues: [{ identifier: "OPE-1", name: "Example issue" }] }] },
  },
  {
    id: "json-summary-view-previews", width: 330, direction: "ltr",
    props: {
      data: {
        items: [
          { model: "GPT-6.1", provider: "OpenAI" },
          {},
          { errors: [], metadata: {} },
          { array: [1], object: { value: 1 } },
        ],
      },
    },
  },
  {
    id: "json-summary-view-narrow", width: 166, direction: "ltr",
    props: { data: { outer: { inner: { value: summaryLongValue, other: "y".repeat(120) } } } },
  },
  {
    id: "json-summary-view-rtl", width: 330, direction: "rtl",
    props: { data: { "التقرير": { "الحالة": { "الاسم": "تقرير المراجعة بعد تحديث حالة المستودع" } }, "الرابط": "http://example.test/rtl" } },
  },
  {
    id: "json-summary-view-scalars", width: 330, direction: "ltr",
    props: { data: { camelCase: 1200, snake_case: false, "kebab-case": true, nothing: null, plain: "ftp://example.test", malformed: "https://", "": "No key" } },
  },
  {
    id: "json-summary-view-emoji", width: 330, direction: "ltr",
    props: { data: { outer: { inner: { value: summaryEmojiValue }, empty: {} } } },
  },
  {
    id: "json-summary-view-root-scalar", width: 330, direction: "ltr",
    props: { data: 42 },
  },
  {
    id: "json-summary-view-empty-record", width: 330, direction: "ltr",
    props: { data: {} },
  },
  {
    id: "json-summary-view-empty-array", width: 330, direction: "ltr",
    props: { data: [] },
  },
  {
    id: "json-summary-view-root-title", width: 330, direction: "ltr",
    props: { data: { title: "État du dépôt après la mise à jour des fichiers", name: "Ignored fallback" } },
  },
  {
    id: "json-summary-view-identity-only", width: 330, direction: "ltr",
    props: { data: { items: [{ id: "record-1" }, { name: "Title only" }] } },
  },
  {
    id: "json-summary-view-named-array", width: 330, direction: "ltr",
    props: { data: { issues: [{ identifier: "OPE-1", name: "Example issue" }] } },
  },
];

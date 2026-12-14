import type { GuestToolTableProps } from "./guest-tool-table";

type GuestToolTableState = {
  id: string;
  width: number;
  frameHeight?: number;
  direction: "ltr" | "rtl";
  props: Pick<GuestToolTableProps, "columns" | "rows">;
};

const columns = ["name", "details.0.enabled", "score"];
const rows = [
  { name: "Quartz", details: [{ enabled: false }], score: 0 },
  { name: "Basalt", details: [{ enabled: true }], score: 42 },
];

export const longGuestToolValue = "Une description détaillée de la commande et de son résultat. ".repeat(5);

export const guestToolTableStates: readonly GuestToolTableState[] = [
  { id: "guest-tool-table-base", width: 400, direction: "ltr", props: { columns, rows } },
  { id: "guest-tool-table-narrow", width: 160, direction: "ltr", props: { columns, rows } },
  {
    id: "guest-tool-table-rtl", width: 400, direction: "rtl",
    props: { columns: ["الاسم", "الحالة"], rows: [{ الاسم: "العقيق", الحالة: "مكتمل" }] },
  },
  { id: "guest-tool-table-empty-rows", width: 400, direction: "ltr", props: { columns, rows: [] } },
  { id: "guest-tool-table-empty-columns", width: 320, direction: "ltr", props: { columns: [], rows } },
  { id: "guest-tool-table-empty", width: 320, direction: "ltr", props: { columns: [], rows: [] } },
  {
    id: "guest-tool-table-values", width: 400, direction: "ltr",
    props: {
      columns: ["value", "missing", "none"],
      rows: [{ value: ["blue", 7], none: null }, { value: { tag: "green" }, none: "" }],
    },
  },
  {
    id: "guest-tool-table-wrapped", width: 400, direction: "ltr",
    props: { columns: ["description"], rows: [{ description: longGuestToolValue }, { description: "x".repeat(90) }] },
  },
  {
    id: "guest-tool-table-capped", width: 320, frameHeight: 140, direction: "ltr",
    props: {
      columns: ["item"],
      rows: Array.from({ length: 203 }, (_, index) => ({ item: `Item ${index + 1}` })),
    },
  },
];

export const guestToolTableFixtureColumns = [
  guestToolTableStates.slice(0, 5),
  guestToolTableStates.slice(5),
];

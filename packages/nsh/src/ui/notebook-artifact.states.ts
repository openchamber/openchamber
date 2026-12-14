const PNG_DOT = "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAGklEQVR4nGNgYGD4z0AEYCRGERMxikYVDYIgAEmLAQ8M2hn0AAAAAElFTkSuQmCC";

const notebook = {
  metadata: { language_info: { name: "python" } },
  cells: [
    { cell_type: "markdown", source: ["# Sales report\n", "Monthly totals for **2026**."] },
    {
      cell_type: "code",
      execution_count: 1,
      source: "totals = {'jan': 120, 'feb': 135}\nprint(sum(totals.values()))",
      outputs: [{ output_type: "stream", name: "stdout", text: ["255\n"] }],
    },
    {
      cell_type: "code",
      execution_count: 2,
      source: "totals['mar']",
      outputs: [{
        output_type: "error",
        ename: "KeyError",
        evalue: "'mar'",
        traceback: ["\u001b[0;31mKeyError\u001b[0m Traceback (most recent call last)", "KeyError: 'mar'"],
      }],
    },
    {
      cell_type: "code",
      execution_count: 3,
      source: "plot(totals)",
      outputs: [
        { output_type: "display_data", data: { "image/png": PNG_DOT, "text/plain": ["<Figure size 8x8>"] } },
        { output_type: "execute_result", data: { "text/plain": ["{'jan': 120, 'feb': 135}"] } },
      ],
    },
    { cell_type: "raw", source: "Raw cell kept as text" },
  ],
};

const longNotebook = {
  cells: [
    { cell_type: "markdown", source: "Довгий опис комірки, який має перенестися на кілька рядків у вузькій рамці, щоб перевірити розкладку тексту." },
    { cell_type: "code", source: "x = 'a very long single line of code that keeps going and going past the width of a narrow frame'", outputs: [] },
  ],
};

const outputsNotebook = {
  metadata: { language_info: { name: "julia" } },
  cells: [
    {
      cell_type: "code",
      execution_count: 1,
      source: "error(\"boom\")",
      outputs: [{ output_type: "error", ename: "ErrorException", evalue: "boom" }],
    },
    {
      cell_type: "code",
      execution_count: 2,
      source: "photo()",
      outputs: [{ output_type: "display_data", data: { "image/jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/xAAUAQEAAAAAAAAAAAAAAAAAAAAA/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AP//Z" } }],
    },
    {
      cell_type: "code",
      execution_count: 3,
      source: "table()",
      outputs: [{ output_type: "display_data", data: { "text/html": "<table><tr><td>jan</td><td>120</td></tr></table>" } }],
    },
    { cell_type: "code", execution_count: 4, source: "nothing", outputs: [{ output_type: "display_data", data: {} }] },
  ],
};

export type NotebookArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  content: string;
  sizeBytes: number | null;
};

export const notebookArtifactStates: readonly NotebookArtifactState[] = [
  { id: "notebook-artifact-base", width: 640, height: 720, direction: "ltr", content: JSON.stringify(notebook), sizeBytes: 18_432 },
  { id: "notebook-artifact-unreadable", width: 640, height: 200, direction: "ltr", content: "{ not json", sizeBytes: 12 },
  { id: "notebook-artifact-no-size", width: 640, height: 240, direction: "ltr", content: JSON.stringify({ cells: [] }), sizeBytes: null },
  { id: "notebook-artifact-outputs", width: 640, height: 640, direction: "ltr", content: JSON.stringify(outputsNotebook), sizeBytes: 4096 },
  { id: "notebook-artifact-narrow", width: 280, height: 480, direction: "ltr", content: JSON.stringify(longNotebook), sizeBytes: 2048 },
  { id: "notebook-artifact-rtl", width: 640, height: 480, direction: "rtl", content: JSON.stringify(longNotebook), sizeBytes: 2048 },
];

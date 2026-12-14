// React splits these three previews into their own chunks with `React.lazy`
// and shows them under `Suspense`. NSH has neither (no suspension in the hooks
// layer, one bundle), so the same names are the ported components, imported
// eagerly from their NSH units (src/ui/<unit>): a consumer renders them directly,
// without a `Suspense` fallback.
export { TableArtifact } from "../../../../../ui/table-artifact";
export { DataFileArtifact } from "../../../../../ui/data-file-artifact";
export { OfficeArtifact } from "../../../../../ui/office-artifact";

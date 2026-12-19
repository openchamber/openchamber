import type { RowPlaceMark } from "@/components/session/sidebar/sessions/rowPlace";
import type { RowPlace } from "@/components/session/sidebar/types";

export const rowPlaceMark = (place: RowPlace | null | undefined, labels: Record<RowPlace, string>): RowPlaceMark | null => (
  place ? { place, label: labels[place] } : null
);

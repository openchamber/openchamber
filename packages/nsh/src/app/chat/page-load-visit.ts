import { effect, untracked } from "nsh";

import { readVisitBaseline } from "@/sync/session-unread";

import { transcript as live } from "../../sources/desktop-data";
import { sessionReadAhead } from "../web-session-route";
import { holdVisit } from "./visit-baseline";

export function holdPageLoadVisit(): void {
  effect(() => {
    const id = sessionReadAhead();
    const opened = live();
    if (id && opened.session === id && opened.loaded) untracked(() => holdVisit(id, readVisitBaseline(id)));
  });
}

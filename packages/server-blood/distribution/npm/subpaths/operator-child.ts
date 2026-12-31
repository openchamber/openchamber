export const REPORT_TOOL = 'openchamber_report';
export const OPERATOR_CHILD_NOTE_SOURCE = 'openchamber-operator-child';
export const OPERATOR_CHILD_STATUS_NOTE = `End every turn by calling ${REPORT_TOOL}. The report is how your parent learns where the assignment stands, so its state has to be true of the whole assignment, not of this turn.
- done: the whole assignment is finished and nothing you started still runs; what was done and the proof that it works. A finished step, a passed check or a subagent's interim note is progress, not done: while part of the assignment is still ahead of you or still running, you are working or waiting.
- waiting: only when something you started will wake you (a background shell command, a subagent, wait.start). Say in waitingFor what you wait for, and name it in waitingOn when you have its id. An estimate in minutes is optional and nothing depends on it: while what you wait for still runs nobody disturbs you, however long it takes. When what you reported waiting for has come or is no longer needed, add waitOver: true.
Woken with nothing new while what you wait for still runs: end the turn at once, with no report and no other tool. Your wait stands, and every turn rereads your whole context.
Run several builds or checks as one background command that exits when all have ended, so they wake you once. Ask a subagent to answer once, when its work is finished.
When something you wait for looks stuck rather than slow, that is yours to look into: find the cause, and fix it or report failed with what you found.
- needs-decision: the question in plain text, with the option you would take. Your parent is woken to answer it.
- failed: what stopped you and what you tried.
The parent reads the report: put everything it needs in it once, in the language of the assignment, brief and to the point. Then end the turn with one line. Never repeat or translate the report in your answer; long details go in a file the report names.
A dev server or another process you keep for later is not something you wait for. Report your status while it runs and stop it when you no longer need it.`;

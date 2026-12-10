import { Perf } from "openchamber-native";

export type MobileMarks = {
  enabled: boolean;
  log: (line: string) => void;
  onCommand: (listener: (command: string) => void) => void;
};

export function mobileMarks(): MobileMarks {
  const flags = Perf.flags();
  return {
    enabled: flags.marks,
    log: (line) => {
      if (flags.marks) Perf.log(line);
    },
    onCommand: (listener) =>
      Perf.watchCommands((command) => {
        listener(command);
        if (flags.marks) Perf.log(`command ${command.split(" ", 1)[0]}`);
      }),
  };
}

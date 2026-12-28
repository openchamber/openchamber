import { signal } from "nsh";
import { TypedText } from "openchamber-native";

const turns = signal(0);

export const keepLettersFromList = (): void => turns.update((count) => count + 1);

export function TypedLetters(props: { active: () => boolean; onLetter: (letter: string) => void }) {
  return <>{() => {
    turns();
    return props.active() ? <TypedText onText={({ text }) => { for (const letter of text) props.onLetter(letter); }} /> : null;
  }}</>;
}

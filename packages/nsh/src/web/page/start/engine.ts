import type * as Native from "openchamber-native";
import type { Storage, UrlScheme } from "nsh";

import type { PageEvent } from "../dom";
import type { NEEDS_ENGINE } from "./needs-engine";

type Answer = (...args: never[]) => void;
type Prompt<Name, Call> = Call extends (...args: never[]) => infer Result ? Result extends Promise<infer _> | void ? never : Name : never;
type PromptNames<Module> = { [Name in keyof Module]: Prompt<Name, Module[Name]> }[keyof Module] & string;
type Modules = typeof Native;
type Prompts = { [Module in keyof Modules & string]: Modules[Module] extends Answer ? never : `${Module}.${PromptNames<Modules[Module]>}` }[keyof Modules & string];
type Later = (typeof NEEDS_ENGINE)[number];

type Required<Module extends keyof Modules & string> = {
  [Name in keyof Modules[Module] as `${Module}.${Name & string}` extends Exclude<Prompts, Later> ? Name : never]: Modules[Module][Name];
};

export type NativeAnswers = {
  [Module in keyof Modules & string as keyof Required<Module> extends never ? never : Module]: Required<Module> & Partial<Modules[Module]>;
};

export type Answers = Partial<NativeAnswers> & {
  Machines?: Partial<Modules["Machines"]>;
  ServerSwitch?: Partial<Modules["ServerSwitch"]>;
  Storage?: Partial<typeof Storage>;
  UrlScheme?: Partial<typeof UrlScheme>;
};

export type EngineStart = {
  ready(): boolean;
  waiting(): boolean;
  answers(table: Answers, needsEngine: readonly string[]): void;
  whenReady(run: () => void): void;
  claim(event: PageEvent): void;
  keep(typed: (moved: boolean) => void, event?: PageEvent): void;
  readonly storagePrefix: string;
};

declare global {
  var __nsh_start: EngineStart | undefined;
}

export const engineStart = (): EngineStart | undefined => globalThis.__nsh_start;

export const engineReady = (): boolean => engineStart()?.ready() ?? true;

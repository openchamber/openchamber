import type { EngineNode, Handler, PageAnimated, PageElement, PageNode, Value, Values } from "./dom";
import { pageSeam } from "./seam";

const ELEMENT = 1;
const TEXT = 3;

const is = () => pageSeam()?.is;

export const isNothing = (value: Value): value is null | undefined | boolean => is()?.nothing(value) === true;
export const isWords = (value: Value): value is string | number | bigint => is()?.text(value) === true;
export const isNumber = (value: Value): value is number => is()?.number(value) === true;
export const isRecord = (value: Value): value is Values => is()?.record(value) === true;
export const fieldsOf = (value: Value): Values => isRecord(value) ? value : {};
export const isRef = (value: Value): value is EngineNode => isRecord(value) && "measure" in value;
export const isReader = (value: Value): value is () => Value => is()?.callable(value) === true;
export const isHandler = (value: Value): value is Handler => is()?.callable(value) === true;
export const isAnimated = (value: Value): value is PageAnimated => (isRecord(value) || isReader(value)) && "getValue" in value && "set" in value;
export const isList = (value: Value): value is readonly Value[] => Array.isArray(value);
export const isSettable = (value: Handler): value is Handler & { set(next: Value): void } => "set" in value;
export const owns = (value: Value): value is PageElement => isRecord(value) && "$page" in value;
export const isElement = (value: PageNode): value is PageElement => value.nodeType === ELEMENT;
export const isTextNode = (value: Value): value is PageNode => isRecord(value) && value.nodeType === TEXT;

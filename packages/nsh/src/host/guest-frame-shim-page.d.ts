export type ShimValue = string | number | boolean | null | undefined | ArrayBuffer | ArrayBufferView | readonly ShimValue[] | ShimRecord;
export type ShimRecord = { readonly [key: string]: ShimValue };

export type ShimEvent = {
  readonly data: ShimValue;
  readonly source: object | null;
  readonly ports: readonly ShimPort[];
  stopImmediatePropagation(): void;
};

type ShimHandler = (event: ShimEvent) => void;

export type ShimPort = {
  postMessage(data: ShimValue): void;
  close(): void;
  onmessage: ShimHandler | null;
};

export type ShimTransferable = ShimPort | ArrayBuffer;
export type ShimTransferOptions = { transfer?: ShimTransferable[] };

export type ShimParent = { postMessage(message: ShimValue, targetOrigin?: string | ShimTransferOptions | ShimTransferable[], transfer?: ShimTransferable[]): void };

export type GuestShimWindow = {
  top: object | null;
  parent: object;
  event?: ShimEvent;
  location?: { href: string };
  open: () => object | null;
  nsh?: { postMessage(text: string): void };
  MessageEvent: new (type: string, init: { data: ShimValue }) => ShimEvent;
  MessagePort?: new () => ShimPort;
  __openchamberGuestFrame?: boolean;
};

export type GuestShimEventTarget = {
  prototype: {
    addEventListener(type: "message", listener: ShimHandler, capture: boolean): void;
    dispatchEvent(event: ShimEvent): boolean;
  };
};

export declare function installGuestShim(window: GuestShimWindow, EventTarget: GuestShimEventTarget, btoa: (binary: string) => string, atob: (text: string) => string, channelKey?: string, url?: string, framed?: boolean): void;

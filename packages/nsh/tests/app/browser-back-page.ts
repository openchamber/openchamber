const page = { paged: () => false, back: () => () => {}, root: { ownerDocument: { defaultView: { location: { search: "" }, event: { type: "popstate" } } } } };

Object.defineProperty(globalThis, "__nsh_page", { value: page });

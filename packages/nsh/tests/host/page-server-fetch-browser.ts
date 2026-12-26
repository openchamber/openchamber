const answers = new Map([
  ["https://page.test/api/config", { status: 200, body: '"page"' }],
  ["https://page.test/api/openchamber/models-metadata", { status: 200, body: '{"a":{"id":"a","models":{"m":{"id":"m","limit":{"context":1}}}},"b":{"id":"b","models":{"n":{"id":"n","limit":{"context":1}}}}}' }],
  ["https://page.test/api/write", { status: 200, body: "" }],
  ["https://page.test/api/moved", { status: 200, body: "" }],
  ["https://page.test/api/missing", { status: 404, body: "" }],
]);

export const sent: string[] = [];

globalThis.fetch = async (input, init) => {
  const { status, body } = answers.get(String(input)) ?? { status: 500, body: "" };
  sent.push(`${init?.method} ${String(input)} ${[...new Headers(init?.headers).keys()].join(",")} ${init?.redirect}`);
  const sentBody = init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : body;
  const response = new Response(sentBody, { status });
  if (String(input).endsWith("/moved")) Object.defineProperty(response, "type", { value: "opaqueredirect" });
  return response;
};

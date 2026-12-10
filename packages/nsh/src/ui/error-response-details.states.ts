export type ErrorResponseDetailsState = {
  id: string;
  body: string;
  clicks: 0 | 1 | 2;
  updatedBody?: string;
  scrollTop?: number;
};

const jsonBody = '{"error":{"code":429,"message":"Rate limit reached"},"retryAfter":30}';
const rawBody = "503 Service Unavailable\n\nRetry-After:  30 seconds";
const longBody = [
  "502 Bad Gateway",
  `Response ID: ${"0123456789abcdef".repeat(8)}`,
  ...Array.from({ length: 28 }, (_, index) =>
    `Attempt ${String(index + 1).padStart(2, "0")}: upstream did not respond`,
  ),
  "End of response",
].join("\n");

export const errorResponseDetailsLayout = { caseWidth: 360, columns: 2, gap: 16, padding: 16 };

export const errorResponseDetailsStates: readonly ErrorResponseDetailsState[] = [
  { id: "response-closed", body: jsonBody, clicks: 0 },
  { id: "response-json", body: jsonBody, clicks: 1 },
  { id: "response-reclosed", body: jsonBody, clicks: 2 },
  { id: "response-raw", body: rawBody, clicks: 1 },
  { id: "response-long-top", body: longBody, clicks: 1, scrollTop: 0 },
  { id: "response-long-scrolled", body: longBody, clicks: 1, scrollTop: 96 },
  {
    id: "response-updated",
    body: jsonBody,
    clicks: 1,
    updatedBody: "504 Gateway Timeout\nThe upstream request expired.",
  },
];

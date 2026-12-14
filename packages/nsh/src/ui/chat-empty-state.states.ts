import type { ChatEmptyStateProps } from "./chat-empty-state";

type ChatEmptyStateFrame = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Pick<ChatEmptyStateProps, "initError" | "mutedForeground">;
};

export const chatEmptyStateLocale = "fr";

export const chatEmptyStateRows: readonly (readonly ChatEmptyStateFrame[])[] = [
  [
    { id: "chat-empty-state-base", width: 480, height: 248, direction: "ltr", props: {} },
    {
      id: "chat-empty-state-error",
      width: 480,
      height: 248,
      direction: "ltr",
      props: { initError: { type: "init", message: "Connexion refusée." } },
    },
  ],
  [
    {
      id: "chat-empty-state-narrow",
      width: 242,
      height: 328,
      direction: "ltr",
      props: {
        initError: {
          type: "init",
          message: "La connexion au serveur local a expiré avant la réponse. Vérifiez que le serveur fonctionne.",
        },
      },
    },
    {
      id: "chat-empty-state-rtl",
      width: 480,
      height: 248,
      direction: "rtl",
      props: { initError: { type: "init", message: "" } },
    },
  ],
  [
    { id: "chat-empty-state-theme", width: 480, height: 248, direction: "ltr", props: { mutedForeground: "#806ec8" } },
  ],
];

import type { ChatErrorBoundaryViewProps } from "./chat-error-boundary";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId?: string;
  error?: string | false;
  detailsOpen?: boolean;
  texts?: ChatErrorBoundaryViewProps["texts"];
  interactive?: boolean;
  content?: string;
};

export const baseId = "chat-error-boundary-base";

export const sessionActions = [
  { id: `${baseId}-repair`, label: "Repair A", sessionId: "A", broken: false },
  { id: `${baseId}-healthy-session`, label: "Open healthy B", sessionId: "B", broken: false },
  { id: `${baseId}-broken-session`, label: "Open failing B", sessionId: "B", broken: true },
] as const;

export const chatErrorBoundaryStates: readonly Frame[] = [
  {
    id: `${baseId}-healthy`,
    width: 392,
    direction: "ltr",
    content: "Chat is ready",
  },
  {
    id: `${baseId}-empty`,
    width: 320,
    direction: "ltr",
  },
  {
    id: baseId,
    width: 392,
    direction: "ltr",
    sessionId: "A",
    error: "Failed A",
    interactive: true,
  },
  {
    id: "chat-error-boundary-rtl",
    width: 320,
    direction: "rtl",
    error: "Could not load messages",
  },
  {
    id: "chat-error-boundary-narrow",
    width: 296,
    direction: "ltr",
    sessionId: "conversation avec plusieurs messages en attente",
    error: "Messages indisponibles\nLa connexion a été interrompue.\nLe chargement a échoué.",
    detailsOpen: true,
    texts: {
      title: "Erreur de discussion",
      description: "L'interface de discussion a rencontré une erreur. Cela peut être dû à un problème de réseau temporaire ou à des données de message corrompues.",
      sessionLabel: "Session",
      detailsSummary: "Détails de l'erreur",
      resetAction: "Réinitialiser le chat",
      persistentHint: "Si le problème persiste, essayez d'actualiser la page.",
    },
  },
  {
    id: "chat-error-boundary-no-details",
    width: 232,
    direction: "ltr",
    error: false,
  },
];

import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { SecretForgetCard, SecretRequestCard, SecretRunCard } from "@/components/chat/message/parts/SecretRequestCard";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useI18n } from "@/lib/i18n";
import { ChildStoreManager } from "@/sync/child-store";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { fixtureDirectory, fixtureFields, fixturePart, fixtureRequest, fixtureRun, secretCardStates } from "../../../src/ui/secret-request-card.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const { id, width, direction, options } = secretCardStates.find(({ id: stateId }) => stateId === new URLSearchParams(location.search).get("state")) ?? secretCardStates[0];
const directory = fixtureDirectory(options);

function Frame() {
  const { t } = useI18n();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:secret-request";
    return {
      childStores, runtimeKey, directory,
      sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json({}) }),
      messageLoader: new SessionMessageLoader(childStores, { sdk: { getSessionMessages: async () => ({ items: [] }) }, runtimeKey }),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
    };
  });
  useLayoutEffect(() => {
    const { sessionID, callID } = fixturePart;
    const child = sync.childStores.ensureChild(directory, { bootstrap: false });
    child.setState({ session: [{ id: sessionID, directory, title: "Fixture", projectID: "fixture", version: "1", time: { created: 1, updated: 1 } }] });
    useConnectionRecoveryStore.setState({ actionsUnavailable: options.offline ?? false });
    useGlobalBlockingRequestsStore.setState({
      bySession: new Map(options.settled ? [] : [[sessionID, { directory, permissions: [], forms: [], pages: [{ id: callID, sessionID, title: "Fixture" }] }]]),
    });
    let fields = fixtureFields(options);
    const fetchOriginal = window.fetch;
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input.toString(), location.href).pathname;
      if (path.endsWith("/api/openchamber/secret/fields")) return Response.json(fields, { status: fields ? 200 : 404 });
      if (path.endsWith("/api/openchamber/secret/forget-saved")) {
        if (!fields) return Response.json({}, { status: 404 });
        const body = JSON.parse(String(init?.body));
        fields = { ...fields, saved: fields.saved.filter((env) => env !== body.env), savedGlobally: fields.savedGlobally.filter((env) => env !== body.env) };
        return Response.json(fields);
      }
      if (path.endsWith("/api/openchamber/secret/answer")) {
        if (options.answer === "pending") return new Promise(() => undefined);
        return options.answer === "fail" ? Response.json({ error: "Fixture submit failed" }, { status: 400 }) : new Response(null, { status: 204 });
      }
      return fetchOriginal(input, init);
    };
    setReady(true);
    return () => {
      window.fetch = fetchOriginal;
      sync.messageLoader.dispose();
    };
  }, [sync]);
  return (
    <div className="flex flex-col items-start bg-background p-4 text-foreground">
      <div ref={setPortal} data-testid={`${id}-frame`} dir={direction} style={{ width, position: "relative" }}>
        {portal && ready ? (
          <OverlayContainerContext.Provider value={portal}>
            <SyncRuntimeContext.Provider value={sync}>
              <SyncContext.Provider value={sync}>
                <Tagger apply={() => {
                  const card = portal.firstElementChild;
                  card?.setAttribute("data-testid", id);
                  if (!card) return;
                  const tag = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
                  tag(card.querySelector('button[type="submit"]'), "submit");
                  for (const button of card.querySelectorAll("button")) {
                    const text = button.textContent?.trim();
                    if (text === t("chat.secretRequest.decline") || text === t("chat.secretForget.keep")) tag(button, "decline");
                    if (text === t("chat.secretForget.confirm")) tag(button, "submit");
                  }
                  if (!options.kind) {
                    tag(card.querySelector("input"), "input");
                    tag(card.querySelector("button[aria-pressed]"), "reveal");
                  } else if (options.kind === "run") {
                    for (const { env, label } of fixtureRun.fields) {
                      const field = card.querySelector(`input[aria-label="${CSS.escape(label)}"]`);
                      tag(field, `${env}-input`);
                      tag(field?.parentElement?.querySelector("button[aria-pressed]"), `${env}-reveal`);
                      tag(field?.parentElement?.parentElement?.querySelector('[data-slot="select-trigger"]'), `${env}-keep`);
                      if (!field) {
                        const name = [...card.querySelectorAll("span")].find((node) => node.textContent === env);
                        tag(name?.parentElement?.nextElementSibling?.querySelector("button"), `${env}-forget`);
                      }
                    }
                  }
                }} />
                {options.kind === "run" ? <SecretRunCard part={fixturePart} run={fixtureRun} /> : options.kind === "forget" ? <SecretForgetCard part={fixturePart} />
                  : <SecretRequestCard part={fixturePart} request={fixtureRequest} />}
              </SyncContext.Provider>
            </SyncRuntimeContext.Provider>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function SecretRequestCardFixture() {
  return <LogoProviders><Frame /></LogoProviders>;
}

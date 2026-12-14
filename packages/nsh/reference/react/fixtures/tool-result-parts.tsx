import type { ReactNode } from "react";

import { ChatColumnActionsContext, type ChatColumnActions } from "@/components/chat/chatColumnSession";
import { Actions, Field, List, ListRow, QuietAction, Section, SessionLinkRow, Warning, WebLinkRow } from "@/components/chat/message/parts/ToolResultParts";
import { RawToggleContext } from "@/components/chat/message/parts/toolResultContext";
import { Icon } from "@/components/icon/Icon";
import { I18nProvider } from "@/lib/i18n";

import {
  toolResultPartsActionsStates,
  toolResultPartsFieldStates,
  toolResultPartsListRowStates,
  toolResultPartsListStates,
  toolResultPartsQuietActionStates,
  toolResultPartsSectionStates,
  toolResultPartsSessionLinkRowStates,
  toolResultPartsStates,
  toolResultPartsWebLinkRowStates,
} from "../../../src/ui/tool-result-parts.states";
import { Tag } from "./tag";

const noop = () => undefined;

const columnActions: ChatColumnActions = {
  pinned: false,
  openSession: noop,
  openTimelineDialog: noop,
  focusInput: noop,
};

function Frame({ id, width, direction, children }: { id: string; width: number; direction: "ltr" | "rtl"; children: ReactNode }) {
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      {children}
    </div>
  );
}

export function ToolResultPartsFixture() {
  return (
    <I18nProvider>
      <ChatColumnActionsContext.Provider value={columnActions}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {toolResultPartsStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <Warning text={props.text} />
              </Tag>
            </Frame>
          ))}
          {toolResultPartsFieldStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <Field label={props.label}>{props.children}</Field>
              </Tag>
            </Frame>
          ))}
          {toolResultPartsQuietActionStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <QuietAction label={props.label} icon={props.icon} onClick={noop} />
              </Tag>
            </Frame>
          ))}
          {toolResultPartsActionsStates.map(({ id, width, direction, props }) => {
            const { open, rawToggleLabel } = props;
            return (
              <Frame key={id} id={id} width={width} direction={direction}>
                <RawToggleContext.Provider
                  value={rawToggleLabel ? (
                    <Tag id={`${id}-raw`}>
                      <QuietAction icon="code-box" label={rawToggleLabel} onClick={noop} />
                    </Tag>
                  ) : null}
                >
                  <Tag id={id}>
                    <Actions open={open ? { label: open.label, icon: open.icon, onOpen: noop } : null} />
                  </Tag>
                </RawToggleContext.Provider>
              </Frame>
            );
          })}
          {toolResultPartsWebLinkRowStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <WebLinkRow url={props.url} icon={props.icon} primary={props.primary} secondary={props.secondary} />
              </Tag>
            </Frame>
          ))}
          {toolResultPartsSessionLinkRowStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <SessionLinkRow
                  sessionId={props.sessionId}
                  directory={props.directory}
                  title={props.title}
                  secondary={props.secondary}
                  child={props.child}
                />
              </Tag>
            </Frame>
          ))}
          {toolResultPartsListRowStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
                <Tag id={id}>
                  <ListRow
                    primary={props.primary}
                    secondary={props.secondary}
                    title={props.title}
                    icon={props.icon ? <Icon name={props.icon} className="size-3.5 shrink-0 text-muted-foreground" /> : undefined}
                  />
                </Tag>
              </ul>
            </Frame>
          ))}
          {toolResultPartsListStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <List count={props.count} more={props.more}>
                  {props.rows.map((row, index) => (
                    <Tag key={row} id={`${id}-row-${index}`}>
                      <ListRow primary={row} />
                    </Tag>
                  ))}
                </List>
              </Tag>
            </Frame>
          ))}
          {toolResultPartsSectionStates.map(({ id, width, direction, props }) => (
            <Frame key={id} id={id} width={width} direction={direction}>
              <Tag id={id}>
                <Section label={props.label}>
                  <Tag id={`${id}-field`}>
                    <Field label={props.field.label}>{props.field.value}</Field>
                  </Tag>
                </Section>
              </Tag>
            </Frame>
          ))}
        </div>
      </ChatColumnActionsContext.Provider>
    </I18nProvider>
  );
}

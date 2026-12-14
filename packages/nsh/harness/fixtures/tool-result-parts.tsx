import { View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { Actions, Field, List, ListRow, QuietAction, Section, SessionLinkRow, Warning, WebLinkRow } from "../../src/ui/tool-result-parts";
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
} from "../../src/ui/tool-result-parts.states";
import { probe } from "../probe";

export function ToolResultPartsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {toolResultPartsStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <Warning testID={id} text={props.text} />
        </View>
      ))}
      {toolResultPartsFieldStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <Field testID={id} label={props.label}>{props.children}</Field>
        </View>
      ))}
      {toolResultPartsQuietActionStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <QuietAction testID={id} label={props.label} icon={props.icon} onClick={probe(`${id}:onClick`)} />
        </View>
      ))}
      {toolResultPartsActionsStates.map(({ id, width, direction, props }) => {
        const open = props.open;
        const rawToggleLabel = props.rawToggleLabel;
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <Actions
              testID={id}
              open={open ? { label: open.label, icon: open.icon, onOpen: probe(`${id}:onOpen`) } : null}
              rawToggle={rawToggleLabel ? (
                <QuietAction testID={`${id}-raw`} icon="code-box" label={rawToggleLabel} onClick={probe(`${id}:onRawToggle`)} />
              ) : undefined}
            />
          </View>
        );
      })}
      {toolResultPartsWebLinkRowStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WebLinkRow testID={id} url={props.url} icon={props.icon} primary={props.primary} secondary={props.secondary} />
        </View>
      ))}
      {toolResultPartsSessionLinkRowStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionLinkRow
            testID={id}
            sessionId={props.sessionId}
            directory={props.directory}
            title={props.title}
            secondary={props.secondary}
            child={props.child}
            openSession={probe(`${id}:openSession`)}
          />
        </View>
      ))}
      {toolResultPartsListRowStates.map(({ id, width, direction, props }) => {
        const icon = props.icon;
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <ListRow
              testID={id}
              primary={props.primary}
              secondary={props.secondary}
              title={props.title}
              icon={icon ? <Icon name={icon} class="size-3.5 shrink-0 text-muted-foreground" /> : undefined}
            />
          </View>
        );
      })}
      {toolResultPartsListStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <List testID={id} count={props.count} more={props.more}>
            {props.rows.map((row, index) => <ListRow testID={`${id}-row-${index}`} primary={row} />)}
          </List>
        </View>
      ))}
      {toolResultPartsSectionStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <Section testID={id} label={props.label}>
            <Field testID={`${id}-field`} label={props.field.label}>{props.field.value}</Field>
          </Section>
        </View>
      ))}
    </View>
  );
}

import { host, platform, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { BulkActionBar } from "../../src/ui/bulk-action-bar";
import { bulkActionBarPreviews, bulkActionBarStates } from "../../src/ui/bulk-action-bar.states";
import { probe } from "../probe";

type Preview = keyof typeof bulkActionBarPreviews;

function BulkFixture({ preview }: { preview?: Preview }) {
  const states = preview ? [bulkActionBarPreviews[preview]] : bulkActionBarStates;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (preview === "rtl") void showLocale("ar");
  return (
    <View testID="fixture" class={`self-start items-start gap-3 bg-background p-4 text-foreground ${preview ? "pb-40" : ""}`}>
      {states.map(({ id, width, direction, props, unavailableKey }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <BulkActionBar
            {...props}
            unavailable={unavailableKey ? t(unavailableKey) : null}
            defaultFolderMenuOpen={preview !== undefined}
            testID={id}
            onMoveToFolder={(folderId) => probe(`${id}:move:${folderId}`)()}
            onCreateFolderAndMove={probe(`${id}:create`)}
            onRemoveFromFolder={probe(`${id}:remove`)}
            onRestore={probe(`${id}:restore`)}
            onMarkDone={probe(`${id}:mark`)}
            onArchive={probe(`${id}:archive`)}
            onDelete={probe(`${id}:delete`)}
            onDone={probe(`${id}:done`)}
          />
        </View>
      ))}
    </View>
  );
}

export const BulkActionBarFixture = () => <BulkFixture />;
export const BulkActionBarOpenFixture = () => <BulkFixture preview="filled" />;
export const BulkActionBarEmptyMenuFixture = () => <BulkFixture preview="empty" />;
export const BulkActionBarRtlMenuFixture = () => <BulkFixture preview="rtl" />;

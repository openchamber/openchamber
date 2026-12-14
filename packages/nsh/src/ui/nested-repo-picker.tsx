import { Text, View } from "nsh";

import { t } from "../lib/i18n";
import { Icon } from "./icon";
import { Select } from "./select";
import { Tooltip } from "./tooltip";

export type NestedRepoPickerProps = {
  repositories: string[];
  selectedRepository: string | null;
  onSelectRepository: (repository: string) => void;
  repositoryRoot?: string;
  defaultOpen?: boolean;
  testID?: string;
};

function relativePath(repository: string, root: string | undefined): string {
  if (repository === root) {
    return repository.split("/").filter(Boolean).pop() ?? repository;
  }
  const prefix = `${root ?? ""}/`;
  return repository.startsWith(prefix) ? repository.slice(prefix.length) : repository;
}

export function NestedRepoPicker(props: NestedRepoPickerProps) {
  const uncontrolled = props.selectedRepository === null;
  return (
    <Tooltip
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      triggerClass="self-start max-w-full"
      side="bottom"
      sideOffset={6}
      content={<Text>{t("contextTooltips.git.switchRepository")}</Text>}
    >
      <Select
        testID={props.testID}
        label={t("gitView.empty.selectRepositoryPlaceholder")}
        value={uncontrolled ? undefined : props.selectedRepository}
        options={props.repositories.map((repository) => ({
          value: repository,
          title: relativePath(repository, props.repositoryRoot),
        }))}
        onValueChange={(repository) => {
          if (repository) props.onSelectRepository(repository);
        }}
        defaultOpen={props.defaultOpen}
        align="start"
        fitContent
        triggerClass="min-w-0 max-w-[min(100%,13rem)] gap-1.5 px-2 py-1"
        popupClass="min-w-[8rem]"
        renderValue={() => (
          <View class="min-w-0 shrink flex-row items-center gap-1.5">
            <Icon name="git-repository" class="size-3.5 shrink-0 text-muted-foreground" />
            <Text class="min-w-0 shrink truncate font-medium text-start">
              {props.selectedRepository ? relativePath(props.selectedRepository, props.repositoryRoot) : ""}
            </Text>
          </View>
        )}
        renderOption={(option) => <Text class="min-w-0 shrink truncate text-start">{option.title}</Text>}
      />
    </Tooltip>
  );
}

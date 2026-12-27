import { failureOfError, spaceFailureText } from "@/components/session/spaces/spaceFailureText";
import {
  defaultKeySource,
  isAccessChoiceComplete,
  modelGrantOf,
  usableHostLoginOf,
  useSpaceHostLogins,
  useSpaceModelProviders,
} from "@/components/session/spaces/spaceModelKeys";
import { getGitStatus } from "@/lib/gitApi";
import { SPACE_LOGIN_ONLY_PROVIDERS } from "@/lib/spaces/model-access";
import { isDomainName } from "@/lib/spaces/space-access";
import { startSpaceCreation } from "@/lib/spaces/space-creation";
import { composerModelForSpaceAccess } from "@/lib/spaces/space-model-offer";
import { resolveSpaceSetupPlan } from "@/lib/spaces/space-setup";
import { listSpacePlaces } from "@/lib/spaces/spaces-api";

import { translate } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";
import { NewSpaceDialog } from "../../ui/new-space-dialog";
import type { NewSpaceDialogProps } from "../../ui/new-space-dialog";

export function NewSpaceDialogHost(props: Pick<NewSpaceDialogProps, "open" | "onOpenChange" | "project" | "testID">) {
  const data = useHook(() => {
    const hostLogins = useSpaceHostLogins(props.open);
    const loginOnly = SPACE_LOGIN_ONLY_PROVIDERS.filter((id) => usableHostLoginOf(hostLogins.logins, id) !== null);
    const providers = useSpaceModelProviders(props.open ? props.project.path : null, loginOnly);
    return { hostLogins, providers };
  });
  return (
    <NewSpaceDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      project={props.project}
      testID={props.testID}
      listSpacePlaces={listSpacePlaces}
      getGitStatus={getGitStatus}
      hostLogins={data().hostLogins.logins}
      providers={data().providers}
      usableHostLoginOf={usableHostLoginOf}
      defaultKeySource={defaultKeySource}
      isAccessChoiceComplete={isAccessChoiceComplete}
      modelGrantOf={modelGrantOf}
      isDomainName={isDomainName}
      failureOfError={failureOfError}
      spaceFailureText={(failure, params) => spaceFailureText(translate, failure, params)}
      resolveSpaceSetupPlan={resolveSpaceSetupPlan}
      startSpaceCreation={startSpaceCreation}
      composerModelForSpaceAccess={composerModelForSpaceAccess}
    />
  );
}

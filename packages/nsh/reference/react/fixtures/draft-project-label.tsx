import { useLayoutEffect } from "react";

import { ProjectIcon, ProjectLabel } from "@/components/chat/composer/ui/DraftProjectLabel";
import { formatMessage } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { getDefaultTheme } from "@/lib/theme/themes";

import { draftProjectLabelStates } from "../../../src/ui/draft-project-label.states";
import image from "../../../src/ui/icons/book-open.svg";
import { Tag } from "./tag";

export function DraftProjectLabelFixture() {
  const theme = getDefaultTheme(new URLSearchParams(location.search).get("scheme") === "dark");

  useLayoutEffect(() => {
    const fetchAsset = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      switch (url.pathname) {
        case "/api/projects/draft-icon-loaded/icon":
          return fetchAsset(image);
        case "/api/projects/draft-icon-pending/icon":
          return new Promise<Response>(() => {});
        case "/api/projects/draft-icon-invalid/icon":
          return new Response("invalid", { headers: { "content-type": "image/svg+xml" } });
        default:
          return fetchAsset(input, init);
      }
    };
    return () => { globalThis.fetch = fetchAsset; };
  }, []);

  return (
    <div dir="ltr" className="flex flex-col items-start gap-3 p-4 text-base leading-6">
      {draftProjectLabelStates.map(({ id, width, direction, part, project, labelKey, labelClassName, fitLabel }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex items-start" style={{ width }}>
          <Tag id={id}>
            {part === "icon" ? <ProjectIcon project={project} theme={theme} /> : (
              <ProjectLabel
                project={labelKey ? { ...project, label: formatMessage(arabic, labelKey) } : project}
                theme={theme}
                labelClassName={labelClassName}
                fitLabel={fitLabel}
              />
            )}
          </Tag>
        </div>
      ))}
    </div>
  );
}

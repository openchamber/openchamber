import React from 'react';
import { defaultComponents, type Components } from 'streamdown';
import { Icon } from '@/components/icon/Icon';
import { z } from 'zod';
import { useMarkdownPresentation } from './MarkdownPresentationContext';
import { MarkdownImage, MarkdownParagraph, MarkdownSource, MarkdownVideo } from './MarkdownMedia';
import { isBareVideoUrl, markdownMediaCopySource, markdownMediaFilename } from './markdownVideo';
import { hastString } from './hastProperty';

const imageSource = z.string();
export const ExportSafeImage: typeof MarkdownImage = (props) => {
  const { purpose } = useMarkdownPresentation();
  if (!purpose) return <MarkdownImage {...props} />;
  const src = imageSource.safeParse(props.src);
  const source = props['data-oc-media-source'] ?? (src.success ? src.data : '');
  return (
    <span data-oc-media-source={markdownMediaCopySource(source) || undefined} data-oc-media-label="true">
      {props.alt || markdownMediaFilename(source)}
    </span>
  );
};

export const ExportSafeVideo: typeof MarkdownVideo = (props) => {
  const { purpose } = useMarkdownPresentation();
  if (!purpose) return <MarkdownVideo {...props} />;
  const source = props['data-oc-media-source'] ?? props.src ?? '';
  return (
    <span data-oc-media-source={markdownMediaCopySource(source) || undefined} data-oc-media-label="true">
      {props.title || markdownMediaFilename(source)}
    </span>
  );
};

export const ExportSafeSource: typeof MarkdownSource = (props) => {
  const { purpose } = useMarkdownPresentation();
  return purpose ? null : <MarkdownSource {...props} />;
};

export const MarkdownBodyParagraph: typeof MarkdownParagraph = (props) => {
  const { purpose } = useMarkdownPresentation();
  if (purpose) {
    const children = props.node?.children.filter((child) => child.type !== 'text' || child.value.trim());
    const only = children?.length === 1 ? children[0] : undefined;
    if (only?.type === 'element' && only.tagName === 'a') {
      const href = hastString(only.properties.href);
      const label = only.children.length === 1 && only.children[0].type === 'text'
        ? only.children[0].value
        : '';
      if (href !== undefined && href === label && isBareVideoUrl(href)) {
        return (
          <p>
            <span data-oc-media-source={markdownMediaCopySource(href) || undefined} data-oc-media-label="true">
              {markdownMediaFilename(href)}
            </span>
          </p>
        );
      }
    }
    return <defaultComponents.p {...props} />;
  }

  const blockCode = props.node?.children.some((child) => child.type === 'element' && child.tagName === 'code');
  if (blockCode) return <defaultComponents.p {...props} />;
  return <MarkdownParagraph {...props} />;
};

export const MarkdownStrong: NonNullable<Components['strong']> = ({ node: _node, ...props }) => <strong {...props} />;
export const MarkdownListItem: NonNullable<Components['li']> = ({ node: _node, ...props }) => <li dir="auto" {...props} />;
export const MarkdownPre: NonNullable<Components['pre']> = ({ children }) => (
  React.isValidElement<{ 'data-block'?: string }>(children) ? React.cloneElement(children, { 'data-block': 'true' }) : children
);
export const MarkdownSummary: NonNullable<Components['summary']> = ({ node: _node, children, ...props }) => (
  <summary {...props}>
    <span data-oc-disclosure-icon="" aria-hidden="true"><Icon name="arrow-right-s" className="size-3.5" /></span>
    <span>{children}</span>
  </summary>
);

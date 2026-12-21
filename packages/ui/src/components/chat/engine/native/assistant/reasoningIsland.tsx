import type { ComponentProps } from 'react';
import { StreamingReasoningBody } from '../../../message/parts/ReasoningBody';

export const renderReasoningIsland = (props: ComponentProps<typeof StreamingReasoningBody>) => <StreamingReasoningBody {...props} />;

import React from 'react';
import { createActivityRow } from '@/components/chat/composer/state/activityRow';
import { ActivityRowContext } from '@/hooks/useActivityRow';

export const withActivityRow = <Props extends object>(Component: React.ComponentType<Props>) => function InActivityRow(props: Props) {
    const [row] = React.useState(createActivityRow);
    return <ActivityRowContext.Provider value={row}><Component {...props} /></ActivityRowContext.Provider>;
};

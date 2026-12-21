import React from 'react';

import { MobileAccountKeysSheet } from './MobileAccountKeysSheet';
import { MobileNotificationsAsk } from './MobileNotificationsAsk';

export const MobileAccountSheets: React.FC = () => (
  <>
    <MobileAccountKeysSheet />
    <MobileNotificationsAsk />
  </>
);

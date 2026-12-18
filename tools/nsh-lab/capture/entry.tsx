import React from 'react';
import {createRoot} from 'react-dom/client';
import '@/index.css';
import '@/styles/fonts';
import '@/styles/katex-css';
const registry=async()=>{
  const [{SessionSearchInput},{SearchInMenu},{FormDockPanel},{I18nProvider},{TooltipProvider},{useUIStore},{useSessionDisplayStore}]=await Promise.all([
    import('@/components/session/SessionSearchInput'),import('@/components/search/SearchInMenu'),import('@/components/chat/FormDock'),
    import('@/lib/i18n'),import('@/components/ui/tooltip'),import('@/stores/useUIStore'),import('@/stores/useSessionDisplayStore')]);
  const [{SearchStatusMark},{DropdownMenuItem},{Icon},drafts,{useSessionUIStore},{ThemeProvider}]=await Promise.all([
    import('@/components/search/SearchStatusMark'),import('@/components/ui/dropdown-menu'),import('@/components/icon/Icon'),
    import('@/components/chat/formDrafts'),import('@/sync/session-ui-store'),import('@/components/providers/ThemeProvider')]);
  Object.assign(window,{lab:{React,createRoot,components:{SessionSearchInput,SearchInMenu,FormDockPanel,SearchStatusMark,DropdownMenuItem,Icon},
    I18nProvider,TooltipProvider,ThemeProvider,drafts,stores:{useUIStore,useSessionDisplayStore,useSessionUIStore}}});
};
if(location.pathname==='/view')void registry();
else void import('./src/main').then(registry);

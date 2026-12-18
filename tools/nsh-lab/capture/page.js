(()=>{
  const controls={search:'[data-session-search-input]',menu:'[data-search-in-menu]',form:'.chat-input-column.absolute'};
  const units={search:'SessionSearchInput',menu:'SearchInMenu',form:'FormDockPanel'};
  const targets={...controls,menu:'[data-search-in-trigger]'};
  const events=[];
  let unsafe=false;
  const permitted=['','Replay','Blue','Sky','Re','Red'];
  for(const type of ['pointerdown','click','input','focusin','keydown'])document.addEventListener(type,e=>{
    const target=Object.keys(targets).find(k=>e.target.closest?.(targets[k]))??(e.target.closest?.(controls.menu)?'menu':'other');
    const action={type,target};
    if(type==='input'){
      if(!['search','form'].includes(target)||!permitted.includes(e.target.value)){unsafe=true;return}
      action.value=e.target.value;
    }
    if(type==='keydown')action.key=['Escape','Enter','ArrowDown','ArrowUp','Tab'].includes(e.key)?e.key:'other';
    events.push(action);
  },true);
  const rect=node=>{const {x,y,width,height}=node.getBoundingClientRect();return {x,y,width,height}};
  const focusPath=(root,node)=>{
    const path=[];
    while(node&&node!==root){
      const parent=node.parentElement;
      if(!parent)return null;
      path.unshift([...parent.children].indexOf(node));
      node=parent;
    }
    return node===root?path:null;
  };
  function propsFor(node,name){
    const key=Object.keys(node).find(k=>k.startsWith('__reactFiber$'));
    let f=node[key],top=f;
    while(top.return)top=top.return;
    if(top!==top.stateNode.current)f=f.alternate;
    for(;f;f=f.return)if(f.type===lab.components[name])return f.memoizedProps;
    throw Error('No mounted target');
  }
  const encode=(item,key)=>{
    if(key==='inputRef')return {$ref:true};
    if(key==='runtimeKey')return 'fixture';
    if(item instanceof Function)return {$callback:key};
    if(Array.isArray(item))return item.map(x=>encode(x));
    if(lab.React.isValidElement(item)){
      const type=item.type===lab.React.Fragment?'fragment':item.type==='span'?'span':
        Object.keys(lab.components).find(k=>lab.components[k]===item.type);
      if(!type)throw Error('Unregistered element');
      return {$element:type,props:encode(item.props)};
    }
    if(Object(item)===item){
      if(Object.getPrototypeOf(item)!==Object.prototype)throw Error('Opaque prop');
      return Object.fromEntries(Object.entries(item).map(([k,v])=>[k,encode(v,k)]));
    }
    return item;
  };
  const decode=item=>{
    if(Array.isArray(item))return item.map(decode);
    if(Object(item)!==item)return item;
    if(item.$callback)return ()=>{};
    if(item.$ref)return {current:null};
    if(item.$element)return lab.React.createElement(item.$element==='fragment'?lab.React.Fragment:item.$element==='span'?'span':lab.components[item.$element],decode(item.props));
    return Object.fromEntries(Object.entries(item).map(([k,v])=>[k,decode(v)]));
  };
  function state(id){
    if(unsafe||location.pathname!=='/')return null;
    const node=document.querySelector(targets[id]),unit=units[id],raw=propsFor(node,unit);
    const props=encode(raw);
    const store={};
    for(const [name,fields] of Object.entries({useUIStore:['isMobile','messageSearchEnabled','fontSize','padding'],useSessionUIStore:['currentSessionId','currentSessionDirectory'],useSessionDisplayStore:['displayMode']})){
      const current=lab.stores[name].getState();
      store[name]=Object.fromEntries(fields.map(k=>[k,current[k]]));
    }
    if(id==='form')store.draft=lab.drafts.loadFormDraft(lab.drafts.formDraftScope(raw.form,raw.directory,raw.runtimeKey));
    const input=node.querySelector('input,textarea');
    const focus=input===document.activeElement?[input.selectionStart,input.selectionEnd]:
      id==='search'&&node.querySelector('[data-search-in-trigger]')===document.activeElement?'trigger':null;
    const root=document.documentElement;
    const theme={classes:root.className,style:root.style.cssText,vars:document.querySelector('#opencode-theme-variables').textContent};
    const bg=[];
    for(let p=node.parentElement;p;p=p.parentElement)bg.push(getComputedStyle(p).backgroundColor);
    return {id,unit,props,store,theme,anchor:rect(node),parent:rect(node.parentElement),focus,
      focusPath:focusPath(document.querySelector(controls[id]),document.activeElement),
      events:[...events],bg:bg.find(v=>v.startsWith('rgb('))??'rgb(255, 255, 255)'};
  }
  function measure(id){
    const node=document.querySelector(controls[id]);
    if(!node)return null;
    const rows=[...node.querySelectorAll('button,input,textarea,[role^=menuitem],label')].filter(el=>el.getBoundingClientRect().width>0);
    return {rect:rect(node),text:node.innerText,focus:focusPath(node,document.activeElement),controls:rows.map(el=>({tag:el.tagName,role:el.getAttribute('role'),
      label:el.getAttribute('aria-label'),checked:el.getAttribute('aria-checked'),value:el.value??null,
      focused:el===document.activeElement,disabled:el.matches(':disabled'),ariaDisabled:el.getAttribute('aria-disabled'),
      selected:el.getAttribute('aria-selected'),accessibility:captureAccessibility.read(el),box:rect(el)}))};
  }
  function mount({id,unit,props,store,theme,anchor,parent,focusPath:focused,focus,bg},session){
    if(location.pathname!=='/view')throw Error('Wrong realm');
    const {React,createRoot,components,I18nProvider,TooltipProvider,ThemeProvider,drafts,stores}=lab,h=React.createElement;
    for(const key in stores)stores[key].setState(store[key]);
    const actual=decode(props);
    if(store.draft)drafts.saveFormDraft(drafts.formDraftScope(actual.form,actual.directory,actual.runtimeKey),store.draft);
    globalThis.__restoreOpen=id==='menu';
    document.documentElement.className=theme.classes;
    document.documentElement.style.cssText=theme.style;
    const style=document.createElement('style');style.textContent=theme.vars;document.head.append(style);
    const root=document.querySelector('#root');
    const box=id==='form'?parent:anchor;
    Object.assign(root.style,{position:'absolute',overflow:'visible',left:box.x+'px',width:box.width+'px',height:box.height+'px',
      top:box.y+'px'});
    document.body.style.background=bg;
    const snapshot={session:[session]},subscribe=()=>()=>{};
    const runtime={currentDirectory:{get:()=>session.directory,subscribe},childStores:{pin(){},unpin(){},
      ensureChild:()=>({getState:()=>snapshot,getInitialState:()=>snapshot,subscribe})}};
    let tree=h(components[unit],actual);
    if(id==='form')tree=h(window.__openchamber_sync_runtime_context__.Provider,{value:runtime},tree);
    createRoot(root).render(h(I18nProvider,null,h(ThemeProvider,null,h(TooltipProvider,null,tree))));
    window.restoreFocus=()=>{
      if(focused){
        const el=focused.reduce((node,i)=>node?.children[i],document.querySelector(controls[id]));
        if(!el)throw Error('Recorded focus target missing');
        el.focus();
      }
      if(!focus)return;
      if(focus==='trigger'){root.querySelector('[data-search-in-trigger]').focus();return}
      const el=root.querySelector('input,textarea');el.focus();el.setSelectionRange(...focus);
    };
  }
  window.captureKit={state,measure,mount,events};
})();

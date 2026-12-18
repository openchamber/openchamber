(() => {
  const primitiveString = value => value != null && Object.getPrototypeOf(value) === String.prototype && !(value instanceof String);
  const safeText = value => primitiveString(value) && value.length <= 1024 &&
    !/(?:https?:\/\/|data:|blob:|javascript:|bearer\s|password|secret|api[_-]?key|authorization|cookie|@import|url\s*\(|\/Users\/|\/home\/)/i.test(value);
  const safeKey = key => primitiveString(key) && /^[a-zA-Z0-9_$-]{1,96}$/.test(key) &&
    !['constructor','prototype','__proto__','dangerouslySetInnerHTML','srcDoc','ref','current'].includes(key);
  const literal = value => value===null || value===true || value===false || Number.isFinite(value) ||
    (safeText(value)&&!/[<>]/.test(value));
  const registry = () => window.__captureTypes ?? new Map();
  function currentFiber(element) {
    const key = Object.keys(element).find(name => name.startsWith('__reactFiber$'));
    let fiber = element[key], root = fiber;
    while (root?.return) root = root.return;
    if (root && root.stateNode?.current !== root) fiber = fiber.alternate;
    return fiber;
  }
  const rect = element => {
    const {x,y,width,height} = element.getBoundingClientRect();
    return {x,y,width,height};
  };
  const visible = element => {
    const {width,height} = rect(element);
    return width>0 && height>0 && getComputedStyle(element).visibility==='visible';
  };
  function children(fiber, visit) {
    for (let child=fiber.child;child;child=child.sibling) visit(child);
  }
  function find(target) {
    const candidates = new Map();
    const types=new Map([...registry()].map(([id,type])=>[type,id]));
    const nodes = target.selector ? document.querySelectorAll(target.selector) : document.querySelectorAll('body *');
    for (const node of nodes) {
      if (!visible(node)) continue;
      for (let fiber=currentFiber(node);fiber;fiber=fiber.return) {
        const id=types.get(fiber.type)??types.get(fiber.elementType);
        if (!id || (target.component && target.component!==id && target.component!==id.split('#')[1])) continue;
        if (!candidates.has(fiber.alternate)) candidates.set(fiber,id);
        break;
      }
    }
    if (candidates.size>1) throw Error('Ambiguous mounted boundary; use a precise selector');
    return [...candidates.entries()][0];
  }
  function inspect(fiber) {
    const roots=[], contexts=new Set();
    function verifyContext(node,context) {
      let internal=true;
      for(let parent=node.return;parent;parent=parent.return){
        if(node===fiber)internal=false;
        if(parent.tag===10&&(parent.type?._context??parent.type)===context){
          if(internal)return;
          if(context===autoRuntime.I18nContext){contexts.add('i18n');return}
          const wrapper=parent.return?.type;
          if((wrapper?.displayName??wrapper?.name)==='DirectionProvider'&&parent.memoizedProps?.value?.direction==='ltr'){
            contexts.add('ltr-direction');return;
          }
          throw Error('Unsupported external React context; use flow');
        }
        if(parent===fiber)internal=false;
      }
      // No provider in the captured tree: both builds read the same default.
    }
    function visit(node, hostAbove) {
      if (node.tag===4) throw Error('Portals are not supported; use flow');
      for (let dep=node.dependencies?.firstContext;dep;dep=dep.next) {
        verifyContext(node,dep.context);
      }
      const host=node.stateNode instanceof Element;
      if (!hostAbove && (host || node.stateNode instanceof Text)) roots.push(node.stateNode);
      children(node, child=>visit(child,hostAbove||host));
    }
    visit(fiber,false);
    if (roots.length!==1 || !(roots[0] instanceof HTMLElement) || !visible(roots[0])) {
      throw Error('Expected one visible HTML root; use flow');
    }
    return {node:roots[0],contexts:[...contexts].sort()};
  }
  function propsCodec(reading) {
    let count=0;
    function codec(value, depth=0) {
      if (++count>2000 || depth>20) throw Error('Props exceed capture limits');
      if (reading) {
        if (!Array.isArray(value) || !['undefined','literal','array','object','disabled-callback'].includes(value[0])) throw Error('Invalid props descriptor');
        const [kind,data]=value;
        if (value.length!==(['undefined','disabled-callback'].includes(kind)?1:2)) throw Error('Invalid props descriptor shape');
        if (kind==='undefined') return undefined;
        if (kind==='disabled-callback') {
          if (depth!==1) throw Error('Invalid callback descriptor');
          return ()=>{throw Error('Isolated view callbacks are disabled; use flow')};
        }
        if (kind==='literal') {
          if (literal(data)) return data;
          throw Error('Invalid literal prop');
        }
        if (!Array.isArray(data)) throw Error('Invalid collection prop');
        if (kind==='array') return data.map(item=>codec(item,depth+1));
        const result=Object.create(null);
        for (const pair of data) {
          if (!Array.isArray(pair) || pair.length!==2 || !safeKey(pair[0]) || Object.hasOwn(result,pair[0])) throw Error('Invalid property key');
          result[pair[0]]=codec(pair[1],depth+1);
        }
        return {...result};
      }
      if (value===undefined) return ['undefined'];
      if (literal(value)) return ['literal',value];
      if (value instanceof Function && depth===1) return ['disabled-callback'];
      if (Array.isArray(value)) return ['array',value.map(item=>codec(item,depth+1))];
      if (value && Object.getPrototypeOf(value)===Object.prototype && !autoRuntime.React.isValidElement(value)) {
        const pairs=Object.entries(Object.getOwnPropertyDescriptors(value));
        if (pairs.some(([key,desc])=>!safeKey(key)||!Object.hasOwn(desc,'value'))) throw Error('Unsafe, opaque or ref prop; use flow');
        return ['object',pairs.map(([key,desc])=>[key,codec(desc.value,depth+1)])];
      }
      throw Error('Unsupported prop value; use flow');
    }
    return codec;
  }
  function focus(node) {
    const active=document.activeElement;
    if (!node.contains(active)) return null;
    const path=[];
    for (let el=active;el!==node;el=el.parentElement) path.unshift([...el.parentElement.children].indexOf(el));
    return {path,selection:Number.isInteger(active.selectionStart)?[active.selectionStart,active.selectionEnd]:null};
  }
  const inherit=['color','direction','font-family','font-size','font-style','font-weight','letter-spacing','line-height',
    'text-align','text-transform','white-space','word-spacing'];
  function capture(target) {
    const found=find(target);
    if (!found) return null;
    const [fiber,id]=found;
    const {node,contexts}=inspect(fiber);
    const root=document.documentElement;
    if (root.lang!=='en') throw Error('Only the English synthetic provider is supported');
    const ambient=getComputedStyle(node.parentElement);
    const vars=getComputedStyle(root);
    const variables=[...vars].filter(key=>/^--[\w-]+$/.test(key))
      .map(key=>[key,vars.getPropertyValue(key).trim()]).filter(([,value])=>safeText(value));
    let background='rgb(255, 255, 255)';
    for (let element=node.parentElement;element;element=element.parentElement) {
      const color=getComputedStyle(element).backgroundColor;
      if (color.startsWith('rgb(')){background=color;break}
    }
    window.__recordedBoundary=node;
    return {id,props:propsCodec(false)(fiber.memoizedProps),contexts,
      rootClasses:root.className,language:root.lang,variables,
      inherited:inherit.map(key=>[key,ambient.getPropertyValue(key)]),background,
      box:rect(node),focus:focus(node)};
  }
  let reactRoot;
  const replayRoot=()=>document.getElementById('capture-replay-root');
  async function mount(state, url) {
    if (location.pathname!=='/view' || window.__recordedBoundary) throw Error('Wrong replay realm');
    if (!/^\/assets\/[a-zA-Z0-9_.-]+\.js$/.test(url) || state.language!=='en' ||
        !/^[\w -]*$/.test(state.rootClasses) || !/^rgb\([\d ,]+\)$/.test(state.background) ||
        ![state.box.x,state.box.y,state.box.width,state.box.height].every(Number.isFinite) ||
        !Array.isArray(state.contexts) || state.contexts.some(name=>!['i18n','ltr-direction'].includes(name))) throw Error('Invalid view descriptor');
    await autoRuntime.loadChunk(url);
    const type=registry().get(state.id);
    if (!type) throw Error('Type absent from sealed registry');
    const root=document.documentElement;
    root.lang=state.language;
    root.className=state.rootClasses;
    for (const [name,value] of state.variables) {
      if (!/^--[\w-]+$/.test(name)||!safeText(value)) throw Error('Invalid theme token');
      root.style.setProperty(name,value);
    }
    const mount=replayRoot();
    Object.assign(mount.style,{position:'fixed',left:`${state.box.x}px`,top:`${state.box.y}px`,
      width:`${state.box.width}px`,height:`${state.box.height}px`});
    for (const [name,value] of state.inherited) {
      if (!inherit.includes(name)||!safeText(value)) throw Error('Invalid inherited presentation');
      mount.style.setProperty(name,value);
    }
    document.body.style.backgroundColor=state.background;
    const props=propsCodec(true)(state.props);
    if (!props || Object.getPrototypeOf(props)!==Object.prototype) throw Error('Expected a props object');
    const {React,createRoot,flushSync,I18nProvider}=autoRuntime;
    reactRoot=createRoot(mount);
    flushSync(()=>reactRoot.render(React.createElement(I18nProvider,null,React.createElement(type,props))));
    const node=mount.firstElementChild;
    if (!node) throw Error('React boundary did not mount');
    // The recorded coordinates describe the painted host, not its margins.
    const initial=rect(node);
    mount.style.left=`${2*state.box.x-initial.x}px`;
    mount.style.top=`${2*state.box.y-initial.y}px`;
    let owner=currentFiber(node);
    while (owner && registry().get(state.id)!==owner.type && registry().get(state.id)!==owner.elementType) owner=owner.return;
    if (!owner) throw Error('Mounted React owner differs from recording');
    const verified=inspect(owner);
    if (verified.node!==node || JSON.stringify(verified.contexts)!==JSON.stringify(state.contexts)) throw Error('Mount uses different React roots or providers');
    if (state.focus) {
      const active=state.focus.path.reduce((el,index)=>el?.children[index],node);
      if (!active) throw Error('Recorded focus target missing');
      active.focus({preventScroll:true});
      if (state.focus.selection) active.setSelectionRange(...state.focus.selection);
    }
    return {owner:state.id,hostTag:node.tagName,contexts:verified.contexts,rootChildren:mount.childElementCount,
      hasImage:node.matches('img,canvas')||!!node.querySelector('img,canvas'),
      appRuntimeStarted:!!window.__OPENCHAMBER_RUNTIME_APIS__,
      appNavigationEntries:performance.getEntriesByType('navigation').map(e=>new URL(e.name).pathname)};
  }
  const measuredNode=()=>window.__recordedBoundary??replayRoot().firstElementChild;
  async function settle() {
    const node=measuredNode();
    if (!node) throw Error('Boundary missing');
    const end=performance.now()+2500;
    let prior='',stable=0;
    while(performance.now()<end){
      await new Promise(requestAnimationFrame);
      if (!node.isConnected) throw Error('Boundary was replaced while settling');
      let moving=false;
      for(let el=node;el;el=el.parentElement){
        if(el.getAnimations().some(animation=>animation.playState==='running')){moving=true;break}
      }
      const next=JSON.stringify(rect(node));
      stable=next===prior&&!moving?stable+1:0;
      if(stable>=3)return true;
      prior=next;
    }
    throw Error('Boundary layout did not settle; use flow');
  }
  function measure() {
    const node=measuredNode();
    if (!node) throw Error('Boundary missing');
    const legacy=window.captureLegacySemantics;
    const controls=[node,...node.querySelectorAll(legacy?'button,input,textarea,select,a,[role],[aria-selected],label':captureAccessibility.selector)].filter(visible);
    return {rect:rect(node),text:node.innerText,focus:focus(node),controls:controls.map(el=>({
      tag:el.tagName,box:rect(el),role:el.getAttribute('role'),label:el.getAttribute('aria-label'),
      selected:el.getAttribute('aria-selected'),disabled:el.matches(':disabled'),value:el.value??null,
      ...(!legacy&&{accessibility:captureAccessibility.read(el)}),
    }))};
  }
  function hide() {
    const node=measuredNode();
    const style=node.getAttribute('style');
    node.style.setProperty('opacity','0','important');
    return () => style===null?node.removeAttribute('style'):node.setAttribute('style',style);
  }
  window.autoCapture={capture,mount,measure,hide,settle,unmount(){
    autoRuntime.flushSync(()=>reactRoot.unmount());
    return replayRoot().childElementCount;
  }};
})();

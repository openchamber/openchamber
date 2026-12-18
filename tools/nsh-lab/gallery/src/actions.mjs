// This function runs inside the page, both interactively and under CDP.
export function install(doc,targets){
  const events=[];
  const nodes=id=>Array.from(doc.querySelectorAll(targets[id])).filter(el=>el.getBoundingClientRect().width>0&&el.checkVisibility({visibilityProperty:true}));
  function lookup(id){
    const found=nodes(id);
    if(found.length!==1)throw Error(`Expected one ${id}, found ${found.length}`);
    return found[0];
  }
  function target(el){
    return Object.keys(targets).find(id=>id!=='root'&&nodes(id).length===1&&nodes(id)[0].contains(el));
  }
  const state=id=>{
    const el=lookup(id);
    return {text:el.innerText?.trim(),value:el.value,focus:doc.activeElement===el,range:Number.isInteger(el.selectionStart)?[el.selectionStart,el.selectionEnd]:undefined,
      expanded:el.getAttribute('aria-expanded'),checked:el.getAttribute('aria-checked')??el.getAttribute('aria-pressed')};
  };
  const snapshot=()=>Object.fromEntries(Object.keys(targets).filter(k=>nodes(k).length===1).map(k=>[k,state(k)]));
  let saved, lastKey;
  doc.addEventListener('gallery-reset',()=>{events.length=0;saved=null;lastKey=null});
  const remember=()=>{saved=snapshot()};
  function add(item){
    if(item.type==='range'&&events.at(-1)?.type==='range'&&events.at(-1).id===item.id&&
      events.at(-1).range.join()===item.range.join())return;
    events.push(item);
    doc.defaultView.requestAnimationFrame(remember);
  }
  doc.addEventListener('focusin',e=>{
    const id=target(e.target);
    if(id&&e.target.matches('input,textarea'))add({type:'focus',id});
  },true);
  doc.addEventListener('click',e=>{
    const id=target(e.target);
    if(id&&!e.target.closest('input,textarea')&&e.detail>0)add({type:'click',id});
  },true);
  doc.addEventListener('keydown',e=>{
    if(e.isComposing||e.key.length===1&&!e.ctrlKey&&!e.metaKey&&!e.altKey||['Shift','Control','Alt','Meta'].includes(e.key))return;
    lastKey=e.key;
    add({type:'key',key:e.key,code:e.code,vk:e.keyCode,modifiers:+e.altKey+2*e.ctrlKey+4*e.metaKey+8*e.shiftKey});
  },true);
  doc.addEventListener('keyup',()=>{lastKey=null},true);
  doc.addEventListener('input',e=>{
    const id=target(e.target);
    if(!id||!e.target.matches('input,textarea'))return;
    if(!lastKey&&e.data!=null)add({type:'text',id,text:e.data});
    remember();
  },true);
  doc.addEventListener('selectionchange',()=>{
    const el=doc.activeElement,id=target(el);
    if(id&&Number.isInteger(el.selectionStart)&&!lastKey){
      const range=[el.selectionStart,el.selectionEnd];
      add({type:'range',id,range});
    }
    remember();
  });
  return {lookup,snapshot,events,save:()=>{
    const post=snapshot();
    for(const [id,facts] of Object.entries(post)){
      if(id==='root'&&Object.keys(post).length>1){delete post[id];continue}
      if(Array.isArray(facts.range)){
        if(saved?.[id]?.focus){facts.focus=true;facts.range=saved[id].range}
      }else{
        delete facts.value;
        delete facts.focus;
      }
    }
    return {steps:events,post};
  }};
}

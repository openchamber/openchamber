import { DEEP_DOM } from './_reach-dom.mjs';

// Shared reach helpers for the pool-handoff discovery screens (files, chat, sidebar).
export const SESSION = '/';
export const PHONE_MAX = 700; // viewport width at or below which the app uses the phone layout

export const centre = sel => `(() => { ${DEEP_DOM}
  for (const e of deepElements(${JSON.stringify(sel)})) { const point = deepPoint(e); if (point) return point; }
  return null;
})()`;

const SEARCH_SESSIONS = '[aria-label="Search sessions"], [placeholder="Search sessions"]';
const SESSIONS_OPENER = '[aria-label="Open sessions and projects"], [aria-label="Open sessions"], [aria-label="Open session switcher"]';

// The phone drawer can keep a second search field mounted behind the visible sheet.
export const wired = centre(SEARCH_SESSIONS);

export async function waitApp(page) {
  await page.waitFor(centre(`[aria-label="Customize sections"], ${SESSIONS_OPENER}`), 60000);
  await page.sleep(700);
  // The stand windows sit on Xvfb without a window manager: the first press into an inactive window
  // carries a stray pointermove, and NSH drops that tap. Spend it on the header's empty edge.
  const w = await page.eval('innerWidth').catch(() => 1440);
  await page.click(Math.round(w * 0.55), 6).catch(() => null);
  await page.sleep(250);
}

// A lane's browser window is reused between runs, so a context panel left open by an earlier run
// would shrink the content column on one side only. Close it before measuring.
export async function closePanels(page) {
  for (let i = 0; i < 6; i++) {
    const c = await page.eval(`(()=>{
      const cands=[...document.querySelectorAll('button,[role="button"]')].filter(x=>{
        const r=x.getBoundingClientRect();
        if(r.width===0||r.height===0||r.y>140||r.x<innerWidth*0.6)return false;
        const n=(x.getAttribute('aria-label')||'').trim();
        const t=(x.innerText||'').trim();
        return /^close/i.test(n)||/^(✕|×)$/.test(t);
      });
      cands.sort((a,b)=>b.getBoundingClientRect().x-a.getBoundingClientRect().x);
      const e=cands[0];if(!e)return null;const r=e.getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2,label:(e.getAttribute('aria-label')||e.innerText||'').trim()}})()`);
    if (!c) return;
    await page.click(c.x, c.y);
    await page.sleep(700);
  }
}

// The sidebar is a column on desktop and a drawer on the phone; open the drawer when needed.
export async function openSidebar(page) {
  const phone = (await page.eval('innerWidth')) <= PHONE_MAX;
  if (!phone) return;
  if (await page.eval(wired)) return;
  for (let i = 0; i < 8; i++) {
    const c = await page.eval(centre(SESSIONS_OPENER));
    if (c) {
      await page.click(c.x, c.y);
      if (await page.waitFor(wired, 3000).catch(() => null)) return;
    }
    await page.sleep(500);
  }
  throw Error('sidebar drawer did not open');
}

// The sidebar column (desktop) or drawer (phone): the innermost box at least 200x300 that is not the page.
export const sidebarBox = `(() => { ${DEEP_DOM}
  const a = [...deepElements(${JSON.stringify(SEARCH_SESSIONS)})].find(deepPoint);
  for (let e = a; e && e !== document.body; e = deepParent(e)) {
    const r = e.getBoundingClientRect();
    const maxWidth = innerWidth <= ${PHONE_MAX} ? innerWidth : innerWidth * 0.95;
    if (r.width >= 200 && r.height >= 300 && r.width <= maxWidth && r.height <= innerHeight) {
      return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};
    }
  }
  return null;
})()`;

export const sidebarClip = `(()=>{const p=${sidebarBox};return p?[p.x,p.y,p.width,p.height]:null})()`;

export const findControl = (name, starts = true) => `(()=>{${DEEP_DOM}const n=${JSON.stringify(name)};
  const e=[...deepElements('button,[role="button"],[role="menuitem"],[role="treeitem"]')].find(x=>{
    const v=(x.getAttribute('aria-label')||x.innerText||'').replace(/\\s+/g,' ').trim();
    return (${starts ? 'v.startsWith(n)' : 'v===n'})&&x.getBoundingClientRect().width>0});
  if(!e)return null;const r=e.getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+r.height/2,expanded:e.getAttribute('aria-expanded')}})()`;

export async function clickControl(page, name, starts = true) {
  const c = await page.waitFor(findControl(name, starts), 15000);
  await page.click(c.x, c.y);
  await page.sleep(900);
  return c;
}

export async function hasControl(page, name, starts = true) {
  return !!(await page.eval(findControl(name, starts)).catch(() => null));
}

// A band of the sidebar around the first of the named controls: the screen's own surface in the column.
export function band(anchors, back, forward) {
  const names = JSON.stringify(anchors);
  return `(()=>{const p=${sidebarBox};if(!p)return null;
    const names=${names};
    const el=[...deepElements('button,[role="button"],[role="menuitem"],[role="treeitem"]')].find(x=>{
      const v=(x.getAttribute('aria-label')||x.innerText||'').replace(/\\s+/g,' ').trim();
      return names.some(n=>v.startsWith(n))&&x.getBoundingClientRect().width>0});
    if(!el)return null;
    const r=el.getBoundingClientRect();
    const y=Math.max(p.y,r.y-${back}), bottom=Math.min(p.bottom,r.y+r.height+${forward});
    return [p.x,y,p.width,bottom-y]})()`;
}

// Leave the composer empty: a draft typed by an earlier run would otherwise be compared as content.
export async function clearComposer(page) {
  const c = await page.eval(composerBox);
  if (!c) return;
  if (!c.text.trim()) return;
  await page.click(c.x, c.y);
  await page.sleep(200);
  for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 });
  for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
  await page.sleep(400);
}

export const composerInput = `(()=>{const e=[...document.querySelectorAll('textarea,[contenteditable="true"],[role="textbox"]')]
  .find(x=>{const r=x.getBoundingClientRect();return r.width>120&&r.height>20});
  if(!e)return null;const r=e.getBoundingClientRect();
  return {x:r.x+r.width/2,y:r.y+r.height/2,text:String(e.value??e.innerText??'')}})()`;

export const composerBox = `(()=>{const e=[...document.querySelectorAll('textarea,[contenteditable="true"],[role="textbox"]')]
  .find(x=>{const r=x.getBoundingClientRect();return r.width>120&&r.height>20});
  if(!e)return null;
  let best=null;
  for(let p=e,i=0;p&&p!==document.body&&i<10;i++,p=p.parentElement){
    const r=p.getBoundingClientRect();
    if(!r.width||r.width<250)break;
    if(r.height>420)break;
    best={x:r.x,y:r.y,width:r.width,height:r.height};
  }
  return best})()`;

// Type into the composer the way a person does: click it, clear it, then insert the text.
export async function typeIntoComposer(page, text) {
  const c = await page.waitFor(composerInput, 30000);
  await page.click(c.x, c.y);
  await page.sleep(250);
  if (c.text.trim()) await clearComposer(page);
  for (const type of ['keyDown', 'keyUp']) await page('Input.dispatchKeyEvent', { type, key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, nativeVirtualKeyCode: 65, modifiers: 2 });
  await page('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
  await page.sleep(120);
  await page('Input.insertText', { text });
  await page.sleep(700);
}

// The transcript scroller: the scrollable ancestor of a per-message control.
export const scroller = `(()=>{
  const a=document.querySelector('[aria-label="Copy message text"],[aria-label="Copy code"]');
  if(a)for(let e=a;e&&e!==document.body;e=e.parentElement){
    const s=getComputedStyle(e);
    if(!/(auto|scroll)/.test(s.overflowY))continue;
    const r=e.getBoundingClientRect();
    if(r.width>400&&r.height>300)return {x:r.x,y:r.y,width:r.width,height:r.height};
  }
  let best=null;
  for(const e of document.querySelectorAll('body *')){
    const s=getComputedStyle(e);if(!/(auto|scroll)/.test(s.overflowY))continue;
    const r=e.getBoundingClientRect();if(r.width<300||r.height<300)continue;
    if(!best||r.width*r.height>best.width*best.height)best={x:r.x,y:r.y,width:r.width,height:r.height};}
  return best})()`;

// The files panel: the innermost box around the file search field that is not the page.
export const filesPanelClip = `(()=>{const a=[...document.querySelectorAll('input,[role="textbox"],textarea')]
  .find(e=>/search files/i.test(e.getAttribute('placeholder')||e.getAttribute('aria-label')||''));
  if(!a)return null;
  for(let e=a;e&&e!==document.body;e=e.parentElement){const r=e.getBoundingClientRect();
    if(r.width>=320&&r.height>=280&&r.width<=innerWidth-280&&r.height<=innerHeight)return [r.x,r.y,r.width,r.height];}
  return null})()`;

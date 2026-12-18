import {setTimeout as wait} from 'node:timers/promises';

// Read the rendered bars, not a timer inferred from navigation or a CSS animation.
function observe(){
  const icons=document.querySelectorAll('[data-testid="agents-page-load-failed-model-status-icon"]');
  const bars=icons[0]?.firstElementChild?.children;
  if(icons.length!==1||bars?.length!==8)throw Error('Expected one eight-bar model spinner');
  const opacity=Array.from(bars,bar=>Number(getComputedStyle(bar).opacity));
  const phase=opacity.indexOf(1);
  const tail=[1,.82,.66,.52,.4,.32,.26,.22];
  if(phase<0||opacity.some((v,i)=>v!==tail[(phase-i+8)%8]))throw Error('Unexpected model spinner phase');
  return {phase,now:performance.now()};
}

export async function alignSpinner(c){
  const read=()=>c.evaluate(`(${observe})()`);
  await c.call('Emulation.setVirtualTimePolicy',{policy:'pause'});
  let current=await read();
  async function advance(target){
    // Even if already aligned, require a live clock to advance through a cycle.
    const budget=250*((target-current.phase+8)%8||8);
    const end=current.now+budget;
    await c.call('Emulation.setVirtualTimePolicy',{policy:'advance',budget});
    const limit=performance.now()+5000;
    do{
      await wait(25);
      current=await read();
      if(Math.abs(current.now-end)<1&&current.phase===target)return;
    }while(performance.now()<limit);
    throw Error('Model spinner did not reach the requested phase');
  }
  await advance(0);
  async function capture(file){
    await c.screenshot(file);
    const after=await read();
    if(after.phase!==current.phase||after.now!==current.now)throw Error('Model spinner moved during capture');
  }
  return {advance,capture};
}

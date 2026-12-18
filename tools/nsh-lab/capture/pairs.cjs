'use strict';
// Artifacts are physical component crops. The page viewport belongs to state.json.
function pair(unit,id,reference,candidate){
  const shot=frame=>({...frame,regions:frame.regions.map(r=>({
    ...r,id:r.parent===null?id:r.id,parent:r.parent==='root'?id:r.parent
  }))});
  const {width,height}=reference.regions[0];
  return {schema:1,unit,id,theme:'light',side:'react',viewport:{width,height},
    reference:shot(reference),candidate:shot(candidate),changes:[]};
}
module.exports={pair};

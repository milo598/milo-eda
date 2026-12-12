const {test} = require('node:test');
const assert = require('node:assert/strict');
const m = require('../extension/iframe/board.js');

function mock() {
  const current={uuid:'board',documentType:3};
  const wire = { getState_Net:()=> 'CLK',getState_Layer:()=>1,getState_PrimitiveId:()=> 'l1',
    getState_StartX:()=>0,getState_StartY:()=>0,getState_EndX:()=>100,getState_EndY:()=>0,getState_LineWidth:()=>8 };
  const api={
    dmt_Project:{getCurrentProjectInfo: async()=>({uuid:'proj'})},
    dmt_SelectControl:{getCurrentDocumentInfo:async()=>({...current})},
    dmt_Pcb:{getPcbInfo:async()=>({name:'board'})},
    pcb_Layer:{getAllLayers:async()=>[{id:1,name:'top',type:'SIGNAL'},{id:3,type:'SILKSCREEN'}]},
    pcb_PrimitiveLine:{getAll:async()=>[wire,{getState_Layer:()=>3}]},
    pcb_PrimitiveComponent:{getAll:async()=>[]},pcb_PrimitiveVia:{getAll:async()=>[]},
    pcb_Drc:{check:async(...args)=>{ assert.deepEqual(args,[true,false,false]);return false; }},
    pcb_Document:{navigateToCoordinates:async(x,y)=>Math.abs(x-100)<1e-6 && y===0},
  };
  return {api,current,wire};
}
const args = [3,['SIGNAL','PLANE']];
test('demo has five review hints, not five DRC errors',()=>{
  assert.deepEqual(m.audit(m.demo()).map(i=>i.kind).sort(),['非标准角度','回流待查','直角转弯','长斜线','短线段'].sort());
});
test('do not join different nets or layers',()=>{
  const b={vias:[],lines:[m.line('a','A',1,[0,0],[2,0],0.2),m.line('b','B',1,[2,0],[2,2],0.2),
    m.line('c','A',2,[2,0],[2,2],0.2)]};
  assert.equal(m.audit(b).length,0);
});
test('exactly 1 mm from PGND in adjacent grid cell',()=>{
  const vias=[{net:'CLK',x_mm:-0.1,y_mm:2},{net:'PGND',x_mm:0.9,y_mm:2}];
  assert.equal(m.audit({lines:[],vias}).length,0);
  vias[1].x_mm+=0.01;
  assert.equal(m.audit({lines:[],vias}).length,1);
});
test('mil to mm / non-copper excluded / DRC false remains false / navigate',async()=>{
  const {api}=mock(), b=await m.read(api,...args);
  assert.equal(b.lines.length,1);
  assert.equal(b.lines[0].length_mm,2.54);
  assert.equal(await m.drc(api,...args,b),false);
  await m.locate(api,...args,b,{x:2.54,y:0});
});
test('board switching and stale geometry block actions',async()=>{
  const {api,current,wire}=mock(), b=await m.read(api,...args);
  current.uuid='other';
  await assert.rejects(m.drc(api,...args,b),/目标板/);
  current.uuid='board';
  wire.getState_EndX=()=>200;
  await assert.rejects(m.locate(api,...args,b,{}),/内容已变化/);
});
test('never treat an unknown result or a demo as a pass',async()=>{
  const {api}=mock(), b=await m.read(api,...args);
  api.pcb_Drc.check=async()=>null;
  await assert.rejects(m.drc(api,...args,b),/有效/);
  await assert.rejects(m.drc(api,...args,m.demo()),/示例/);
});
test('refuse non-PCB documents and missing data',async()=>{
  const {api,current}=mock();
  current.documentType=1;
  await assert.rejects(m.read(api,...args),/PCB/);
  current.documentType=3;
  api.pcb_PrimitiveVia.getAll=async()=>null;
  await assert.rejects(m.read(api,...args),/不完整/);
});
test('external module selection is restricted',async()=>{
  const {getGuide,getSource}=await import('../connector/sources.mjs');
  await assert.rejects(getGuide(4,'../../bad'),/请选择/);
  await assert.rejects(getSource('secret'),/不支持/);
  const {verified}=await import('../connector/sources.mjs');
  assert.throws(()=>verified('tools/route_score.py','unverified file'),/不一致/);
});
test('optional upstream bridge', {skip: !process.env.MILO_LAYOUT_DIR},async()=>{
  const {scoreBoard}=await import('../connector/score.mjs');
  const {getGuide}=await import('../connector/sources.mjs');
  const result=await scoreBoard(m.demo());
  assert.equal(result.metrics.total_lines,4);
  assert.equal(result.cost_score.total,1713.12);
  const guide=await getGuide(2,'motor_bms');
  assert.match(guide.step,/Phase 2/);
  assert.ok(guide.reference.length>50);
});

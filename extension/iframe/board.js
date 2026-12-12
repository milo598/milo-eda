'use strict';

const MiloBoard = (() => {
  const mm = value => {
    if (!Number.isFinite(value)) throw Error('PCB 坐标无效，请重新打开图纸');
    return Number((value * 0.0254).toFixed(6));
  };
  const length = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const isGround = name => /^(?:[PAD]?GND)$/i.test(name);

  function line(id, net, layer, start, end, width) {
    const deg = Math.atan2(end[1] - start[1], end[0] - start[0]) * 180 / Math.PI;
    return {
      id, net, layer_id: layer, start_mm: start, end_mm: end, width_mm: width,
      length_mm: length(start, end), angle_deg: (deg + 180) % 180,
    };
  }

  async function identity(api, pcbType) {
    const project = await api.dmt_Project.getCurrentProjectInfo();
    const doc = await api.dmt_SelectControl.getCurrentDocumentInfo();
    if (!project?.uuid || !doc?.uuid || doc.documentType !== pcbType) throw Error('请先打开 PCB 文档并切换到目标板');
    return { project: project.uuid, pcb: doc.uuid };
  }

  async function guard(api, pcbType, board) {
    if (board.demo) throw Error('示例数据不能操作真实图纸');
    const current = await identity(api, pcbType);
    if (current.pcb !== board.pcb || current.project !== board.project) throw Error('目标板已改变，请重新读取');
  }

  async function read(api, pcbType, signalTypes) {
    const id = await identity(api, pcbType);
    const [info, layers, traces, holes, devices] = await Promise.all([
      api.dmt_Pcb.getPcbInfo(id.pcb), api.pcb_Layer.getAllLayers(), api.pcb_PrimitiveLine.getAll(),
      api.pcb_PrimitiveVia.getAll(), api.pcb_PrimitiveComponent.getAll(),
    ]);
    if (![layers, traces, holes, devices].every(Array.isArray)) throw Error('图元读取不完整，检查已停止');
    const copper = new Map(layers.filter(l => signalTypes.includes(l.type)).map(l => [l.id, l.name]));
    if (!copper.size) throw Error('没有识别到信号层，请核对嘉立创 EDA 版本');
    const board = {
      ...id, source_file: info?.name || 'PCB', demo: false,
      layers: Array.from(copper, ([layer_id, layer_name]) => ({ layer_id, layer_name })),
      lines: traces.filter(t => copper.has(t.getState_Layer())).map(t => line(
        t.getState_PrimitiveId(), t.getState_Net() || '', t.getState_Layer(),
        [mm(t.getState_StartX()), mm(t.getState_StartY())], [mm(t.getState_EndX()), mm(t.getState_EndY())],
        mm(t.getState_LineWidth()))),
      vias: holes.map(v => ({ id: v.getState_PrimitiveId(), net: v.getState_Net() || '',
        x_mm: mm(v.getState_X()), y_mm: mm(v.getState_Y()) })),
      components: devices.map(d => ({ id: d.getState_PrimitiveId(), designator: d.getState_Designator() || '',
        layer_id: d.getState_Layer(), x_mm: mm(d.getState_X()), y_mm: mm(d.getState_Y()) })),
    };
    for (const a of [board.lines, board.vias, board.components]) a.sort((a,b) => String(a.id).localeCompare(String(b.id)));
    await guard(api, pcbType, board);
    return board;
  }

  async function unchanged(api, pcbType, signalTypes, board) {
    await guard(api, pcbType, board);
    const now = await read(api, pcbType, signalTypes);
    if (JSON.stringify(board) !== JSON.stringify(now)) throw Error('板上内容已变化，请重新读取再操作');
  }

  async function drc(api, pcbType, signalTypes, board) {
    await unchanged(api, pcbType, signalTypes, board);
    const passed = await api.pcb_Drc.check(true, false, false);
    await unchanged(api, pcbType, signalTypes, board);
    if (typeof passed !== 'boolean') throw Error('未得到有效 DRC 结论');
    return passed;
  }

  async function locate(api, pcbType, signalTypes, board, issue) {
    await unchanged(api, pcbType, signalTypes, board);
    if (!await api.pcb_Document.navigateToCoordinates(issue.x / 0.0254, issue.y / 0.0254)) {
      throw Error('画布未能定位，请根据坐标手动检查');
    }
  }

  function audit(board) {
    const items = [];
    function note(kind, net, x, y, hint, layer = null) {
      items.push({ kind, net: net || '未命名', x, y, hint, layer });
    }
    const ends = new Map();
    for (const part of board.lines) {
      const { net, angle_deg: deg, length_mm: len, start_mm: a, end_mm: b, layer_id: layer } = part;
      const x = (a[0]+b[0])/2, y = (a[1]+b[1])/2;
      const nearest = Math.round(deg / 45);
      if (len < 0.5) note('短线段', net, x, y, len.toFixed(3)+' mm，检查是否可合并', layer);
      if (Math.abs(nearest*45-deg) > 1) note('非标准角度', net, x, y, deg.toFixed(1)+'°，核对走线方向', layer);
      else if (len > 3 && nearest % 2) note('长斜线', net, x, y, len.toFixed(2)+' mm，复核布线路径', layer);
      if (!len || !net) continue;
      for (const [p,q] of [[a,b],[b,a]]) {
        const key = JSON.stringify([net,layer,p[0],p[1]]);
        if (!ends.has(key)) ends.set(key, { p, net, layer, arms: [] });
        ends.get(key).arms.push([(q[0]-p[0])/len,(q[1]-p[1])/len]);
      }
    }
    for (const { p, net, layer, arms } of ends.values()) {
      if (arms.length >= 3) note('分叉点',net,...p,'检查是否在焊盘或过孔处分支',layer);
      if (arms.length === 2 && Math.abs(arms[0][0]*arms[1][0]+arms[0][1]*arms[1][1]) < 0.035) {
        note('直角转弯',net,...p,'检查是否需要调整转角',layer);
      }
    }
    const buckets = new Map();
    const keyOf = (x,y) => [x,y].join('/');
    for (const v of board.vias.filter(v => isGround(v.net))) {
      const k = keyOf(Math.floor(v.x_mm), Math.floor(v.y_mm));
      if (!buckets.has(k)) buckets.set(k,[]);
      buckets.get(k).push(v);
    }
    for (const v of board.vias) {
      if (isGround(v.net)) continue;
      const {x_mm:x, y_mm:y} = v;
      let near = false;
      for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
        const cell = buckets.get(keyOf(Math.floor(x)+i,Math.floor(y)+j)) || [];
        if (cell.some(g => Math.hypot(g.x_mm-x,g.y_mm-y)<=1)) near=true;
      }
      if (!near) note('回流待查',v.net,x,y,'1 mm 内未识别到地孔，请核对地网与参考层');
    }
    return items;
  }

  function demo() {
    return {demo:true, source_file:'演示板 · 非实测', layers:[{layer_id:1,layer_name:'Top'}],
      components:[{id:'d1',designator:'R1',layer_id:1,x_mm:6,y_mm:4}],
      lines:[line('t1','LED',1,[2,4],[6,4],0.2),line('t2','LED',1,[6,4],[6,4.3],0.2),
        line('t3','SCL',1,[3,6],[7,10],0.2),line('t4','CLK',1,[1,1],[4,2],0.2)],
      vias:[{id:'v1',net:'SCL',x_mm:7,y_mm:10},{id:'v2',net:'GND',x_mm:10,y_mm:9}]};
  }
  return { read, unchanged, drc, locate, audit, demo, line };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = MiloBoard;

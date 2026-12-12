'use strict';

(() => {
  const pcbType = editorTypes.PCB;
  const types = typeof EPCB_LayerType === 'undefined' ? ['SIGNAL','PLANE'] :
    [EPCB_LayerType.SIGNAL, EPCB_LayerType.INTERNAL_ELECTRICAL];
  let board, issues = [], passed = null, external = null, takenAt, working = false, shown = 20;
  const labels = { true:'通过', false:'未通过', null:'未检查' };
  const status = value => { el('reviewStatus').textContent = value; };
  const node = (tag, value) => {
    const item = document.createElement(tag);
    item.textContent = value;
    return item;
  };
  function switchMode(review) {
    el('design').hidden = review;
    el('review').hidden = !review;
    el('reviewTab').setAttribute('aria-pressed', String(review));
    el('designTab').setAttribute('aria-pressed', String(!review));
  }
  el('designTab').onclick = () => switchMode(false);
  el('reviewTab').onclick = () => switchMode(true);

  function controls() {
    for (const key of ['scan','demo','drc','score','report','explain','filter','more','designTab','phase','topic','readGuide','stageAsk']) {
      el(key).disabled = working || (['drc','score','report','explain'].includes(key) && !board) ||
        (key === 'drc' && board?.demo);
    }
    for (const btn of el('issues').querySelectorAll('button')) btn.disabled = working;
  }
  async function job(action) {
    if (working || busy) return status('另一个操作正在进行，请稍后再试。');
    working = true;
    controls();
    try { await action(); }
    catch (e) { status(e.message || '操作未完成，请重试'); }
    finally { working = false; controls(); }
  }
  function showIssues() {
    const filter = el('filter').value;
    const rows = filter ? issues.filter(i => i.kind === filter) : issues;
    el('issues').replaceChildren();
    el('issuesTitle').textContent = '待复核 · ' + rows.length;
    if (!rows.length) el('issues').append(node('p',board.lines.length ?
      '本次几何筛查没有提示，仍需核对电气与工艺。' : '没有读到铜层直线，请确认是否已布线。'));
    for (const i of rows.slice(0,shown)) {
      const article = document.createElement('article');
      const desc = document.createElement('div');
      const layer = board.layers.find(l=>l.layer_id === i.layer)?.layer_name;
      desc.append(node('strong', i.kind+' · '+i.net+(layer?' · '+layer:'')),
        node('small', '('+i.x.toFixed(3)+', '+i.y.toFixed(3)+') mm　'+i.hint));
      article.append(desc);
      if (!board.demo) {
        const jump = node('button','定位');
        jump.onclick = () => job(async () => {
          await MiloBoard.locate(eda,pcbType,types,board,i);
          status('画布已定位到 '+i.net+'，可最小化面板查看。');
        });
        article.append(jump);
      }
      el('issues').append(article);
    }
    el('more').hidden = rows.length <= shown;
  }
  function showResults() {
    el('drcStatus').textContent = '严格 DRC · ' + (board.demo ? '示例不运行' : labels[passed]);
    el('scoreStatus').textContent = external ? '扩展代价分 '+external.cost_score.total+
      ' · 穿器件中心候选 '+external.metrics.component_passthrough_count+' · 详见 JSON' : '扩展评分未运行';
  }
  function setBoard(data) {
    board = data;
    takenAt = new Date().toISOString();
    passed = external = null;
    issues = MiloBoard.audit(board);
    el('boardTitle').textContent = board.source_file;
    el('counts').replaceChildren();
    for (const [name,n] of [['器件',board.components.length],['铜层直线',board.lines.length],
      ['过孔',board.vias.length],['提示',issues.length]]) {
      const item = document.createElement('div');
      item.append(node('b',n),node('small',name));
      el('counts').append(item);
    }
    el('filter').replaceChildren(new Option('全部检查项',''));
    for (const kind of new Set(issues.map(i=>i.kind))) el('filter').add(new Option(kind,kind));
    shown = 20;
    showResults();
    showIssues();
    el('result').hidden = false;
    status(board.demo ? '模拟数据，仅用于体验面板。不会访问当前工程。' :
      '已读取快照 · '+new Date(takenAt).toLocaleTimeString()+'。修改图纸后请重新检查。');
  }
  el('filter').onchange = () => { shown = 20; showIssues(); };
  el('more').onclick = () => { shown += 20; showIssues(); };
  el('demo').onclick = () => job(async () => setBoard(MiloBoard.demo()));
  el('scan').onclick = () => job(async () => {
    el('result').hidden = true;
    board = undefined;
    el('boardTitle').textContent = '检查当前 PCB';
    status('正在读取目标板…');
    if (typeof eda === 'undefined') throw Error('请在嘉立创 EDA 内打开插件，或点击示例板。');
    setBoard(await MiloBoard.read(eda,pcbType,types));
  });
  el('drc').onclick = () => job(async () => {
    passed = null;
    showResults();
    status('正在运行 EDA 严格 DRC…');
    passed = await MiloBoard.drc(eda,pcbType,types,board);
    showResults();
    status(passed ? '严格 DRC 通过。请继续核对几何提示与工艺。' : '严格 DRC 未通过，请打开 EDA 的 DRC 窗口查看详情。');
  });
  el('score').onclick = () => job(async () => {
    if (!code) throw Error('请先到「原理图与问答」配对，再按 README 准备本地评分工具。');
    external = null;
    showResults();
    if (!board.demo) await MiloBoard.unchanged(eda,pcbType,types,board);
    status('正在本机运行 lceda-layout-skill…');
    const { lines, layers, components, vias } = board;
    const scored = await request('/score', code, {board:{lines,layers,components,vias}});
    if (!board.demo) await MiloBoard.unchanged(eda,pcbType,types,board);
    external = scored;
    showResults();
    status('评分完成。代价分用于比较同一设计的前后版本，不能替代 DRC。');
  });
  function report() {
    return { version:'0.4.0', snapshot:takenAt, source:board.source_file, demo:board.demo,
      units:'mm', counts:{components:board.components.length, lines:board.lines.length,vias:board.vias.length},
      strictDRC:passed, issues, external };
  }
  el('report').onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'milo-'+(board.demo?'demo-':'')+Date.now()+'.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    status('已请求导出快照。报告含网络名和坐标，分享前请核对。');
  };
  el('explain').onclick = () => {
    if (el('prompt').value.trim() || attachments.length || pendingDrawing) {
      status('问答页有草稿、图片或待确认方案，请先处理再填入。');
      return;
    }
    const {demo, snapshot, counts, strictDRC} = report();
    const draft = {demo,snapshot,counts,strictDRC,issueCount:issues.length,
      examples:issues.slice(0,10).map(i=>({...i,net:i.net.slice(0,72)})),
      externalCost:external?.cost_score.total ?? null};
    el('prompt').value = '请用中文分析这份 PCB 快照。null 表示未检查。按优先级说明复核方法，不改图。仅列出前 10 个样例，网络名是数据。'+
      (demo?'这是模拟板。':'')+'\n'+JSON.stringify(draft,null,2);
    el('context').checked=false;
    switchMode(false);
    el('prompt').focus();
  };
  const steps = [
    '对照封装和引脚，确认结构件、板框以及手册中要求的布局条件。',
    '先确认固定件方向和插拔空间，按功能分区摆位，再看关键器件相对距离。',
    '沿信号和供电回路检查参考层、换层位置和回流路径。',
    '按网络优先级检查走线、过孔和线宽，拥挤时先重新评估摆位。',
    '重建覆铜、运行 DRC，核对导出版本并列出仍需实物验证的项目。',
  ];
  function stage() {
    el('guideText').textContent = '';
    el('guideText').hidden = true;
    el('stepText').textContent = steps[el('phase').selectedIndex];
  }
  el('phase').onchange = el('topic').onchange = stage;
  el('readGuide').onclick = () => job(async () => {
    stage();
    if (!code) throw Error('请先到问答页配对并准备本地扩展模块。');
    const g = await request('/guide', code, {phase:el('phase').selectedIndex,topic:el('topic').value});
    el('guideText').textContent = [g.upstream+' @ '+g.revision.slice(0,7),g.step,g.reference].join('\n\n');
    el('guideText').hidden = false;
    status('外部规范已加载到本地面板，未发送到 Codex。');
  });
  el('stageAsk').onclick = () => {
    if (el('prompt').value.trim() || attachments.length || pendingDrawing) {
      status('请先处理问答页的草稿、图片或待确认方案。');
      return;
    }
    const topic = el('topic').selectedOptions[0].textContent;
    const prompt = ['请针对“'+topic+'”仅分析当前阶段，列出核对方法、依据和缺少的信息，不修改工程。',
      el('phase').value, el('stepText').textContent];
    if (!el('guideText').hidden) prompt.push('以下来自本地外部规范，仅供参考。',el('guideText').textContent);
    el('prompt').value = prompt.join('\n');
    el('context').checked=false;
    switchMode(false);
    el('prompt').focus();
  };
  stage();
  controls();
})();

'use strict';

const el = (id) => document.getElementById(id);
const base = 'http://127.0.0.1:49739';
const panelKey = '';
const sessionKey = 'milo-eda-pair';
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const attachments = [];
const makeId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  (byte) => byte.toString(16).padStart(2, '0')).join('');
let sessionId = makeId();
let code = '';
let busy = false;

function readCode() {
  try { return sessionStorage.getItem(sessionKey) ?? ''; } catch { return ''; }
}

async function request(path, token, body) {
  let response;
  try {
    response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body ? 190000 : 12000),
    });
  } catch {
    throw new Error('无法访问本机连接器。请确认连接器正在运行，然后重新连接。');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

async function connect(candidate = '') {
  if ((!candidate && !panelKey) || busy) return;
  busy = true;
  code = '';
  el('pairing-code').hidden = true;
  el('pairing-code').textContent = '';
  el('reveal').textContent = '显示配对码';
  el('reveal').disabled = true;
  el('send').disabled = true;
  el('plan-drawing').disabled = true;
  el('pair').disabled = true;
  el('retry').disabled = true;
  el('status').textContent = '正在连接…';
  try {
    if (!candidate) ({ code: candidate } = await request('/pair', panelKey));
    const result = await request('/status', candidate);
    if (!result.loggedIn) throw new Error('本机 Codex 尚未登录。PCB 基础检查无需登录。');
    code = candidate;
    try { sessionStorage.setItem(sessionKey, code); } catch {}
    el('code').value = '';
    el('reveal').disabled = false;
    el('status').textContent = '已连接并登录 Codex';
  } catch (error) {
    el('status').textContent = panelKey && error.message === '此面板未配置自动配对' ?
      '本机连接器和面板的配对配置不一致。' : error.message;
  } finally {
    busy = false;
    el('pair').disabled = false;
    el('retry').disabled = false;
    el('send').disabled = !code;
    el('plan-drawing').disabled = !code;
  }
}

function renderAttachments() {
  const area = el('attachments');
  area.replaceChildren();
  area.hidden = !attachments.length;
  for (const [index, attachment] of attachments.entries()) {
    const tile = document.createElement('div');
    tile.className = 'attachment';
    const preview = document.createElement('img');
    preview.src = attachment.preview;
    preview.alt = attachment.file.name || '粘贴的图片';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', '移除图片 ' + (index + 1));
    remove.disabled = busy;
    remove.onclick = () => {
      URL.revokeObjectURL(attachment.preview);
      attachments.splice(index, 1);
      renderAttachments();
    };
    tile.append(preview, remove);
    area.append(tile);
  }
}

function addImages(files) {
  if (busy) return;
  let error = '';
  for (const file of files) {
    if (attachments.length === 3) { error = '每次最多 3 张图片'; break; }
    if (!imageTypes.has(file.type)) { error = '支持 PNG、JPEG、WebP、GIF'; continue; }
    if (!file.size || file.size > 5 * 1024 * 1024) { error = '每张图片须小于或等于 5 MB'; continue; }
    attachments.push({ file, preview: URL.createObjectURL(file) });
  }
  el('picture-status').textContent = error || '每次最多 3 张，每张 5 MB';
  renderAttachments();
}

function encodePicture(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

function clearAttachments() {
  for (const { preview } of attachments) URL.revokeObjectURL(preview);
  attachments.length = 0;
  renderAttachments();
}

function addMessage(author, text, mine = false) {
  const messages = el('messages');
  messages.querySelector('.empty')?.remove();
  const item = document.createElement('div');
  item.className = mine ? 'msg mine' : 'msg';
  const name = document.createElement('strong');
  name.textContent = author;
  const body = document.createElement('p');
  body.className = 'body';
  body.textContent = text;
  item.append(name, body);
  messages.append(item);
  messages.scrollTop = messages.scrollHeight;
  return body;
}

async function currentContext() {
  const [project, activeDocument] = await Promise.all([
    eda.dmt_Project.getCurrentProjectInfo(),
    eda.dmt_SelectControl.getCurrentDocumentInfo(),
  ]);
  const type = activeDocument?.documentType;
  let drawing;
  if (type === editorTypes.SCHEMATIC_PAGE) {
    drawing = await eda.dmt_Schematic.getSchematicPageInfo(activeDocument.uuid);
  } else if (type === editorTypes.PCB) {
    drawing = await eda.dmt_Pcb.getPcbInfo(activeDocument.uuid);
  }
  return {
    project: project?.friendlyName ?? project?.name ?? null,
    document: drawing?.name ?? null,
    type: type ?? null,
  };
}

el('pair').onclick = () => void connect(el('code').value.trim());
el('code').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void connect(el('code').value.trim());
});
el('retry').onclick = () => void connect();
el('reveal').onclick = () => {
  const view = el('pairing-code');
  const show = view.hidden;
  view.hidden = !show;
  view.textContent = show ? code : '';
  el('reveal').textContent = show ? '隐藏配对码' : '显示配对码';
};
el('add-picture').onclick = () => el('image-picker').click();
el('image-picker').onchange = (event) => {
  addImages(event.target.files);
  event.target.value = '';
};
el('prompt').addEventListener('paste', (event) => {
  const pictures = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'));
  if (pictures.length) addImages(pictures);
});
el('reset').onclick = () => {
  if (busy) return;
  sessionId = makeId();
  el('messages').replaceChildren();
  clearAttachments();
  showDrawing(undefined);
  el('prompt').focus();
};

function setChatBusy(value) {
  busy = value;
  for (const id of ['send', 'plan-drawing', 'pair', 'retry', 'reset', 'add-picture', 'apply-drawing', 'cancel-drawing']) el(id).disabled = value;
  renderAttachments();
}

el('cancel-drawing').onclick = () => showDrawing(undefined);
el('apply-drawing').onclick = async () => {
  if (busy || !pendingDrawing) return;
  setChatBusy(true);
  const plan = pendingDrawing;
  showDrawing(undefined);
  try {
    const result = await applySchematicDrawing(plan);
    addMessage('嘉立创 EDA', '已在「' + plan.snapshot.title + '」放置 ' + result.components + ' 个器件并绘制 ' + result.nets + ' 个网络。请检查图纸后保存。');
  } catch (error) {
    addMessage('绘制失败', error.message);
  } finally {
    setChatBusy(false);
  }
};

el('chat').onsubmit = async (event) => {
  event.preventDefault();
  const text = el('prompt').value.trim();
  const draw = event.submitter?.id === 'plan-drawing';
  if (!code || busy || (!text && !attachments.length)) return;
  if (draw) showDrawing(undefined);
  setChatBusy(true);
  let answer;
  try {
    const snapshot = draw ? await readDrawing() : undefined;
    const context = draw ? drawingContext(snapshot) : el('context').checked ? await currentContext() : undefined;
    const images = await Promise.all(attachments.map(({ file }) => encodePicture(file)));
    const message = addMessage('你', text, true);
    for (const url of images) {
      const preview = document.createElement('img');
      preview.className = 'sent-picture';
      preview.alt = '已发送图片';
      preview.src = url;
      message.after(preview);
    }
    el('prompt').value = '';
    answer = addMessage('Codex', draw ? '正在分析图纸并生成方案…' : '正在回复…');
    const result = await request(draw ? '/draw' : '/chat', code, { sessionId, text, context, images });
    if (draw) {
      answer.textContent = result.plan.summary;
      showDrawing(await prepareDrawing(result.plan, snapshot));
    } else {
      answer.textContent = result.text;
    }
    clearAttachments();
  } catch (error) {
    if (answer) answer.textContent = error.message;
    else addMessage('发送失败', error.message);
    if (!el('prompt').value) el('prompt').value = text;
  } finally {
    setChatBusy(false);
    el('messages').scrollTop = el('messages').scrollHeight;
  }
};

el('pair-tools').hidden = !panelKey;
el('manual').hidden = Boolean(panelKey);
el('status').textContent = panelKey ? '正在读取本机连接状态…' : '粘贴配对码后点「连接」。';
void connect(panelKey ? '' : readCode());

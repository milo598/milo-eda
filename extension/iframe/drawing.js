const drawingPartLimit = 16;
const drawingNetLimit = 24;
const editorTypes = typeof EDMT_EditorDocumentType === 'undefined' ? { SCHEMATIC_PAGE: 1, PCB: 3 } : EDMT_EditorDocumentType;
let pendingDrawing;

async function requireDrawingPage(expected) {
  const page = await eda.dmt_SelectControl.getCurrentDocumentInfo();
  if (page?.documentType !== editorTypes.SCHEMATIC_PAGE) {
    throw new Error('请先打开一个原理图图页');
  }
  if (expected && page.uuid !== expected) throw new Error('图页已切换，请回到原图页');
  return page;
}

async function componentPins(component) {
  const pins = await component.getAllPins() ?? [];
  return pins.map((pin) => ({
    pin: pin.getState_PinNumber(), name: pin.getState_PinName(),
    x: pin.getState_X(), y: pin.getState_Y(),
  })).filter(({ pin, x, y }) => pin && Number.isFinite(x) && Number.isFinite(y));
}

function wirePaths(line) {
  return Array.isArray(line[0]) ? line : [line];
}

function segments(path) {
  const result = [];
  for (let i = 0; i + 3 < path.length; i += 2) {
    result.push([{ x: path[i], y: path[i + 1] }, { x: path[i + 2], y: path[i + 3] }]);
  }
  return result;
}

const samePoint = (a, b) => a.x === b.x && a.y === b.y;
const between = (x, a, b) => x >= Math.min(a, b) && x <= Math.max(a, b);

function onSegment(point, [a, b]) {
  if (a.x === b.x) return point.x === a.x && between(point.y, a.y, b.y);
  if (a.y === b.y) return point.y === a.y && between(point.x, a.x, b.x);
  return between(point.x, a.x, b.x) && between(point.y, a.y, b.y);
}

function intersect(a, b, allowJoin) {
  const [p, q] = a;
  const [r, s] = b;
  const overlaps = (a1, a2, b1, b2) => Math.max(Math.min(a1, a2), Math.min(b1, b2)) <= Math.min(Math.max(a1, a2), Math.max(b1, b2));
  if (!overlaps(p.x, q.x, r.x, s.x) || !overlaps(p.y, q.y, r.y, s.y)) return false;
  if (!allowJoin) return true;
  const shared = [p, q].find((point) => samePoint(point, r) || samePoint(point, s));
  if (!shared) return true;
  return [p, q].some((point) => !samePoint(point, shared) && onSegment(point, b)) ||
    [r, s].some((point) => !samePoint(point, shared) && onSegment(point, a));
}

async function readDrawing() {
  const page = await requireDrawingPage();
  const [sheet, components, wires] = await Promise.all([
    eda.dmt_Schematic.getSchematicPageInfo(page.uuid),
    eda.sch_PrimitiveComponent.getAll(undefined, false),
    eda.sch_PrimitiveWire.getAll(),
  ]);
  const parts = [];
  for (const component of components) {
    const ref = component.getState_Designator() ?? '';
    const pins = await componentPins(component);
    if (!ref && !pins.length) continue;
    parts.push({
      id: component.getState_PrimitiveId(), ref, name: component.getState_Name() ?? '',
      x: component.getState_X(), y: component.getState_Y(), pins,
    });
  }
  const existing = wires.map((wire) => ({ net: wire.getState_Net(), paths: wirePaths(wire.getState_Line()) }));
  parts.sort((a, b) => a.id.localeCompare(b.id));
  existing.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  await requireDrawingPage(page.uuid);
  return { uuid: page.uuid, title: sheet?.name ?? '当前图页', parts, existing };
}

function drawingContext(snapshot) {
  const storedSegments = snapshot.existing.flatMap(({ net, paths }) => paths.flatMap((path) => segments(path).map((segment) => ({ net, segment }))));
  let budget = 3200;
  const parts = [];
  for (const part of snapshot.parts) {
    if (!part.ref) continue;
    const row = { ref: part.ref, name: part.name, pins: part.pins.map((pin) => ({
      pin: pin.pin, name: pin.name, connected: storedSegments.some(({ segment }) => onSegment(pin, segment)),
    })) };
    budget -= JSON.stringify(row).length;
    if (budget < 0) break;
    parts.push(row);
  }
  return { sheet: snapshot.title, parts, truncated: budget < 0,
    usedNetNames: [...new Set(snapshot.existing.map(({ net }) => net).filter(Boolean))].slice(0, 50) };
}

function validatePlan(plan, snapshot) {
  if (!plan || typeof plan.summary !== 'string' || !Array.isArray(plan.parts) || !Array.isArray(plan.nets) ||
      plan.parts.length > drawingPartLimit || plan.nets.length > drawingNetLimit) throw new Error('绘制方案格式无效');
  const existingRefs = snapshot.parts.map(({ ref }) => ref).filter(Boolean);
  const newRefs = new Set();
  for (const part of plan.parts) {
    if (!/^NEW[1-9]\d?$/.test(part.id) || !/^C[1-9]\d{1,9}$/.test(part.lcsc) ||
        typeof part.purpose !== 'string' || ![0, 90, 180, 270].includes(part.rotation) ||
        newRefs.has(part.id) || existingRefs.includes(part.id)) throw new Error('新器件编号、料号或方向无效');
    newRefs.add(part.id);
  }
  const netNames = new Set(snapshot.existing.map(({ net }) => net?.toUpperCase()));
  const existingSegments = snapshot.existing.flatMap(({ paths }) => paths.flatMap(segments));
  const usedPins = new Set();
  for (const net of plan.nets) {
    if (!/^[A-Za-z0-9_+.-]{1,48}$/.test(net.name) || netNames.has(net.name.toUpperCase()) ||
        !Array.isArray(net.pins) || net.pins.length < 2 || net.pins.length > 12) {
      throw new Error('网络名称重复、已存在，或端点数量无效');
    }
    netNames.add(net.name.toUpperCase());
    for (const endpoint of net.pins) {
      const key = endpoint.ref + '.' + endpoint.pin;
      const existing = snapshot.parts.filter(({ ref }) => ref && ref === endpoint.ref);
      if (typeof endpoint.pin !== 'string' || !endpoint.pin || endpoint.pin.length > 24 || usedPins.has(key) ||
          (!newRefs.has(endpoint.ref) && (existing.length !== 1 || existing[0].pins.filter(({ pin }) => pin === endpoint.pin).length !== 1))) {
        throw new Error('方案中存在重复、未知或不唯一的引脚 ' + key);
      }
      if (!newRefs.has(endpoint.ref)) {
        const target = existing[0].pins.find(({ pin }) => pin === endpoint.pin);
        if (existingSegments.some((segment) => onSegment(target, segment))) throw new Error('引脚 ' + key + ' 已接线');
      }
      usedPins.add(key);
    }
  }
}

function routePath(first, last, blockedPins, occupied, ownSegments) {
  if (samePoint(first, last)) throw new Error('两个引脚位置重合');
  const middleX = Math.round((first.x + last.x) / 2);
  const middleY = Math.round((first.y + last.y) / 2);
  const viaX = (x) => [first, { x, y: first.y }, { x, y: last.y }, last];
  const viaY = (y) => [first, { x: first.x, y }, { x: last.x, y }, last];
  const candidates = [viaX(last.x), viaY(last.y), viaX(middleX), viaY(middleY)];
  for (const distance of [4, 8, 15, 25, 40, 65]) {
    candidates.push(viaX(Math.min(first.x, last.x) - distance), viaX(Math.max(first.x, last.x) + distance));
    candidates.push(viaY(Math.min(first.y, last.y) - distance), viaY(Math.max(first.y, last.y) + distance));
  }
  for (const candidate of candidates) {
    const path = candidate.filter((point, index) => !index || !samePoint(point, candidate[index - 1])).flatMap(({ x, y }) => [x, y]);
    const runs = segments(path);
    if (runs.some((run, i) => runs.slice(0, i).some((other) => intersect(run, other, true)))) continue;
    if (runs.some((run) => blockedPins.some((pin) => onSegment(pin, run)) ||
        occupied.some((other) => intersect(run, other, false)) ||
        ownSegments.some((other) => intersect(run, other, true)))) continue;
    return path;
  }
  throw new Error('器件或导线挡住走线，请调整布局或改用其他引脚');
}

async function prepareDrawing(plan, snapshot) {
  validatePlan(plan, snapshot);
  if (!plan.parts.length && !plan.nets.length) return undefined;
  const devices = new Map();
  for (const part of plan.parts) {
    if (devices.has(part.lcsc)) continue;
    const match = await eda.lib_Device.getByLcscIds(part.lcsc);
    if (!match?.uuid) throw new Error('嘉立创器件库没有找到 ' + part.lcsc);
    devices.set(part.lcsc, match);
  }
  return { plan, snapshot, devices };
}

async function applySchematicDrawing(prepared) {
  const { plan, snapshot, devices } = prepared;
  await requireDrawingPage(snapshot.uuid);
  if (JSON.stringify(await readDrawing()) !== JSON.stringify(snapshot)) throw new Error('图页内容已变化，请重新生成绘制方案');
  const createdParts = [];
  const createdWires = [];
  const partsByRef = new Map(snapshot.parts.filter(({ ref }) => ref).map((part) => [part.ref, part]));
  const pins = snapshot.parts.flatMap((part) => part.pins);
  const obstacles = snapshot.existing.flatMap(({ paths }) => paths.flatMap(segments));
  const xCoords = [...snapshot.parts.map(({ x }) => x), ...obstacles.flat().map(({ x }) => x), ...pins.map(({ x }) => x)];
  const yCoords = [...snapshot.parts.map(({ y }) => y), ...pins.map(({ y }) => y)];
  const originX = xCoords.length ? Math.ceil(Math.max(...xCoords) / 10) * 10 + 100 : 100;
  const originY = yCoords.length ? Math.floor(Math.min(...yCoords) / 10) * 10 : 100;
  try {
    for (const [index, part] of plan.parts.entries()) {
      await requireDrawingPage(snapshot.uuid);
      const x = originX + (index % 4) * 115;
      const y = originY + Math.floor(index / 4) * 95;
      const item = await eda.sch_PrimitiveComponent.create(devices.get(part.lcsc), x, y, undefined, part.rotation, false, true, true);
      if (!item) throw new Error('器件放置失败 ' + part.lcsc);
      createdParts.push(item.getState_PrimitiveId());
      const newPins = await componentPins(item);
      pins.push(...newPins);
      partsByRef.set(part.id, { ref: item.getState_Designator(), pins: newPins });
    }
    const routed = [];
    for (const net of plan.nets) {
      const endpoints = net.pins.map(({ ref, pin }) => {
        const found = partsByRef.get(ref)?.pins.filter((item) => item.pin === pin);
        if (found?.length !== 1) throw new Error('器件没有唯一的引脚 ' + ref + '.' + pin);
        return found[0];
      });
      const paths = [];
      const own = [];
      for (let i = 1; i < endpoints.length; i++) {
        const a = endpoints[i - 1];
        const b = endpoints[i];
        const blocked = pins.filter((pin) => pin !== a && pin !== b);
        if (obstacles.some((segment) => onSegment(a, segment) || onSegment(b, segment))) {
          throw new Error('网络 ' + net.name + ' 的目标引脚已接线');
        }
        const path = routePath(a, b, blocked, obstacles, own);
        paths.push(path);
        own.push(...segments(path));
      }
      obstacles.push(...own);
      routed.push({ name: net.name, paths });
    }
    for (const net of routed) {
      await requireDrawingPage(snapshot.uuid);
      const wire = await eda.sch_PrimitiveWire.create(net.paths, net.name);
      if (!wire) throw new Error('导线创建失败 ' + net.name);
      createdWires.push(wire.getState_PrimitiveId());
    }
    return { components: createdParts.length, nets: createdWires.length };
  } catch (error) {
    const additions = createdParts.length + createdWires.length;
    try {
      if (additions) await requireDrawingPage(snapshot.uuid);
      if (createdWires.length && !await eda.sch_PrimitiveWire.delete(createdWires)) throw new Error();
      if (createdParts.length && !await eda.sch_PrimitiveComponent.delete(createdParts)) throw new Error();
    } catch {
      throw new Error(error.message + '。部分改动可能还在原图页，请检查并使用撤销。');
    }
    throw error;
  }
}

function showDrawing(prepared) {
  pendingDrawing = prepared;
  el('drawing-review').hidden = !prepared;
  if (!prepared) return;
  const { snapshot, plan, devices } = prepared;
  const listing = [
    '目标图页  ' + snapshot.title,
    ...plan.parts.map(({ id, lcsc, purpose }) => [id, lcsc, devices.get(lcsc)?.name, purpose].filter(Boolean).join('  ')),
    ...plan.nets.map(({ name, pins }) => name + '  ' + pins.map(({ ref, pin }) => ref + '.' + pin).join(' → ')),
  ];
  el('drawing-list').textContent = listing.join('\n');
}

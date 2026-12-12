import { execFile } from 'node:child_process';
import { getSource, revision } from './sources.mjs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';

const execute = promisify(execFile);
export { revision };
export async function verifySkill(root) {
  return Promise.all(['tools/route_score.py','rules/lceda-rules.yaml'].map(path=>getSource(path,root)));
}

export async function scoreBoard(board, root) {
  if (!board || !['components','layers','lines','vias'].every(k=>Array.isArray(board[k])) ||
      !board.lines.length || board.lines.length > 60000 ||
      board.lines.length * board.components.length + board.vias.length ** 2 > 30000000) {
    throw Error('当前数据为空或超出扩展评分规模。可先使用内置检查。');
  }
  const [script, rules] = await verifySkill(root);
  const dir = await mkdtemp(join(tmpdir(), 'milo-score-'));
  try {
    const {lines, layers, components, vias} = board;
    const data = JSON.stringify({lines, layers, components, vias, source_file: 'snapshot'});
    for (const [file, text] of [['routes.py',script],['rules.yaml',rules],['input.json',data]]) {
      await writeFile(join(dir,file), text, {mode:0o600});
    }
    const python = process.env.MILO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
    await execute(python, ['-I','-B','-S','-X','utf8','routes.py','--board','input.json',
      '--rules','rules.yaml','--output','audit.json'], {cwd:dir, windowsHide:true,timeout:45000});
    const result = JSON.parse(await readFile(join(dir,'audit.json'),'utf8'));
    if (!Number.isFinite(result.cost_score?.total) || result.metrics?.total_lines !== lines.length) {
      throw Error('invalid result');
    }
    return { engine:'staystrongluo-eng/lceda-layout-skill', revision, ...result };
  } catch (error) {
    throw Error(error.code === 'ENOENT' ? '找不到 Python 3，请检查 MILO_PYTHON。' :
      '外部评分未完成，请检查 Python 版本及板图数据。内置结果仍可使用。');
  } finally {
    await rm(dir, {recursive:true,force:true});
  }
}

import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

export const revision = 'f0c8f704b0ee6940ca172e847c1cef746c1fc517';
export const upstream = 'staystrongluo-eng/lceda-layout-skill';
export const pins = Object.freeze({
  "SKILL.md": "db4840943465615292d4f6263a20057abf4a7fc993ca16052e00a85c81a40607",
  "references/analog_sensor_audio.md": "208670da9284d2eb20e192c832c4e9950df573f9ef87f65072f9505f9fb98b01",
  "references/cli_workflow.md": "d47e801b139f9333ba91e63ceef7192e249835f28da6572ca263ab800eaae98c",
  "references/ei_dfm_mech.md": "a86de68535bb604d4ba2ed29c36d553f9453e83435545b031798d4bae0c5d2ab",
  "references/high_speed_digital.md": "0e0e26b0d756fd48b37a44673c61f4101b49737167c8f9b5dd0b86b3c1b142d3",
  "references/industrial_auto.md": "5c3bc1b8c50cf84139e1d37f43347e6ec1cde3617703c467ee7eb455bc55d503",
  "references/motor_bms.md": "ec5d44b02cccf7ca9433e98a0b87db282b58ce995be5c75404ce0f5b24e2e493",
  "references/power_topologies.md": "ac5ca4c4c5938ff5aef8311888422eb5aeb124e3dadae583f0568091c9a6d9af",
  "references/rf_wireless.md": "9c678dbc95f63627e679e7a594f460fd6ec77e96d06aed68a46422ccfde2a42a",
  "references/stackup_power.md": "f5a0b3251b708d32ae566da771c947bd995233e2b712c82a8d017ece0b5845f4",
  "rules/lceda-rules.yaml": "b9699763fa20832b9c84ca290f40a6f2e06537106015b61be47674385e0d85e1",
  "tools/route_score.py": "4cdb9b24c3b68d2bae0d29911ae4d1c269e852f5961af12ca136bca7c676a057"
});
export const cache = join(homedir(), '.milo-eda', revision);
export const activeRoot = () => process.env.MILO_LAYOUT_DIR || cache;

export function verified(path, input) {
  const text = input.replace(/\r\n/g,'\n');
  if (!Object.hasOwn(pins,path) || createHash('sha256').update(text).digest('hex') !== pins[path]) {
    throw Error('外部文件与适配版本 f0c8f70 不一致，已停止调用。');
  }
  return text;
}

export async function getSource(path, root=activeRoot()) {
  if (!Object.hasOwn(pins,path)) throw Error('不支持该模块');
  let data;
  try { data = await readFile(join(root,path),'utf8'); }
  catch { throw Error('未找到扩展模块。请按 README 运行 enable-layout.cmd，或使用内置检查。'); }
  return verified(path,data);
}

export async function getGuide(phase,topic) {
  if (!Number.isInteger(phase) || phase<0 || phase>4 || typeof topic !== 'string' ||
      !/^[a-z_]+$/.test(topic)) throw Error('请选择设计阶段和板型');
  const path = 'references/'+topic+'.md';
  const core = await getSource('SKILL.md');
  const row = core.split('\n').find(line => line.startsWith('| **Phase '+phase+' '));
  const reference = await getSource(path);
  if (!row) throw Error('未找到对应阶段，请检查适配版本');
  return {upstream,revision,phase,step:row.split('|').slice(1,4).map(x=>x.trim()).join('\n'),
    reference,path};
}

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { cache, verified, pins, revision, upstream } from './sources.mjs';

console.log('Downloading optional files from https://github.com/'+upstream+' @ '+revision);
for (const path of Object.keys(pins)) {
  const dest = join(cache,path);
  await mkdir(dirname(dest),{recursive:true});
  try {
    verified(path,await readFile(dest,'utf8'));
    console.log('Verified '+path);
    continue;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  const res = await fetch('https://raw.githubusercontent.com/'+upstream+'/'+revision+'/'+path,
    {redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!res.ok) throw Error('HTTP '+res.status+' '+path);
  const data = verified(path,await res.text());
  await writeFile(dest,data,{flag:'wx',mode:0o600});
  console.log('Added '+path);
}
console.log('Ready. Restart the connector if necessary.');

import {build} from 'esbuild';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root = new URL('../',import.meta.url);
const {outputFiles:[bundle]} = await build({entryPoints:[fileURLToPath(new URL('example/viewer.js',root))],
  bundle:true,write:false,format:'iife',minify:true,loader:{'.glb':'binary','.obj':'text','.mtl':'text','.png':'binary'}});
const template = await readFile(new URL('index.html',root),'utf8');
const entry = '<script type="module" src="./example/viewer.js"></script>';
if (!template.includes(entry)) throw new Error('Viewer module entry is missing from index.html');
const output = new URL('dist/index.html',root);
await mkdir(new URL('dist/',root),{recursive:true});
await writeFile(output,template.replace(entry,()=>`<script>${bundle.text.replace(/<\/script/gi,'<\\/script')}</script>`));
console.log(`Built ${fileURLToPath(output)}`);

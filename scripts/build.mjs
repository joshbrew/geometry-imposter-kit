import {bundle} from 'tinybuild';
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const root = new URL('../',import.meta.url);
const options={absWorkingDir:fileURLToPath(root),bundle:true,includeDefaultPlugins:false,minify:true};
const [,viewer]=await bundle([
  {...options,entryPoints:['src/index.js'],outfile:'dist/geometry-impostor-kit',
    bundleESM:true,bundleBrowser:{globalName:'GeometryImpostorKit'}},
  {...options,entryPoints:['example/viewer.js'],outfile:'dist/viewer.js',bundleBrowser:true,write:false,
    loader:{'.glb':'binary','.obj':'text','.mtl':'text','.png':'binary'}},
]);
const template = await readFile(new URL('index.html',root),'utf8');
const entry = '<script type="module" src="./example/viewer.js"></script>';
if (!template.includes(entry)) throw new Error('Viewer module entry is missing from index.html');
const output = new URL('dist/index.html',root);
const [script]=viewer.browser.outputFiles;
await writeFile(output,template.replace(entry,()=>`<script>${script.text.replace(/<\/script/gi,'<\\/script')}</script>`));
console.log(`Built ${fileURLToPath(output)}`);

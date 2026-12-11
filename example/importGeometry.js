import {LoadAssetContainerAsync} from '@babylonjs/core/Loading/sceneLoader.js';
import {FilesInputStore} from '@babylonjs/core/Misc/filesInputStore.js';
import '@babylonjs/loaders/glTF/glTFFileLoader.js';
import '@babylonjs/loaders/glTF/2.0/index.js';
import '@babylonjs/loaders/OBJ/objFileLoader.js';
import '@babylonjs/loaders/STL/stlFileLoader.js';
import {readBabylonImpostorGeometry} from '../src/babylonGeometry.js';

export const isModelFile=file=>/\.(obj|glb|gltf|stl|json)$/i.test(file.name);
let loading=Promise.resolve();

async function readModel(scene,file,files) {
  if(/\.json$/i.test(file.name))return JSON.parse(await file.text());
  const previous=FilesInputStore.FilesToLoad;
  const local=Object.create(null);
  for(const attachment of files){
    local[attachment.name.toLowerCase()]=attachment;
    if(attachment.webkitRelativePath)local[attachment.webkitRelativePath.toLowerCase()]=attachment;
  }
  FilesInputStore.FilesToLoad=local;
  let container;
  try{
    container=await LoadAssetContainerAsync(file,scene,{rootUrl:'file:',pluginOptions:{obj:{materialLoadingFailsSilently:false}}});
    for(const group of container.animationGroups)group.stop();
    return await readBabylonImpostorGeometry(container.meshes);
  }finally{
    container?.dispose();
    FilesInputStore.FilesToLoad=previous;
  }
}

export function loadImpostorModel(scene,file,files) {
  const result=loading.then(()=>readModel(scene,file,files));
  loading=result.catch(()=>{});
  return result;
}

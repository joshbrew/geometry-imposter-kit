import {Engine} from '@babylonjs/core/Engines/engine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {ArcRotateCamera} from '@babylonjs/core/Cameras/arcRotateCamera.js';
import {Vector2,Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {Viewport} from '@babylonjs/core/Maths/math.viewport.js';
import {Color4} from '@babylonjs/core/Maths/math.color.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {bakeGeometryImpostor,compactGeometryImpostorColumns,selectGeometryImpostorView} from '../src/geometryImpostor.js';
import {uploadGeometryImpostor} from '../src/babylonGeometry.js';
import {createStoreZip,exportImpostorArchive,exportImpostorAtlas,impostorSheetCanvas} from '../src/exportImpostorAtlas.js';
import {exampleModels} from './models.js';
import {texturedExamples} from './exampleAssets.js';
import {isModelFile,loadImpostorModel} from './importGeometry.js';
import {createSourcePreview} from './sourcePreview.js';
import {createSpritePreview} from './spritePreview.js';

const $ = selector=>document.querySelector(selector);
const orbit = $('#orbit'), status = $('#status'), drop = $('#drop'), buttons = [...document.querySelectorAll('[data-export]')];
const tileSize=$('#size'), viewCount=$('#views'), exportLayout=$('#export-layout'), sample=$('#sample');
const outputControls={includeDepth:$('#depth-output'),includeEmissive:$('#emissive-output'),includeMaterials:$('#materials-output')};
const depthPreview=$('#depth-preview');
const sampleDownload=$('#download-sample');

function download(blob,name) {
  const url=URL.createObjectURL(blob),anchor=document.createElement('a');
  anchor.href=url;anchor.download=name;anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

function sheetPreview(pixels,atlas,columns,rows,size) {
  const sourceColumns=atlas.width/atlas.tileSize,width=columns*size;
  const thumb=new Uint8Array(width*rows*size*4);
  const samples=Array.from({length:size},(_,n)=>Math.floor((n+.5)*atlas.tileSize/size));
  for(let frame=0;frame<atlas.viewCount;frame++){
    const x=(frame%sourceColumns)*atlas.tileSize,y=Math.floor(frame/sourceColumns)*atlas.tileSize;
    const outX=(frame%columns)*size,outY=Math.floor(frame/columns)*size;
    for(let j=0;j<size;j++)for(let i=0;i<size;i++){
      const from=((y+samples[j])*atlas.width+x+samples[i])*4,to=((outY+j)*width+outX+i)*4;
      thumb[to]=pixels[from];thumb[to+1]=pixels[from+1];thumb[to+2]=pixels[from+2];thumb[to+3]=pixels[from+3];
    }
  }
  return impostorSheetCanvas(thumb,width,rows*size);
}

function report(message,error=false) {
  status.textContent=message;
  status.dataset.error=String(error);
}

function start() {
  const engine=new Engine(orbit,true);
  const scene=new Scene(engine);
  scene.clearColor=new Color4(.102,.129,.145,1);
  const camera=new ArcRotateCamera('orbit',.72,1.12,4.8,Vector3.Zero(),scene);
  const paired=new ArcRotateCamera('paired',camera.alpha,camera.beta,camera.radius,Vector3.Zero(),scene);
  camera.layerMask=1;paired.layerMask=2;
  camera.viewport=new Viewport(0,0,.5,1);paired.viewport=new Viewport(.5,0,.5,1);
  camera.wheelDeltaPercentage=.075;camera.panningSensibility=0;
  camera.minZ=paired.minZ=.01;camera.maxZ=paired.maxZ=100;
  scene.activeCameras=[camera,paired];
  scene.cameraToUseForPointers=camera;
  camera.attachControl(orbit,false);
  let model,sprite,atlas,previewAtlas,gpuAtlas,origin,stem,source,selected=-1,request=0;
  let loadingModel=false;
  const spriteMaterial=createSpritePreview(scene);
  const previews={}, sheets={};
  const light=new Vector3(),eye=new Vector3(),tile=new Vector2();
  const empty=RawTexture.CreateRGBATexture(new Uint8Array(4),1,1,scene,false,false);
  spriteMaterial.setVector3('eye',eye);
  function setLight() {
    const angle=Number($('#light').value)*Math.PI/180;
    light.set(Math.cos(angle),.63,Math.sin(angle)).normalize();
    spriteMaterial.setVector3('light',light);
  }
  $('#light').addEventListener('input',setLight);setLight();

  function syncDepthPreview() {
    depthPreview.disabled=!atlas?.depthMap;
    spriteMaterial.setFloat('parallax',depthPreview.checked&&!depthPreview.disabled?1:0);
  }
  depthPreview.addEventListener('change',syncDepthPreview);

  function rebuild(geometry,name,keepOrbit=false,orientation=null) {
    const parts=geometry.parts??[geometry];
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(const {positions} of parts){
      if(!positions?.length)throw new Error('Provide a mesh with triangle geometry.');
      for(let i=0;i<positions.length;i++){const k=i%3;min[k]=Math.min(min[k],positions[i]);max[k]=Math.max(max[k],positions[i]);}
    }
    const center=min.map((value,i)=>(value+max[i])*.5);
    const centered={parts:parts.map(part=>({...part,positions:Float32Array.from(part.positions,(value,i)=>value-center[i%3])}))};
    const size=tileSize.valueAsNumber;
    if(!tileSize.validity.valid||!Number.isInteger(size))throw new Error('Choose a sprite size from 8 to 256 pixels.');
    const enabled=Object.fromEntries(Object.entries(outputControls).map(([key,input])=>[key,input.checked]));
    const baked=bakeGeometryImpostor(centered,{...enabled,tileSize:size,viewCount:Number(viewCount.value),orientation});
    if(Math.max(baked.width,baked.height)>engine.getCaps().maxTextureSize) throw new Error('Choose a smaller sprite size for this GPU.');
    if(source?.geometry!==geometry){const next=createSourcePreview(scene,centered,eye,light);model?.dispose();model=next;}
    sprite?.dispose();gpuAtlas?.dispose();
    atlas=baked;
    sprite=new Mesh('baked sprite',scene);
    sprite.setVerticesData('position',[-1,-1,0,1,-1,0,1,1,0,-1,1,0]);
    sprite.setIndices([0,1,2,0,2,3]);sprite.layerMask=2;sprite.material=spriteMaterial;sprite.alwaysSelectAsActiveMesh=true;
    spriteMaterial.setTexture('impostorDepth',empty);spriteMaterial.setTexture('impostorEmissive',empty);
    gpuAtlas=uploadGeometryImpostor(scene,{...atlas,materialMap:null});gpuAtlas.bind(spriteMaterial);
    spriteMaterial.setFloat('extent',atlas.extent);spriteMaterial.setFloat('radius',atlas.radius);syncDepthPreview();
    spriteMaterial.setVector2('grid',new Vector2(atlas.width/size,atlas.height/size));
    stem=(name.replace(/\.[^.]+$/,'').replace(/[^\w.-]+/g,'-')||'geometry');
    origin=center;source={geometry,name,orientation};
    camera.lowerRadiusLimit=atlas.radius*1.45;
    camera.upperRadiusLimit=atlas.radius*16;
    if(!keepOrbit)camera.radius=atlas.radius*4.6;
    camera.minZ=paired.minZ=atlas.radius*.015;
    camera.maxZ=paired.maxZ=atlas.radius*32;
    selected=-1;
    refreshSheets();
    buttons.forEach(button=>button.disabled=button.closest('.sheet')?.hidden===true);
    $('#snap').disabled=false;$('#first').disabled=false;$('#reset-first').disabled=!orientation;
    $('#first').textContent=atlas.viewCount===8?'Set first view':'Set orientation';
  }

  function exportColumns() {
    return exportLayout.value==='packed'?compactGeometryImpostorColumns(atlas.viewCount):atlas.width/atlas.tileSize;
  }

  function orbitToView(view) {
    if(!view)return;
    const modelUp=atlas.orientationAxes?.[1]??Vector3.UpReadOnly;
    const direction=new Vector3(view.direction.x,view.direction.y,view.direction.z);
    // At a pole the model's up axis points along the sight line. Use the
    // baked screen-up vector so the pole tile and mesh have the same roll.
    const pole=Math.abs(direction.x*modelUp.x+direction.y*modelUp.y+direction.z*modelUp.z)>.9999;
    const {x,y,z}=pole?view.up:modelUp;
    const up=new Vector3(x,y,z);
    const upChanged=!camera.upVector.equalsWithEpsilon(up);
    if(upChanged){camera.upVector=up.clone();paired.upVector=up.clone();}
    camera.inertialAlphaOffset=camera.inertialBetaOffset=camera.inertialRadiusOffset=0;
    const position=direction.scale(camera.radius);
    if(upChanged&&camera.position.equals(position))camera.rebuildAnglesAndRadius();
    else camera.setPosition(position);
  }

  function pickSheetView(event) {
    const rect=event.currentTarget.getBoundingClientRect();
    const {width,height,tileSize:size}=previewAtlas,columns=width/size,rows=height/size;
    const column=Math.floor((event.clientX-rect.left)/rect.width*columns);
    const row=Math.floor((event.clientY-rect.top)/rect.height*rows);
    if(column>=0&&column<columns&&row>=0&&row<rows)orbitToView(atlas.views[(rows-1-row)*columns+column]);
  }

  function stepSheetView(event) {
    const step=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:0;
    if(!step)return;
    event.preventDefault();
    orbitToView(atlas.views[(Math.max(0,selected)+step+atlas.viewCount)%atlas.viewCount]);
  }

  function refreshSheets() {
    if(!atlas)return;
    const packedColumns=compactGeometryImpostorColumns(atlas.viewCount),packedRows=atlas.viewCount/packedColumns;
    exportLayout.options[0].textContent=`Compact grid · ${packedColumns} × ${packedRows}`;
    exportLayout.options[1].textContent=`Angle grid · ${atlas.width/atlas.tileSize} × ${atlas.height/atlas.tileSize}`;
    const columns=exportColumns(),rows=Math.ceil(atlas.viewCount/columns);
    const size=Math.min(atlas.tileSize,Math.floor(1152/Math.max(columns,rows)));
    const width=columns*size,height=rows*size;
    previewAtlas={width,height,tileSize:size};
    for (const [key,pixels] of Object.entries({albedo:atlas.albedo,normals:atlas.normalMap,depth:atlas.depthMap,
      emissive:atlas.emissiveMap,materials:atlas.materialMap})) {
      previews[key]?.remove();
      $(`#${key}`).hidden=!pixels;
      if(!pixels){delete previews[key];delete sheets[key];continue;}
      sheets[key]=sheetPreview(pixels,atlas,columns,rows,size);
      const preview=document.createElement('canvas');preview.width=width;preview.height=height;
      preview.className='atlas-image';preview.tabIndex=0;
      preview.setAttribute('aria-label',`${key} atlas with ${atlas.viewCount} views. Click a tile or use the left and right arrow keys to change view.`);
      preview.addEventListener('click',pickSheetView);
      preview.addEventListener('keydown',stepSheetView);
      $(`#${key}`).append(preview);previews[key]=preview;
    }
    highlightSelection();
    report(`${source.name} · ${atlas.viewCount} views · ${atlas.tileSize} px per sprite · ${columns*atlas.tileSize} × ${rows*atlas.tileSize} sheet${source.orientation?' · Custom orientation':''}`);
  }
  function highlightSelection() {
    const {width,height,tileSize:size}=previewAtlas, columns=width/size;
    for (const [key,preview] of Object.entries(previews)) {
      const ctx=preview.getContext('2d');
      ctx.clearRect(0,0,preview.width,preview.height);
      ctx.drawImage(sheets[key],0,0);
      if(selected<0)continue;
      ctx.strokeStyle='#bde29e';ctx.lineWidth=2;
      ctx.strokeRect(selected%columns*size+1,height-(Math.floor(selected/columns)+1)*size+1,size-2,size-2);
    }
  }

  scene.onBeforeCameraRenderObservable.add(active=>{
    if (active!==camera||!atlas) return;
    paired.alpha=camera.alpha;paired.beta=camera.beta;paired.radius=camera.radius;
    eye.copyFrom(camera.position);
    const view=selectGeometryImpostorView(camera.position.x,camera.position.y,camera.position.z,atlas);
    if (view.index===selected) return;
    selected=view.index;
    spriteMaterial.setVector3('right',view.right);spriteMaterial.setVector3('up',view.up);
    spriteMaterial.setVector3('bakedDirection',view.direction);
    spriteMaterial.setVector2('tile',tile.set(view.column,view.row));
    $('#view').textContent=`Generated sprite · view ${selected+1}/${atlas.viewCount}`;
    highlightSelection();
  });
  const resize=new ResizeObserver(()=>engine.resize());resize.observe(drop);
  engine.runRenderLoop(()=>scene.render());

  const selectedAsset=()=>texturedExamples.find(({id})=>id===sample.value);
  function example() {
    const asset=selectedAsset();
    sampleDownload.hidden=!asset;
    if(asset){loadFiles(asset.files(),asset.label);return;}
    request++;
    loadingModel=false;
    const [,label,createGeometry]=exampleModels.find(([id])=>id===sample.value);
    rebuild(createGeometry(),label);
  }
  async function loadFiles(input,label) {
    const files=Array.from(input),file=files.find(isModelFile);
    if(!files.length)return;
    if(!file){report('Choose a GLB, glTF, OBJ, STL or geometry JSON model.',true);return;}
    const current=++request;
    loadingModel=true;
    report(`Baking ${file.name}…`);
    try {
      const geometry=await loadImpostorModel(scene,file,files);
      if (request!==current) return;
      rebuild(geometry,label??file.name);
      if(!label){sample.value='';sampleDownload.hidden=true;}
    } catch(error) {if (request===current) report(error.message,true);}
    finally {if(request===current)loadingModel=false;}
  }
  for(const [id,label] of exampleModels)sample.add(new Option(label,id));
  for(const {id,label} of texturedExamples)sample.add(new Option(label,id));
  const custom=new Option('Imported model','');custom.hidden=true;sample.add(custom);
  sample.value=texturedExamples[0].id;
  sample.addEventListener('change',example);
  sampleDownload.addEventListener('click',async()=>{
    const asset=selectedAsset();
    if(!asset)return;
    const files=asset.files();
    try {
      if(files.length===1)download(files[0],files[0].name);
      else download(await createStoreZip(files.map(file=>[file.name,file])),`${files[0].name.replace(/\.[^.]+$/,'')}.zip`);
    } catch(error) {report(error.message,true);}
  });
  exportLayout.addEventListener('change',refreshSheets);
  function rebake(orientation) {
    if(!source||loadingModel)return;
    const id=++request;
    report(`Rebaking ${source.name}…`);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(request!==id)return;
      try {rebuild(source.geometry,source.name,true,orientation);}
      catch(error) {tileSize.value=String(atlas.tileSize);viewCount.value=String(atlas.viewCount);report(error.message,true);}
    }));
  }
  tileSize.addEventListener('change',()=>rebake(source?.orientation));
  viewCount.addEventListener('change',()=>rebake(source?.orientation));
  for(const input of Object.values(outputControls))input.addEventListener('change',()=>rebake(source?.orientation));
  $('#first').addEventListener('click',()=>{
    camera.inertialAlphaOffset=camera.inertialBetaOffset=0;
    rebake({firstView:camera.position.asArray(),up:camera.getDirection(Vector3.UpReadOnly).asArray()});
  });
  $('#reset-first').addEventListener('click',()=>rebake(null));
  $('#snap').addEventListener('click',()=>{
    const {x,y,z}=camera.position;
    orbitToView(selectGeometryImpostorView(x,y,z,atlas));
  });
  $('#file').addEventListener('change',event=>{loadFiles(event.target.files);event.target.value='';});
  drop.addEventListener('dragover',event=>{event.preventDefault();drop.classList.add('drag');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));
  drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('drag');loadFiles(event.dataTransfer.files);});
  for (const button of buttons) button.addEventListener('click',async()=>{
    const key=button.dataset.export;
    try {
      const exportName=stem;
      const options={origin,columns:exportColumns()};
      const blob=key==='archive'?await exportImpostorArchive(atlas,options):(await exportImpostorAtlas(atlas,options))[key];
      download(blob,key==='archive'?`${exportName}-atlas.zip`:`${exportName}-${key}.${key==='manifest'?'json':'png'}`);
    } catch(error) {report(error.message,true);}
  });
  example();
}

try {start();} catch(error) {report(error.message,true);console.error(error);}

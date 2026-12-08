import {Engine} from '@babylonjs/core/Engines/engine.js';
import {Scene} from '@babylonjs/core/scene.js';
import {ArcRotateCamera} from '@babylonjs/core/Cameras/arcRotateCamera.js';
import {Vector2,Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {Viewport} from '@babylonjs/core/Maths/math.viewport.js';
import {Color4} from '@babylonjs/core/Maths/math.color.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';
import {ShaderMaterial} from '@babylonjs/core/Materials/shaderMaterial.js';
import {bakeGeometryImpostor,packGeometryImpostor,selectGeometryImpostorView,uploadGeometryImpostor,IMPOSTOR_SAMPLE_GLSL,IMPOSTOR_SAMPLERS} from '../src/geometryImpostor.js';
import {exportImpostorArchive,exportImpostorAtlas,impostorSheetCanvas} from '../src/exportImpostorAtlas.js';
import {exampleModels} from './models.js';

const $ = selector=>document.querySelector(selector);
const orbit = $('#orbit'), status = $('#status'), drop = $('#drop'), buttons = [...document.querySelectorAll('[data-export]')];
const tileSize=$('#size'), viewCount=$('#views'), exportLayout=$('#export-layout'), sample=$('#sample');

function parseObj(text) {
  const vertices = [], vertexNormals = [], positions = [], normals = [];
  function lookup(list,value) {
    const index = Number(value);
    const found = list[index<0?list.length+index:index-1];
    if (!Number.isInteger(index)||!found||found.length!==3||!found.every(Number.isFinite)) throw new Error('The OBJ contains an invalid vertex or normal index.');
    return found;
  }
  for (const line of text.split(/\r?\n/)) {
    const [kind,...parts] = line.split('#')[0].trim().split(/\s+/);
    if (kind==='v') vertices.push(parts.slice(0,3).map(Number));
    if (kind==='vn') vertexNormals.push(parts.slice(0,3).map(Number));
    if (kind==='f') {
      const face = parts.map(part=>part.split('/'));
      for (let i=1;i+1<face.length;i++) for (const [v,,n] of [face[0],face[i],face[i+1]]) {
        positions.push(...lookup(vertices,v));
        if (n) normals.push(...lookup(vertexNormals,n));
      }
    }
  }
  return {positions,normals:normals.length===positions.length?normals:undefined,useRightHandedSystem:true};
}

function uploadPreview(scene,geometry) {
  const mesh=new Mesh('source',scene), vertex=new VertexData();
  vertex.positions=geometry.positions;
  vertex.indices=geometry.indices?.length?geometry.indices:Array.from({length:geometry.positions.length/3},(_,i)=>i);
  vertex.normals=geometry.normals??[];
  if (!geometry.normals) VertexData.ComputeNormals(vertex.positions,vertex.indices,vertex.normals,{useRightHandedSystem:geometry.useRightHandedSystem===true});
  const stride=geometry.colors?.length/(vertex.positions.length/3);
  vertex.colors=[];
  for (let i=0;i<vertex.positions.length/3;i++) vertex.colors.push(...(stride?Array.from(geometry.colors.slice(i*stride,i*stride+3)):[1,1,1]),1);
  vertex.applyToMesh(mesh);
  return mesh;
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
  const sourceMaterial=new ShaderMaterial('mesh preview',scene,{
    vertexSource:`precision highp float;
      attribute vec3 position,normal;attribute vec4 color;uniform mat4 worldViewProjection;
      varying vec3 vNormal,vColor,vPosition;
      void main(){vNormal=normal;vColor=color.rgb;vPosition=position;gl_Position=worldViewProjection*vec4(position,1.);}`,
    fragmentSource:`precision highp float;
      varying vec3 vNormal,vColor,vPosition;uniform vec3 light,eye;
      void main(){vec3 n=normalize(vNormal);if(dot(n,eye-vPosition)<0.)n=-n;
      float lit=.38+.62*max(0.,dot(n,light));gl_FragColor=vec4(vColor*lit,1.);}`,
  },{attributes:['position','normal','color'],uniforms:['world','worldViewProjection','light','eye']});
  sourceMaterial.backFaceCulling=false;
  let model,sprite,atlas,previewAtlas,gpuAtlas,origin,stem,source,selected=-1,request=0;
  const spriteMaterial=new ShaderMaterial('sprite preview',scene,{
    vertexSource:`precision highp float;
      attribute vec3 position;uniform mat4 worldViewProjection;uniform vec3 right,up;uniform vec2 tile,grid;
      uniform float extent;varying vec2 uv;
      void main(){uv=(tile+.5+position.xy*.5)/grid;
      gl_Position=worldViewProjection*vec4((right*position.x+up*position.y)*extent,1.);}`,
    fragmentSource:`precision highp float;
      varying vec2 uv;uniform sampler2D impostorAlbedo;uniform vec3 light;
      ${IMPOSTOR_SAMPLE_GLSL}
      void main(){vec4 s=texture2D(impostorNormals,uv);if(s.a<.4)discard;
      float lit=.38+.62*max(0.,dot(normalize(impostorNormal(s)),light));
      gl_FragColor=vec4(texture2D(impostorAlbedo,uv).rgb*lit/s.a,1.);}`,
  },{attributes:['position'],uniforms:['world','worldViewProjection','right','up','tile','grid','extent','light'],samplers:[...IMPOSTOR_SAMPLERS]});
  spriteMaterial.backFaceCulling=false;
  const previews={}, sheets={};
  const light=new Vector3(), tile=new Vector2();
  function setLight() {
    const angle=Number($('#light').value)*Math.PI/180;
    light.set(Math.cos(angle),.63,Math.sin(angle)).normalize();
    sourceMaterial.setVector3('light',light);spriteMaterial.setVector3('light',light);
  }
  $('#light').addEventListener('input',setLight);setLight();

  function rebuild(geometry,name,keepOrbit=false,orientation=null) {
    const {positions}=geometry;
    if (!positions?.length) throw new Error('Provide a mesh with triangle geometry.');
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for (let i=0;i<positions.length;i++) {const k=i%3;min[k]=Math.min(min[k],positions[i]);max[k]=Math.max(max[k],positions[i]);}
    const center=min.map((value,i)=>(value+max[i])*.5);
    const centered={...geometry,positions:Float32Array.from(positions,(value,i)=>value-center[i%3])};
    const size=tileSize.valueAsNumber;
    if(!tileSize.validity.valid||!Number.isInteger(size))throw new Error('Choose a sprite size from 8 to 256 pixels.');
    const baked=bakeGeometryImpostor(centered,{tileSize:size,viewCount:Number(viewCount.value),orientation});
    if(Math.max(baked.width,baked.height)>engine.getCaps().maxTextureSize) throw new Error('Choose a smaller sprite size for this GPU.');
    const next=uploadPreview(scene,centered);
    model?.dispose();sprite?.dispose();gpuAtlas?.dispose();
    atlas=baked;model=next;model.layerMask=1;model.material=sourceMaterial;
    sprite=new Mesh('baked sprite',scene);
    sprite.setVerticesData('position',[-1,-1,0,1,-1,0,1,1,0,-1,1,0]);
    sprite.setIndices([0,1,2,0,2,3]);sprite.layerMask=2;sprite.material=spriteMaterial;sprite.alwaysSelectAsActiveMesh=true;
    gpuAtlas=uploadGeometryImpostor(scene,atlas);gpuAtlas.bind(spriteMaterial);spriteMaterial.setFloat('extent',atlas.extent);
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
    buttons.forEach(button=>button.disabled=false);
    $('#snap').disabled=false;$('#first').disabled=false;$('#reset-first').disabled=!orientation;
    $('#first').textContent=atlas.viewCount===8?'Set first view':'Set orientation';
  }

  function exportColumns() {
    return exportLayout.value==='packed'?Math.ceil(atlas.viewCount/2):atlas.width/atlas.tileSize;
  }

  function refreshSheets() {
    if(!atlas)return;
    exportLayout.options[0].textContent=`Two rows · ${Math.ceil(atlas.viewCount/2)} × 2`;
    exportLayout.options[1].textContent=`Angle grid · ${atlas.width/atlas.tileSize} × ${atlas.height/atlas.tileSize}`;
    previewAtlas=packGeometryImpostor(atlas,exportColumns());
    const {width,height,tileSize:size,albedo,normalMap}=previewAtlas;
    for (const [key,pixels] of Object.entries({albedo,normals:normalMap})) {
      previews[key]?.remove();
      sheets[key]=impostorSheetCanvas(pixels,width,height);
      const preview=document.createElement('canvas');preview.width=width;preview.height=height;
      preview.className='atlas-image';preview.setAttribute('aria-label',`${key} atlas with ${atlas.viewCount} views`);
      $(`#${key}`).append(preview);previews[key]=preview;
    }
    highlightSelection();
    report(`${source.name} · ${atlas.viewCount} views · ${size} px per sprite · ${width} × ${height} sheet${source.orientation?' · Custom orientation':''}`);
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
    sourceMaterial.setVector3('eye',camera.position);
    const view=selectGeometryImpostorView(camera.position.x,camera.position.y,camera.position.z,atlas);
    if (view.index===selected) return;
    selected=view.index;
    spriteMaterial.setVector3('right',view.right);spriteMaterial.setVector3('up',view.up);
    spriteMaterial.setVector2('tile',tile.set(view.column,view.row));
    $('#view').textContent=`Generated sprite · view ${selected+1}/${atlas.viewCount}`;
    highlightSelection();
  });
  const resize=new ResizeObserver(()=>engine.resize());resize.observe(drop);
  engine.runRenderLoop(()=>scene.render());

  function example() {
    request++;
    const [,label,createGeometry]=exampleModels[sample.selectedIndex];
    rebuild(createGeometry(),label);
  }
  async function loadFile(file) {
    if (!file) return;
    const current=++request;
    report(`Baking ${file.name}…`);
    try {
      const text=await file.text();
      if (request!==current) return;
      const name=file.name.toLowerCase();
      if (!name.endsWith('.obj')&&!name.endsWith('.json')) throw new Error('Choose an OBJ or geometry JSON file.');
      rebuild(name.endsWith('.obj')?parseObj(text):JSON.parse(text),file.name);
    } catch(error) {if (request===current) report(error.message,true);}
  }
  for(const [id,label] of exampleModels)sample.add(new Option(label,id));
  sample.addEventListener('change',example);
  exportLayout.addEventListener('change',refreshSheets);
  function rebake(orientation) {
    if(!source)return;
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
  $('#first').addEventListener('click',()=>{
    camera.inertialAlphaOffset=camera.inertialBetaOffset=0;
    rebake({firstView:camera.position.asArray(),up:camera.getDirection(Vector3.UpReadOnly).asArray()});
  });
  $('#reset-first').addEventListener('click',()=>rebake(null));
  $('#snap').addEventListener('click',()=>{
    const {x,y,z}=camera.position;
    const view=selectGeometryImpostorView(x,y,z,atlas);
    camera.inertialAlphaOffset=camera.inertialBetaOffset=0;
    camera.setPosition(view.direction.scale(camera.radius));
  });
  $('#file').addEventListener('change',event=>{loadFile(event.target.files[0]);event.target.value='';});
  drop.addEventListener('dragover',event=>{event.preventDefault();drop.classList.add('drag');});
  drop.addEventListener('dragleave',()=>drop.classList.remove('drag'));
  drop.addEventListener('drop',event=>{event.preventDefault();drop.classList.remove('drag');loadFile(event.dataTransfer.files[0]);});
  for (const button of buttons) button.addEventListener('click',async()=>{
    const key=button.dataset.export;
    try {
      const exportName=stem;
      const options={origin,columns:exportColumns()};
      const blob=key==='archive'?await exportImpostorArchive(atlas,options):(await exportImpostorAtlas(atlas,options))[key];
      const url=URL.createObjectURL(blob), anchor=document.createElement('a');
      anchor.href=url;anchor.download=key==='archive'?`${exportName}-atlas.zip`:`${exportName}-${key}.${key==='manifest'?'json':'png'}`;anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),30_000);
    } catch(error) {report(error.message,true);}
  });
  example();
}

try {start();} catch(error) {report(error.message,true);console.error(error);}

import {Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Constants} from '@babylonjs/core/Engines/constants.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';
import {makeImpostorTextureSampler} from './impostorTexture.js';

const POLE_UP = new Vector3(0, 0, 1);
export const IMPOSTOR_VIEW_COUNT = 26;
const profiles=new Map([
  [8,8,1,Math.PI/4,false],
  [26,8,3,Math.PI/4,true],
  [62,12,5,Math.PI/6,true],
  [114,16,7,Math.PI/8,true],
  [182,20,9,Math.PI/10,true],
  [255,23,11,Math.PI/12,true],
].map(
  ([count,columns,bands,pitchStep,poles])=>{
    const yawStep=2*Math.PI/columns,mid=(bands-1)/2;
    const views=Array.from({length:count},(_,index)=>{
      const column=index%columns,row=Math.floor(index/columns);
      const yaw=column*yawStep,pitch=(row-mid)*pitchStep;
      const direction=row===bands ? new Vector3(0,column?1:-1,0) :
        new Vector3(Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch),Math.sin(yaw)*Math.cos(pitch));
      const right=Vector3.Cross(Math.abs(direction.y)>.99?POLE_UP:Vector3.UpReadOnly,direction).normalize();
      return {index,column,row,direction,right,up:Vector3.Cross(direction,right)};
    });
    return [count,{columns,bands,pitchStep,poles,yawStep,mid,views,rows:Math.ceil(count/columns)}];
  }));
export const IMPOSTOR_VIEW_PRESETS = Object.freeze([...profiles.keys()]);

function getProfile(viewCount) {
  const profile=profiles.get(viewCount);
  if(!profile)throw new RangeError(`Choose an impostor view count from ${IMPOSTOR_VIEW_PRESETS.join(', ')}`);
  return profile;
}

function getOrientation(orientation) {
  if(!orientation)return null;
  const {firstView,up}=orientation;
  if(!firstView||!up||firstView.length!==3||up.length!==3||![...firstView,...up].every(Number.isFinite)) {
    throw new Error('Provide finite XYZ vectors for the first view and up direction');
  }
  const x=Vector3.FromArray(firstView).normalize(),inputUp=Vector3.FromArray(up).normalize();
  const z=Vector3.Cross(x,inputUp);
  if(z.lengthSquared()<1e-9)throw new Error('The first view and up direction must be independent');
  z.normalize();
  return [x,Vector3.Cross(z,x),z];
}

function orientViews(views,axes) {
  if(!axes)return views;
  const [x,y,z]=axes;
  const rotate=v=>new Vector3(x.x*v.x+y.x*v.y+z.x*v.z,x.y*v.x+y.y*v.y+z.y*v.z,x.z*v.x+y.z*v.y+z.z*v.z);
  return views.map(view=>({...view,direction:rotate(view.direction),right:rotate(view.right),up:rotate(view.up)}));
}

export function selectGeometryImpostorView(x,y,z,atlasOrViewCount=IMPOSTOR_VIEW_COUNT) {
  const atlas=typeof atlasOrViewCount==='number'?null:atlasOrViewCount;
  const {columns,bands,pitchStep,poles,yawStep,mid,views}=getProfile(atlas?.viewCount??atlasOrViewCount);
  if(atlas?.orientationAxes) {
    [x,y,z]=atlas.orientationAxes.map(axis=>x*axis.x+y*axis.y+z*axis.z);
  }
  const azimuth = x*x + z*z > 1e-12 ? Math.atan2(z,x) : 0;
  const column = Math.floor(azimuth / yawStep + .5);
  const angle = column * yawStep;
  const horizontal = Math.max(1e-8, x*Math.cos(angle) + z*Math.sin(angle));
  const ring = poles?Math.floor(Math.atan2(y,horizontal) / pitchStep + .5):0;
  const index = Math.abs(ring)>mid ? bands*columns+Number(ring>0) : (ring+mid)*columns+(column+columns)%columns;
  return (atlas?.views??views)[index];
}

export function geometryImpostorManifest({width,height,tileSize,extent,radius,viewCount=IMPOSTOR_VIEW_COUNT,orientationAxes,views,
  depthMap,emissiveMap,materialMap}) {
  const columns=width/tileSize,rows=height/tileSize;
  const profile=getProfile(viewCount), frames=views??profile.views;
  return {version:1, width, height, tileSize, columns, rows, extent, radius, viewCount, origin:[0,0,0],
    orientation:orientationAxes?{firstView:orientationAxes[0].asArray(),up:orientationAxes[1].asArray()}:{firstView:[1,0,0],up:[0,1,0]},
    selection:{azimuthDivisions:profile.columns,elevationBands:profile.bands,elevationStepRadians:profile.pitchStep,poles:profile.poles},
    imageOrigin:'top-left', imageRows:'Exported PNG rows run top to bottom. Flip them on GPU upload for the baked UV convention.',
    normalEncoding:'RGB = object-space normal * 0.5 + 0.5. A = coverage. Decode as 2 * RGB - A before normalization.',
    ...(depthMap?{depthEncoding:'Linear grayscale. Local distance along view.direction = (R * 2 - 1) * radius for covered texels. A = coverage.'}:{}),
    ...(emissiveMap?{emissiveEncoding:'RGB = emissive color. A = coverage.'}:{}),
    ...(materialMap?{materialEncoding:'G = roughness, B = metallic, A = coverage. Read as linear data.'}:{}),
    views:frames.map(({index,direction,right,up})=>({index,
      rect:[index%columns*tileSize,height-(Math.floor(index/columns)+1)*tileSize,tileSize,tileSize],
      direction:direction.asArray(),right:right.asArray(),up:up.asArray()}))};
}

export function compactGeometryImpostorColumns(viewCount) {
  getProfile(viewCount);
  let rows=Math.floor(Math.sqrt(viewCount));
  while(viewCount%rows!==0)rows--;
  return viewCount/rows;
}

export function packGeometryImpostor(atlas, columns=compactGeometryImpostorColumns(atlas.viewCount??IMPOSTOR_VIEW_COUNT)) {
  const viewCount=atlas.viewCount??IMPOSTOR_VIEW_COUNT;
  if(!Number.isInteger(columns)||columns<1||columns>viewCount) throw new RangeError(`Choose 1 to ${viewCount} atlas columns`);
  const {tileSize,width:sourceWidth}=atlas, sourceColumns=sourceWidth/tileSize;
  if(columns===sourceColumns) return atlas;
  const width=columns*tileSize,height=Math.ceil(viewCount/columns)*tileSize;
  function pack(pixels) {
    if(!pixels)return null;
    const packed=new Uint8Array(width*height*4);
    for(let index=0;index<viewCount;index++) {
      const x=index%sourceColumns*tileSize,y=Math.floor(index/sourceColumns)*tileSize;
      const targetX=index%columns*tileSize,targetY=Math.floor(index/columns)*tileSize;
      for(let row=0;row<tileSize;row++) {
        const start=((y+row)*sourceWidth+x)*4,end=start+tileSize*4;
        packed.set(pixels.subarray(start,end),((targetY+row)*width+targetX)*4);
      }
    }
    return packed;
  }
  return {...atlas,width,height,albedo:pack(atlas.albedo),normalMap:pack(atlas.normalMap),
    depthMap:pack(atlas.depthMap),emissiveMap:pack(atlas.emissiveMap),materialMap:pack(atlas.materialMap)};
}

// Orthographic depth rasterization from the source mesh. Alpha stores the
// silhouette, while RGB stores unlit color or an encoded object-space normal.
function prepareGeometry(source,includeAlbedo,includeEmissive,includeMaterials) {
  const geometry = source.getVerticesData ? {
    positions:source.getVerticesData('position'), indices:source.getIndices(), normals:source.getVerticesData('normal'),
    colors:includeAlbedo?source.getVerticesData('color'):null, useRightHandedSystem:source.getScene().useRightHandedSystem,
  } : source;
  const {positions} = geometry;
  if (!positions?.length || positions.length % 3 || !positions.every(Number.isFinite)) throw new Error('Provide finite XYZ positions');
  const count = positions.length / 3;
  const indices = geometry.indices?.length ? geometry.indices : Uint32Array.from({length:count}, (_, i) => i);
  if (indices.length % 3 || !indices.every(i=>Number.isInteger(i)&&i>=0&&i<count)) throw new Error('Provide complete triangles with valid indices');
  const normals = geometry.normals ?? new Float32Array(positions.length);
  if (!geometry.normals) VertexData.ComputeNormals(positions,indices,normals,{useRightHandedSystem:geometry.useRightHandedSystem===true});
  else if (normals.length!==positions.length||!normals.every(Number.isFinite)) throw new Error('Provide one finite XYZ normal per vertex');
  const colors = includeAlbedo||geometry.alphaCutoff!=null ? geometry.colors : null;
  const colorStride = colors ? colors.length / count : 0;
  if (colors && (colorStride!==3&&colorStride!==4 || !colors.every(Number.isFinite))) throw new Error('Provide one RGB or RGBA color per vertex');
  const baseColor=geometry.baseColor??[1,1,1,1];
  const emissive=geometry.emissive??(geometry.emissiveTexture?[1,1,1]:[0,0,0]);
  const alphaCutoff=geometry.alphaCutoff;
  const albedoSampler=(includeAlbedo||alphaCutoff!=null)?makeImpostorTextureSampler(geometry.albedoTexture,count,geometry.uvs):null;
  const emissiveSampler=includeEmissive?makeImpostorTextureSampler(geometry.emissiveTexture,count,geometry.uvs):null;
  const materialSampler=includeMaterials?makeImpostorTextureSampler(geometry.materialTexture,count,geometry.uvs):null;
  return {positions,indices,normals,colors,colorStride,baseColor,emissive,alphaCutoff,albedoSampler,emissiveSampler,materialSampler,
    roughness:geometry.roughness??1,metallic:geometry.metallic??(geometry.materialTexture?1:0),projected:new Float64Array(positions.length)};
}

const encode=value=>Math.round(Math.max(0,Math.min(1,value))*255);

export function bakeGeometryImpostor(source,{tileSize=48,includeAlbedo=true,includeDepth=false,includeEmissive=false,
  includeMaterials=false,viewCount=IMPOSTOR_VIEW_COUNT,orientation}={}) {
  if (!Number.isInteger(tileSize) || tileSize < 8) throw new RangeError('Impostor tiles require at least 8 pixels per side');
  const profile=getProfile(viewCount),orientationAxes=getOrientation(orientation),views=orientViews(profile.views,orientationAxes);
  const parts=(source.parts??[source]).map(part=>prepareGeometry(part,includeAlbedo,includeEmissive,includeMaterials));
  const width=tileSize*profile.columns,height=tileSize*profile.rows;
  const normalMap = new Uint8Array(width * height * 4);
  const albedo = includeAlbedo ? new Uint8Array(normalMap.length) : null;
  const depthMap=includeDepth?new Uint8Array(normalMap.length):null;
  const emissiveMap=includeEmissive?new Uint8Array(normalMap.length):null;
  const materialMap=includeMaterials?new Uint8Array(normalMap.length):null;
  const depth=new Float32Array(tileSize*tileSize);
  const texel=new Float32Array(4), detail=new Float32Array(4);
  let radius = 0;
  for (const {positions} of parts) for (let i = 0; i < positions.length; i += 3) {
    radius = Math.max(radius, Math.hypot(positions[i], positions[i + 1], positions[i + 2]));
  }
  if (!(radius > 0)) throw new Error('Impostor source has no positive extent');
  const extent = radius * tileSize / (tileSize - 4);
  const scale = tileSize / (2 * extent);
  for (const {column,row,direction,right,up} of views) {
    const ox = column * tileSize, oy = row * tileSize;
    depth.fill(-Infinity);
    for (const part of parts) {
      const {positions,indices,normals,colors,colorStride,baseColor,emissive,alphaCutoff,albedoSampler,emissiveSampler,
        materialSampler,roughness,metallic,projected}=part;
      const dot=(i,v)=>positions[i]*v.x+positions[i+1]*v.y+positions[i+2]*v.z;
      for (let i = 0; i < positions.length; i += 3) {
        projected[i] = tileSize / 2 + dot(i, right) * scale;
        projected[i + 1] = tileSize / 2 + dot(i, up) * scale;
        projected[i + 2] = dot(i, direction);
      }
      for (let i = 0; i < indices.length; i += 3) {
        const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
        const ax = projected[a], ay = projected[a + 1];
        const bx = projected[b], by = projected[b + 1];
        const cx = projected[c], cy = projected[c + 1];
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (Math.abs(area) < 1e-8) continue;
        const maxX = Math.min(tileSize - 1, Math.floor(Math.max(ax, bx, cx)));
        const maxY = Math.min(tileSize - 1, Math.floor(Math.max(ay, by, cy)));
        for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= maxY; y++) {
          const py = y + .5 - ay;
          for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= maxX; x++) {
            const px = x + .5 - ax;
            const wb = (px * (cy - ay) - py * (cx - ax)) / area;
            const wc = (py * (bx - ax) - px * (by - ay)) / area;
            const wa = 1 - wb - wc;
            if (wa < 0 || wb < 0 || wc < 0) continue;
            const z = wa * projected[a + 2] + wb * projected[b + 2] + wc * projected[c + 2];
            const pixel = y * tileSize + x;
            if (z <= depth[pixel]) continue;
            const ta=a/3*2,tb=b/3*2,tc=c/3*2;
            if (albedoSampler) albedoSampler(ta,tb,tc,wa,wb,wc,texel);
            if (alphaCutoff!=null) {
              const alpha=colors&&colorStride===4?wa*colors[a/3*4+3]+wb*colors[b/3*4+3]+wc*colors[c/3*4+3]:1;
              if ((albedoSampler?texel[3]:1)*(baseColor[3]??1)*alpha<alphaCutoff)continue;
            }
            depth[pixel] = z;
            const out = ((oy + y) * width + ox + x) * 4;
            const nx = wa * normals[a] + wb * normals[b] + wc * normals[c];
            const ny = wa * normals[a + 1] + wb * normals[b + 1] + wc * normals[c + 1];
            const nz = wa * normals[a + 2] + wb * normals[b + 2] + wc * normals[c + 2];
            const length = Math.hypot(nx, ny, nz);
            const facing = nx * direction.x + ny * direction.y + nz * direction.z;
            const sign = facing < 0 ? -1 : 1;
            const normalScale = length > 1e-8 ? sign * .5 / length : 0;
            normalMap[out] = Math.round((nx * normalScale + .5) * 255);
            normalMap[out + 1] = Math.round((ny * normalScale + .5) * 255);
            normalMap[out + 2] = Math.round((nz * normalScale + .5) * 255);
            if (albedo) {
              for (let channel = 0; channel < 3; channel++) {
                const value = colors ? wa * colors[a / 3 * colorStride + channel] + wb * colors[b / 3 * colorStride + channel] + wc * colors[c / 3 * colorStride + channel] : 1;
                albedo[out + channel] = encode(value*baseColor[channel]*(albedoSampler?texel[channel]:1));
              }
              albedo[out + 3] = 255;
            }
            normalMap[out + 3] = 255;
            if(depthMap){
              depthMap[out]=depthMap[out+1]=depthMap[out+2]=encode(z/(radius*2)+.5);
              depthMap[out+3]=255;
            }
            if(emissiveMap){
              if(emissiveSampler)emissiveSampler(ta,tb,tc,wa,wb,wc,detail);
              for(let channel=0;channel<3;channel++)emissiveMap[out+channel]=encode(emissive[channel]*(emissiveSampler?detail[channel]:1));
              emissiveMap[out+3]=255;
            }
            if(materialMap){
              if(materialSampler)materialSampler(ta,tb,tc,wa,wb,wc,detail);
              materialMap[out+1]=encode(roughness*(materialSampler?detail[1]:1));
              materialMap[out+2]=encode(metallic*(materialSampler?detail[2]:1));
              materialMap[out+3]=255;
            }
          }
        }
      }
    }
  }
  return {width,height,tileSize,extent,radius,albedo,normalMap,depthMap,emissiveMap,materialMap,viewCount,orientationAxes,views};
}

export function uploadGeometryImpostor(scene,{width,height,extent,albedo,normalMap,depthMap,emissiveMap,materialMap}) {
  function upload(pixels) {
    const texture = RawTexture.CreateRGBATexture(pixels, width, height, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
    texture.gammaSpace = false;
    texture.wrapU = texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    return texture;
  }
  const layers=new Map(Object.entries({impostorAlbedo:albedo,impostorNormals:normalMap,
    impostorDepth:depthMap,impostorEmissive:emissiveMap,impostorMaterials:materialMap})
    .filter(([,pixels])=>pixels).map(([name,pixels])=>[name,upload(pixels)]));
  return {extent, bind(material) {
    for(const [name,texture] of layers)material.setTexture(name,texture);
  }, dispose() {for(const texture of layers.values())texture.dispose();}};
}

export const IMPOSTOR_SAMPLERS = ['impostorAlbedo', 'impostorNormals'];
export const IMPOSTOR_VIEW_GLSL = `
  mat3 impostorView(vec3 toEye, out vec2 tile){
    float stepAngle=.7853981634;
    float azimuth=dot(toEye.xz,toEye.xz)>1.e-12?atan(toEye.z,toEye.x):0.;
    float column=floor(azimuth/stepAngle+.5),angle=column*stepAngle;
    vec2 heading=vec2(cos(angle),sin(angle));
    float ring=floor(atan(toEye.y,max(1.e-8,dot(toEye.xz,heading)))/stepAngle+.5);
    vec3 forward;
    if(abs(ring)>1.5){
      forward=vec3(0.,sign(ring),0.);
      tile=vec2(step(0.,ring),3.);
    }else{
      float elevation=ring*stepAngle;
      forward=vec3(heading.x*cos(elevation),sin(elevation),heading.y*cos(elevation));
      tile=vec2(mod(column,8.),ring+1.);
    }
    vec3 right=normalize(cross(abs(forward.y)>.99?vec3(0.,0.,1.):vec3(0.,1.,0.),forward));
    return mat3(right,cross(forward,right),forward);
  }
  vec2 impostorUV(vec2 tile,vec2 corner){return (tile+.5+corner*.5)/vec2(8.,4.);}
  vec2 impostorPackedUV(vec2 tile,vec2 corner,vec2 sheetGrid){
    float index=tile.y*8.+tile.x;
    vec2 packedTile=vec2(mod(index,sheetGrid.x),floor(index/sheetGrid.x));
    return (packedTile+.5+corner*.5)/sheetGrid;
  }
`;

export const IMPOSTOR_SAMPLE_GLSL = `
  uniform sampler2D impostorNormals;
  vec3 impostorNormal(vec4 texel){
    // The texture is zero outside its silhouette, so bilinear edge samples
    // are coverage weighted. Subtract coverage before normalizing.
    return texel.rgb*2.-texel.a;
  }
`;

// For variable view counts and custom model axes. The column vectors of
// orientation are first view, up, and cross(first view, up).
export const IMPOSTOR_PROFILE_GLSL = `
  mat3 impostorProfileView(vec3 toEye,mat3 orientation,float columns,float bands,float pitchStep,bool poles,out float index){
    vec3 eye=vec3(dot(toEye,orientation[0]),dot(toEye,orientation[1]),dot(toEye,orientation[2]));
    float yawStep=6.2831853072/columns,mid=(bands-1.)*.5;
    float yaw=dot(eye.xz,eye.xz)>1.e-12?atan(eye.z,eye.x):0.;
    float column=floor(yaw/yawStep+.5),angle=column*yawStep;
    vec2 heading=vec2(cos(angle),sin(angle));
    float ring=poles?floor(atan(eye.y,max(1.e-8,dot(eye.xz,heading)))/pitchStep+.5):0.;
    vec3 direction;
    if(abs(ring)>mid){
      direction=vec3(0.,sign(ring),0.);
      index=bands*columns+step(0.,ring);
    }else{
      float pitch=ring*pitchStep;
      direction=vec3(heading.x*cos(pitch),sin(pitch),heading.y*cos(pitch));
      index=(ring+mid)*columns+mod(column,columns);
    }
    vec3 right=normalize(cross(abs(direction.y)>.99?vec3(0.,0.,1.):vec3(0.,1.,0.),direction));
    return orientation*mat3(right,cross(direction,right),direction);
  }
  vec2 impostorIndexedUV(float index,vec2 corner,vec2 grid){
    return (vec2(mod(index,grid.x),floor(index/grid.x))+.5+corner*.5)/grid;
  }
`;

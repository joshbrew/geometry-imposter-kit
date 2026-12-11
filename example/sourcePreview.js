import {Constants} from '@babylonjs/core/Engines/constants.js';
import {Vector3,Vector4} from '@babylonjs/core/Maths/math.vector.js';
import {ShaderMaterial} from '@babylonjs/core/Materials/shaderMaterial.js';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture.js';
import {Mesh} from '@babylonjs/core/Meshes/mesh.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';

export function createSourcePreview(scene,geometry,eye,light) {
  const meshes=[],materials=[],textures=new Map();
  function upload(texture) {
    const {pixels,width,height}=texture,wrapU=texture.wrapU??1,wrapV=texture.wrapV??1;
    const key=textures.get(pixels)??new Map();
    const mode=wrapU*3+wrapV;
    if(!key.has(mode)){
      const gpu=RawTexture.CreateRGBATexture(Uint8Array.from(pixels),width,height,scene,false,false,Constants.TEXTURE_BILINEAR_SAMPLINGMODE);
      gpu.gammaSpace=false;gpu.wrapU=wrapU;gpu.wrapV=wrapV;
      key.set(mode,gpu);textures.set(pixels,key);
    }
    return key.get(mode);
  }
  for(const part of geometry.parts??[geometry]){
    const {positions,normals,colors,albedoTexture,emissiveTexture,baseColor=[1,1,1,1],
      emissive=emissiveTexture?[1,1,1]:[0,0,0],alphaCutoff}=part;
    const mesh=new Mesh('source',scene),data=new VertexData();
    meshes.push(mesh);
    data.positions=positions;data.indices=part.indices?.length?part.indices:Array.from({length:positions.length/3},(_,i)=>i);
    data.normals=normals??[];
    if(!normals)VertexData.ComputeNormals(positions,data.indices,data.normals,{useRightHandedSystem:part.useRightHandedSystem===true});
    const count=positions.length/3,stride=colors?.length/count;
    data.colors=new Float32Array(count*4);
    for(let i=0;i<count;i++)data.colors.set(stride?[colors[i*stride],colors[i*stride+1],colors[i*stride+2],stride===4?colors[i*stride+3]:1]:[1,1,1,1],i*4);
    if(albedoTexture)data.uvs=albedoTexture.uvs??part.uvs;
    if(emissiveTexture)data.uvs2=emissiveTexture.uvs??part.uvs;
    data.applyToMesh(mesh);
    const material=new ShaderMaterial('mesh preview',scene,{
      vertexSource:`precision highp float;
        attribute vec3 position,normal;attribute vec4 color;uniform mat4 worldViewProjection;
        varying vec3 vNormal,vPosition;varying vec4 vColor;
        ${albedoTexture?'attribute vec2 uv; varying vec2 baseUv;':''}
        ${emissiveTexture?'attribute vec2 uv2; varying vec2 emissionUv;':''}
        void main(){vNormal=normal;vColor=color;vPosition=position;
          ${albedoTexture?'baseUv=uv;':''}${emissiveTexture?'emissionUv=uv2;':''}
          gl_Position=worldViewProjection*vec4(position,1.);}`,
      fragmentSource:`precision highp float;
        varying vec3 vNormal,vPosition;varying vec4 vColor;
        uniform vec3 light,eye,emission;uniform vec4 tint;uniform float cutoff;
        ${albedoTexture?'uniform sampler2D baseTexture;varying vec2 baseUv;':''}
        ${emissiveTexture?'uniform sampler2D emissionTexture;varying vec2 emissionUv;':''}
        void main(){vec3 n=normalize(vNormal);if(dot(n,eye-vPosition)<0.)n=-n;
          vec4 base=tint*vColor${albedoTexture?'*texture2D(baseTexture,baseUv)':''};
          if(base.a<cutoff)discard;
          vec3 glow=emission${emissiveTexture?'*texture2D(emissionTexture,emissionUv).rgb':''};
          gl_FragColor=vec4(glow+base.rgb*(.38+.62*max(0.,dot(n,light))),1.);}`,
    },{attributes:['position','normal','color',...(albedoTexture?['uv']:[]),...(emissiveTexture?['uv2']:[])],
      uniforms:['world','worldViewProjection','light','eye','emission','tint','cutoff'],
      samplers:[...(albedoTexture?['baseTexture']:[]),...(emissiveTexture?['emissionTexture']:[])]});
    materials.push(material);
    material.backFaceCulling=false;
    material.setVector3('eye',eye);material.setVector3('light',light);
    material.setVector3('emission',Vector3.FromArray(emissive));
    material.setVector4('tint',new Vector4(baseColor[0],baseColor[1],baseColor[2],baseColor[3]??1));
    material.setFloat('cutoff',alphaCutoff??0);
    if(albedoTexture)material.setTexture('baseTexture',upload(albedoTexture));
    if(emissiveTexture)material.setTexture('emissionTexture',upload(emissiveTexture));
    mesh.layerMask=1;mesh.material=material;
  }
  return {dispose(){
    meshes.forEach(mesh=>mesh.dispose());materials.forEach(material=>material.dispose());
    for(const group of textures.values())for(const texture of group.values())texture.dispose();
  }};
}

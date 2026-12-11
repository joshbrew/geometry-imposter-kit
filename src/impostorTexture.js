import {Constants} from '@babylonjs/core/Engines/constants.js';

function address(index,size,mode) {
  if(mode===Constants.TEXTURE_CLAMP_ADDRESSMODE)return Math.max(0,Math.min(size-1,index));
  const period=mode===Constants.TEXTURE_MIRROR_ADDRESSMODE?size*2:size;
  const wrapped=((index%period)+period)%period;
  return period===size?wrapped:Math.min(wrapped,period-1-wrapped);
}

export function makeImpostorTextureSampler(texture, vertexCount, fallbackUvs) {
  if(!texture)return null;
  const {width,height,pixels,uvs=fallbackUvs,wrapU=1,wrapV=1}=texture;
  if(!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||pixels?.length!==width*height*4) {
    throw new Error('Provide texture pixels as a complete RGBA8 image');
  }
  if(uvs?.length!==vertexCount*2||!uvs.every(Number.isFinite))throw new Error('Provide one finite UV pair per textured vertex');
  return (a,b,c,wa,wb,wc,out)=>{
    const x=(uvs[a]*wa+uvs[b]*wb+uvs[c]*wc)*width-.5;
    const y=(uvs[a+1]*wa+uvs[b+1]*wb+uvs[c+1]*wc)*height-.5;
    const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
    const x0=address(ix,width,wrapU)*4,x1=address(ix+1,width,wrapU)*4;
    const y0=address(iy,height,wrapV)*width*4,y1=address(iy+1,height,wrapV)*width*4;
    for(let i=0;i<4;i++){
      const low=pixels[y0+x0+i]*(1-fx)+pixels[y0+x1+i]*fx;
      const high=pixels[y1+x0+i]*(1-fx)+pixels[y1+x1+i]*fx;
      out[i]=(low*(1-fy)+high*fy)/255;
    }
  };
}

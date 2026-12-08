import {geometryImpostorManifest,packGeometryImpostor} from './geometryImpostor.js';

export function impostorSheetCanvas(pixels, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(width,height);
  const stride = width * 4;
  for (let y = 0; y < height; y++) image.data.set(pixels.subarray(y*stride,(y+1)*stride),(height-1-y)*stride);
  ctx.putImageData(image,0,0);
  return canvas;
}

export async function exportImpostorAtlas(source, {origin=[0,0,0],columns=source.width/source.tileSize}={}) {
  const atlas=packGeometryImpostor(source,columns);
  const {width,height,albedo,normalMap} = atlas;
  const png = pixels => new Promise((resolve,reject) => {
    impostorSheetCanvas(pixels,width,height).toBlob(blob=>blob?resolve(blob):reject(new Error('PNG export failed')),'image/png');
  });
  const [color,normals] = await Promise.all([albedo?png(albedo):null,png(normalMap)]);
  const manifest={...geometryImpostorManifest(atlas),origin};
  return {albedo:color,normals,manifest:new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'})};
}

const crcTable=Uint32Array.from({length:256},(_,i)=>{
  for(let bit=0;bit<8;bit++) i=(i>>>1)^((i&1)?0xedb88320:0);
  return i;
});

// Store the PNGs as-is. They already carry their own compression.
export async function exportImpostorArchive(atlas,options) {
  const {albedo,normals,manifest}=await exportImpostorAtlas(atlas,options);
  const files=[['albedo.png',albedo],['normals.png',normals],['manifest.json',manifest]];
  const local=[],central=[], encoder=new TextEncoder();
  let offset=0,centralSize=0;
  for(const [name,blob] of files) {
    if(!blob) continue;
    const bytes=new Uint8Array(await blob.arrayBuffer()), filename=encoder.encode(name);
    let crc=0xffffffff;
    for(const byte of bytes) crc=crcTable[(crc^byte)&255]^(crc>>>8);
    crc^=0xffffffff;
    const header=new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true); header.setUint16(4,20,true); header.setUint16(12,33,true);
    header.setUint32(14,crc,true); header.setUint32(18,bytes.length,true); header.setUint32(22,bytes.length,true);
    header.setUint16(26,filename.length,true);
    const entry=new DataView(new ArrayBuffer(46));
    entry.setUint32(0,0x02014b50,true); entry.setUint16(4,20,true); entry.setUint16(6,20,true); entry.setUint16(14,33,true);
    entry.setUint32(16,crc,true); entry.setUint32(20,bytes.length,true); entry.setUint32(24,bytes.length,true);
    entry.setUint16(28,filename.length,true); entry.setUint32(42,offset,true);
    local.push(header,filename,bytes); central.push(entry,filename);
    offset+=header.byteLength+filename.length+bytes.length;
    centralSize+=entry.byteLength+filename.length;
  }
  const end=new DataView(new ArrayBuffer(22)), count=central.length/2;
  end.setUint32(0,0x06054b50,true);end.setUint16(8,count,true);end.setUint16(10,count,true);
  end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);
  return new Blob([...local,...central,end],{type:'application/zip'});
}

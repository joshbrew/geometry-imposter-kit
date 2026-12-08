import {Matrix, Quaternion, Vector3} from '@babylonjs/core/Maths/math.vector.js';
import {CreateBoxVertexData} from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import {CreateCylinderVertexData} from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import {CreateIcoSphereVertexData} from '@babylonjs/core/Meshes/Builders/icoSphereBuilder.js';
import {VertexData} from '@babylonjs/core/Meshes/mesh.vertexData.js';

function rock() {
  const {positions,indices}=CreateIcoSphereVertexData({radius:1,subdivisions:3,flat:true});
  const colors=[];
  for(let i=0;i<positions.length;i+=3){
    const [x,y,z]=[positions[i],positions[i+1],positions[i+2]];
    const warp=.9+.17*Math.sin(x*5+y*3)+.09*Math.cos(z*6-x*3);
    positions[i]=x*warp;positions[i+1]=y*warp*.76;positions[i+2]=z*warp*1.12;
    const seam=(.5+.5*Math.sin(12*(y+.28*x)+Math.sin(z*5)))**2;
    colors.push(.46+seam*.22,.51+seam*.08,.47-seam*.10);
  }
  return {positions,indices,colors};
}

function craft() {
  return {
    positions:[0,.08,1.24, -.93,.02,-.54, -.27,.02,-.23, 0,.42,-.17, .74,.05,-.52, 0,-.23,-.07, .14,.09,-.74],
    indices:[0,1,3, 1,2,3, 2,6,3, 3,6,4, 3,4,0, 0,4,5, 4,6,5, 6,2,5, 2,1,5, 1,0,5],
    colors:[.83,.86,.94, .36,.56,.63, .29,.35,.45, .74,.88,.89, .78,.44,.23, .25,.30,.37, .45,.52,.61],
  };
}

function assemble() {
  const positions=[],indices=[],normals=[],colors=[];
  function add(data,at,ink,rotation=[0,0,0]){
    data.transform(Matrix.Compose(Vector3.One(),Quaternion.FromEulerAngles(...rotation),Vector3.FromArray(at)));
    const offset=positions.length/3;
    for(const index of data.indices)indices.push(offset+index);
    for(let i=0;i<data.positions.length;i+=3){
      positions.push(data.positions[i],data.positions[i+1],data.positions[i+2]);
      normals.push(data.normals[i],data.normals[i+1],data.normals[i+2]);
      colors.push(...ink);
    }
  }
  return {
    add,
    box([width,height,depth],at,ink,rotation){add(CreateBoxVertexData({width,height,depth}),at,ink,rotation);},
    cylinder(options,at,ink,rotation){add(CreateCylinderVertexData({tessellation:16,...options}),at,ink,rotation);},
    geometry:{positions,indices,normals,colors},
  };
}

function satellite() {
  const {box,cylinder,geometry}=assemble();
  const cream=[.76,.79,.76], gold=[.86,.57,.19], slate=[.17,.24,.28], panel=[.09,.16,.28];
  box([.66,.48,.78],[0,0,0],cream);
  box([.69,.13,.81],[0,.12,0],gold);
  box([1.02,.09,.13],[0,0,0],slate);
  box([.28,.18,.32],[.18,.23,-.16],slate);
  cylinder({height:.31,diameter:.09},[-.07,.34,.13],slate,[.19,0,-.42]);
  cylinder({height:.21,diameterTop:.68,diameterBottom:.16,cap:0},[.01,.52,.15],cream,[.19,0,-.42]);
  cylinder({height:.10,diameter:.09},[.08,.65,.18],gold,[.19,0,-.42]);
  for(const side of [-1,1]){
    box([1.16,.055,.68],[side*.98,0,0],panel);
    for(const z of [-.336,.336])box([1.19,.09,.035],[side*.98,0,z],slate);
    for(let i=0;i<3;i++)for(const z of [-.16,.16]){
      const x=side*(.59+i*.38);
      const ink=i%2?[.16,.32,.57]:[.22,.42,.70];
      box([.34,.012,.28],[x,.037,z],ink);
      box([.34,.012,.28],[x,-.037,z],[.09,.22,.40]);
    }
  }
  return geometry;
}

function canister() {
  const {box,cylinder,geometry}=assemble();
  const paint=[.72,.37,.12], steel=[.49,.57,.57], dark=[.16,.23,.25], stripe=[.76,.65,.38];
  cylinder({height:1.77,diameter:1.16},[0,0,0],paint);
  cylinder({height:.26,diameterTop:.64,diameterBottom:1.15},[0,.99,0],steel);
  cylinder({height:.22,diameter:.54},[0,1.17,0],dark);
  cylinder({height:.17,diameter:1.28},[0,-.88,0],steel);
  cylinder({height:.15,diameter:1.25},[0,.79,0],steel);
  cylinder({height:.055,diameter:1.17},[0,.22,0],stripe);
  for(const angle of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
    box([.16,1.37,.10],[.574*Math.sin(angle),-.01,.574*Math.cos(angle)],dark,[0,angle,0]);
  }
  box([.33,.34,.14],[.23,.4,.54],steel);
  box([.21,.13,.025],[.23,.43,.622],[.12,.42,.46]);
  cylinder({height:1.03,diameter:.11},[.47,-.03,.36],steel);
  for(const y of [-.55,.49])cylinder({height:.19,diameter:.18},[.47,y,.36],dark);
  return geometry;
}

function arch() {
  const {add,box,geometry}=assemble();
  const stones=[[.55,.47,.34],[.64,.55,.40],[.48,.47,.38],[.70,.60,.43]];
  for(const side of [-1,1]){
    box([.68,.26,.77],[side*.98,-1.10,0],stones[0]);
    for(let i=0;i<3;i++)box([.55+(i%2)*.07,.32,.54],[side*(.97+i*.013),-.80+i*.345,.025*side],stones[(i+Number(side>0))%stones.length],[0,side*(i-1)*.07,i*.018]);
  }
  const numBlocks=9;
  for(let i=0;i<numBlocks;i++){
    const a=i*Math.PI/numBlocks+.015,b=(i+1)*Math.PI/numBlocks-.015;
    const outer=1.25+(i%3)*.028,inner=.72+(i%2)*.018,depth=.26+(i%3)*.024;
    const corners=[-depth,depth].flatMap(z=>[[inner,a],[outer,a],[outer,b],[inner,b]].map(([r,t])=>[r*Math.cos(t),.08+r*Math.sin(t),z]));
    const positions=[],indices=[],normals=[];
    for(const [p,q,r,s] of [[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]){
      for(const j of [p,q,r,p,r,s]){indices.push(indices.length);positions.push(...corners[j]);}
    }
    VertexData.ComputeNormals(positions,indices,normals);
    const block=new VertexData();Object.assign(block,{positions,indices,normals});
    add(block,[0,0,0],stones[i%stones.length]);
  }
  return geometry;
}

export const exampleModels=[
  ['rock','Faceted rock',rock],
  ['craft','Scout craft',craft],
  ['satellite','Survey satellite',satellite],
  ['canister','Cargo canister',canister],
  ['arch','Stone arch',arch],
];

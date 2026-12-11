import crate from './assets/luna-crate.glb';
import panel from './assets/survey-panel.obj';
import material from './assets/survey-panel.mtl';
import albedo from './assets/crate-albedo.png';

export const texturedExamples=[
  {id:'textured-crate',label:'Textured crate · GLB',files:()=>[new File([crate],'luna-crate.glb',{type:'model/gltf-binary'})]},
  {id:'textured-panel',label:'Textured panel · OBJ',files:()=>[
    new File([panel],'survey-panel.obj'),new File([material],'survey-panel.mtl'),new File([albedo],'crate-albedo.png',{type:'image/png'}),
  ]},
];

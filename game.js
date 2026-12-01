import * as THREE from './vendor/three.module.js';
import {characterView} from './character-direction.js';
import {createJoystick} from './joystick.js';

const $ = s => document.querySelector(s);
const canvas = $('#scene');
const joystick = createJoystick($('#joystick'));
// The whole page is a game surface: native selection and dragging interrupt input.
document.addEventListener('selectstart',e=>e.preventDefault());
document.addEventListener('dragstart',e=>e.preventDefault());
const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const seeded = seed => () => {seed = Math.imul(1664525, seed) + 1013904223 | 0; return (seed >>> 0) / 4294967296;};
const random = seeded(1539);
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.13;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#172327');
scene.fog = new THREE.FogExp2('#1b2b2b', .027);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, .08, 130);
scene.add(new THREE.HemisphereLight('#a9c1db', '#595a3e', 1.65));
const moon = new THREE.DirectionalLight('#c3d6e4', 1.0);
moon.position.set(-12,23,-7); scene.add(moon);
const warm = new THREE.DirectionalLight('#d2b88a', .25); warm.position.set(8,5,15); scene.add(warm);
const loader = new THREE.TextureLoader();
const textures = {};
const obstacles = [];
const treeBillboards = [];
const lampGlows = [];
const fallingLeaves = [];
let loaded = false, started = false, paused = false, clockTime = 0, lastTime = 0;
let distanceWalked = 0, walkBlend = 0, walkPhase = 0, frameNumber = 0;
const player = {x:-1.6,z:5.7,yaw:Math.PI,speed:0};
const orbit = {yaw:.26,pitch:.16,distance:5.65,wantYaw:.26,wantPitch:.16,wantDistance:5.65};
const keys = new Set();
let lastInteraction = 0;
let sound = null;
const reusable = new THREE.Vector3();

function material(color, roughness=1){return new THREE.MeshStandardMaterial({color, roughness, metalness:0});}
const mats = {
 metal:material('#242d2b',.7), wood:material('#655039'), woodLight:material('#775238'),
 fence:material('#303d32'), curb:material('#747465'), dark:material('#202a27'),
 red:material('#8d3931',.7), yellow:material('#9c853b',.7), blue:material('#3c606b',.7),
 sand:material('#655b40'), bark:material('#403e31'), stone:material('#78786b')
};
function mesh(geometry,mat,x=0,y=0,z=0,parent=scene){
 const m=new THREE.Mesh(geometry,mat);m.position.set(x,y,z);parent.add(m);return m;
}
function box(w,h,d,mat,x,y,z,parent=scene){const m=mesh(new THREE.BoxGeometry(w,h,d),mat,x,y,z,parent);m.castShadow=true;m.receiveShadow=true;return m;}
function tube(a,b,r,mat,parent=scene){
 const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),dir=vb.clone().sub(va);
 const m=mesh(new THREE.CylinderGeometry(r,r,dir.length(),6),mat,0,0,0,parent);
 m.position.copy(va.add(vb).multiplyScalar(.5));m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),dir.normalize());return m;
}
function lineLoop(points,color,parent=scene){const g=new THREE.BufferGeometry().setFromPoints(points.map(p=>new THREE.Vector3(...p)));const l=new THREE.LineLoop(g,new THREE.LineBasicMaterial({color}));parent.add(l);return l;}
function radialTexture(stops,size=128){
 const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d');const grad=g.createRadialGradient(size/2,size/2,0,size/2,size/2,size/2);
 for(const [p,color] of stops)grad.addColorStop(p,color);g.fillStyle=grad;g.fillRect(0,0,size,size);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;return t;
}
const glowTexture=radialTexture([[0,'rgba(255,249,204,1)'],[.045,'rgba(255,246,194,.9)'],[.13,'rgba(241,225,164,.3)'],[.45,'rgba(187,207,140,.065)'],[1,'rgba(170,185,120,0)']]);
const shadowTexture=radialTexture([[0,'rgba(0,0,0,.7)'],[.35,'rgba(0,0,0,.5)'],[1,'rgba(0,0,0,0)']]);
function groundShadow(x,z,w,d,opacity=.55){const m=mesh(new THREE.PlaneGeometry(w,d),new THREE.MeshBasicMaterial({map:shadowTexture,transparent:true,opacity,depthWrite:false}),x,.025,z);m.rotation.x=-Math.PI/2;return m;}
async function loadTexture(path){const t=await loader.loadAsync(`assets/processed/${path}`);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());return t;}

async function init(){
 const names=['grass.jpg','asphalt.jpg',...Array.from({length:4},(_,i)=>`idle-0-${i}.png`),...Array.from({length:2},(_,i)=>`diagonal-0-${i}.png`),...Array.from({length:16},(_,i)=>`walk-${i>>2}-${i%4}.png`),...Array.from({length:4},(_,i)=>`walk-front-diagonal-0-${i}.png`),...Array.from({length:3},(_,i)=>`tree-0-${i}.png`)];
 await Promise.all(names.map(async n=>{textures[n]=await loadTexture(n);}));
 buildGround();buildFence();buildBenches();buildPlayground();buildTrees();buildLamps();buildDetails();buildHero();buildParticles();
 loaded=true;$('#loading').hidden=true;$('#intro').hidden=false;
 requestAnimationFrame(animate);
}

function buildGround(){
 const grass=textures['grass.jpg'];grass.wrapS=grass.wrapT=THREE.RepeatWrapping;grass.repeat.set(28,16);
 const mat=new THREE.MeshStandardMaterial({map:grass,color:'#718062',roughness:1});
 const ground=mesh(new THREE.PlaneGeometry(110,110),mat);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;
 const asphalt=textures['asphalt.jpg'];asphalt.wrapS=asphalt.wrapT=THREE.RepeatWrapping;asphalt.repeat.set(12,1.3);
 const pathMat=new THREE.MeshStandardMaterial({map:asphalt,color:'#92938e',roughness:1});
 const path=mesh(new THREE.PlaneGeometry(50,2.7),pathMat,0,.012,4);path.rotation.x=-Math.PI/2;path.receiveShadow=true;
 const path2tex=asphalt.clone();path2tex.repeat.set(1.3,9);
 const cross=mesh(new THREE.PlaneGeometry(2.6,38),new THREE.MeshStandardMaterial({map:path2tex,color:'#8b8e87',roughness:1}),-10,.014,-6);cross.rotation.x=-Math.PI/2;cross.receiveShadow=true;
 for(const z of [2.59,5.41])for(let x=-25;x<25;x+=1.02){box(.98,.11,.14,mats.curb,x,-.01,z);}
 for(const x of [-11.4,-8.6])for(let z=-24;z<13;z+=1.02){if(z>2.5&&z<5.5)continue;box(.14,.11,.98,mats.curb,x,-.01,z);}
 // The play area remains level with the lawn; the fine texture is fixed in world space.
 const sand=mesh(new THREE.CircleGeometry(5.1,48),mats.sand,4,.018,-5);sand.rotation.x=-Math.PI/2;sand.receiveShadow=true;
 const sandInner=mesh(new THREE.RingGeometry(5,5.12,64),mats.curb,4,.02,-5);sandInner.rotation.x=-Math.PI/2;
}
function fenceSegment(x1,z1,x2,z2){
 const length=Math.hypot(x2-x1,z2-z1);const g=new THREE.Group();g.position.set(x1,0,z1);g.rotation.y=-Math.atan2(z2-z1,x2-x1);scene.add(g);
 for(let x=0;x<=length;x+=2.6){box(.105,1.75,.105,mats.fence,x,.875,0,g);mesh(new THREE.SphereGeometry(.09,6,6),mats.fence,x,1.78,0,g);}
 for(let x=.32;x<length;x+=.32)box(.035,1.35,.035,mats.fence,x,.83,0,g);
 box(length,.065,.055,mats.fence,length/2,.35,0,g);box(length,.065,.055,mats.fence,length/2,1.47,0,g);
}
function buildFence(){fenceSegment(-25,-15,25,-15);fenceSegment(-25,-15,-25,19);fenceSegment(25,-15,25,19);fenceSegment(-25,19,-13,19);fenceSegment(-7,19,25,19);
 for(let i=0;i<32;i++){const x=-40+i*2.7;const h=5+random()*9;box(2.5,h,2,mats.dark,x,h/2,-37-random()*8);}
}
function bench(x,z,yaw=0){
 const g=new THREE.Group();g.position.set(x,0,z);g.rotation.y=yaw;scene.add(g);
 for(let i=0;i<4;i++){box(2.1,.07,.115,mats.woodLight,0,.49,-.19+i*.14,g);box(2.1,.115,.06,mats.woodLight,0,.76+i*.145,-.31,g);}
 for(const side of [-.79,.79]){
  box(.08,.51,.08,mats.metal,side,.255,-.17,g);box(.08,.51,.08,mats.metal,side,.255,.24,g);
  tube([side,.47,-.27],[side,1.29,-.39],.035,mats.metal,g);box(.11,.06,.65,mats.metal,side,.7,.02,g);
 }
 groundShadow(x,z,2.8,1.4,.65);obstacles.push({x,z,r:1.13});
}
function buildBenches(){bench(-5.4,.65,0);bench(8.9,.65,0);bench(-14.1,-3,Math.PI/2);bench(14.5,8.2,Math.PI);bench(-18,10,Math.PI);}
function buildPlayground(){
 const g=new THREE.Group();g.position.set(4,0,-5);scene.add(g);
 const radius=2.15, centerY=2.05;
 for(let ring=0;ring<7;ring++){
  const lat=-Math.PI*.42+ring*Math.PI*.84/6;const rr=radius*Math.cos(lat);const yy=centerY+radius*Math.sin(lat);
  const pts=Array.from({length:65},(_,i)=>[Math.cos(i/64*TAU)*rr,yy,Math.sin(i/64*TAU)*rr]);
  const curve=new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p)),true);mesh(new THREE.TubeGeometry(curve,64,.026,5,true),[mats.red,mats.yellow,mats.blue][ring%3],0,0,0,g);
 }
 for(let meridian=0;meridian<12;meridian++){
  const a=meridian/12*TAU;const pts=Array.from({length:33},(_,i)=>{const lat=-Math.PI*.42+i/32*Math.PI*.84;return new THREE.Vector3(radius*Math.cos(lat)*Math.cos(a),centerY+radius*Math.sin(lat),radius*Math.cos(lat)*Math.sin(a));});
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),32,.03,5,false),[mats.red,mats.yellow,mats.blue][meridian%3],0,0,0,g);
 }
 for(let i=0;i<4;i++){const a=i/4*TAU;tube([Math.cos(a)*.58,0,Math.sin(a)*.58],[Math.cos(a)*.58,.4,Math.sin(a)*.58],.06,mats.blue,g);}
 groundShadow(4,-5,5.5,5.5,.45);obstacles.push({x:4,z:-5,r:2.35});
 // A small swing frame stands behind the globe.
 const s=new THREE.Group();s.position.set(12,0,-8);scene.add(s);
 for(const x of [-1.6,1.6])for(const z of [-1.05,1.05])tube([x,0,z],[x,2.8,0],.065,mats.metal,s);
 tube([-1.8,2.8,0],[1.8,2.8,0],.07,mats.red,s);
 for(const x of [-.72,.72]){for(const dx of [-.23,.23])tube([x+dx,2.8,0],[x+dx,.65,.1],.012,mats.metal,s);box(.62,.07,.32,mats.dark,x,.65,.1,s);}
 obstacles.push({x:12,z:-8,r:1.8});
}
function buildTrees(){
 const positions=[];
 for(let i=0;i<30;i++)positions.push([-32+i*2.25,-19-random()*8]);
 for(let i=0;i<24;i++){positions.push([-19-random()*8,-12+i*1.6]);positions.push([20+random()*8,-12+i*1.6]);}
 positions.push([-6,-8],[-1,-12],[10,-12],[16,-3],[-15,5],[-5,12],[5,13],[15,14],[-19,15],[-1,17],[10,18]);
 for(const [x,z] of positions){
  const type=Math.floor(random()*3),h=7.1+random()*4.1;
  const t=textures[`tree-0-${type}.png`];const ratio=t.image.width/t.image.height;
  const m=new THREE.MeshBasicMaterial({map:t,transparent:true,alphaTest:.12,side:THREE.DoubleSide,color:new THREE.Color().setRGB(.49+random()*.12,.56+random()*.1,.48+random()*.08)});
  const tree=mesh(new THREE.PlaneGeometry(h*ratio,h),m,x,h/2-.08,z);treeBillboards.push(tree);
  groundShadow(x,z,h*.65,h*.5,.53);obstacles.push({x,z,r:.55});
 }
}
function lamp(x,z){
 const g=new THREE.Group();g.position.set(x,0,z);scene.add(g);
 const pole=mesh(new THREE.CylinderGeometry(.055,.085,4.4,8),mats.metal,0,2.2,0,g);pole.castShadow=true;
 mesh(new THREE.CylinderGeometry(.19,.25,.19,8),mats.metal,0,.1,0,g);
 const bulbMat=new THREE.MeshBasicMaterial({color:'#fff5cc'});
 mesh(new THREE.SphereGeometry(.2,12,10),bulbMat,0,4.51,0,g);
 mesh(new THREE.CylinderGeometry(.13,.22,.07,12),mats.metal,0,4.73,0,g);
 const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:glowTexture,color:'#fff6cf',transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));sprite.position.set(0,4.51,0);sprite.scale.set(3.9,3.9,1);g.add(sprite);lampGlows.push(sprite);
 const light=new THREE.PointLight('#ffe3a2',17,12,1.65);light.position.set(x,3.9,z);scene.add(light);
 const poolTex=radialTexture([[0,'rgba(225,213,147,.32)'],[.3,'rgba(225,213,147,.18)'],[.7,'rgba(210,205,140,.065)'],[1,'rgba(210,205,140,0)']]);
 const pool=mesh(new THREE.PlaneGeometry(10,10),new THREE.MeshBasicMaterial({map:poolTex,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}),x,.035,z);pool.rotation.x=-Math.PI/2;
 obstacles.push({x,z,r:.25});
}
function buildLamps(){lamp(-5,1.4);lamp(9,1.4);lamp(-12,-7);lamp(16,7);lamp(-18,11);lamp(2,12);}
function buildDetails(){
 // Hundreds of tiny leaves share one draw call; their scale stays fixed on the ground.
 const leafGeo=new THREE.PlaneGeometry(.12,.22);leafGeo.rotateX(-Math.PI/2);
 const leaves=new THREE.InstancedMesh(leafGeo,new THREE.MeshStandardMaterial({color:'#a78443',side:THREE.DoubleSide,roughness:1}),1450);
 const dummy=new THREE.Object3D();
 for(let i=0;i<1450;i++){
  const x=(random()-.5)*53,z=(random()-.5)*42;dummy.position.set(x,.023+random()*.012,z);dummy.rotation.set((random()-.5)*.25,random()*TAU,(random()-.5)*.15);dummy.scale.setScalar(.6+random()*1.25);dummy.updateMatrix();leaves.setMatrixAt(i,dummy.matrix);
  leaves.setColorAt(i,new THREE.Color().setHSL(.055+random()*.08,.22+random()*.25,.15+random()*.13));
 }scene.add(leaves);
 for(const [x,z] of [[-7,1.1],[11,1.1],[-13,-5]]){
  const bin=mesh(new THREE.CylinderGeometry(.29,.25,.75,12),mats.metal,x,.375,z);bin.castShadow=true;
  mesh(new THREE.CylinderGeometry(.31,.31,.06,12),mats.dark,x,.78,z);obstacles.push({x,z,r:.35});
 }
 // Park sign, without combat or quest markers.
 const sign=new THREE.Group();sign.position.set(-12.2,0,15);scene.add(sign);
 box(.07,1.8,.07,mats.metal,0,.9,0,sign);box(1.5,.55,.09,mats.fence,0,1.5,0,sign);
 const c=document.createElement('canvas');c.width=512;c.height=192;const ctx=c.getContext('2d');ctx.fillStyle='#ced0b4';ctx.font='500 33px sans-serif';ctx.textAlign='center';ctx.fillText('СЕВЕРНЫЙ ПАРК',256,85);ctx.font='18px sans-serif';ctx.fillStyle='#94a287';ctx.fillText('тише, город спит',256,126);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;mesh(new THREE.PlaneGeometry(1.4,.525),new THREE.MeshBasicMaterial({map:t,transparent:true}),0,1.5,.052,sign);
}

let hero, heroShadow;
const heroMaterial=new THREE.MeshBasicMaterial({transparent:true,alphaTest:.16,side:THREE.DoubleSide,color:'#cdd0df',depthWrite:true});
function buildHero(){
 hero=new THREE.Mesh(new THREE.PlaneGeometry(1,1),heroMaterial);scene.add(hero);hero.renderOrder=1;
 heroShadow=groundShadow(player.x,player.z,1.08,.72,.74);
 setHeroTexture(textures['idle-0-0.png']);
}
let currentHeroTexture=null;
function setHeroTexture(t,flip=false){
 if(currentHeroTexture!==t){heroMaterial.map=t;heroMaterial.needsUpdate=true;currentHeroTexture=t;}
 const h=1.68,w=h*t.image.width/t.image.height;
 hero.scale.set(flip?-w:w,h,1);
}
function updateHero(dt){
 const moving=player.speed>.08;
 const cameraYaw=Math.atan2(camera.position.x-player.x,camera.position.z-player.z);
 const view=characterView(cameraYaw,player.yaw,moving,walkPhase);
 setHeroTexture(textures[view.name],view.flip);
 const bob=moving?Math.sin(walkPhase*TAU*2)*.008:Math.sin(clockTime*1.8)*.003;
 hero.position.set(player.x,.84+bob,player.z);
 // A vertical billboard keeps the complete drawn silhouette and all body parts together.
 hero.rotation.y=Math.atan2(camera.position.x-player.x,camera.position.z-player.z);
 heroShadow.position.set(player.x,.028,player.z);
}
function buildParticles(){
 const coords=new Float32Array(150*3);for(let i=0;i<150;i++){coords[i*3]=(random()-.5)*45;coords[i*3+1]=.5+random()*7;coords[i*3+2]=(random()-.5)*35;}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(coords,3));
 const tex=radialTexture([[0,'rgba(217,227,175,.7)'],[.2,'rgba(217,227,175,.22)'],[1,'rgba(217,227,175,0)']],32);
 const dust=new THREE.Points(geometry,new THREE.PointsMaterial({map:tex,color:'#bdcaa0',size:.07,transparent:true,opacity:.25,depthWrite:false}));scene.add(dust);scene.userData.dust=dust;
 const fallingMat=new THREE.MeshStandardMaterial({color:'#7b663c',side:THREE.DoubleSide});
 for(let i=0;i<20;i++){const leaf=mesh(new THREE.PlaneGeometry(.07,.12),fallingMat,(random()-.5)*38,random()*7,(random()-.5)*24);fallingLeaves.push({mesh:leaf,speed:.12+random()*.17,phase:random()*TAU});}
}
function canStand(x,z){
 if(x< -23.8||x>23.8||z< -13.8||z>17.8)return false;
 return !obstacles.some(o=>Math.hypot(x-o.x,z-o.z)<o.r+.2);
}
function movement(dt){
 let x=0,z=0;
 const forward=clamp((keys.has('w')||keys.has('arrowup')?1:0)-(keys.has('s')||keys.has('arrowdown')?1:0)-joystick.state.y,-1,1);
 const right=clamp((keys.has('d')||keys.has('arrowright')?1:0)-(keys.has('a')||keys.has('arrowleft')?1:0)+joystick.state.x,-1,1);
 if(forward||right){
  x=-Math.sin(orbit.yaw)*forward+Math.cos(orbit.yaw)*right;z=-Math.cos(orbit.yaw)*forward-Math.sin(orbit.yaw)*right;
 }
 const len=Math.hypot(x,z);const desired=len>.01?1.35*Math.min(1,len):0;
 player.speed=lerp(player.speed,desired,1-Math.exp(-dt*13));
 if(len>.01){x/=len;z/=len;player.yaw+=wrap(Math.atan2(x,z)-player.yaw)*(1-Math.exp(-dt*14));
  const step=player.speed*dt,nx=player.x+x*step,nz=player.z+z*step;
  const oldX=player.x,oldZ=player.z;
  if(canStand(nx,player.z))player.x=nx;if(canStand(player.x,nz))player.z=nz;
  const travelled=Math.hypot(player.x-oldX,player.z-oldZ);distanceWalked+=travelled;walkPhase+=travelled/1.05;
  if(travelled<step*.05)player.speed=0;
 }else player.speed=0;
 walkBlend=lerp(walkBlend,player.speed>0?1:0,1-Math.exp(-dt*10));
 if(distanceWalked>.5&&Math.floor(distanceWalked/.55)>frameNumber){frameNumber=Math.floor(distanceWalked/.55);sound?.step(onPath(player.x,player.z));}
}
function onPath(x,z){return Math.abs(z-4)<1.4||Math.abs(x+10)<1.4;}
function updateCamera(dt){
 if(!started){orbit.wantYaw=.32+Math.sin(clockTime*.09)*.15;orbit.wantPitch=.12;orbit.wantDistance=6.7;}
 orbit.yaw+=wrap(orbit.wantYaw-orbit.yaw)*(1-Math.exp(-dt*12));
 orbit.pitch=lerp(orbit.pitch,orbit.wantPitch,1-Math.exp(-dt*12));orbit.distance=lerp(orbit.distance,orbit.wantDistance,1-Math.exp(-dt*8));
 const radius=orbit.distance*Math.cos(orbit.pitch);
 const desired=new THREE.Vector3(player.x+Math.sin(orbit.yaw)*radius,1.15+orbit.distance*Math.sin(orbit.pitch),player.z+Math.cos(orbit.yaw)*radius);
 if(!started){desired.x-=.8;}
 camera.position.lerp(desired,1-Math.exp(-dt*9));
 camera.lookAt(player.x+(started?0:-.8),1.02,player.z);
}
function updateMap(){
 const c=$('#map'),g=c.getContext('2d'),w=c.width;
 g.clearRect(0,0,w,w);g.save();g.beginPath();g.arc(w/2,w/2,w/2-1,0,TAU);g.clip();g.fillStyle='#192b25';g.fillRect(0,0,w,w);
 const p=(x,z)=>[w/2+x*3.4,w/2+z*3.4];
 g.strokeStyle='#495348';g.lineWidth=9;g.beginPath();g.moveTo(...p(-25,4));g.lineTo(...p(25,4));g.moveTo(...p(-10,-24));g.lineTo(...p(-10,19));g.stroke();
 g.strokeStyle='#75806955';g.lineWidth=1;g.strokeRect(...p(-25,-15),50*3.4,34*3.4);
 g.fillStyle='#857b4c40';g.beginPath();g.arc(...p(4,-5),18,0,TAU);g.fill();g.strokeStyle='#8c90613d';g.lineWidth=1;g.stroke();
 for(let i=0;i<treeBillboards.length;i++){const t=treeBillboards[i];g.fillStyle=i%3?'#293e2a':'#45472c';g.beginPath();g.arc(...p(t.position.x,t.position.z),6,0,TAU);g.fill();}
 for(const [x,z] of [[-5,1.4],[9,1.4],[-12,-7],[16,7],[-18,11],[2,12]]){const [a,b]=p(x,z);g.fillStyle='#b9b879';g.beginPath();g.arc(a,b,1.6,0,TAU);g.fill();}
 const [x,y]=p(player.x,player.z);g.translate(x,y);g.rotate(-player.yaw+Math.PI);g.fillStyle='#e1e4c4';g.shadowColor='#d0d5a5';g.shadowBlur=9;g.beginPath();g.moveTo(0,-6);g.lineTo(3.5,4);g.lineTo(0,2.5);g.lineTo(-3.5,4);g.closePath();g.fill();g.restore();
 canvas.dataset.state=JSON.stringify({x:player.x,z:player.z,yaw:orbit.yaw,heading:player.yaw,speed:player.speed,texture:currentHeroTexture?.image?.src?.split('/').pop(),flip:hero.scale.x<0,locked:document.pointerLockElement===canvas});
 $('#place').textContent=player.z>10?'Тихая аллея':player.x< -9?'Западная дорожка':player.z<0?'У старой площадки':'Вдоль фонарей';
}
function animate(time){
 requestAnimationFrame(animate);const dt=Math.min((time-lastTime)/1000||.016,.04);lastTime=time;
 if(!paused){clockTime+=dt;if(started)movement(dt);updateCamera(dt);updateHero(dt);
  for(const tree of treeBillboards)tree.rotation.y=Math.atan2(camera.position.x-tree.position.x,camera.position.z-tree.position.z);
  for(const leaf of fallingLeaves){leaf.mesh.position.y-=leaf.speed*dt;leaf.mesh.position.x+=Math.sin(clockTime*.6+leaf.phase)*dt*.13;leaf.mesh.rotation.set(clockTime*.5+leaf.phase,clockTime*.4,leaf.phase);if(leaf.mesh.position.y<.03)leaf.mesh.position.y=7;}
  if(scene.userData.dust)scene.userData.dust.rotation.y=Math.sin(clockTime*.025)*.02;
  if(started&&Math.floor(time/160)!==Math.floor((time-dt*1000)/160))updateMap();
 }
 renderer.render(scene,camera);
}

function captureMouse(){
 if(!canvas.requestPointerLock||matchMedia('(any-pointer:coarse), (max-width:700px)').matches)return;
 try { const result=canvas.requestPointerLock();result?.catch(()=>{}); } catch {}
}
function start(){if(!loaded)return;started=true;paused=false;$('#intro').hidden=true;$('#hud').hidden=false;$('#pause-screen').hidden=true;orbit.wantDistance=5.1;orbit.wantPitch=.14;lastInteraction=performance.now();captureMouse();}
function setPause(value){
 if(!started)return;
 paused=value;keys.clear();joystick.reset();$('#pause-screen').hidden=!value;
 if(value){if(document.pointerLockElement===canvas)document.exitPointerLock();}
 else captureMouse();
}
$('#start').addEventListener('click',start);$('#resume').addEventListener('click',()=>setPause(false));$('#pause').addEventListener('click',()=>setPause(true));
$('#reset').addEventListener('click',()=>{player.x=-1.6;player.z=5.7;player.yaw=Math.PI;player.speed=0;orbit.wantYaw=.26;orbit.wantPitch=.14;setPause(false);});
$('#help').addEventListener('click',()=>{$('.controls').hidden=true;});
const physicalKeys={KeyW:'w',KeyA:'a',KeyS:'s',KeyD:'d',ArrowUp:'arrowup',ArrowDown:'arrowdown',ArrowLeft:'arrowleft',ArrowRight:'arrowright'};
addEventListener('keydown',e=>{
 const key=physicalKeys[e.code]||e.key.toLowerCase();
 if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright',' '].includes(key)){if(!e.metaKey&&!e.ctrlKey)e.preventDefault();if(started&&!paused)keys.add(key);}
 if(key==='enter'&&!started)start();
 if(key==='escape'&&started&&document.pointerLockElement!==canvas)setPause(!paused);
});
addEventListener('keyup',e=>keys.delete(physicalKeys[e.code]||e.key.toLowerCase()));
addEventListener('blur',()=>{keys.clear();joystick.reset();touchLook=null;});
document.addEventListener('visibilitychange',()=>{if(document.hidden){keys.clear();joystick.reset();touchLook=null;}});
document.addEventListener('pointerlockchange',()=>{
 if(document.pointerLockElement!==canvas&&started&&!paused)setPause(true);
});
function look(dx,dy){orbit.wantYaw-=dx*.0035;orbit.wantPitch=clamp(orbit.wantPitch+dy*.0025,-.055,.75);}
// Pointer lock supplies relative motion continuously, without holding a button.
// Browsers without pointer-lock support still allow free mouse look over the game.
document.addEventListener('mousemove',e=>{
 if(!started||paused)return;
 if(document.pointerLockElement===canvas||e.target===canvas)look(e.movementX,e.movementY);
});
let touchLook=null;
canvas.addEventListener('pointerdown',e=>{
 if(!started||paused)return;
 if(e.pointerType==='touch'&&!touchLook){touchLook={id:e.pointerId,x:e.clientX,y:e.clientY};canvas.setPointerCapture(e.pointerId);}
 else if(document.pointerLockElement!==canvas)captureMouse();
});
canvas.addEventListener('pointermove',e=>{
 if(e.pointerType!=='touch'||!touchLook||e.pointerId!==touchLook.id||paused)return;
 look(e.clientX-touchLook.x,e.clientY-touchLook.y);touchLook.x=e.clientX;touchLook.y=e.clientY;
});
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,e=>{if(e.pointerId===touchLook?.id)touchLook=null;});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('wheel',e=>{e.preventDefault();if(started)orbit.wantDistance=clamp(orbit.wantDistance+e.deltaY*.005,2.8,8.5);},{passive:false});
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});

function createSound(){
 const ac=new AudioContext(),master=ac.createGain();master.gain.value=.2;master.connect(ac.destination);
 const buffer=ac.createBuffer(1,ac.sampleRate*5,ac.sampleRate),data=buffer.getChannelData(0);let b=0;
 for(let i=0;i<data.length;i++){b=(b+Math.random()*.04-.02)/1.02;data[i]=b*3;}
 const source=ac.createBufferSource();source.buffer=buffer;source.loop=true;const filter=ac.createBiquadFilter();filter.type='lowpass';filter.frequency.value=480;source.connect(filter);filter.connect(master);source.start();
 return {ac,master,enabled:true,step(path){if(!this.enabled)return;const source=ac.createBufferSource();const b=ac.createBuffer(1,ac.sampleRate*.11,ac.sampleRate);const d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/d.length,3);source.buffer=b;const filter=ac.createBiquadFilter();filter.type='lowpass';filter.frequency.value=path?550:1800;const g=ac.createGain();g.gain.value=path?.25:.12;source.connect(filter);filter.connect(g);g.connect(master);source.start();}};
}
$('#sound').addEventListener('click',async()=>{if(!sound)sound=createSound();else sound.enabled=!sound.enabled;await sound.ac.resume();sound.master.gain.setTargetAtTime(sound.enabled?.2:0,sound.ac.currentTime,.25);$('.sound-off').hidden=sound.enabled;$('#sound').ariaLabel=sound.enabled?'Выключить звуки парка':'Включить звуки парка';});

// Read-only state makes movement and sprite selection inspectable during browser checks.
window.park={getState:()=>({loaded,started,paused,player:{...player},distanceWalked,walkPhase,heroTexture:currentHeroTexture?.image?.src?.split('/').pop(),camera:{yaw:orbit.yaw,pitch:orbit.pitch,distance:orbit.distance},obstacleCount:obstacles.length}),renderer};
init().catch(error=>{console.error(error);$('#loading').hidden=true;$('#error').hidden=false;$('#error-message').textContent='Открой игру через локальный сервер. '+error.message;});

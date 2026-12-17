'use strict';
// A study opens as a looping recipe in the normal player, with the same camera in the film tools.
function studyCamera(start,end,aim,dur){
  const direction=p=>[Math.atan2(aim[2]-p[2],aim[0]-p[0]),Math.atan2(aim[1]-p[1],Math.hypot(aim[0]-p[0],aim[2]-p[2]))];
  const [yaw0,pitch]=direction(start),[yaw,pitch1]=direction(end);
  const yaw1=yaw0+Math.atan2(Math.sin(yaw-yaw0),Math.cos(yaw-yaw0));
  return {kind:'angled',path:{p0:start,p1:end,yaw0,yaw1,pitch,pitch1,fov:.97,dur,noise:11}};
}
const TIDAL_MARSH_STUDY={name:'Tidal Marsh Creeks',loc:'Tidal marsh creeks',light:'morning',elements:{plants:false,people:'none',spray:false,breakers:false,fish:false},camera:studyCamera([56,105,63],[-26,86,78],[-24,0,10],180)};
const COAST_STUDIES=[
  {name:'Volcanic Pocket Beach',loc:'Volcanic pocket beach',light:'morning',camera:studyCamera([205,70,-53],[174,58,-31],[4,6,2],40)},
  TIDAL_MARSH_STUDY
];
// A hovering drone keeps the two creek mouths and their release points in view.
const MARSH_FLOAT_STUDY={...TIDAL_MARSH_STUDY,name:'Tidal Marsh Fork',camera:studyCamera([34,86,12],[34,86,12],[-27,0,12],180)};
const PELICAN_STUDY={name:'Pelican Pass',loc:'Long sand coast',light:{preset:'late',sunElevation:24,sunAzimuth:95,cloudCover:.23},
  waves:{height:1.85,period:10.2,spread:22},
  elements:{people:'none',fish:false},camera:studyCamera([225,6,-105],[85,6,78],[155,1,3],20)};
if(typeof module!=='undefined'&&module.exports) module.exports=COAST_STUDIES;

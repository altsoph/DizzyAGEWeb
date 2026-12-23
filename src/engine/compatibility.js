import {C} from './abi.js';

const ringElevatorStops=[531,532,731,732];
const isRingElevatorGame=game=>game.env?.globals.get('GAME_TITLE')?.value?.v==='Dizzy and The Ring of Zaks v1.05'&&
  game.env.globals.get('P_DISABLEKEYS')?.value?.v===103&&game.env.ids.has('LiftService');

// A collision queues the ride callback for the NEXT tick, after keys have
// already been sampled. Stop the extra sideways step both when a departure
// is requested and when that callback subsequently locks the controls.
export function applyRingElevatorInputLock(game){
  if(!isRingElevatorGame(game))return;
  const lock=game.player.get(103),keys=game.g[C.G_KEYS];
  if(!ringElevatorStops.some(id=>{
    const sensor=game.map.objects[game.map.objectIds.get(id)];
    if(!sensor)return false;
    if(lock&&sensor[C.O_STATUS]===1)return true;
    const direction=1<<(id===532||id===732?C.KEY_UP:C.KEY_DOWN);
    return !sensor[C.O_DISABLE]&&sensor[C.O_STATUS]===0&&(keys&direction)&&
      game.request===game.env.ids.get(`CollideObject_${id}_2`);
  }))return;
  game.g[C.G_KEYS]&=1<<C.KEY_ACTION;
  game.g[C.G_KEYSHIT]&=1<<C.KEY_ACTION;
}

// Ring of Zaks 1.05 locks movement (including Escape) during elevator rides.
// Its arrival sensors are only two pixels wide. A rider at a cabin edge can
// miss the destination sensor forever, even though the lift has arrived.
// Extend ONLY that pending arrival contact to the stopped cabin's floor;
// dispatch the original collision handler so it releases the lock and sound.
// No map/script edits or snapshot migrations: old stuck saves recover too.
export function ringElevatorArrival(game,index,box){
  const sensor=game.map.objects[index],id=sensor?.[C.O_ID];
  const floorId=id===531||id===532?502:id===731||id===732?702:0;
  if(!floorId||sensor[C.O_DISABLE]||sensor[C.O_STATUS]!==1)return false;
  const env=game.env;
  if(!isRingElevatorGame(game)||!game.player.get(103)||!env.ids.has(`CollideObject_${id}_2`))return false;
  if(game.player.get(C.P_DISABLE)||game.player.get(C.P_LIFE)<=0||game.player.get(C.P_CUSTOMMOVE)||game.player.get(C.P_STATUS)===C.STATUS_SCRIPTED)return false;
  const object=id=>game.map.objects[game.map.objectIds.get(id)];
  const floor=object(floorId),roof=object(floorId-1);
  const arrived=b=>{
    if(!b||b[C.O_DISABLE]||b[C.O_STATUS]!==1)return false;
    const target=object(b[C.O_TARGET]);
    return target&&target[C.O_TARGET]===target[C.O_ID]&&
      b[C.O_X]===target[C.O_X]&&b[C.O_Y]===target[C.O_Y];
  };
  if(!arrived(floor)||!arrived(roof)||!(floor[C.O_COLLIDER]&2))return false;
  const [x1,,x2,y2]=box,fx=floor[C.O_X],fy=floor[C.O_Y];
  return y2===fy&&x2>fx&&x1<fx+floor[C.O_W]&&
    sensor[C.O_Y]===fy-1&&sensor[C.O_H]===1&&sensor[C.O_W]===2&&
    sensor[C.O_X]>=fx&&sensor[C.O_X]+sensor[C.O_W]<=fx+floor[C.O_W];
}

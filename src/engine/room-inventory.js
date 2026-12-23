// Reviewed gameplay rooms, separate from cells touched by map artwork.
// Coordinates are zero-based. Match the original map bytes, not mutable brushes
// or translated room titles.
const dragonValley={
  gameId:'DT080127',map:'data/map/dizzy.map',fingerprint:'896704:90b44989',
  columns:43,rows:21,roomWidth:240,roomHeight:136,
  roomRows:{
    3:[19,20,21],
    4:[19,20,21],
    5:[0,1,2,3,4,18,19,20,21,22,23,41,42],
    6:[0,1,2,3,4,10,11,12,13,14,17,18,19,20,21,22,23,38,39,40,41],
    7:[0,1,2,3,4,5,10,11,12,13,14,16,17,18,19,20,21,22,23,24,31,32,33,35,36,37,38],
    8:[0,1,2,3,4,5,10,11,12,13,14,15,16,17,21,22,23,24,25,26,27,28,29,30,31,33,34,35,37],
    9:[0,3,4,5,6,7,8,9,10,11,12,15,21,22,30,31,32,33,34,37],
    10:[0,21,30,31,32,33],
    11:[0,1],
    12:[1,2,3,4,5,6,7,8,9,10],
    13:[2,3,4,5,6,7],
    14:[3,4,5],
    15:[3,4,5]
  }
};
const inventories=[dragonValley],fingerprints=new WeakMap();
function fingerprint(bytes){
  if(!fingerprints.has(bytes)){
    let hash=0x811c9dc5;for(const byte of bytes)hash=Math.imul(hash^byte,0x01000193);
    fingerprints.set(bytes,`${bytes.length}:${(hash>>>0).toString(16)}`);
  }
  return fingerprints.get(bytes);
}

export function reviewedRoomInventory(game){
  const map=game?.map,id=game?.env?.globals?.get('GAME_ID')?.value?.v;
  const name=map?.sourceName?.replaceAll('\\','/').toLowerCase();
  const inventory=inventories.find(i=>i.gameId===id&&i.map===name&&
    i.columns===map.width&&i.rows===map.height&&i.roomWidth===map.roomW&&i.roomHeight===map.roomH);
  if(!inventory)return null;
  const bytes=game.vfs?.get(name);
  if(!bytes||fingerprint(bytes)!==inventory.fingerprint)return null;
  return Object.entries(inventory.roomRows).flatMap(([y,xs])=>xs.map(x=>Number(y)*map.width+x));
}

// Presentation only. Engine coordinates and saved room indices stay zero-based.
export const coordinateBase=value=>Number(value)===1?1:0;
export const roomLabel=(x,y,base=0)=>`Room ${x+coordinateBase(base)}, ${y+coordinateBase(base)}`;

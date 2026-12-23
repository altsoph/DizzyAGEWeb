// Original synthetic score: one rising instrument and two silent channels.
// It contains no music or assets from a distributed game.
export function stcFixture({repeat=3,repeatLength=0,tempo=2,envelope=false,envelopePeriod=7}={}){
  const rows=envelope?2:40,skip=0xa1+rows-1;
  const a=envelope?[0x61,0x89,envelopePeriod,36,0x89,envelopePeriod,36,255]:[0x61,0x70,skip,36,255];
  const rest=[skip,0x80,255],bytes=new Uint8Array(170+a.length+rest.length),v=new DataView(bytes.buffer);
  bytes[0]=tempo;v.setUint16(1,126,true);v.setUint16(3,129,true);v.setUint16(5,162,true);
  bytes[27]=1;
  for(let i=0;i<32;i++){bytes[28+i*3]=i&15;bytes[29+i*3]=0x80;bytes[30+i*3]=i;}
  bytes[124]=repeat;bytes[125]=repeatLength;
  bytes[126]=0;bytes[127]=1;bytes[129]=0;bytes[162]=1;
  v.setUint16(163,170,true);v.setUint16(165,170+a.length,true);v.setUint16(167,170+a.length,true);
  bytes[169]=255;bytes.set(a,170);bytes.set(rest,170+a.length);
  return bytes;
}

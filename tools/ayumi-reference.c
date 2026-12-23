/* Test harness for the MIT-licensed upstream Ayumi C implementation.
 * Own glue, copyright 2026 altsoph. This file is not part of the browser build.
 * Build: gcc -O2 -ffp-contract=off -I/path/to/ayumi tools/ayumi-reference.c
 *        /path/to/ayumi/ayumi.c -lm -o ayumi-reference
 * Input: LE u32 clock, rate, frames, samples/frame, then 14 bytes/frame.
 */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <math.h>
#include "ayumi.h"

static uint32_t word(FILE *f) {
  unsigned char b[4]; if(fread(b,1,4,f)!=4) exit(3);
  return b[0] | ((uint32_t)b[1]<<8) | ((uint32_t)b[2]<<16) | ((uint32_t)b[3]<<24);
}
static void write_register(struct ayumi *a,unsigned char *r,int reg,unsigned char value) {
  const unsigned char masks[14]={255,15,255,15,255,15,31,255,31,31,31,255,255,15};
  r[reg]=value&masks[reg];
  if(reg<6) { int ch=reg/2; ayumi_set_tone(a,ch,r[ch*2]+256*r[ch*2+1]); }
  else if(reg==6) ayumi_set_noise(a,r[6]);
  else if(reg<=10) { for(int ch=0;ch<3;ch++){
    ayumi_set_volume(a,ch,r[8+ch]); ayumi_set_mixer(a,ch,r[7]>>ch,r[7]>>(ch+3),r[8+ch]>>4);
  }}
  else if(reg<13) ayumi_set_envelope(a,r[11]+256*r[12]);
  else ayumi_set_envelope_shape(a,r[13]);
}
int main(int argc,char **argv) {
  if(argc!=4) return 2;
  FILE *in=fopen(argv[1],"rb"),*out=fopen(argv[2],"wb"); if(!in||!out) return 3;
  uint32_t clock=word(in),rate=word(in),frames=word(in),samples=word(in);
  struct ayumi a; unsigned char registers[14]={0},frame[14];
  if(!ayumi_configure(&a,atoi(argv[3]),clock,rate)) return 4;
  for(int ch=0;ch<3;ch++) ayumi_set_pan(&a,ch,0,0);
  for(int reg=0;reg<14;reg++) write_register(&a,registers,reg,0);
  write_register(&a,registers,7,255);
  for(uint32_t f=0;f<frames;f++) {
    if(fread(frame,1,14,in)!=14) return 5;
    for(int reg=0;reg<14;reg++) if(reg!=13||frame[reg]!=255) write_register(&a,registers,reg,frame[reg]);
    for(uint32_t s=0;s<samples;s++) {
      ayumi_process(&a);ayumi_remove_dc(&a);
      double x=a.left/3;
      int16_t pcm=(int16_t)floor(fmax(-1,fmin(1,x))*32767+.5);
      unsigned char b[2]={(unsigned char)pcm,(unsigned char)((uint16_t)pcm>>8)};
      fwrite(b,1,2,out);
    }
  }
  fclose(in);fclose(out);return 0;
}

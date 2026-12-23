export function presentGameFrame(canvas,context,paint,container){
  if(canvas.width!==paint.width||canvas.height!==paint.height){
    canvas.width=paint.width;canvas.height=paint.height;
    container.style.aspectRatio=paint.width+' / '+paint.height;
  }
  context.putImageData(new ImageData(paint.pixels,paint.width,paint.height),0,0);
}

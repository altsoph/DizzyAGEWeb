// GS9 strings are byte strings. Decode only for UI/read-only hint analysis; the VM and
// bitmap-font renderer must continue receiving the original CP1251 bytes.
export function gameText(game,text){
  text=game?.localization?.enabled?game.localization.text(text??''):String(text??'');
  const marker=game?.localization?.enabled?game.localization.language==='ru':game?.vfs?.get('data/localization-ru.inf');
  if(!marker||!/[\x80-\xff]/.test(text)||/[\u0100-\uffff]/.test(text))return text;
  return new TextDecoder('windows-1251').decode(Uint8Array.from(text,c=>c.charCodeAt(0)));
}

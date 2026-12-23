import catalogue from '../data/library.json';

export function setupLibrary({onOpen,onLoad,onOpenFile}){
  const dialog=document.getElementById('library-dialog'),search=document.getElementById('library-search'),list=document.getElementById('library-list');
  const count=document.getElementById('library-count');
  function link(label,url){const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
  function render(){
    const query=search.value.toLocaleLowerCase().trim();let total=0;list.replaceChildren();
    for(const [group,title]of [['classic','Classic remakes'],['fan','Fan favourites']]){
      const games=catalogue.games.filter(g=>g.group===group&&`${g.title} ${g.author} ${g.year}`.toLocaleLowerCase().includes(query));
      if(!games.length)continue;total+=games.length;
      const section=document.createElement('section'),heading=document.createElement('h3');heading.textContent=title;section.append(heading);
      for(const game of games){
        const row=document.createElement('article');row.className='library-row';row.dataset.game=game.id;
        const info=document.createElement('div'),name=document.createElement('h4'),meta=document.createElement('p');
        name.textContent=game.title;meta.textContent=`${game.year} · ${game.author}${game.version?' · v'+game.version:''}`;
        info.append(name,meta);
        if(game.note){const note=document.createElement('p');note.className='library-note';note.textContent=game.note;info.append(note);}
        const actions=document.createElement('div');actions.className='library-actions';
        if(game.url)actions.append(link(game.downloadLabel??'Download ZIP',game.url));
        if(game.page)actions.append(link('About',game.page));
        if(game.browserLoad&&game.url){const play=document.createElement('button');play.textContent='Load game';play.onclick=()=>{dialog.close();onLoad(game.url,game.filename);};actions.prepend(play);}
        row.append(info,actions);section.append(row);
      }
      list.append(section);
    }
    count.textContent=`${total} / ${catalogue.games.length} games`;
    if(!total){const p=document.createElement('p');p.textContent='No games match this search.';list.append(p);}
  }
  document.getElementById('open-library').onclick=()=>{onOpen();render();dialog.showModal();search.focus();};
  document.getElementById('library-close').onclick=()=>dialog.close();
  document.getElementById('library-open-file').onclick=()=>{dialog.close();onOpenFile();};
  search.oninput=render;render();
}

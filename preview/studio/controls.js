var get = function(id) {return document.getElementById(id)};
var stage = get('stage'), seat = get('seat'), choices = get('choices'), help = get('help');
var menuCatalog = get('menuCatalog'), levelSelect = get('levels');
var themeKey = settingsKey()+'.theme';
function icon(key){return '<svg class="ico" aria-hidden="true"><use href="#i-'+key+'"/></svg>'}
function changeTheme(dark){
  document.body.toggleAttribute('data-ds-dark-theme',dark);
  var theme=get('theme');
  theme.setAttribute('aria-label',theme.title=dark?'切换至浅色主题':'切换至深色主题');
  theme.innerHTML=icon(dark?'sun':'moon');
  try{localStorage.setItem(themeKey,dark?'dark':'light')}catch{}
}
try {changeTheme(localStorage.getItem(themeKey)!=='light')}catch{}
get('theme').onclick=function(){changeTheme(!document.body.hasAttribute('data-ds-dark-theme'))};
function showCatalog(){
  var count=LEVELS[current].length;
  get('catalogName').textContent=count+' 档模型';
  levelSelect.value=current;
  menuCatalog.innerHTML=levelSelect.innerHTML;
  menuCatalog.value=current;
  document.querySelectorAll('.model-name').forEach(function(node){
    node.textContent=current==='4'?'DeepSeek-V4.1-Flash':current==='2'?'示例模型 · 双档':'示例模型 · 多档'
  });
}
function switchCatalog(e){
  if(gestureActive()){showCatalog();return}
  setLevels(e.target.value);
  showCatalog();
  setOpen(true);
}
levelSelect.onchange=menuCatalog.onchange=switchCatalog;
function setOpen(open){
  hideChoices();
  get('modelMenu').hidden=!open;
  seat.setAttribute('aria-expanded',String(open));
  if(open && !studioInstance)render(motion.x);
  setHelp()
}
seat.onclick=function(){setOpen(get('modelMenu').hidden)};
function hideChoices(){
  choices.hidden=true;
  get('chooseLevel').setAttribute('aria-expanded','false')
}
function gestureActive(){return activePointerId!==null||studioInstance&&studioInstance.dragging()}
get('chooseLevel').onclick=function(){
  if(!choices.hidden)return hideChoices();
  if(gestureActive())return;
  choices.replaceChildren();
  var levels=LEVELS[current];
  var menu=current==='4'?levels.concat({id:'auto',name:'Auto'}):levels;
  menu.forEach(function(level,i){
    var button=document.createElement('button');
    button.textContent=level.name;
    button.setAttribute('aria-pressed',String(autoDemo?level.id==='auto':i===index));
    button.onclick=function(){
      hideChoices();
      studioActive=false;
      if(level.id==='auto'){
        if(!autoDemo)autoPosition=pctFromIndex(index,levels.length);
        autoDemo=true;
        resetPosition(index);
      }else{
        var wasAuto=autoDemo;
        autoDemo=false;
        if(wasAuto)resetPosition(i);
        else moveByStep(i);
      }
      setHelp();
      get('chooseLevel').focus({preventScroll:true})
    };
    choices.append(button)
  });
  choices.hidden=false;
  this.setAttribute('aria-expanded','true');
  choices.querySelector('[aria-pressed=true]').focus({preventScroll:true});
};
document.addEventListener('pointerdown',function(e){if(!e.target.closest('#choices,#chooseLevel'))hideChoices()},true);
document.addEventListener('focusin',function(e){if(!e.target.closest('#choices,#chooseLevel'))hideChoices()});
function setHelp(){
  var s=readSettings();
  var label=get('modelMenu').hidden?'点击模型按钮，重新展开滑条':
    autoDemo?'Auto 下拖动仅改变外观，点击推理等级可切回手动档':
    studioActive?'再次点击 ∞ 或拖回手动档，退出 Persistent':
    s.persistent?'拖动滑块换档，点击 ∞ 进入 Persistent':'拖动滑块换档，松手应用当前档位';
  if(help.textContent!==label)help.textContent=label;
}
var toastTimer;
function flash(text){
  get('toast').textContent=text;clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){get('toast').textContent=''},2100)
}
function showGoal(){
  if(readSettings().goalLink){
    get('goalDemo').hidden=false;
    flash('模拟插入 /goal，不会发送消息')
  }
}
get('goalDemo').onclick=function(){this.hidden=true};
var panel = buildSettingsPanel();
var settingsTitle = panel.querySelector(".ces-set__title");
settingsTitle.setAttribute("role", "heading");
settingsTitle.setAttribute("aria-level", "2");
settingsTitle.insertAdjacentHTML("afterbegin",icon("controls"));
panel.setAttribute("role", "region");
var reset=panel.querySelector('[data-ces-reset]');
reset.innerHTML=icon('reset')+'恢复默认';
reset.setAttribute('aria-label','恢复插件默认设置');
settingsTitle.append(reset);
panel.querySelector('.ces-set__actions').remove();
get('settings').appendChild(panel);
panel.style.display='block';
panel.querySelector('#ces-hint-goalLink').textContent='试玩只模拟命令标记，不会连接 DSH 或发送消息。';
panel.addEventListener('click',function(e){
  if(e.target.closest('[data-ces-reset]')){get('goalDemo').hidden=true;flash('已恢复插件默认设置')}
});
function focusSettings(event) {
  event.preventDefault();
  if(document.fullscreenElement || stage.classList.contains('enlarged'))toggleZoom();
  var target=panel.querySelector('[aria-selected=true]');
  target.focus({preventScroll:true});
  var offset=innerWidth<=900 && innerHeight>600 ? stage.getBoundingClientRect().height+14 : 20;
  var box=panel.getBoundingClientRect();
  if(box.top<offset || box.bottom>innerHeight)window.scrollTo({top:scrollY+box.top-offset,behavior:'smooth'});
  panel.animate?.([{outline:'2px solid #82afff'},{outline:'2px solid transparent'}],{duration:720})
}
host.addEventListener('contextmenu',focusSettings);
host.addEventListener('keydown',function(e){
  if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')focusSettings(e)
});
var modes=document.querySelectorAll('[data-style]');
function reflect(){
  var s=readSettings();
  modes.forEach(function(b){b.setAttribute('aria-pressed',String(s.persistent&&b.dataset.style===s.particleStyle))});
  var colors=[s.startColor,s.midColor,s.endColor,s.persistentColor].join('');
  var themes=['#4d93f8#a14af2#8459e8#7c3aed','#36bfd6#0b948b#1064ac#00bba2','#ffb454#f87642#b63850#ff5734','#ec86ba#db389a#902560#fa537c'];
  panel.querySelectorAll('[data-ces-theme]').forEach(function(b,i){b.setAttribute('aria-pressed',String(colors===themes[i]))});
  setHelp();
}
modes.forEach(function(button){
  button.onclick=function(){
    if(gestureActive())return;
    autoDemo=false;
    setOpen(true);
    writeSettings({persistent:true,particleStyle:button.dataset.style});
    syncSettingsPanel();
    if(!studioActive)studioPad.querySelector('.ces-p-button').click();
    reflect();
  }
});
function zoomState(){
  var on=!!document.fullscreenElement||stage.classList.contains('enlarged');
  var btn=get('expand');btn.innerHTML=icon(on?'shrink':'expand');
  btn.setAttribute('aria-label',btn.title=on?'退出全屏':'全屏预览')
}
async function toggleZoom(){
  if(document.fullscreenElement)await document.exitFullscreen();
  else if(stage.classList.contains('enlarged'))stage.classList.remove('enlarged');
  else {try{await stage.requestFullscreen()}catch{stage.classList.add('enlarged')}}
  zoomState()
}
get('expand').onclick=toggleZoom;
document.addEventListener('fullscreenchange',zoomState);
document.addEventListener('keydown',function(e){
  if(e.key!=='Escape')return;
  if(!choices.hidden){hideChoices();get('chooseLevel').focus({preventScroll:true})}
  else if(stage.classList.contains('enlarged')) toggleZoom()
});
get('keys').onclick=function(){get('guide').showModal()};
get('dismiss').onclick=function(){get('guide').close()};
get('guide').addEventListener('click',function(e){
  var b=this.getBoundingClientRect();
  if(e.target===this && (e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))this.close()
});
motion.x = motion.target = pctFromIndex(index, LEVELS[current].length);
applyAppearance();
window.addEventListener(settingsEventName(),function(){
  if(!studioInstance && readSettings().persistent){
    cancelFrame(frameHandle);frameHandle=null;motion.snap=null;
    motion.x=motion.target=pctFromIndex(index,LEVELS[current].length);
    motion.v=motion.a=motion.vPtr=0;
  }
  applyAppearance();
  if(!syncVisibleLevels()){refreshLevels(LEVELS[current][index].id);render(motion.x)}
  showCatalog();reflect();
});
renderTicks();render(motion.x);syncSettingsPanel();showCatalog();reflect();

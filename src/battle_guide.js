  const EVOLUTION_GUIDE = [
    {
      art:'mega', title:['Mega 进化','Mega Evolution'],
      required:['三项缺一不可。','All three required.'], example:'Charizard + Mega Stone + Mega Charizard X',
      conditions:['基础形态上阵 ＋ 装备 Mega进化石 ＋ 背包持有对应 Mega 形态卡。',
        'Field the base form + equip a Mega Stone + own the matching Mega card.'],
      note:['普通烈空坐上阵并装备「画龙点睛」即可。',
        'For Rayquaza, field its base form with Dragon Ascent.']
    },
    {
      art:'z-move', title:['Z 招式','Z-Move'],
      required:['两项缺一不可。','Both required.'], example:'Eevee + Z-Stone',
      conditions:['有专属 Z 招式的宝可梦上阵 ＋ 装备 Z之石。',
        'Field a Pokémon with a signature Z-Move + equip a Z-Stone.'],
      note:['Mega 和超极巨化形态无法使用 Z 之石。烈空坐装备画龙点睛时，Z 之石不生效。',
        'Mega and Gigantamax forms cannot use a Z-Stone. Dragon Ascent takes priority over the Z-Stone on Rayquaza.']
    },
    {
      art:'dynamax', title:['极巨化','Dynamax'],
      required:['三项缺一不可。','All three required.'], example:'Snorlax + Eviolite + Gigantamax Snorlax',
      conditions:['基础形态上阵 ＋ 装备进化奇石 ＋ 背包持有对应超极巨化卡。',
        'Field the base form + equip Eviolite + own the matching Gigantamax card.']
    }
  ];

  const evolutionGuideStyle = document.createElement('style');
  evolutionGuideStyle.textContent = `
    #dialog:has(.battle-guide){width:min(calc(100% - 24px),500px);max-height:calc(100dvh - 24px);padding:18px 20px}
    #dialog:has(.battle-guide) .dialog-head{margin-bottom:10px}
    .battle-guide{--guide-ink:#312236;--guide-border:#ddcfdc;--guide-wash:#f4edf5;color:var(--guide-ink)}
    .battle-guide-topics,.battle-guide-controls{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
    .battle-guide button{min-height:44px;padding:5px 4px;border:1px solid var(--guide-border);border-radius:8px;
      background:#fffdf9;color:var(--guide-ink);font-size:12px;font-weight:750;line-height:1.3;cursor:pointer}
    .battle-guide button:hover{background:var(--guide-wash)}
    .battle-guide button:focus-visible{outline:2px solid #78468c;outline-offset:2px}
    .battle-guide button[aria-current="page"],.battle-guide button[data-guide-finish]{background:#49314f;border-color:#49314f;color:#fffaf0}
    .battle-guide button[data-guide-finish]:hover{background:#604069}
    .battle-guide button[aria-disabled="true"]{background:#f5f0eb;color:#756779;cursor:default}
    #battleGuidePanel{display:grid}
    .battle-guide-slide{grid-area:1/1;align-self:start;min-width:0}
    .battle-guide-slide[aria-hidden="true"]{visibility:hidden}
    .battle-guide .battle-guide-conditions{margin:11px 0 8px;font-size:14px;line-height:1.55}
    .battle-guide-conditions strong{color:#432d49;font-weight:800}
    .battle-guide picture{display:block}
    .battle-guide img{display:block;width:100%;height:auto;aspect-ratio:1080/420;object-fit:contain;border-radius:10px;background:#f6f0e8;
      touch-action:pan-y pinch-zoom;user-select:none}
    .battle-guide .battle-guide-detail{margin:9px 0 0;font-size:13px;line-height:1.55}
    .battle-guide-controls{margin-top:12px;padding-top:10px;border-top:1px solid var(--guide-border)}
    @media(max-width:560px) and (orientation:portrait){.battle-guide img{aspect-ratio:660/540}}
    @media(max-width:370px){#dialog:has(.battle-guide){padding:14px}}
  `;
  document.head.appendChild(evolutionGuideStyle);

  function openEvolutionGuide(acknowledge = null){
    const english = LANG === 'en';
    const text = pair => english ? pair[1] : pair[0];
    const title = acknowledge ? text(['更新说明','What’s new']) : text(['进化方法','How to evolve']);
    openDialog(title,`<section class="battle-guide" aria-label="${text(['战斗机制','Battle mechanics'])}">
      <nav class="battle-guide-topics" aria-label="${text(['切换机制','Choose a mechanic'])}">
        ${EVOLUTION_GUIDE.map((page,index)=>`<button type="button" data-guide-page="${index}" aria-controls="battleGuidePanel">${text(page.title)}</button>`).join('')}
      </nav>
      <div id="battleGuidePanel" aria-live="polite" aria-atomic="true">
        ${EVOLUTION_GUIDE.map((page,index)=>`<div class="battle-guide-slide" aria-hidden="${index !== 0}">
          <p class="battle-guide-conditions"><strong>${text(page.required)}</strong> <span>${text(page.conditions)}</span></p>
          ${english ? `<p class="battle-guide-detail"><strong>Example</strong> ${page.example}</p>` : `<picture>
            <source media="(max-width:560px) and (orientation:portrait)" width="660" height="540" srcset="art/battle-guide/${page.art}-requirements-mobile.webp">
            <img src="art/battle-guide/${page.art}-requirements.webp" alt="" width="1080" height="420" draggable="false">
          </picture>`}
          ${page.note ? `<p class="battle-guide-detail">${text(page.note)}</p>` : ''}
        </div>`).join('')}
      </div>
      <div class="battle-guide-controls">
        <button type="button" data-guide-prev>${text(['上一页','Previous'])}</button>
        <button type="button" data-guide-next>${text(['下一页','Next'])}</button>
        <button type="button" data-guide-finish${acknowledge ? ' id="updateTipOkay"' : ''}>${acknowledge ? text(['知道了','Got it']) : text(['关闭','Close'])}</button>
      </div>
    </section>`, null, {requiresAcknowledgement:!!acknowledge});

    const guide = byId('dialogBody').querySelector('.battle-guide');
    const topics = [...guide.querySelectorAll('[data-guide-page]')];
    const previous = guide.querySelector('[data-guide-prev]');
    const next = guide.querySelector('[data-guide-next]');
    const panel = guide.querySelector('#battleGuidePanel');
    const slides = [...panel.querySelectorAll('.battle-guide-slide')];
    let index = 0;

    function showPage(pageIndex){
      if (!slides[pageIndex]) return;
      slides[index].setAttribute('aria-hidden','true');
      index = pageIndex;
      slides[index].setAttribute('aria-hidden','false');
      topics.forEach((button,i)=>button.setAttribute('aria-current',i === index ? 'page' : 'false'));
      previous.setAttribute('aria-disabled',String(index === 0));
      next.setAttribute('aria-disabled',String(index === EVOLUTION_GUIDE.length - 1));
      if (dialog.scrollTop){
        dialog.scrollTop = 0;
        if (document.activeElement === previous || document.activeElement === next) topics[index].focus({preventScroll:true});
      }
    }

    topics.forEach((button,i)=>button.addEventListener('click',()=>showPage(i)));
    previous.addEventListener('click',()=>showPage(index - 1));
    next.addEventListener('click',()=>showPage(index + 1));
    guide.querySelector('[data-guide-finish]').addEventListener('click',()=>{
      acknowledge?.();
      dialog.close();
    });

    const flipWithKeys = event => {
      if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      showPage(index + (event.key === 'ArrowRight' ? 1 : -1));
    };
    dialog.addEventListener('keydown',flipWithKeys);
    dialog.addEventListener('close',()=>dialog.removeEventListener('keydown',flipWithKeys),{once:true});

    let touchStart;
    panel.addEventListener('touchstart',event=>{
      touchStart = event.target instanceof HTMLImageElement && event.touches.length === 1 ? event.touches[0] : null;
    },{passive:true});
    panel.addEventListener('touchend',event=>{
      if (!touchStart) return;
      const dx = event.changedTouches[0].clientX - touchStart.clientX;
      const dy = event.changedTouches[0].clientY - touchStart.clientY;
      touchStart = null;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > 1.5 * Math.abs(dy)) showPage(index + (dx < 0 ? 1 : -1));
    },{passive:true});
    panel.addEventListener('touchcancel',()=>{ touchStart = null; });
    showPage(0);
  }

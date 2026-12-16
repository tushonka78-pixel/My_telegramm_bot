// FARMORIA — Telegram farming game on Cloudflare Workers + D1.
const CROPS = {
  carrot: {name:"Морковь",emoji:"🥕",seed:1,price:3,grow:1*60*1000,rarity:"Обычная"},
  wheat: {name:"Пшеница",emoji:"🌾",seed:5,price:12,grow:4*60*1000,rarity:"Обычная"},
  tomato: {name:"Помидор",emoji:"🍅",seed:25,price:60,grow:10*60*1000,rarity:"Необычная"},
  strawberry: {name:"Клубника",emoji:"🍓",seed:105,price:240,grow:22*60*1000,rarity:"Редкая"},
  pumpkin: {name:"Тыква",emoji:"🎃",seed:450,price:1050,grow:40*60*1000,rarity:"Эпическая"},
  watermelon: {name:"Арбуз",emoji:"🍉",seed:900,price:2100,grow:60*60*1000,rarity:"Легендарная"},
  mango: {name:"Манго",emoji:"🥭",seed:7500,price:18500,grow:210*60*1000,rarity:"Мифическая"},
  apple: {name:"Яблоко",emoji:"🍎",seed:3500,price:8500,grow:120*60*1000,rarity:"Эпическая"},
  patisson: {name:"Патиссон",emoji:"🥒",seed:1200,price:2900,grow:75*60*1000,rarity:"Редкая"},
  plum: {name:"Слива",emoji:"🟣",seed:1800,price:4300,grow:90*60*1000,rarity:"Редкая"},
  eggplant: {name:"Баклажан",emoji:"🍆",seed:2600,price:6300,grow:110*60*1000,rarity:"Эпическая"},
  kiwi: {name:"Киви",emoji:"🥝",seed:5200,price:12800,grow:180*60*1000,rarity:"Мифическая"}
};
const START_CASH = 5;
const POTIONS = {growth:{name:"Ускорение роста x2",emoji:"⚡",base:100},luck:{name:"Удача мутаций x2",emoji:"🌟",base:200},double:{name:"Двойной урожай",emoji:"🍀",base:400}};
const BED_COUNT = 2;
const SLOTS_PER_BED = 20;
const PLOT_COUNT = BED_COUNT * SLOTS_PER_BED;
const DDL = [
  "CREATE TABLE IF NOT EXISTS farm_players (telegram_id TEXT PRIMARY KEY, username TEXT, first_name TEXT, cash INTEGER NOT NULL DEFAULT 5, xp INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS farm_plots (telegram_id TEXT NOT NULL, plot_no INTEGER NOT NULL, crop_key TEXT, planted_at INTEGER, ready_at INTEGER, PRIMARY KEY (telegram_id, plot_no))",
  "CREATE TABLE IF NOT EXISTS farm_inventory (telegram_id TEXT NOT NULL, item_key TEXT NOT NULL, quantity INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (telegram_id, item_key))",
  "CREATE INDEX IF NOT EXISTS idx_farm_players_cash ON farm_players(cash DESC)",
  "CREATE TABLE IF NOT EXISTS farm_pending_actions (telegram_id TEXT PRIMARY KEY, action TEXT NOT NULL, item_key TEXT NOT NULL, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS farm_daily (telegram_id TEXT PRIMARY KEY, last_claim_day INTEGER NOT NULL, reward_day INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS farm_sales (id INTEGER PRIMARY KEY AUTOINCREMENT, telegram_id TEXT NOT NULL, sold_at INTEGER NOT NULL, amount INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_farm_sales_recent ON farm_sales(telegram_id,sold_at)",
  "CREATE TABLE IF NOT EXISTS farm_effects (telegram_id TEXT PRIMARY KEY, growth_until INTEGER NOT NULL DEFAULT 0, luck_charges INTEGER NOT NULL DEFAULT 0, double_charges INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS farm_updates (update_id INTEGER PRIMARY KEY, processed_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_farm_updates_time ON farm_updates(processed_at)",
  "CREATE TABLE IF NOT EXISTS farm_harvest_claims (claim_id TEXT PRIMARY KEY, telegram_id TEXT NOT NULL, plot_no INTEGER NOT NULL, crop_key TEXT NOT NULL, event_key TEXT NOT NULL, luck_used INTEGER NOT NULL, double_used INTEGER NOT NULL, quantity INTEGER NOT NULL, created_at INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS farm_plant_claims (claim_id TEXT PRIMARY KEY, telegram_id TEXT NOT NULL, plot_no INTEGER NOT NULL, crop_key TEXT NOT NULL, planted_at INTEGER NOT NULL, ready_at INTEGER NOT NULL, created_at INTEGER NOT NULL)"
];
export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    if(url.pathname==="/health") return new Response("FARMORIA is online");
    if(url.pathname==="/setup" && request.method==="GET") return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Farmoria setup</title><main style="font:16px system-ui;max-width:440px;margin:12vh auto;padding:24px"><h2>🌱 Farmoria setup</h2><p>Вставь WEBHOOK_SECRET. Он отправится только этому Worker.</p><form id="f"><input id="s" type="password" required autocomplete="off" placeholder="WEBHOOK_SECRET" style="box-sizing:border-box;width:100%;padding:14px"><button style="margin-top:12px;padding:12px 18px">Подключить Telegram</button></form><pre id="r"></pre><script>const f=document.getElementById('f'),s=document.getElementById('s'),r=document.getElementById('r');f.onsubmit=async e=>{e.preventDefault();r.textContent='Подключаем…';try{const x=await fetch('/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret:s.value})});const d=await x.json();r.textContent=d.ok?'Готово! Telegram подключён.':'Ошибка: '+(d.error||'проверь секрет')}catch(e){r.textContent='Ошибка соединения'}};</script></main>`,{headers:{"content-type":"text/html; charset=utf-8"}});
    if(url.pathname==="/setup" && request.method==="POST"){
      let body;try{body=await request.json()}catch{return Response.json({ok:false,error:"Bad request"},{status:400})}
      const expected=String(env.WEBHOOK_SECRET||"").trim(),received=String(body.secret||"").trim();
      if(!expected||received!==expected)return Response.json({ok:false,error:"Неверный секрет. Длина введённого значения: "+received.length+"; длина секрета в Worker: "+expected.length+". Сам секрет не показываем."},{status:403});
      const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:url.origin+"/webhook",secret_token:env.WEBHOOK_SECRET,allowed_updates:["message","callback_query"]})});
      const d=await r.json();return Response.json({ok:!!d.ok,error:d.ok?undefined:d.description});
    }
    if(url.pathname!=="/webhook"||request.method!=="POST")return new Response("Not found",{status:404});
    const secret=request.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if(!env.WEBHOOK_SECRET||secret!==env.WEBHOOK_SECRET)return new Response("Forbidden",{status:403});
    let update;try{update=await request.json()}catch{return new Response("Bad JSON",{status:400})}
    let claimedUpdate=false;
    try{
      await ensureSchema(env);
      if(Number.isInteger(update.update_id)){
        const claim=await env.DB.prepare("INSERT OR IGNORE INTO farm_updates(update_id,processed_at) VALUES(?,?)").bind(update.update_id,Date.now()).run();
        if(claim.meta?.changes!==1)return new Response("ok");
        claimedUpdate=true;
      }
      if(update.message)await onMessage(update.message,env);
      if(update.callback_query)await onCallback(update.callback_query,env);
      if(Number.isInteger(update.update_id)&&update.update_id%100===0){
        const cutoff=Date.now()-7*86400000;
        try{
          await env.DB.batch([
            env.DB.prepare("DELETE FROM farm_updates WHERE processed_at<?").bind(cutoff),
            env.DB.prepare("DELETE FROM farm_harvest_claims WHERE created_at<?").bind(cutoff),
            env.DB.prepare("DELETE FROM farm_plant_claims WHERE created_at<?").bind(cutoff)
          ]);
        }catch(cleanupError){console.error("Farmoria cleanup failed",cleanupError)}
      }
      return new Response("ok");
    }catch(e){
      console.error("Farmoria update failed",e);
      if(claimedUpdate&&Number.isInteger(update.update_id)){
        try{await env.DB.prepare("DELETE FROM farm_updates WHERE update_id=?").bind(update.update_id).run()}
        catch(cleanupError){console.error("Farmoria update claim cleanup failed",cleanupError)}
      }
      return new Response("Temporary processing error",{status:500});
    }
  }
};
let schemaReady;
const registeredPlayers = new Set();
async function ensureSchema(env){
  if(!schemaReady)schemaReady=env.DB.batch(DDL.map(sql=>env.DB.prepare(sql))).catch(error=>{schemaReady=null;throw error});
  await schemaReady;
}
async function tg(env,method,payload){const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});const d=await r.json();if(!d.ok)console.error("Telegram API:",d.description);return d}
async function say(env,chat,text,markup){return tg(env,"sendMessage",{chat_id:chat,text,parse_mode:"HTML",disable_web_page_preview:true,...(markup?{reply_markup:markup}:{})})}
const kb=rows=>({inline_keyboard:rows});
const safe=s=>String(s||"Фермер").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const playerName=u=>u.username?"@"+u.username:(u.first_name||"Фермер");
async function register(env,u){
  const id=String(u.id);
  if(registeredPlayers.has(id))return;
  const now=Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO farm_players(telegram_id,username,first_name,cash,xp,created_at) VALUES(?,?,?,?,0,?) ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username,first_name=excluded.first_name").bind(id,u.username||null,u.first_name||"Фермер",START_CASH,now),
    env.DB.prepare("WITH RECURSIVE slots(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM slots WHERE n<?) INSERT OR IGNORE INTO farm_plots(telegram_id,plot_no) SELECT ?,n FROM slots").bind(PLOT_COUNT,id)
  ]);
  if(registeredPlayers.size>5000)registeredPlayers.clear();
  registeredPlayers.add(id);
}
function mainKeyboard(){return kb([[{text:"🌱 Мой огород",callback_data:"garden"},{text:"🛒 Магазин",callback_data:"shop"}],[{text:"📦 Склад",callback_data:"inventory"},{text:"🎁 Ежедневная награда",callback_data:"daily"}],[{text:"👤 Профиль",callback_data:"profile"},{text:"🏆 Рейтинг",callback_data:"rating"}],[{text:"❔ Помощь",callback_data:"help"}]])}
async function home(env,chat,name,userId){const p=await env.DB.prepare("SELECT cash FROM farm_players WHERE telegram_id=?").bind(String(userId)).first();return say(env,chat,"🌻 <b>Добро пожаловать в FARMORIA!</b>\n\nПривет, "+safe(name)+"! Это твой уютный виртуальный огород. Здесь ты будешь выращивать культуры, собирать урожай, открывать редкие растения и развивать ферму.\n\n💵 Стартовый баланс: <b>$"+(p?.cash??5)+"</b>\n🌿 Твоя ферма: <b>2 грядки × 20 мест</b>\n\n<b>С чего начать:</b>\n1. Открой 🛒 Магазин и купи семена.\n2. Перейди в 🌱 Мой огород и нажми на пустое место.\n3. Дождись созревания — растения растут, даже когда ты офлайн.\n4. Собери урожай, открой 📦 Склад и продай его.\n5. Заходи каждый день за 🎁 наградой!\n\n✨ Иногда урожай получает событие: холода или засуха снижают цену на 15%, а звёздное сияние повышает её на 20%.\n\nВся валюта здесь игровая. Приятной игры! 🌱",mainKeyboard())}
async function onMessage(m,env){if(!m.from||!m.chat||m.chat.type!=="private")return;await register(env,m.from);const t=(m.text||"").trim(),command=t.split(/\s/)[0].split("@")[0];if(command==="/cancel"){await env.DB.prepare("DELETE FROM farm_pending_actions WHERE telegram_id=?").bind(String(m.from.id)).run();return say(env,m.chat.id,"Покупка отменена.",mainKeyboard())}if(command==="/start"||command==="/menu")return home(env,m.chat.id,playerName(m.from),m.from.id);if(command==="/help")return helpPage(env,m.chat.id);if(command==="/garden")return garden(env,m.chat.id,m.from.id);if(command==="/shop")return shop(env,m.chat.id,m.from.id);if(command==="/inventory")return inventory(env,m.chat.id,m.from.id);if(command==="/profile")return profile(env,m.chat.id,m.from.id);if(command==="/rating")return rating(env,m.chat.id);if(/^\d{1,4}$/.test(t)){const amount=Number(t);if(amount<1||amount>1000)return say(env,m.chat.id,"Введи число от 1 до 1000 или /cancel.");const pending=await env.DB.prepare("DELETE FROM farm_pending_actions WHERE telegram_id=? AND action=? AND created_at>? RETURNING item_key").bind(String(m.from.id),"buy_seed",Date.now()-10*60*1000).first();if(pending)return buySeed(env,m.chat.id,m.from.id,pending.item_key,amount)}const pending=await env.DB.prepare("SELECT item_key,created_at FROM farm_pending_actions WHERE telegram_id=? AND action=?").bind(String(m.from.id),"buy_seed").first();if(pending){if(Date.now()-pending.created_at>10*60*1000){await env.DB.prepare("DELETE FROM farm_pending_actions WHERE telegram_id=? AND action=?").bind(String(m.from.id),"buy_seed").run()}else return say(env,m.chat.id,"Пришли количество цифрами (например, 25) или напиши /cancel.")}return say(env,m.chat.id,"Я пока не понял сообщение. Открой меню кнопкой ниже или напиши /help 🌻",mainKeyboard())}
async function onCallback(q,env){const u=q.from,chat=q.message?.chat?.id;if(!u||!chat)return;await tg(env,"answerCallbackQuery",{callback_query_id:q.id});const [action,arg]=String(q.data||"").split(":");if(action==="home")return home(env,chat,playerName(u),u.id);if(action==="garden")return garden(env,chat,u.id);if(action==="plantall")return plantAll(env,chat,u.id);if(action==="harvestall")return harvestAll(env,chat,u.id);if(action==="shop")return shop(env,chat,u.id);if(action==="shopseeds")return shopSeeds(env,chat,u.id);if(action==="shopPotions")return shopPotions(env,chat,u.id);if(action==="daily")return dailyRewards(env,chat,u.id);if(action==="claimdaily")return claimDaily(env,chat,u.id);if(action==="buyPotion")return buyPotion(env,chat,u.id,arg);if(action==="usePotion")return usePotion(env,chat,u.id,arg);if(action==="buy"){if(!CROPS[arg])return;await env.DB.prepare("INSERT INTO farm_pending_actions(telegram_id,action,item_key,created_at) VALUES(?,?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET action=excluded.action,item_key=excluded.item_key,created_at=excluded.created_at").bind(String(u.id),"buy_seed",arg,Date.now()).run();return say(env,chat,"🛒 Сколько семян "+CROPS[arg].name+" купить?\nОтправь количество числом (от 1 до 1000).\nДля отмены напиши /cancel.",kb([[{text:"↩️ Отмена",callback_data:"cancelbuy"}]]))}if(action==="cancelbuy"){await env.DB.prepare("DELETE FROM farm_pending_actions WHERE telegram_id=?").bind(String(u.id)).run();return shop(env,chat,u.id)}if(action==="plant")return plant(env,chat,u.id,Number(arg));if(action==="status")return plotStatus(env,chat,u.id,Number(arg));if(action==="sow"){const parts=String(q.data).split(":");return sow(env,chat,u.id,Number(parts[1]),parts[2])}if(action==="harvest")return harvest(env,chat,u.id,Number(arg));if(action==="inventory")return inventory(env,chat,u.id);if(action==="sell")return sell(env,chat,u.id,arg);if(action==="profile")return profile(env,chat,u.id);if(action==="rating")return rating(env,chat);if(action==="help")return helpPage(env,chat)}
async function helpPage(env,chat){return say(env,chat,"❔ <b>ПОМОЩЬ ПО FARMORIA</b>\n\n🌱 <b>Сажай:</b> открой огород, нажми на пустую ячейку и выбери семена.\n🛒 <b>Покупай:</b> в магазине выбери культуру, введи количество и подтверди покупку.\n⏳ <b>Жди:</b> рост продолжается, даже если ты закрыл Telegram.\n✨ <b>Собирай:</b> нажми на созревшее растение или кнопку «Собрать весь урожай».\n📦 <b>Продавай:</b> открой склад и выбери урожай для продажи.\n🎁 <b>Заходи ежедневно:</b> забирай награду за вход.\n\n<b>События урожая:</b> холода и засуха −15% к цене, звёздное сияние +20%.\n🧪 Зелья дают временные игровые бонусы.\n\n<b>Команды:</b> /start, /menu, /garden, /shop, /inventory, /profile, /rating, /help.\n\nБаланс и предметы — игровые, реальных платежей сейчас нет.",kb([[{text:"🌱 Мой огород",callback_data:"garden"},{text:"🛒 Магазин",callback_data:"shop"}],[{text:"↩️ В меню",callback_data:"home"}]]))}
async function garden(env,chat,id){const rows=await env.DB.prepare("SELECT * FROM farm_plots WHERE telegram_id=? ORDER BY plot_no").bind(String(id)).all();const plots=new Map((rows.results||[]).map(p=>[p.plot_no,p]));const buttons=[];let readyCount=0,occupiedCount=0;const lines=["🌱 <b>ТВОЙ ОГОРОД</b>"];for(let bed=1;bed<=BED_COUNT;bed++){lines.push("<b>Грядка "+bed+"</b>");for(let r=0;r<4;r++){const rowButtons=[];for(let col=1;col<=5;col++){const slot=r*5+col,n=(bed-1)*SLOTS_PER_BED+slot,p=plots.get(n);if(!p||!p.crop_key){rowButtons.push({text:"＋"+String(slot).padStart(2,"0"),callback_data:"plant:"+n})}else{const crop=CROPS[p.crop_key],ready=Date.now()>=p.ready_at;occupiedCount++;if(ready)readyCount++;rowButtons.push({text:(ready?"✨":crop.emoji)+String(slot).padStart(2,"0"),callback_data:ready?"harvest:"+n:"status:"+n})}}buttons.push(rowButtons)}lines.push("")}lines.push("🌿 Занято: <b>"+occupiedCount+"/"+PLOT_COUNT+"</b> · ✨ Созрело: <b>"+readyCount+"</b>");lines.push("Нажми на место, чтобы проверить растение или посадить семена.");buttons.push([{text:"🌱 Посадить все семена",callback_data:"plantall"}]);if(readyCount)buttons.push([{text:"✨ Собрать весь урожай ("+readyCount+")",callback_data:"harvestall"}]);buttons.push([{text:"🛒 Магазин",callback_data:"shop"},{text:"↩️ Меню",callback_data:"home"}]);return say(env,chat,lines.join("\n"),kb(buttons))}function duration(ms){const s=Math.max(0,Math.ceil(ms/1000));return s<60?s+" сек.":Math.ceil(s/60)+" мин."}
async function shop(env,chat,id){const p=await env.DB.prepare("SELECT cash FROM farm_players WHERE telegram_id=?").bind(String(id)).first();return say(env,chat,"🛒 <b>МАГАЗИН FARMORIA</b>\n💵 Баланс: <b>$"+(p?.cash??0)+"</b>\n\nВыбери категорию:",kb([[{text:"🌱 Семена",callback_data:"shopseeds"}],[{text:"🧪 Зелья",callback_data:"shopPotions"}],[{text:"↩️ В меню",callback_data:"home"}]]))}
async function shopSeeds(env,chat,id){const p=await env.DB.prepare("SELECT cash FROM farm_players WHERE telegram_id=?").bind(String(id)).first();const sorted=Object.entries(CROPS).sort((a,b)=>a[1].seed-b[1].seed);const rows=sorted.map(([key,c])=>[{text:c.emoji+" "+c.name+" · $"+c.seed+" → $"+c.price+" · "+duration(c.grow),callback_data:"buy:"+key}]);rows.push([{text:"↩️ В магазин",callback_data:"shop"}]);return say(env,chat,"🌱 <b>МАГАЗИН СЕМЯН</b>\n💵 Баланс: <b>$"+(p?.cash??0)+"</b>\n📋 Сначала дешёвые, ниже — более редкие культуры.\n\nВыбери культуру, затем введи количество.",kb(rows))}
async function potionPrice(env,id,key){const p=POTIONS[key];if(!p)return 0;const r=await env.DB.prepare("SELECT COALESCE(SUM(amount),0) AS total FROM farm_sales WHERE telegram_id=? AND sold_at>=?").bind(String(id),Date.now()-3*86400000).first();return Math.round(p.base*(1+Math.min(10,Number(r?.total||0)/1000)))}
async function shopPotions(env,chat,id){const player=await env.DB.prepare("SELECT cash,COALESCE((SELECT SUM(amount) FROM farm_sales WHERE telegram_id=? AND sold_at>=?),0) AS recent_sales FROM farm_players WHERE telegram_id=?").bind(String(id),Date.now()-3*86400000,String(id)).first();const recent=Number(player?.recent_sales||0),rows=[];for(const [key,p] of Object.entries(POTIONS).sort((a,b)=>a[1].base-b[1].base)){const price=Math.round(p.base*(1+Math.min(10,recent/1000)));rows.push([{text:p.emoji+" "+p.name+" — $"+price,callback_data:"buyPotion:"+key}])}rows.push([{text:"↩️ В магазин",callback_data:"shop"}]);return say(env,chat,"🧪 <b>МАГАЗИН ЗЕЛИЙ</b>\n💵 Баланс: <b>$"+(player?.cash??0)+"</b>\n📈 Цена зависит от продаж за последние 3 дня.\n\n⚡ x2 рост — 1 час для новых посадок.\n🌟 x2 удача — следующие 5 сборов.\n🍀 Двойной урожай — следующий сбор.",kb(rows))}
async function buyPotion(env,chat,id,key){const p=POTIONS[key];if(!p)return shopPotions(env,chat,id);const price=await potionPrice(env,id,key);const results=await env.DB.batch([env.DB.prepare("UPDATE farm_players SET cash=cash-? WHERE telegram_id=? AND cash>=?").bind(price,String(id),price),env.DB.prepare("INSERT INTO farm_inventory(telegram_id,item_key,quantity) SELECT ?,?,1 WHERE changes()=1 ON CONFLICT(telegram_id,item_key) DO UPDATE SET quantity=quantity+1").bind(String(id),"potion_"+key)]);if(results[0]?.meta?.changes!==1)return say(env,chat,"😕 Не хватает денег. Зелье стоит $"+price+".",kb([[{text:"🧪 Назад",callback_data:"shopPotions"}]]));const updated=await env.DB.prepare("SELECT cash FROM farm_players WHERE telegram_id=?").bind(String(id)).first();return say(env,chat,"✅ Куплено: "+p.emoji+" <b>"+p.name+"</b> за $"+price+". Остаток: $"+updated.cash+".",kb([[{text:"📦 Склад",callback_data:"inventory"}],[{text:"🧪 Ещё зелья",callback_data:"shopPotions"}]]))}
async function usePotion(env,chat,id,key){const p=POTIONS[key];if(!p)return inventory(env,chat,id);const now=Date.now(),growthUntil=key==="growth"?now+3600000:0,luck=key==="luck"?5:0,double=key==="double"?1:0;const results=await env.DB.batch([env.DB.prepare("UPDATE farm_inventory SET quantity=quantity-1 WHERE telegram_id=? AND item_key=? AND quantity>0").bind(String(id),"potion_"+key),env.DB.prepare("INSERT INTO farm_effects(telegram_id,growth_until,luck_charges,double_charges) SELECT ?,?,?,? WHERE changes()=1 ON CONFLICT(telegram_id) DO UPDATE SET growth_until=CASE WHEN ?='growth' THEN MAX(farm_effects.growth_until,excluded.growth_until) ELSE farm_effects.growth_until END,luck_charges=farm_effects.luck_charges+excluded.luck_charges,double_charges=farm_effects.double_charges+excluded.double_charges").bind(String(id),growthUntil,luck,double,key)]);if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)return inventory(env,chat,id);const msg=key==="growth"?"Новые растения растут в 2 раза быстрее 1 час.":key==="luck"?"Шанс звездной мутации x2 на следующие 5 сборов.":"Следующий сбор даст двойной урожай.";return say(env,chat,"✨ <b>"+p.name+" активировано!</b>\n"+msg,kb([[{text:"🌱 Огород",callback_data:"garden"}],[{text:"📦 Склад",callback_data:"inventory"}]]))}
async function dailyRewards(env,chat,id){const today=Math.floor(Date.now()/86400000),r=await env.DB.prepare("SELECT last_claim_day,reward_day FROM farm_daily WHERE telegram_id=?").bind(String(id)).first();const claimed=r?.last_claim_day===today;const day=claimed?r.reward_day:r?(r.last_claim_day===today-1?r.reward_day%7+1:1):1;const rewards=["🌾 1 семя пшеницы","💵 $50","🍅 1 семя помидора","💵 $120","⚡ Зелье x2 скорости роста","🎃 1 семя тыквы","💵 $500"];return say(env,chat,"🎁 <b>ЕЖЕДНЕВНЫЕ НАГРАДЫ</b>\n\nДень серии: <b>"+day+"/7</b>\nНаграда: "+rewards[day-1]+"\n\nПосле 7-го дня цикл повторяется. Если пропустить день, серия сбросится.",kb(claimed?[[{text:"✅ Уже получено сегодня",callback_data:"daily"}],[{text:"↩️ В меню",callback_data:"home"}]]:[[ {text:"🎁 Забрать награду",callback_data:"claimdaily"}],[{text:"↩️ В меню",callback_data:"home"}]]))}
async function claimDaily(env,chat,id){const today=Math.floor(Date.now()/86400000),old=await env.DB.prepare("SELECT last_claim_day,reward_day FROM farm_daily WHERE telegram_id=?").bind(String(id)).first();if(old?.last_claim_day===today)return dailyRewards(env,chat,id);const day=old?(old.last_claim_day===today-1?old.reward_day%7+1:1):1;const rw=[{type:"seed",key:"wheat"},{type:"cash",amount:50},{type:"seed",key:"tomato"},{type:"cash",amount:120},{type:"potion",key:"growth"},{type:"seed",key:"pumpkin"},{type:"cash",amount:500}][day-1];const statements=[env.DB.prepare("INSERT INTO farm_daily(telegram_id,last_claim_day,reward_day) VALUES(?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET last_claim_day=excluded.last_claim_day,reward_day=excluded.reward_day WHERE farm_daily.last_claim_day<excluded.last_claim_day").bind(String(id),today,day)];if(rw.type==="cash")statements.push(env.DB.prepare("UPDATE farm_players SET cash=cash+? WHERE telegram_id=? AND changes()=1").bind(rw.amount,String(id)));else statements.push(env.DB.prepare("INSERT INTO farm_inventory(telegram_id,item_key,quantity) SELECT ?,?,1 WHERE changes()=1 ON CONFLICT(telegram_id,item_key) DO UPDATE SET quantity=quantity+1").bind(String(id),(rw.type==="seed"?"seed_":"potion_")+rw.key));const results=await env.DB.batch(statements);if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)return dailyRewards(env,chat,id);const label=rw.type==="cash"?"💵 +$"+rw.amount:rw.type==="seed"?CROPS[rw.key].emoji+" Семена "+CROPS[rw.key].name+" ×1":POTIONS[rw.key].emoji+" "+POTIONS[rw.key].name+" ×1";return say(env,chat,"🎉 <b>Награда за день "+day+"/7 получена!</b>\n"+label,kb([[{text:"🎁 Награды",callback_data:"daily"}],[{text:"↩️ Меню",callback_data:"home"}]]))}
async function buySeed(env,chat,id,key,amount=1){const crop=CROPS[key];if(!crop)return shop(env,chat,id);amount=Math.floor(Number(amount));if(!Number.isInteger(amount)||amount<1||amount>1000)return shop(env,chat,id);const total=crop.seed*amount;const results=await env.DB.batch([env.DB.prepare("UPDATE farm_players SET cash=cash-? WHERE telegram_id=? AND cash>=?").bind(total,String(id),total),env.DB.prepare("INSERT INTO farm_inventory(telegram_id,item_key,quantity) SELECT ?,?,? WHERE changes()=1 ON CONFLICT(telegram_id,item_key) DO UPDATE SET quantity=quantity+excluded.quantity").bind(String(id),"seed_"+key,amount)]);if(results[0]?.meta?.changes!==1)return say(env,chat,"😕 Не хватает денег. Нужно $"+total+" за "+amount+" семян. Баланс не изменён.",kb([[{text:"🛒 В магазин",callback_data:"shop"}],[{text:"↩️ Меню",callback_data:"home"}]]));const updated=await env.DB.prepare("SELECT cash FROM farm_players WHERE telegram_id=?").bind(String(id)).first();return say(env,chat,"✅ Куплено: "+crop.emoji+" <b>"+crop.name+" ×"+amount+"</b>.\n💸 Потрачено: $"+total+"\n💵 Остаток: <b>$"+updated.cash+"</b>.",kb([[{text:"🌱 Посадить",callback_data:"garden"}],[{text:"🛒 Ещё в магазин",callback_data:"shop"}],[{text:"↩️ Меню",callback_data:"home"}]]))}
async function plotStatus(env,chat,id,n){const p=await env.DB.prepare("SELECT * FROM farm_plots WHERE telegram_id=? AND plot_no=?").bind(String(id),n).first();if(!p||!p.crop_key)return garden(env,chat,id);const crop=CROPS[p.crop_key],left=p.ready_at-Date.now();if(left<=0)return harvest(env,chat,id,n);return say(env,chat,"🌿 <b>"+crop.name+"</b> растёт на месте "+(((n-1)%SLOTS_PER_BED)+1)+" грядки "+Math.ceil(n/SLOTS_PER_BED)+".\n⏳ Осталось: "+duration(left)+".",kb([[{text:"🌱 Вернуться в огород",callback_data:"garden"}]]))}
async function plantAll(env,chat,id){
  const [empty,stock]=await Promise.all([
    env.DB.prepare("SELECT plot_no FROM farm_plots WHERE telegram_id=? AND crop_key IS NULL ORDER BY plot_no").bind(String(id)).all(),
    env.DB.prepare("SELECT item_key,quantity FROM farm_inventory WHERE telegram_id=? AND item_key LIKE 'seed_%' AND quantity>0").bind(String(id)).all()
  ]);
  const free=(empty.results||[]).map(x=>x.plot_no);
  const counts=new Map((stock.results||[]).map(x=>[x.item_key.slice(5),x.quantity]));
  const jobs=[];let index=0;
  for(const [key,crop] of Object.entries(CROPS)){
    let count=counts.get(key)||0;
    while(count>0&&index<free.length){const plotNo=free[index++],plantedAt=Date.now()+index;jobs.push({key,plotNo,plantedAt,readyAt:plantedAt+crop.grow});count--;}
  }
  if(!jobs.length)return say(env,chat,free.length?"🎒 На складе нет семян для посадки.":"🌿 Свободных мест на грядках нет.",kb([[{text:"📦 Склад",callback_data:"inventory"}],[{text:"🌱 Огород",callback_data:"garden"}]]));
  const statements=[];
  const effect=await env.DB.prepare("SELECT growth_until FROM farm_effects WHERE telegram_id=?").bind(String(id)).first();if(effect?.growth_until>Date.now())for(const job of jobs)job.readyAt=job.plantedAt+Math.ceil(CROPS[job.key].grow/2);
  for(const job of jobs){
    statements.push(env.DB.prepare("UPDATE farm_plots SET crop_key=?,planted_at=?,ready_at=? WHERE telegram_id=? AND plot_no=? AND crop_key IS NULL AND EXISTS (SELECT 1 FROM farm_inventory WHERE telegram_id=? AND item_key=? AND quantity>0)").bind(job.key,job.plantedAt,job.readyAt,String(id),job.plotNo,String(id),"seed_"+job.key));
    statements.push(env.DB.prepare("UPDATE farm_inventory SET quantity=quantity-1 WHERE telegram_id=? AND item_key=? AND quantity>0 AND EXISTS (SELECT 1 FROM farm_plots WHERE telegram_id=? AND plot_no=? AND crop_key=? AND planted_at=?)").bind(String(id),"seed_"+job.key,String(id),job.plotNo,job.key,job.plantedAt));
  }
  const results=await env.DB.batch(statements);let planted=0;
  for(let i=1;i<results.length;i+=2)if(results[i]?.meta?.changes===1)planted++;
  return say(env,chat,"🌱 Посадка завершена! Посажено семян: <b>"+planted+"</b>. Свободных мест до посадки: "+free.length+".",kb([[{text:"🌿 Посмотреть огород",callback_data:"garden"}],[{text:"📦 Склад",callback_data:"inventory"}]]));
}
async function plant(env,chat,id,n){const p=await env.DB.prepare("SELECT * FROM farm_plots WHERE telegram_id=? AND plot_no=?").bind(String(id),n).first();if(!p||p.crop_key)return garden(env,chat,id);const inv=await env.DB.prepare("SELECT item_key,quantity FROM farm_inventory WHERE telegram_id=? AND item_key LIKE 'seed_%' AND quantity>0 ORDER BY item_key").bind(String(id)).all();const choices=(inv.results||[]).map(x=>{const key=x.item_key.slice(5),c=CROPS[key];return c?{key,c,quantity:x.quantity}:null}).filter(Boolean).sort((a,b)=>a.c.seed-b.c.seed).map(x=>({text:x.c.emoji+" "+x.c.name+" ×"+x.quantity,callback_data:"sow:"+n+":"+x.key}));if(!choices.length)return say(env,chat,"🎒 У тебя пока нет семян. Загляни в магазин!",kb([[{text:"🛒 Магазин",callback_data:"shop"}],[{text:"↩️ Назад",callback_data:"garden"}]]));return say(env,chat,"🌱 <b>Что посадим на грядке "+n+"?</b>",kb([...choices.map(x=>[{text:x.text,callback_data:x.callback_data}]),[{text:"↩️ Назад",callback_data:"garden"}]]))}
async function sow(env,chat,id,n,key){const crop=CROPS[key];if(!crop||!Number.isInteger(n)||n<1||n>PLOT_COUNT)return garden(env,chat,id);const now=Date.now(),claimId=crypto.randomUUID(),effect=await env.DB.prepare("SELECT growth_until FROM farm_effects WHERE telegram_id=?").bind(String(id)).first(),growTime=effect?.growth_until>now?Math.ceil(crop.grow/2):crop.grow,readyAt=now+growTime;const results=await env.DB.batch([env.DB.prepare("INSERT INTO farm_plant_claims(claim_id,telegram_id,plot_no,crop_key,planted_at,ready_at,created_at) SELECT ?,p.telegram_id,p.plot_no,?,?,?,? FROM farm_plots p JOIN farm_inventory i ON i.telegram_id=p.telegram_id AND i.item_key=? AND i.quantity>0 WHERE p.telegram_id=? AND p.plot_no=? AND p.crop_key IS NULL").bind(claimId,key,now,readyAt,now,"seed_"+key,String(id),n),env.DB.prepare("UPDATE farm_inventory SET quantity=quantity-1 WHERE telegram_id=? AND item_key=? AND quantity>0 AND EXISTS (SELECT 1 FROM farm_plant_claims WHERE claim_id=?)").bind(String(id),"seed_"+key,claimId),env.DB.prepare("UPDATE farm_plots SET crop_key=(SELECT crop_key FROM farm_plant_claims WHERE claim_id=?),planted_at=(SELECT planted_at FROM farm_plant_claims WHERE claim_id=?),ready_at=(SELECT ready_at FROM farm_plant_claims WHERE claim_id=?) WHERE telegram_id=? AND plot_no=? AND crop_key IS NULL AND EXISTS (SELECT 1 FROM farm_plant_claims WHERE claim_id=?)").bind(claimId,claimId,claimId,String(id),n,claimId),env.DB.prepare("DELETE FROM farm_plant_claims WHERE claim_id=?").bind(claimId)]);if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1||results[2]?.meta?.changes!==1)return say(env,chat,"Не удалось посадить: проверь, что место свободно и семена есть на складе.",kb([[{text:"📦 Склад",callback_data:"inventory"}],[{text:"🌱 Огород",callback_data:"garden"}]]));return say(env,chat,"🌱 Ты посадил(а) "+crop.emoji+" <b>"+crop.name+"</b>!\n\n⏳ Созреет примерно через "+duration(growTime)+". Можешь закрыть Telegram — рост продолжится.",kb([[{text:"🌿 Мой огород",callback_data:"garden"}],[{text:"↩️ Меню",callback_data:"home"}]]))}
async function harvest(env,chat,id,n,silent=false){if(!Number.isInteger(n)||n<1||n>PLOT_COUNT)return silent?null:garden(env,chat,id);const p=await env.DB.prepare("SELECT * FROM farm_plots WHERE telegram_id=? AND plot_no=?").bind(String(id),n).first();if(!p||!p.crop_key)return silent?null:garden(env,chat,id);if(Date.now()<p.ready_at)return silent?null:say(env,chat,"Ещё не созрело! Осталось "+duration(p.ready_at-Date.now())+".",kb([[{text:"🌱 Огород",callback_data:"garden"}]]));const crop=CROPS[p.crop_key];if(!crop)return silent?null:garden(env,chat,id);const claimId=crypto.randomUUID(),now=Date.now();const results=await env.DB.batch([env.DB.prepare("INSERT INTO farm_harvest_claims(claim_id,telegram_id,plot_no,crop_key,event_key,luck_used,double_used,quantity,created_at) SELECT ?,p.telegram_id,p.plot_no,p.crop_key,CASE WHEN roll.n<5 THEN 'cold' WHEN roll.n<10 THEN 'drought' WHEN roll.n<10+CASE WHEN COALESCE(e.luck_charges,0)>0 THEN 10 ELSE 5 END THEN 'starlight' ELSE '' END,CASE WHEN COALESCE(e.luck_charges,0)>0 THEN 1 ELSE 0 END,CASE WHEN COALESCE(e.double_charges,0)>0 THEN 1 ELSE 0 END,CASE WHEN COALESCE(e.double_charges,0)>0 THEN 2 ELSE 1 END,? FROM farm_plots p LEFT JOIN farm_effects e ON e.telegram_id=p.telegram_id CROSS JOIN (SELECT abs(random())%100 AS n) roll WHERE p.telegram_id=? AND p.plot_no=? AND p.crop_key=? AND p.ready_at<=?").bind(claimId,now,String(id),n,p.crop_key,now),env.DB.prepare("UPDATE farm_plots SET crop_key=NULL,planted_at=NULL,ready_at=NULL WHERE telegram_id=? AND plot_no=? AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id=? AND telegram_id=? AND plot_no=?)").bind(String(id),n,claimId,String(id),n),env.DB.prepare("UPDATE farm_effects SET luck_charges=luck_charges-1 WHERE telegram_id=? AND luck_charges>0 AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id=? AND luck_used=1)").bind(String(id),claimId),env.DB.prepare("UPDATE farm_effects SET double_charges=double_charges-1 WHERE telegram_id=? AND double_charges>0 AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id=? AND double_used=1)").bind(String(id),claimId),env.DB.prepare("INSERT INTO farm_inventory(telegram_id,item_key,quantity) SELECT telegram_id,'crop_'||crop_key||CASE WHEN event_key='' THEN '' ELSE '_'||event_key END,quantity FROM farm_harvest_claims WHERE claim_id=? ON CONFLICT(telegram_id,item_key) DO UPDATE SET quantity=quantity+excluded.quantity").bind(claimId),env.DB.prepare("UPDATE farm_players SET xp=xp+5 WHERE telegram_id=? AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id=?)").bind(String(id),claimId)]);if(results[0]?.meta?.changes!==1)return silent?null:garden(env,chat,id);const claim=await env.DB.prepare("SELECT crop_key,event_key,quantity FROM farm_harvest_claims WHERE claim_id=?").bind(claimId).first();await env.DB.prepare("DELETE FROM farm_harvest_claims WHERE claim_id=?").bind(claimId).run();if(!claim)return silent?null:garden(env,chat,id);const event=claim.event_key||null,harvestQty=claim.quantity;const eventText=event==="cold"?"❄️ <b>Холода!</b> Цена этой культуры при продаже будет −15%.":event==="drought"?"☀️ <b>Засуха!</b> Цена этой культуры при продаже будет −15%.":event==="starlight"?"🌟 <b>Мутация звездного сияния!</b> Цена этой культуры при продаже будет +20%.":"";if(silent)return {cropKey:claim.crop_key,quantity:harvestQty,event};const price=Math.round(crop.price*(event==="starlight"?1.2:event?0.85:1));return say(env,chat,"🎉 Урожай собран! "+crop.emoji+" <b>"+crop.name+" ×"+harvestQty+"</b> отправлена на склад.\n"+(eventText?eventText+"\n💰 Цена продажи этой единицы: <b>$"+price+"</b>.":"🍀 Без события — обычный урожай! Цена продажи: $"+crop.price+".")+"\n⭐ +5 опыта",kb([[{text:"🧺 Собрать ещё",callback_data:"garden"}],[{text:"📦 Склад",callback_data:"inventory"}]]))}
async function harvestAll(env,chat,id){
  const now=Date.now(),batchId=crypto.randomUUID(),prefix=batchId+":";
  await env.DB.batch([
    env.DB.prepare(`WITH ready AS (
      SELECT p.telegram_id,p.plot_no,p.crop_key,e.luck_charges,e.double_charges,
        (SELECT COUNT(*) FROM farm_plots p2
         WHERE p2.telegram_id=p.telegram_id AND p2.crop_key IS NOT NULL
           AND p2.ready_at<=? AND p2.plot_no<p.plot_no) AS seq
      FROM farm_plots p
      LEFT JOIN farm_effects e ON e.telegram_id=p.telegram_id
      WHERE p.telegram_id=? AND p.crop_key IS NOT NULL AND p.ready_at<=?
    )
    INSERT INTO farm_harvest_claims
      (claim_id,telegram_id,plot_no,crop_key,event_key,luck_used,double_used,quantity,created_at)
    SELECT ? || ':' || plot_no,telegram_id,plot_no,crop_key,
      CASE abs(random())%20
        WHEN 0 THEN 'cold'
        WHEN 1 THEN 'drought'
        WHEN 2 THEN 'starlight'
        WHEN 3 THEN CASE WHEN COALESCE(luck_charges,0)>seq THEN 'starlight' ELSE '' END
        ELSE ''
      END,
      CASE WHEN COALESCE(luck_charges,0)>seq THEN 1 ELSE 0 END,
      CASE WHEN COALESCE(double_charges,0)>seq THEN 1 ELSE 0 END,
      CASE WHEN COALESCE(double_charges,0)>seq THEN 2 ELSE 1 END,
      ?
    FROM ready`).bind(now,String(id),now,batchId,now),
    env.DB.prepare(`UPDATE farm_plots SET crop_key=NULL,planted_at=NULL,ready_at=NULL
      WHERE telegram_id=? AND EXISTS (
        SELECT 1 FROM farm_harvest_claims c
        WHERE c.claim_id LIKE ? || '%' AND c.telegram_id=farm_plots.telegram_id
          AND c.plot_no=farm_plots.plot_no
      )`).bind(String(id),prefix),
    env.DB.prepare(`UPDATE farm_effects
      SET luck_charges=MAX(0,luck_charges-(SELECT COALESCE(SUM(luck_used),0) FROM farm_harvest_claims WHERE claim_id LIKE ? || '%')),
          double_charges=MAX(0,double_charges-(SELECT COALESCE(SUM(double_used),0) FROM farm_harvest_claims WHERE claim_id LIKE ? || '%'))
      WHERE telegram_id=? AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id LIKE ? || '%')`).bind(prefix,prefix,String(id),prefix),
    env.DB.prepare(`INSERT INTO farm_inventory(telegram_id,item_key,quantity)
      SELECT telegram_id,'crop_' || crop_key || CASE WHEN event_key='' THEN '' ELSE '_' || event_key END,SUM(quantity)
      FROM farm_harvest_claims WHERE claim_id LIKE ? || '%'
      GROUP BY telegram_id,crop_key,event_key
      ON CONFLICT(telegram_id,item_key) DO UPDATE SET quantity=quantity+excluded.quantity`).bind(prefix),
    env.DB.prepare(`UPDATE farm_players SET xp=xp+5*(SELECT COUNT(*) FROM farm_harvest_claims WHERE claim_id LIKE ? || '%')
      WHERE telegram_id=? AND EXISTS (SELECT 1 FROM farm_harvest_claims WHERE claim_id LIKE ? || '%')`).bind(prefix,String(id),prefix)
  ]);
  const claims=await env.DB.prepare("SELECT crop_key,event_key,quantity FROM farm_harvest_claims WHERE claim_id LIKE ? || '%' ORDER BY plot_no").bind(prefix).all();
  const rows=claims.results||[];
  if(!rows.length)return say(env,chat,"⏳ Пока нет созревшего урожая. Загляни чуть позже!",kb([[{text:"🌱 Огород",callback_data:"garden"}]]));
  const totals=new Map();let units=0;
  for(const claim of rows){
    units+=claim.quantity;
    const key=claim.crop_key+(claim.event_key?"_"+claim.event_key:"");
    totals.set(key,(totals.get(key)||0)+claim.quantity);
  }
  await env.DB.prepare("DELETE FROM farm_harvest_claims WHERE claim_id LIKE ? || '%'").bind(prefix).run();
  const lines=["🎉 <b>ВЕСЬ ГОТОВЫЙ УРОЖАЙ СОБРАН!</b>",""];
  for(const [key,qty] of totals){
    let cropKey=key,event="";
    for(const suffix of ["cold","drought","starlight"])if(cropKey.endsWith("_"+suffix)){event=suffix;cropKey=cropKey.slice(0,-(suffix.length+1));break}
    const crop=CROPS[cropKey];if(!crop)continue;
    const eventLabel=event==="cold"?" ❄️":event==="drought"?" ☀️":event==="starlight"?" 🌟":"";
    lines.push(crop.emoji+" "+crop.name+eventLabel+" ×"+qty);
  }
  lines.push("\n🌾 Собрано растений: <b>"+rows.length+"</b>\n📦 Всего единиц урожая: <b>"+units+"</b>");
  return say(env,chat,lines.join("\n"),kb([[{text:"📦 Открыть склад",callback_data:"inventory"}],[{text:"🌱 Огород",callback_data:"garden"}]]));
}
async function inventory(env,chat,id){
  const r=await env.DB.prepare("SELECT item_key,quantity FROM farm_inventory WHERE telegram_id=? AND quantity>0 ORDER BY item_key").bind(String(id)).all();
  const lines=["📦 <b>СКЛАД</b>","Сначала семена, затем урожай по стоимости культур, потом зелья.",""],buttons=[];
  const ordered=(r.results||[]).slice().sort((a,b)=>{const group=x=>x.item_key.startsWith("seed_")?0:x.item_key.startsWith("crop_")?1:2;const ga=group(a),gb=group(b);if(ga!==gb)return ga-gb;const key=x=>x.item_key.replace(/^(seed_|crop_)/,"").replace(/_(cold|drought|starlight)$/,"");return (CROPS[key(a)]?.seed||POTIONS[key(a).replace(/^potion_/,"")]?.base||0)-(CROPS[key(b)]?.seed||POTIONS[key(b).replace(/^potion_/,"")]?.base||0)});
  for(const x of ordered){
    if(x.item_key.startsWith("potion_")){const key=x.item_key.slice(7),p=POTIONS[key];if(p){lines.push(p.emoji+" "+p.name+" ×"+x.quantity);buttons.push([{text:"✨ Использовать "+p.name+" ×"+x.quantity,callback_data:"usePotion:"+key}])}continue}
    const isSeed=x.item_key.startsWith("seed_");
    let key=x.item_key.replace(/^(seed_|crop_)/,""),event=null;
    for(const suffix of ["cold","drought","starlight"])if(key.endsWith("_"+suffix)){event=suffix;key=key.slice(0,-(suffix.length+1));break}
    const crop=CROPS[key];if(!crop)continue;
    const rate=event==="starlight"?1.2:event?0.85:1;
    const unitPrice=Math.round(crop.price*rate);
    const eventLabel=event==="cold"?" ❄️ Холода":event==="drought"?" ☀️ Засуха":event==="starlight"?" 🌟 Звёздное сияние":"";
    lines.push(crop.emoji+" "+(isSeed?"Семена: ":"Урожай: ")+crop.name+eventLabel+" ×"+x.quantity+(isSeed?"":" · $"+unitPrice+"/шт."));
    if(!isSeed)buttons.push([{text:"💰 Продать "+crop.name+eventLabel+" ×"+x.quantity+" · $"+(unitPrice*x.quantity),callback_data:"sell:"+key+(event?"_"+event:"")}]);
  }
  if(!ordered.length)lines.push("Пока пусто. Загляни в магазин и посади первые семена!");
  buttons.push([{text:"🌱 Огород",callback_data:"garden"},{text:"🛒 Магазин",callback_data:"shop"}],[{text:"↩️ Меню",callback_data:"home"}]);
  return say(env,chat,lines.join("\n"),kb(buttons));
}
async function sell(env,chat,id,key){const match=String(key).match(/^(carrot|wheat|tomato|strawberry|pumpkin|watermelon|patisson|mango|apple|plum|eggplant|kiwi)(?:_(cold|drought|starlight))?$/);if(!match)return inventory(env,chat,id);const crop=CROPS[match[1]],event=match[2]||null,item="crop_"+match[1]+(event?"_"+event:"");const row=await env.DB.prepare("SELECT quantity FROM farm_inventory WHERE telegram_id=? AND item_key=?").bind(String(id),item).first();if(!row||row.quantity<1)return inventory(env,chat,id);const rate=event==="starlight"?1.2:event?0.85:1,unitPrice=Math.round(crop.price*rate),earned=unitPrice*row.quantity;const results=await env.DB.batch([env.DB.prepare("UPDATE farm_inventory SET quantity=0 WHERE telegram_id=? AND item_key=? AND quantity=? AND quantity>0").bind(String(id),item,row.quantity),env.DB.prepare("UPDATE farm_players SET cash=cash+? WHERE telegram_id=? AND changes()=1").bind(earned,String(id)),env.DB.prepare("INSERT INTO farm_sales(telegram_id,sold_at,amount) SELECT ?,?,? WHERE changes()=1").bind(String(id),Date.now(),earned)]);if(results[0]?.meta?.changes!==1||results[1]?.meta?.changes!==1)return inventory(env,chat,id);const label=event==="cold"?"❄️ Холода":event==="drought"?"☀️ Засуха":event==="starlight"?"🌟 Звёздное сияние":"Обычный урожай";return say(env,chat,"💰 Продано: "+crop.emoji+" "+crop.name+" ×"+row.quantity+"\nСобытие: "+label+"\nЦена за штуку: $"+unitPrice+"\nПолучено: <b>$"+earned+"</b>.",kb([[{text:"📦 Склад",callback_data:"inventory"}],[{text:"🌱 Огород",callback_data:"garden"}]]))}
async function profile(env,chat,id){const p=await env.DB.prepare("SELECT * FROM farm_players WHERE telegram_id=?").bind(String(id)).first();const plots=await env.DB.prepare("SELECT COUNT(*) AS n FROM farm_plots WHERE telegram_id=? AND crop_key IS NOT NULL").bind(String(id)).first();return say(env,chat,"👤 <b>ПРОФИЛЬ ФЕРМЕРА</b>\n\n💵 Баланс: <b>$"+p.cash+"</b>\n⭐ Опыт: "+p.xp+"\n🌱 Занято мест: "+plots.n+"/"+PLOT_COUNT+"\n\nПродолжай развивать свою ферму!",kb([[{text:"🌱 Огород",callback_data:"garden"}],[{text:"↩️ В меню",callback_data:"home"}]]))}
async function rating(env,chat){const r=await env.DB.prepare("SELECT first_name,username,cash,xp FROM farm_players ORDER BY cash DESC,xp DESC LIMIT 10").all();const lines=(r.results||[]).map((p,i)=>(i+1)+". "+safe(p.username?"@"+p.username:p.first_name)+" — $"+p.cash);return say(env,chat,"🏆 <b>БОГАТЕЙШИЕ ФЕРМЕРЫ</b>\n\n"+(lines.join("\n")||"Пока здесь пусто. Стань первым!"),kb([[{text:"↩️ В меню",callback_data:"home"}]]))}

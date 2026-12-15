// DUELIX bot — Cloudflare Git build trigger.
const QUESTIONS = [
  { key:"logic1", title:"Какое число следующее?", body:"2 · 4 · 8 · 16 · ?", options:["24","30","32","36"], correct:2 },
  { key:"math1", title:"Быстрый счёт", body:"(18 × 2) − 7 = ?", options:["27","29","31","33"], correct:1 },
  { key:"logic2", title:"Найди лишнее", body:"Что не является геометрической фигурой?", options:["Круг","Квадрат","Треугольник","Секунда"], correct:3 },
  { key:"math2", title:"Числовая дуэль", body:"144 ÷ 12 + 9 = ?", options:["19","20","21","22"], correct:2 },
  { key:"logic3", title:"Продолжи ряд", body:"1 · 1 · 2 · 3 · 5 · 8 · ?", options:["11","12","13","15"], correct:2 }
];
const ROUNDS = 5;
const ROUND_MS = 45000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("DUELIX is online");
    if (url.pathname === "/setup" && request.method === "GET") {
      return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>DUELIX setup</title><main style="font:16px system-ui;max-width:440px;margin:12vh auto;padding:24px"><h2>⚔️ DUELIX setup</h2><p>Вставь свой WEBHOOK_SECRET. Он отправится только на этот Worker.</p><form id="f"><input id="s" type="password" required autocomplete="off" placeholder="WEBHOOK_SECRET" style="box-sizing:border-box;width:100%;padding:14px"><button style="margin-top:12px;padding:12px 18px">Подключить Telegram</button></form><pre id="r"></pre><script>const form=document.getElementById('f'),input=document.getElementById('s'),result=document.getElementById('r');form.onsubmit=async e=>{e.preventDefault();result.textContent='Подключаем…';try{const response=await fetch('/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret:input.value})});const data=await response.json();result.textContent=data.ok?'Готово! Telegram подключён.':'Не удалось: '+(data.error||'проверь секрет');}catch(e){result.textContent='Ошибка соединения';}}</script></main>`,{headers:{"content-type":"text/html; charset=utf-8"}});
    }
    if (url.pathname === "/setup" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return Response.json({ok:false,error:"Bad request"},{status:400}); }
      const expectedSecret = String(env.WEBHOOK_SECRET || "").trim();
      const receivedSecret = String(body.secret || "").trim();
      if (!expectedSecret || receivedSecret !== expectedSecret) return Response.json({ok:false,error:"Неверный секрет. Длина введённого значения: "+receivedSecret.length+"; длина секрета в Worker: "+expectedSecret.length+". Сам секрет не показываем."},{status:403});
      const hook = await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:url.origin+"/webhook",secret_token:env.WEBHOOK_SECRET,allowed_updates:["message","callback_query"]})});
      const result = await hook.json();
      return Response.json({ok:!!result.ok,error:result.ok?undefined:result.description});
    }
    if (url.pathname !== "/webhook" || request.method !== "POST") return new Response("Not found", {status:404});
    const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if (env.WEBHOOK_SECRET && secret !== env.WEBHOOK_SECRET) return new Response("Forbidden", {status:403});
    let update;
    try { update = await request.json(); } catch { return new Response("Bad JSON", {status:400}); }
    try {
      if (update.message) await onMessage(update.message, env);
      if (update.callback_query) await onCallback(update.callback_query, env);
    } catch (e) {
      console.error("Update failed", e);
    }
    return new Response("ok");
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(expireRounds(env));
  }
};

async function tg(env, method, payload) {
  const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(payload)
  });
  const data = await r.json();
  if (!data.ok) console.error("Telegram API:", data.description);
  return data;
}
async function say(env, chat_id, text, reply_markup) {
  return tg(env, "sendMessage", {chat_id, text, parse_mode:"HTML", disable_web_page_preview:true, ...(reply_markup ? {reply_markup} : {})});
}
function keyboard(rows) { return {inline_keyboard:rows}; }
function safe(s) { return String(s || "Игрок").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c])); }
function displayName(u) { return u.username ? "@"+u.username : (u.first_name || "Игрок"); }
async function saveUser(env, u) {
  await env.DB.prepare("INSERT INTO users(telegram_id,username,first_name,created_at) VALUES(?,?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET username=excluded.username, first_name=excluded.first_name")
    .bind(String(u.id), u.username || null, u.first_name || "Игрок", Date.now()).run();
}
async function menu(env, chat, name) {
  const kb = keyboard([
    [{text:"⚔️ Создать дуэль",callback_data:"create"}],
    [{text:"🏆 Рейтинг",callback_data:"rating"},{text:"👤 Профиль",callback_data:"profile"}]
  ]);
  return say(env, chat, "⚡ <b>DUELIX</b>\nАрена открыта, "+safe(name)+"!\n\nСоздай дуэль и проверь, кто сильнее.", kb);
}
async function onMessage(m, env) {
  if (!m.from || !m.chat || m.chat.type !== "private") return;
  await saveUser(env, m.from);
  const text = (m.text || "").trim();
  if (text.startsWith("/start")) {
    const arg = text.split(/\s+/)[1] || "";
    if (arg.startsWith("join_")) return joinMatch(env, m, arg.slice(5));
    return menu(env, m.chat.id, displayName(m.from));
  }
  if (text === "/menu") return menu(env, m.chat.id, displayName(m.from));
  if (text === "/profile") return showProfile(env, m.chat.id, m.from.id);
  if (text === "/rating") return showRating(env, m.chat.id);
  return say(env, m.chat.id, "Используй /menu, чтобы открыть главное меню.");
}
async function onCallback(q, env) {
  const u = q.from;
  const chat = q.message && q.message.chat && q.message.chat.id;
  if (!u || !chat) return;
  await saveUser(env, u);
  const data = q.data || "";
  await tg(env, "answerCallbackQuery", {callback_query_id:q.id});
  if (data === "create") return createMatch(env, chat, u);
  if (data === "rating") return showRating(env, chat);
  if (data === "profile") return showProfile(env, chat, u.id);
  if (data.startsWith("answer:")) {
    const [,matchId,roundStr,choiceStr] = data.split(":");
    return submitAnswer(env, q, matchId, Number(roundStr), Number(choiceStr));
  }
  if (data.startsWith("cancel:")) return cancelMatch(env, chat, u, data.slice(7));
  if (data === "newduel") return createMatch(env, chat, u);
}
async function createMatch(env, chat, u) {
  const open = await env.DB.prepare("SELECT id,created_at FROM matches WHERE p1_id=? AND status='waiting' LIMIT 1").bind(String(u.id)).first();
  if (open && open.created_at > Date.now() - 15*60*1000) return say(env, chat, "У тебя уже есть активное приглашение. Отмени его кнопкой ниже или дождись окончания 15 минут.");
  if (open) await env.DB.prepare("UPDATE matches SET status='expired' WHERE id=? AND status='waiting'").bind(open.id).run();
  const id = crypto.randomUUID().replace(/-/g,"").slice(0,12);
  const code = id;
  const now = Date.now();
  await env.DB.prepare("INSERT INTO matches(id,invite_code,p1_id,p1_chat,p1_name,status,created_at) VALUES(?,?,?,?,?,'waiting',?)")
    .bind(id,code,String(u.id),String(chat),displayName(u),now).run();
  const link = "https://t.me/"+env.BOT_USERNAME+"?start=join_"+code;
  return say(env, chat, "⚔️ <b>ДУЭЛЬ СОЗДАНА</b>\n\nТвой вызов готов. Отправь ссылку сопернику:\n"+link+"\n\nКак только он примет вызов, начнётся матч из пяти раундов.\n\n⏳ Приглашение действует 15 минут.", keyboard([[{text:"📨 Пригласить соперника",url:"https://t.me/share/url?url="+encodeURIComponent(link)+"&text="+encodeURIComponent("Я вызываю тебя на дуэль в DUELIX!")}],[{text:"✖️ Отменить приглашение",callback_data:"cancel:"+id}],[{text:"↩️ В меню",callback_data:"profile"}]]));
}
async function cancelMatch(env, chat, u, id) {
  const result = await env.DB.prepare("UPDATE matches SET status='cancelled' WHERE id=? AND p1_id=? AND status='waiting'")
    .bind(id,String(u.id)).run();
  if (result.meta && result.meta.changes === 1) return say(env,chat,"✖️ Приглашение отменено. Теперь можешь создать новую дуэль.",keyboard([[{text:"⚔️ Создать новую дуэль",callback_data:"create"}],[{text:"↩️ В меню",callback_data:"profile"}]]));
  return say(env,chat,"Это приглашение уже принято, отменено или истекло.");
}
async function joinMatch(env, m, code) {
  const match = await env.DB.prepare("SELECT * FROM matches WHERE invite_code=?").bind(code).first();
  if (!match) return say(env,m.chat.id,"Эта дуэль не найдена. Возможно, ссылка устарела.");
  if (match.status !== "waiting") return say(env,m.chat.id,"Эта дуэль уже началась или завершилась.");
  if (String(m.from.id) === match.p1_id) return say(env,m.chat.id,"Нельзя принять собственный вызов 🙂");
  const now = Date.now();
  await env.DB.prepare("UPDATE matches SET p2_id=?,p2_chat=?,p2_name=?,status='active',round=0,deadline=? WHERE id=? AND status='waiting'")
    .bind(String(m.from.id),String(m.chat.id),displayName(m.from),now+ROUND_MS,match.id).run();
  await say(env, match.p1_chat, "🟢 <b>СОПЕРНИК НАЙДЕН</b>\n"+safe(displayName(m.from))+" принял вызов. Приготовься!");
  await say(env, m.chat.id, "🟢 <b>ВЫЗОВ ПРИНЯТ</b>\nТвой соперник: "+safe(match.p1_name)+". Удачи!");
  await startRound(env, match.id, 0);
}
async function startRound(env, id, round) {
  const match = await env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(id).first();
  if (!match || match.status !== "active") return;
  const q = QUESTIONS[round];
  const now = Date.now();
  await env.DB.prepare("INSERT OR IGNORE INTO rounds(match_id,round_no,question_key,started_at,settled) VALUES(?,?,?,?,0)")
    .bind(id,round,q.key,now).run();
  await env.DB.prepare("UPDATE matches SET round=?,deadline=? WHERE id=? AND status='active'").bind(round,now+ROUND_MS,id).run();
  const markup = keyboard(q.options.map((v,i)=>[{text:v,callback_data:"answer:"+id+":"+round+":"+i}]));
  const msg = "🎯 <b>РАУНД "+(round+1)+"/"+ROUNDS+"</b>\n\n<b>"+q.title+"</b>\n"+q.body+"\n\n⏱ У тебя 45 секунд. Выбери ответ:";
  await Promise.all([say(env,match.p1_chat,msg,markup),say(env,match.p2_chat,msg,markup)]);
}
async function submitAnswer(env, q, id, round, choice) {
  const match = await env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(id).first();
  if (!match || match.status !== "active" || match.round !== round) return say(env,q.message.chat.id,"Этот раунд уже завершён.");
  const uid = String(q.from.id);
  if (uid !== match.p1_id && uid !== match.p2_id) return;
  if (Date.now() > match.deadline) return say(env,q.message.chat.id,"Время раунда вышло.");
  const valid = await env.DB.prepare("SELECT 1 AS ok FROM answers WHERE match_id=? AND round_no=? AND user_id=?").bind(id,round,uid).first();
  if (valid) return say(env,q.message.chat.id,"Твой ответ уже принят.");
  await env.DB.prepare("INSERT OR IGNORE INTO answers(match_id,round_no,user_id,choice,answered_at) VALUES(?,?,?,?,?)")
    .bind(id,round,uid,choice,Date.now()).run();
  await tg(env,"editMessageReplyMarkup",{chat_id:q.message.chat.id,message_id:q.message.message_id,reply_markup:{inline_keyboard:[]}});
  await say(env,q.message.chat.id,"✅ Ответ принят! Ждём соперника.");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM answers WHERE match_id=? AND round_no=?").bind(id,round).first();
  if (count.n >= 2) await settleRound(env,id,round,false);
}
async function settleRound(env,id,round,expired) {
  const lock = await env.DB.prepare("UPDATE rounds SET settled=1 WHERE match_id=? AND round_no=? AND settled=0").bind(id,round).run();
  if (!lock.meta || lock.meta.changes !== 1) return;
  const match = await env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(id).first();
  if (!match || match.status !== "active" || match.round !== round) return;
  const q = QUESTIONS[round];
  const rows = await env.DB.prepare("SELECT user_id,choice,answered_at FROM answers WHERE match_id=? AND round_no=?").bind(id,round).all();
  let s1=0,s2=0;
  for (const a of (rows.results || [])) {
    if (a.choice === q.correct) {
      const elapsed = Math.max(0, a.answered_at - (await env.DB.prepare("SELECT started_at FROM rounds WHERE match_id=? AND round_no=?").bind(id,round).first()).started_at);
      const points = 100 + Math.max(0,Math.floor((ROUND_MS-elapsed)/1000));
      if (a.user_id === match.p1_id) s1=points; else if (a.user_id === match.p2_id) s2=points;
    }
  }
  await env.DB.prepare("UPDATE matches SET score1=score1+?,score2=score2+? WHERE id=?").bind(s1,s2,id).run();
  const a1 = rows.results.find(a=>a.user_id===match.p1_id);
  const a2 = rows.results.find(a=>a.user_id===match.p2_id);
  const status1 = a1 ? (a1.choice===q.correct ? "✅ верно" : "❌ неверно") : "⌛ нет ответа";
  const status2 = a2 ? (a2.choice===q.correct ? "✅ верно" : "❌ неверно") : "⌛ нет ответа";
  const updated = await env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(id).first();
  const result = "📊 <b>РАУНД "+(round+1)+" — ИТОГ</b>\n"+safe(match.p1_name)+": "+status1+" (+"+s1+")\n"+safe(match.p2_name)+": "+status2+" (+"+s2+")\n\nСчёт: <b>"+updated.score1+" : "+updated.score2+"</b>";
  await Promise.all([say(env,match.p1_chat,result),say(env,match.p2_chat,result)]);
  if (round+1 >= ROUNDS) return finishMatch(env,id);
  await startRound(env,id,round+1);
}
async function finishMatch(env,id) {
  const m = await env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(id).first();
  if (!m || m.status !== "active") return;
  const winner = m.score1===m.score2 ? null : (m.score1>m.score2 ? m.p1_id : m.p2_id);
  await env.DB.prepare("UPDATE matches SET status='finished' WHERE id=? AND status='active'").bind(id).run();
  if (winner) {
    const loser = winner===m.p1_id ? m.p2_id : m.p1_id;
    await env.DB.prepare("UPDATE users SET wins=wins+1,rating=rating+20 WHERE telegram_id=?").bind(winner).run();
    await env.DB.prepare("UPDATE users SET losses=losses+1,rating=MAX(0,rating-15) WHERE telegram_id=?").bind(loser).run();
  } else {
    await env.DB.prepare("UPDATE users SET draws=draws+1 WHERE telegram_id IN (?,?)").bind(m.p1_id,m.p2_id).run();
  }
  const title = winner ? "🏆 <b>ПОБЕДА: "+safe(winner===m.p1_id?m.p1_name:m.p2_name)+"</b>" : "🤝 <b>НИЧЬЯ</b>";
  const text = "🏁 <b>МАТЧ ЗАВЕРШЁН</b>\n\n"+title+"\n"+safe(m.p1_name)+" — "+m.score1+"\n"+safe(m.p2_name)+" — "+m.score2+"\n\nГотовы к реваншу?";
  const kb = keyboard([[{text:"⚔️ Реванш",callback_data:"rematch:"+id}],[{text:"🏆 Рейтинг",callback_data:"rating"}]]);
  await Promise.all([say(env,m.p1_chat,text,keyboard([[{text:"⚔️ Новая дуэль",callback_data:"newduel"}],[{text:"🏆 Рейтинг",callback_data:"rating"}]])),say(env,m.p2_chat,text,keyboard([[{text:"⚔️ Новая дуэль",callback_data:"newduel"}],[{text:"🏆 Рейтинг",callback_data:"rating"}]]))]);
}
async function expireRounds(env) {
  const now=Date.now();
  const rows=await env.DB.prepare("SELECT id,round FROM matches WHERE status='active' AND deadline<? LIMIT 30").bind(now).all();
  for (const m of (rows.results||[])) await settleRound(env,m.id,m.round,true);
  const expired = await env.DB.prepare("SELECT id,p1_chat FROM matches WHERE status='waiting' AND created_at<? LIMIT 30").bind(now-15*60*1000).all();
  for (const m of (expired.results||[])) {
    const changed = await env.DB.prepare("UPDATE matches SET status='expired' WHERE id=? AND status='waiting'").bind(m.id).run();
    if (changed.meta && changed.meta.changes === 1) await say(env,m.p1_chat,"⌛ Приглашение DUELIX истекло через 15 минут. Создай новую дуэль, когда будешь готов.");
  }
}
async function showProfile(env,chat,id) {
  const u=await env.DB.prepare("SELECT * FROM users WHERE telegram_id=?").bind(String(id)).first();
  if (!u) return say(env,chat,"Профиль пока пуст. Сыграй первую дуэль!");
  return say(env,chat,"👤 <b>ПРОФИЛЬ DUELIX</b>\n\nРейтинг: <b>"+u.rating+"</b>\nПобеды: "+u.wins+"\nПоражения: "+u.losses+"\nНичьи: "+u.draws+"\n\nМатчей сыграно: "+(u.wins+u.losses+u.draws));
}
async function showRating(env,chat) {
  const r=await env.DB.prepare("SELECT first_name,username,rating,wins FROM users ORDER BY rating DESC,wins DESC LIMIT 10").all();
  const lines=(r.results||[]).map((u,i)=>(i+1)+". "+safe(u.username?"@"+u.username:u.first_name)+" — "+u.rating+" рейтинга");
  return say(env,chat,"🏆 <b>ТОП-10 DUELIX</b>\n\n"+(lines.join("\n")||"Пока рейтинга нет. Создай первую дуэль!"));
}

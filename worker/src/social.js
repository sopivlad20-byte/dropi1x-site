// Реферали, англійські ніки, онлайн і стрічка LIVE. Лише справжні гравці та їхні виграші.
const A = 'Amber Arctic Astro Blaze Bold Brave Bright Calm Clever Cosmic Crimson Crystal Dusty Echo Electric Fancy Fast Frosty Gentle Golden Grand Happy Hidden Icy Ivory Jolly Lucky Lunar Magic Mellow Mighty Misty Neon Noble Pixel Quick Quiet Rapid Royal Ruby Sandy Shiny Silent Silver Sly Solar Sonic Stormy Swift Tiny Turbo Urban Velvet Vivid Wild Windy Witty Zen Zesty'.split(' ');
const B = 'Badger Bear Beaver Bison Comet Condor Coyote Crane Dolphin Dragon Eagle Falcon Ferret Finch Fox Gecko Hawk Heron Husky Ibex Jaguar Koala Lemur Lion Lynx Mantis Marten Moose Narwhal Ocelot Orca Otter Owl Panda Panther Parrot Penguin Phoenix Pilot Puma Puffin Rabbit Raccoon Ranger Raven Rider Robin Shark Sparrow Spider Stork Tiger Toucan Turtle Viper Walrus Wolf Wombat Yak Zebra'.split(' ');
// Сталий нік для гравця: справжні імʼя й Telegram ID іншим не показуємо.
export function nick(id) {
  let h = 2166136261;
  for (const c of 'dropi1x' + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  h = Math.imul(h ^ h >>> 15, 2246822507) >>> 0; h = (h ^ h >>> 13) >>> 0;
  return A[h % A.length] + B[(h >>> 8) % B.length] + (10 + (h >>> 18) % 90);
}
const now = () => Math.floor(Date.now() / 1000);

// Записати запросника можна лише до першого входу гравця, і лише на справжнього гравця.
export async function refer(db, user, code) {
  const by = Number(/^ref_(\d{1,16})$/.exec(code || '')?.[1]);
  if (!by || by === user) return;
  await db.prepare(`INSERT OR IGNORE INTO referrals(user_id,referrer_id) SELECT ?1,?2
    WHERE NOT EXISTS(SELECT 1 FROM players WHERE tg_id=?1) AND EXISTS(SELECT 1 FROM players WHERE tg_id=?2)`).bind(user, by).run();
}
export const seen = (db, user) => db.prepare(`INSERT INTO players(tg_id,name,created_at,seen_at) VALUES(?1,?2,?3,?3)
  ON CONFLICT(tg_id) DO UPDATE SET name=excluded.name, seen_at=excluded.seen_at`).bind(user.id, user.name, now()).run();

export async function feed(env, user) {
  await refer(env.DB, user.id, user.start);
  await seen(env.DB, user);
  const [on, wins] = await env.DB.batch([
    env.DB.prepare('SELECT count(*) AS n FROM players WHERE seen_at>?').bind(now() - 150),
    env.DB.prepare('SELECT id, user_id, item FROM wins ORDER BY id DESC LIMIT 12'),
  ]);
  return { online: on.results[0].n, wins: wins.results.map(w => ({ id: w.id, nick: nick(w.user_id), item: w.item })) };
}
// Виграш рахує гра в браузері, тому тут лише демо-предмети й не частіше ніж раз на 5 секунд.
export async function win(env, user, b) {
  if (!/^[a-z]{3}(-[23])?$/.test(b.item || '')) throw Object.assign(Error('unknown_item'), { status: 400 });
  await env.DB.prepare('INSERT INTO wins(user_id,item,at) SELECT ?1,?2,?3 WHERE NOT EXISTS(SELECT 1 FROM wins WHERE user_id=?1 AND at>?3-5)').bind(user.id, b.item, now()).run();
  return { ok: true };
}

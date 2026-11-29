const categories = ['Музыка', 'Искусство', 'Сообщество', 'Другое'];
const demoIds = ['soul-sessions', 'open-studio', 'coffee-club'];
const privateHeaders = {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'};
const json = (value, status = 200) => Response.json(value, {status, headers: privateHeaders});
const text = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const identifier = value => typeof value === 'string' && /^[\w.-]{1,100}$/.test(value);

function socialLink(value) {
  try {
    const url = new URL(text(value, 350));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function eventValues(input) {
  if (!input || !identifier(input.id)) return null;
  const title = text(input.title, 90);
  const venue = text(input.venue, 100);
  const description = text(input.description, 1000);
  const date = text(input.date, 10);
  const time = text(input.time, 5);
  if (!title || !venue || !description || !categories.includes(input.category)) return null;
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const parsed = new Date(date + 'T00:00:00Z');
  if (Number.isNaN(+parsed) || parsed.toISOString().slice(0, 10) !== date) return null;
  return [input.id, title, date, time, venue, input.category, description];
}

function insertEvent(db, user, values) {
  return db.prepare('INSERT INTO events VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(user, ...values);
}

async function state(db, user) {
  const [profile, events, saved, listings, registrations] = await db.batch([
    db.prepare('SELECT name, role, bio, links FROM profiles WHERE user_id = ?').bind(user),
    db.prepare(`SELECT e.id, e.title, e.date, e.time, e.venue, e.category, e.description, l.public_id AS registrationId
      FROM events e LEFT JOIN listings l ON l.user_id = e.user_id AND l.event_id = e.id
      WHERE e.user_id = ?`).bind(user),
    db.prepare('SELECT event_id FROM saved_events WHERE user_id = ?').bind(user),
    db.prepare(`SELECT l.public_id AS id, e.title, e.date, e.time, e.venue, e.category, e.description, p.name AS organizer
      FROM listings l JOIN events e ON e.id = l.event_id AND e.user_id = l.user_id
      LEFT JOIN profiles p ON p.user_id = l.user_id
      WHERE l.user_id <> ?`).bind(user),
    db.prepare(`SELECT listing_id AS id, COUNT(*) AS total, MAX(user_id = ?) AS joined
      FROM event_registrations GROUP BY listing_id`).bind(user),
  ]);
  const record = profile.results[0];
  return json({
    profile: record ? {...record, links: JSON.parse(record.links)} : null,
    events: events.results,
    listings: listings.results,
    registrations: registrations.results,
    saved: saved.results.map(row => row.event_id),
    hosted: events.results.length,
  });
}

async function api(request, path, db, user) {
  if (request.method === 'GET' && path === '/api/account') return state(db, user);
  if (request.method !== 'POST') return json({error: 'Страница не найдена.'}, 404);
  if (request.headers.get('Origin') !== new URL(request.url).origin
    || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') {
    return json({error: 'Запрос отклонён.'}, 403);
  }
  const body = await request.text();
  if (body.length > 75000) return json({error: 'Слишком много данных.'}, 413);
  let input;
  try { input = JSON.parse(body); } catch { return json({error: 'Проверьте данные.'}, 400); }
  if (!input || typeof input !== 'object') return json({error: 'Проверьте данные.'}, 400);

  if (path === '/api/profile') {
    const name = text(input.name, 80);
    const links = Array.isArray(input.links) ? input.links.slice(0, 5).map(socialLink) : [];
    if (!name || links.includes('')) return json({error: 'Укажите имя и корректные ссылки.'}, 400);
    await db.prepare(`INSERT INTO profiles VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, role=excluded.role, bio=excluded.bio, links=excluded.links`)
      .bind(user, name, text(input.role, 100), text(input.bio, 700), JSON.stringify(links)).run();
  } else if (path === '/api/events') {
    const values = eventValues(input);
    if (!values) return json({error: 'Укажите корректные данные события.'}, 400);
    const inserts = [insertEvent(db, user, values)];
    if (input.publish === true) {
      inserts.push(db.prepare('INSERT INTO listings VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
        .bind('pub.' + crypto.randomUUID(), user, input.id));
    }
    await db.batch(inserts);
  } else if (path === '/api/registration') {
    if (!identifier(input.id) || typeof input.join !== 'boolean') {
      return json({error: 'Проверьте данные регистрации.'}, 400);
    }
    if (!demoIds.includes(input.id)) {
      const listing = await db.prepare(`SELECT e.date, e.time FROM listings l
        JOIN events e ON e.user_id = l.user_id AND e.id = l.event_id WHERE l.public_id = ?`).bind(input.id).first();
      if (!listing) return json({error: 'Мероприятие не найдено.'}, 404);
      if (input.join && Date.parse(listing.date + 'T' + listing.time + ':00+05:00') <= Date.now()) {
        return json({error: 'Регистрация закрыта.'}, 409);
      }
    }
    const sql = input.join
      ? 'INSERT INTO event_registrations VALUES (?, ?) ON CONFLICT DO NOTHING'
      : 'DELETE FROM event_registrations WHERE listing_id = ? AND user_id = ?';
    await db.prepare(sql).bind(input.id, user).run();
  } else if (path === '/api/calendar') {
    if (!categories.includes(input.category) || typeof input.follow !== 'boolean') return json({error: 'Проверьте календарь.'}, 400);
    const id = 'calendar:' + input.category;
    const sql = input.follow ? 'INSERT INTO saved_events VALUES (?, ?) ON CONFLICT DO NOTHING' : 'DELETE FROM saved_events WHERE user_id = ? AND event_id = ?';
    await db.prepare(sql).bind(user, id).run();
  } else if (path === '/api/saved') {
    if (!identifier(input.id) || typeof input.saved !== 'boolean') return json({error: 'Событие не найдено.'}, 400);
    if (input.saved) {
      const owned = demoIds.includes(input.id) || await db.prepare('SELECT 1 FROM events WHERE user_id = ? AND id = ?').bind(user, input.id).first();
      if (!owned && !await db.prepare('SELECT 1 FROM listings WHERE public_id = ?').bind(input.id).first()) return json({error: 'Событие не найдено.'}, 404);
      await db.prepare('INSERT INTO saved_events VALUES (?, ?) ON CONFLICT DO NOTHING').bind(user, input.id).run();
    } else {
      await db.prepare('DELETE FROM saved_events WHERE user_id = ? AND event_id = ?').bind(user, input.id).run();
    }
  } else if (path === '/api/import') {
    const events = Array.isArray(input.events) ? input.events.map(eventValues).filter(Boolean) : [];
    const ownedIds = new Set([...demoIds, ...events.map(values => values[0])]);
    const saved = Array.isArray(input.saved) ? [...new Set(input.saved)].filter(id => ownedIds.has(id)) : [];
    const statements = [
      ...events.map(values => insertEvent(db, user, values)),
      ...saved.map(id => db.prepare('INSERT INTO saved_events VALUES (?, ?) ON CONFLICT DO NOTHING').bind(user, id)),
    ];
    if (statements.length > 100) return json({error: 'Слишком много событий для переноса.'}, 400);
    if (statements.length) await db.batch(statements);
  } else {
    return json({error: 'Страница не найдена.'}, 404);
  }
  return state(db, user);
}

const entryCookie = '__Host-soul-entry';
const entryCookieRules = 'Path=/; Secure; HttpOnly; SameSite=Lax';

async function entryKey(user) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

function redirect(path, cookie, status = 303) {
  const headers = {...privateHeaders, Location: path};
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(null, {status, headers});
}

function bytes(asset) {
  return Uint8Array.from(atob(asset.body), char => char.charCodeAt(0));
}

function staticAsset(path, method) {
  const asset = Object.hasOwn(assets, path) && assets[path];
  if (!asset || !['GET', 'HEAD'].includes(method)) return new Response('Страница не найдена', {status: 404});
  return new Response(method === 'HEAD' ? null : bytes(asset), {
    headers: {...privateHeaders, 'Content-Type': asset.type},
  });
}

function welcome(user) {
  const action = user
    ? '<form action="/enter" method="post"><button class="primary" type="submit">Войти в Soul</button></form>'
    : '<a class="primary" href="/signin-with-chatgpt?return_to=%2Fwelcome" target="_top">Войти через ChatGPT</a>';
  const html = new TextDecoder().decode(bytes(assets['/welcome']));
  return new Response(html.replace('<!-- entry-action -->', action), {
    headers: {...privateHeaders, 'Content-Type': assets['/welcome'].type},
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const user = request.headers.get('oai-authenticated-user-id');
    const isApi = path.startsWith('/api/');
    if (path === '/style.css' || path === '/logo.jpg') return staticAsset(path, request.method);
    if (path === '/welcome' && request.method === 'GET') return welcome(user);

    if ((path === '/enter' || path === '/leave') && request.method === 'POST') {
      if (request.headers.get('Origin') !== url.origin) return new Response(null, {status: 403});
      if (path === '/leave') {
        return redirect('/signout-with-chatgpt?return_to=%2Fwelcome', entryCookie + '=; Max-Age=0; ' + entryCookieRules);
      }
      if (!user) return redirect('/signin-with-chatgpt?return_to=%2Fwelcome');
      return redirect('/', entryCookie + '=' + await entryKey(user) + '; ' + entryCookieRules);
    }

    // The entry cookie remembers the welcome screen. Sites still verifies identity on every request.
    const entryToken = user && await entryKey(user);
    const entered = user && request.headers.get('Cookie')?.split(';').some(cookie =>
      cookie.trim() === entryCookie + '=' + entryToken);
    if (!entered) {
      if (isApi) return json({error: 'Войдите в Soul.'}, 401);
      return redirect('/welcome', null, 302);
    }
    if (isApi) {
      try { return await api(request, path, env.DB, user); }
      catch (error) {
        console.error('Soul database request failed', error.message);
        return json({error: 'Не удалось загрузить или сохранить данные. Попробуйте снова.'}, 503);
      }
    }
    if (['/profile', '/settings', '/event'].includes(path) && ['GET', 'HEAD'].includes(request.method)) {
      const html = new TextDecoder().decode(bytes(assets['/'])).replace('<body>', '<body data-page="' + path.slice(1) + '">');
      return new Response(request.method === 'HEAD' ? null : html, {headers: {...privateHeaders, 'Content-Type': assets['/'].type}});
    }
    return staticAsset(path, request.method);
  },
};

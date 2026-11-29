const categories = ['Все', 'Музыка', 'Искусство', 'Сообщество', 'Другое'];
const demos = [
  {id:'soul-sessions',title:'Soul Sessions',poster:'Soul\nSessions',theme:'music',date:'2026-12-04',time:'20:00',venue:'Байконур · музыкальная студия',category:'Музыка',description:'Вечер живой музыки и диджей-сетов в камерной обстановке.'},
  {id:'open-studio',title:'День открытой студии',poster:'Open\nStudio',theme:'design',date:'2026-12-06',time:'14:00',venue:'Байконур · арт-студия',category:'Искусство',description:'Знакомимся с местными художниками, смотрим работы и пробуем новые материалы на практике.'},
  {id:'coffee-club',title:'Sunday Coffee Club',poster:'Sunday\nCoffee Club',theme:'coffee',date:'2026-12-13',time:'11:00',venue:'Байконур · кофейня',category:'Сообщество',description:'Воскресная встреча за кофе для тех, кто хочет познакомиться с новыми людьми.'}
];

const byId = id => document.getElementById(id);
const grid = byId('grid');
const create = byId('create');
const search = byId('search');
const formatter = new Intl.DateTimeFormat('ru-KZ', {weekday:'short', day:'numeric', month:'long', timeZone:'UTC'});
const dateLabel = event => formatter.format(new Date(event.date + 'T00:00:00Z')) + ' · ' + event.time;
const day = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Qyzylorda', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());

function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

let created = [];
let saved = [];
let accountState;
let writeQueue = Promise.resolve();
let view = 'all';
let category = 'Все';
let toastTimer;

function notify(message) {
  byId('toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { byId('toast').textContent = ''; }, 3500);
}

async function api(path, data) {
  const response = await fetch('/api/' + path, data === undefined ? {} : {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data),
  });
  if (response.status === 401) {
    window.top.location.href = '/welcome';
    throw new Error('Войдите в Soul через ChatGPT.');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось сохранить изменения.');
  return result;
}

function useState(state) {
  accountState = state;
  created = state.events;
  saved = state.saved;
  byId('hosted').textContent = state.hosted;
  byId('menu-name').textContent = state.profile?.name || 'Мой аккаунт';
  const initials = (state.profile?.name || '').split(/\s+/).filter(Boolean)
    .slice(0, 2).map(word => Array.from(word)[0]).join('').toLocaleUpperCase('ru');
  const avatar = byId('avatar-initials');
  avatar.hidden = !initials;
  avatar.textContent = initials;
  byId('open-profile').querySelector('svg').classList.toggle('avatar-icon-hidden', Boolean(initials));
  render();
}

function write(path, data) {
  const pending = writeQueue.then(async () => useState(await api(path, data)));
  writeQueue = pending.catch(() => {});
  return pending;
}

const loadAccount = api('account').then(useState).catch(error => notify(error.message));
writeQueue = loadAccount;

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

async function toggleSave(event) {
  const next = !saved.includes(event.id);
  try {
    await write('saved', {id: event.id, saved: next});
    notify(next ? 'Добавлено в «Мои события»' : 'Убрано из «Моих событий»');
  } catch (error) {
    notify(error.message);
  }
}

function eventLink(event, className, label) {
  const link = element('a', className, label);
  link.href = '/event?id=' + encodeURIComponent(event.id);
  return link;
}

async function displayEvent() {
  const body = byId('detail-body');
  if (!await prepareAccount()) {
    body.textContent = 'Не удалось загрузить мероприятие. Обновите страницу.';
    return;
  }
  const id = new URLSearchParams(location.search).get('id');
  const event = getEvents().find(item => item.id === id);
  const title = byId('detail-title');
  if (!event) {
    title.textContent = 'Мероприятие не найдено';
    body.textContent = 'Возможно, ссылка устарела или мероприятие доступно только организатору.';
    return;
  }

  title.textContent = event.title;
  document.title = event.title + ' · Soul';
  const organizer = event.poster ? 'Soul' : created.includes(event) ? accountState.profile?.name : event.organizer;
  const sidebar = byId('event-sidebar');
  const host = element('section', 'event-side-block');
  host.append(element('h2', '', 'Организатор'), element('p', '', organizer || 'Имя не указано'));
  const people = element('section', 'event-side-block');
  const count = element('p', 'signup-count');
  count.setAttribute('aria-live', 'polite');
  people.append(element('h2', '', 'Записались'), count);
  sidebar.replaceChildren(eventCover(event), host, people);
  sidebar.hidden = false;

  const registrationId = event.registrationId || (event.poster || !created.includes(event) ? event.id : null);
  const registration = element('section', 'event-registration');
  const join = element('button', 'primary');
  join.type = 'button';
  const status = element('p', 'registration-status');
  status.setAttribute('role', 'status');
  registration.append(element('h2', '', 'Регистрация'), join, status);
  const canJoin = Boolean(event.poster) || Date.parse(event.date + 'T' + event.time + ':00+05:00') > Date.now();
  function updateRegistration() {
    const record = accountState.registrations?.find(row => row.id === registrationId);
    const joined = Boolean(record?.joined);
    count.textContent = String(record?.total || 0);
    join.textContent = joined ? 'Отменить регистрацию' : canJoin ? 'Записаться' : 'Регистрация закрыта';
    join.disabled = !canJoin && !joined;
    return joined;
  }
  updateRegistration();
  join.onclick = async () => {
    const joining = !updateRegistration();
    join.disabled = true;
    try {
      await write('registration', {id: registrationId, join: joining});
      status.textContent = joining ? 'Вы записались.' : 'Регистрация отменена.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      updateRegistration();
    }
  };
  const date = element('time', '', dateLabel(event));
  date.dateTime = event.date + 'T' + event.time + '+05:00';
  const meta = element('div', 'event-meta');
  meta.append(date, element('span', '', event.venue));
  const about = element('section', 'event-description');
  about.append(element('h2', '', 'О мероприятии'), element('p', '', event.description));
  const save = element('button', 'primary');
  save.type = 'button';
  const update = () => {
    save.textContent = saved.includes(event.id) ? 'Убрать из моих событий' : 'Сохранить в мои события';
  };
  update();
  save.onclick = async () => {
    save.disabled = true;
    await toggleSave(event);
    update();
    save.disabled = false;
  };
  body.replaceChildren(meta);
  if (event.poster) body.append(element('p', 'event-demo', 'Демонстрационное событие'));
  if (registrationId) body.append(registration);
  body.append(about, save);
}

function getEvents() {
  return [...demos, ...created, ...(accountState?.listings || [])];
}

function eventCover(event) {
  const cover = element('div', 'cover ' + (event.theme || ''));
  cover.append(element('strong', '', event.poster || 'Soul'), element('small', '', event.category));
  return cover;
}

function card(event) {
  const article = element('article', 'card');
  const cover = eventCover(event);
  const main = element('div', 'card-main');
  const time = element('time', '', dateLabel(event));
  time.dateTime = event.date + 'T' + event.time + '+05:00';
  const title = element('h3');
  title.append(eventLink(event, '', event.title));
  main.append(time, title, element('p', '', event.venue));
  const bookmark = element('button', 'bookmark', saved.includes(event.id) ? '★' : '☆');
  bookmark.setAttribute('aria-label', 'Сохранить событие «' + event.title + '»');
  bookmark.setAttribute('aria-pressed', saved.includes(event.id));
  bookmark.onclick = async () => {
    bookmark.disabled = true;
    await toggleSave(event);
    bookmark.disabled = false;
    const replacement = [...grid.querySelectorAll('.bookmark')].find(button => button.getAttribute('aria-label') === bookmark.getAttribute('aria-label'));
    (replacement || search).focus();
  };
  article.append(cover, main, bookmark);
  return article;
}

function render() {
  const query = search.value.trim().toLocaleLowerCase('ru');
  const today = day();
  const all = getEvents();
  const upcoming = all.filter(event => event.date >= today)
    .sort((a,b) => (a.date+a.time).localeCompare(b.date+b.time));
  byId('discover').hidden = view === 'mine';
  byId('picks').hidden = view === 'mine' || !upcoming.length;
  byId('calendars').hidden = view === 'mine';
  byId('featured').replaceChildren(...upcoming.slice(0,3).map(card));
  byId('calendar-list').replaceChildren(...categories.slice(1).map(name => {
    const row = element('article', 'calendar-row');
    const open = element('button', 'calendar-name', name);
    open.onclick = () => {
      category = name;
      search.value = '';
      render();
      byId('events').scrollIntoView();
    };
    const count = upcoming.filter(event => event.category === name).length;
    const followed = saved.includes('calendar:' + name);
    const follow = element('button', 'chip', followed ? 'Вы подписаны' : 'Подписаться');
    follow.setAttribute('aria-label', (followed ? 'Отписаться от' : 'Подписаться на') + ' календарь «' + name + '»');
    follow.setAttribute('aria-pressed', followed);
    follow.onclick = async () => {
      follow.disabled = true;
      try { await write('calendar', {category:name, follow:!followed}); }
      catch(error) { notify(error.message); follow.disabled = false; }
    };
    const info = element('div');
    info.append(open, element('small', '', 'Предстоящих событий: ' + count));
    row.append(info, follow);
    return row;
  }));
  const events = all.filter(event => {
    const visible = view === 'mine' ? saved.includes(event.id) || created.includes(event) || (event.date >= today && saved.includes('calendar:' + event.category)) : event.date >= today;
    return visible && (category === 'Все' || event.category === category)
      && [event.title, event.venue, event.category].some(value => value.toLocaleLowerCase('ru').includes(query));
  }).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  grid.replaceChildren(...events.map(card));
  const empty = byId('empty');
  empty.hidden = events.length > 0;
  empty.textContent = view === 'mine' && !query && category === 'Все' ? 'Здесь появятся созданные и сохранённые события.' : 'Событий по вашему запросу нет.';
  for (const chip of byId('filters').children) {
    chip.setAttribute('aria-pressed', chip.dataset.category === category);
    if (view === 'all') {
      const count = upcoming.filter(event => chip.dataset.category === 'Все' || event.category === chip.dataset.category).length;
      chip.textContent = chip.dataset.category + ' · ' + count;
    } else chip.textContent = chip.dataset.category;
  }
}

function changeView(next) {
  view = next;
  category = 'Все';
  search.value = '';
  byId('section-title').textContent = next === 'mine' ? 'Мои события' : 'Ближайшие события';
  for (const link of document.querySelectorAll('nav [data-view]')) {
    if (link.dataset.view === next && link.hash !== '#calendars') link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  render();
}

for (const label of categories) {
  const chip = element('button', 'chip', label);
  chip.dataset.category = label;
  chip.onclick = () => { category = label; render(); };
  byId('filters').append(chip);
}

for (const link of document.querySelectorAll('[data-view]')) link.onclick = () => changeView(link.dataset.view);
document.querySelector('[data-create]').onclick = () => create.showModal();
create.querySelector('.close').onclick = () => create.close();
search.addEventListener('input', render);

byId('event-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  for (const name of ['title', 'venue', 'description']) values[name] = values[name].trim();
  if (!values.title || !values.venue || !values.description) {
    notify('Заполните название, место и описание.');
    return;
  }
  const id = globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  try {
    await write('events', {id, ...values, publish: values.publish === 'on'});
    form.reset();
    create.close();
    if (document.body.dataset.page) { location.assign('/?view=mine#events'); return; }
    changeView('mine');
    byId('events').scrollIntoView();
    notify('Событие создано');
  } catch (error) {
    notify(error.message);
  } finally {
    button.disabled = false;
  }
});


const profileForm = byId('profile-form');
const profileStatus = byId('profile-status');
const importButton = byId('import-events');
const legacy = {events: read('soul-events'), saved: read('soul-saved')};

function showProfile(profile = {}) {
  for (const name of ['name', 'role', 'bio']) profileForm.elements[name].value = profile[name] || '';
  profileForm.elements.links.value = (profile.links || []).join('\n');
  byId('profile-links').replaceChildren(...(profile.links || []).map(link => {
    const url = new URL(link);
    const anchor = element('a', '', url.hostname.replace(/^www\./, ''));
    anchor.href = url.href;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }));
}


const avatarButton = byId('open-profile');
const panel = byId('avatar-panel');


function closePanel() {
  panel.hidden = true;
  avatarButton.setAttribute('aria-expanded', 'false');
}
avatarButton.onclick = () => {
  panel.hidden = !panel.hidden;
  avatarButton.setAttribute('aria-expanded', String(!panel.hidden));
  if (!panel.hidden) byId('view-account').focus();
};
document.addEventListener('click', event => {
  if (!event.target.closest('.avatar-wrap')) closePanel();
});
document.addEventListener('focusin', event => {
  if (!event.target.closest('.avatar-wrap')) closePanel();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !panel.hidden) {
    closePanel();
    avatarButton.focus();
  }
});
async function prepareAccount() {
  await loadAccount;
  if (!accountState) {
    try { useState(await api('account')); }
    catch (error) { notify(error.message); return false; }
  }
  return true;
}
async function displayProfile() {
  if (!await prepareAccount()) return;
  const profile = accountState.profile || {};
  byId('profile-heading').textContent = profile.name || 'Мой профиль';
  const info = byId('profile-info');
  info.replaceChildren();
  for (const value of [profile.role, profile.bio]) {
    if (value) info.append(element('p', '', value));
  }
  const links = element('div', 'profile-links');
  for (const link of profile.links || []) {
    const anchor = element('a', '', new URL(link).hostname);
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    links.append(anchor);
  }
  info.append(links);
  const start = event => Date.parse(event.date + 'T' + event.time + ':00+05:00');
  const upcoming = created.filter(event => start(event) >= Date.now()).sort((a,b) => start(a)-start(b));
  const list = byId('upcoming-hosted');
  list.replaceChildren(...upcoming.map(event => {
    const link = eventLink(event, 'profile-event');
    link.append(element('strong', '', event.title), element('small', '', dateLabel(event)));
    return link;
  }));
  if (!upcoming.length) list.append(element('p', '', 'У вас пока нет предстоящих мероприятий.'));
}
async function displaySettings() {
  if (!await prepareAccount()) return;
  showProfile(accountState.profile || {});
  profileStatus.textContent = '';
  importButton.hidden = !legacy.events.length && !legacy.saved.length;
}

profileForm.addEventListener('submit', async event => {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(profileForm));
  values.links = values.links.split(/\r?\n/).map(link => link.trim()).filter(Boolean);
  if (values.links.length > 5) {
    profileStatus.textContent = 'Можно добавить до пяти ссылок.';
    return;
  }
  const button = profileForm.querySelector('button[type=submit]');
  button.disabled = true;
  try {
    await write('profile', values);
    showProfile(accountState.profile);
    profileStatus.textContent = 'Профиль сохранён.';
  } catch (error) {
    profileStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

importButton.onclick = async () => {
  importButton.disabled = true;
  try {
    await write('import', legacy);
    for (const key of ['soul-events', 'soul-saved']) {
      try { localStorage.removeItem(key); } catch {}
    }
    legacy.events = [];
    legacy.saved = [];
    importButton.hidden = true;
    profileStatus.textContent = 'События и избранное перенесены в аккаунт.';
  } catch (error) {
    profileStatus.textContent = error.message;
  } finally {
    importButton.disabled = false;
  }
};

render();

if (document.body.dataset.page) {
  document.querySelector('nav [aria-current]')?.removeAttribute('aria-current');
  if (document.body.dataset.page === 'profile') {
    document.title = 'Мой профиль · Soul';
    displayProfile();
  } else if (document.body.dataset.page === 'event') {
    displayEvent();
  } else {
    document.title = 'Настройки профиля · Soul';
    displaySettings();
  }
} else if (new URLSearchParams(location.search).get('view') === 'mine') {
  changeView('mine');
}

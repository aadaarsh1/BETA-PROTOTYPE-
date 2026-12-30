// Paste from Supabase: Project Settings → API. Use the publishable (anon) key, NEVER the secret key.
const SB_URL = '';
const SB_KEY = '';

if (SB_URL && SB_KEY && window.supabase) {
  const home = location.origin + location.pathname;
  let recovering = location.hash.includes('type=recovery'), uid = null, last = '';
  // "Remember me" keeps the session after the browser closes; otherwise it lasts for this tab.
  const sb = supabase.createClient(SB_URL, SB_KEY, { auth: { storage: {
    getItem: k => localStorage.getItem(k) || sessionStorage.getItem(k),
    setItem: (k, v) => (localStorage.betaRemember === '0' ? sessionStorage : localStorage).setItem(k, v),
    removeItem: k => { localStorage.removeItem(k); sessionStorage.removeItem(k); }
  } } });

  const snap = () => JSON.stringify({ n: S.me.n, bio: S.me.bio, pic: S.me.pic, int: S.me.int, theme: S.theme, priv: S.priv,
    notif: S.notif, reels: S.reels, liked: S.liked, saved: S.saved, follow: S.follow, blocked: S.blocked,
    joined: S.joined, w: S.w, c: S.c, posts: S.posts, comms: S.comms, chats: S.chats });

  async function push() {
    if (!uid || !S.in) return;
    const now = snap();
    if (now === last) return;
    const a = await sb.from('user_state').upsert({ id: uid, data: JSON.parse(now) });
    const p = await sb.from('profiles').update({ display_name: S.me.n, bio: S.me.bio }).eq('id', uid);
    if (!a.error && !p.error) last = now;
  }
  setInterval(push, 5000);
  addEventListener('visibilitychange', () => document.hidden && push());

  async function load(user) {
    if (uid === user.id) return;
    const [p, s] = await Promise.all([
      sb.from('profiles').select().eq('id', user.id).single(),
      sb.from('user_state').select('data').eq('id', user.id).maybeSingle()
    ]);
    // Stop here on any error, so an empty state is never saved over a real one.
    if (p.error || s.error) return say('Couldn’t load your account. Check your connection and reload.');
    uid = user.id;
    const d = s.data?.data || {};
    S = { ...fresh(), theme: S.theme, ...d, in: true, me: { u: p.data.username, n: p.data.display_name,
      bio: p.data.bio, pic: d.pic || '', int: d.int || user.user_metadata.interests || [] } };
    go('home'); render(); last = snap();
  }

  views.welcome = () => `<h1 class=logo>∞ BETA INFINITY</h1><p><b>Connect meaningfully. Create freely. Scroll mindfully.</b></p><h2>Log in</h2>${inp('le', 'Email', 'email') + inp('lp', 'Password', 'password')}<label><input type=checkbox id=rm checked style="width:auto"> Remember me</label>${row(b('Log in', 'signin', '', 1) + b('Create account', 'go', 'reg') + b('Forgot password?', 'forgot') + b('Try demo account', 'demo'))}`;
  views.reg = () => `<h2>Create account</h2>${inp('u', 'Username (3–20: a–z, 0–9, _)') + inp('e', 'Email', 'email') + inp('pw', 'Password (8+ characters)', 'password') + inp('n', 'Display name') + inp('bio', 'Short bio')}<h2>Interests</h2>${row(CATS.map(c => b(c, 'int', c, V.int?.[c])).join(''))}<p><small>Be kind, credit others, no harassment. Your username, name and bio are visible to others. Your email isn’t.</small></p>${b('I agree, create account', 'create', '', 1) + b('Back', 'go', 'welcome')}`;
  views.newpw = () => `<h2>Choose a new password</h2>${inp('np', 'New password (8+ characters)', 'password') + b('Save password', 'setpw', '', 1)}`;
  const settings = views.settings;
  views.settings = () => settings().replace('everything stays in this browser', 'your account and activity are saved online');

  A.signin = async () => {
    localStorage.betaRemember = $('rm').checked ? '1' : '0';
    const { error } = await sb.auth.signInWithPassword({ email: val('le'), password: $('lp').value });
    if (error) say(error.message);
  };
  A.create = async () => {
    const username = val('u').toLowerCase(), email = val('e'), password = $('pw').value,
      display_name = val('n'), bio = val('bio'), interests = Object.keys(V.int || {});
    if (!/^[a-z0-9_]{3,20}$/.test(username) || !email.includes('@') || password.length < 8 || !display_name || !interests.length)
      return say('Check each field and pick an interest.');
    const taken = await sb.from('profiles').select('id').eq('username', username).maybeSingle();
    if (taken.error) return say('Couldn’t reach the server. Try again.');
    if (U[username] || taken.data) return say('That username is taken.');
    const { data, error } = await sb.auth.signUp({ email, password,
      options: { emailRedirectTo: home, data: { username, display_name, bio, interests } } });
    if (error) return say(error.message);
    if (data.user && !data.user.identities?.length) return say('That email already has an account. Log in instead.');
    if (!data.session) { go('welcome'); render(); say('Check your email to confirm, then log in.'); }
  };
  A.forgot = async () => {
    if (!val('le')) return say('Type your email first.');
    const { error } = await sb.auth.resetPasswordForEmail(val('le'), { redirectTo: home });
    say(error ? error.message : 'If that email has an account, a reset link is on its way.');
  };
  A.setpw = async () => {
    if ($('np').value.length < 8) return say('Use at least 8 characters.');
    const { error } = await sb.auth.updateUser({ password: $('np').value });
    if (error) return say(error.message);
    recovering = false;
    const { data } = await sb.auth.getSession();
    await load(data.session.user);
    say('Password updated.');
  };

  const leave = async () => {
    await sb.auth.signOut({ scope: 'local' });
    uid = null; S = { ...fresh(), theme: S.theme }; save(); go('welcome'); render();
  };
  const demoLogout = A.logout, demoDelete = A.delete;
  A.logout = i => { if (!uid) return demoLogout(i); push().finally(leave); return 1; };
  A.delete = i => {
    if (!uid) return demoDelete(i);
    if (!V.del) { V.del = 1; return; }
    sb.rpc('delete_me').then(({ error }) => error ? say(error.message) : leave());
    return 1;
  };

  // Friends: real members, shared posts, private chat
  let friend = null, people = [];
  const feed0 = views.home;
  views.home = () => !uid ? feed0() : row(b('👥 Find friends & chat', 'go', 'friends', 1)) + (cooling() ? '' : box('<h2>Friends’ posts</h2>' + inp('fp', 'Say something to your friends') + b('Post', 'fpost', '', 1) + '<div id=wall>Loading…</div>')) + feed0();
  views.friends = () => '<h2>Friends</h2>' + inp('fq', 'Search name or username') + '<div id=people>Loading…</div>' + b('Back', 'go', 'home');
  views.dm = () => `<h2>${esc(friend?.display_name || 'Chat')}</h2><div id=log>Loading…</div>` + inp('dmt', 'Write a message') + row(b('Send', 'dmsend', '', 1) + b('Back', 'go', 'friends'));

  const put = (id, r, draw) => {
    const el = $(id); if (!el) return;
    const html = r.error ? 'Couldn’t load. Check that friends.sql was run.' : draw(r.data);
    if (el.dataset.h !== html) el.innerHTML = el.dataset.h = html;
  };
  async function fill() {
    if (!uid || document.hidden) return;
    if ($('wall')) put('wall', await sb.from('posts').select('body, created_at, profiles(display_name, username)').order('id', { ascending: false }).limit(20),
      d => d.map(p => `<p><b>${esc(p.profiles.display_name)}</b> <small>@${esc(p.profiles.username)} · ${new Date(p.created_at).toLocaleString()}</small><br>${esc(p.body)}</p>`).join('') || 'No posts yet.');
    if ($('people')) put('people', await sb.from('profiles').select().neq('id', uid).order('display_name').limit(500), d => {
      people = d; const q = $('fq')?.value.trim().toLowerCase() || '';
      return d.filter(p => (p.username + ' ' + p.display_name).toLowerCase().includes(q))
        .map(p => row(`<span><b>${esc(p.display_name)}</b> <small>@${esc(p.username)}</small></span>` + b('Message', 'dm', p.id))).join('') || 'No one found.';
    });
    const f = friend?.id;
    if ($('log') && f) put('log', await sb.from('messages').select().or(`and(sender.eq.${uid},recipient.eq.${f}),and(sender.eq.${f},recipient.eq.${uid})`).order('id', { ascending: false }).limit(50),
      d => [...d].reverse().map(m => `<p style="text-align:${m.sender === uid ? 'right' : 'left'}">${esc(m.body)}</p>`).join('') || 'Say hello 👋');
  }
  setInterval(fill, 3000);
  addEventListener('input', e => e.target.id === 'fq' && fill());

  const send = async (input, table, extra) => {
    const body = $(input).value.trim(); if (!body) return;
    const { error } = await sb.from(table).insert({ ...extra, body });
    if (error) return say('Couldn’t send. Try again.');
    if ($(input)) $(input).value = '';
    fill();
  };
  A.fpost = () => send('fp', 'posts');
  A.dmsend = () => send('dmt', 'messages', { recipient: friend.id });
  A.dm = id => { friend = people.find(p => p.id === id); go('dm'); };

  // setTimeout avoids a supabase-js deadlock when calling the database inside this callback.
  sb.auth.onAuthStateChange((event, session) => setTimeout(() => {
    if (event === 'PASSWORD_RECOVERY') recovering = true;
    if (recovering && session) { S.in = false; go('newpw'); render(); }
    else if (session) load(session.user);
    else if (uid) { uid = null; S.in = false; go('welcome'); render(); }
  }));
  render();
}

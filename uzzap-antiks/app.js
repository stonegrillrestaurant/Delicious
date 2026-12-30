const $ = (selector) => document.querySelector(selector)
const report = (message) => ($('#status').textContent = message)
const invite = new URLSearchParams(location.hash.slice(1))
const feed = $('#feed')
const compose = $('#compose')
const input = compose.elements.body
const messages = new Map(),
  profiles = new Map(),
  expanded = new Set()
let db,
  uid,
  parentId = null

function action(selector, fn) {
  const el = $(selector)
  const button = el.querySelector('button.primary') || el
  el.addEventListener(el.matches('form') ? 'submit' : 'click', async (e) => {
    e.preventDefault()
    button.disabled = true
    report('')
    try {
      const result = await fn(el)
      if (result?.error) throw result.error
    } catch (err) {
      report(err.message)
    } finally {
      button.disabled = false
    }
  })
}

action('#google', () =>
  db.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: new URL('./', location.href).href },
  }),
)
action('#signin', (form) =>
  db.auth.signInWithPassword(Object.fromEntries(new FormData(form))),
)
action('#logout', () => db.auth.signOut({ scope: 'local' }))
action('#setup', async (form) => {
  const { error } = await db.auth.updateUser({
    password: form.elements.password.value,
  })
  if (error) throw error
  location.replace('./')
})

function cancelReply() {
  parentId = null
  $('#cancel').hidden = true
}
$('#cancel').onclick = cancelReply
action('#compose', async () => {
  const body = input.value.trim()
  if (!body) return
  const parent_id = parentId
  const { data, error } = await db
    .from('messages')
    .insert({ user_id: uid, parent_id, body })
    .select()
    .single()
  if (error) throw error
  if (parent_id) expanded.add(parent_id)
  if (input.value.trim() === body) input.value = ''
  cancelReply()
  await merge([data])
  document.getElementById(data.id)?.scrollIntoView({ block: 'nearest' })
  input.focus()
})

function button(text, click) {
  const el = document.createElement('button')
  el.textContent = text
  el.onclick = click
  return el
}

function render() {
  const bottom = feed.scrollHeight - feed.clientHeight - feed.scrollTop < 60
  const groups = new Map()
  const sorted = [...messages.values()].sort(
    (a, b) =>
      Date.parse(a.created_at) - Date.parse(b.created_at) ||
      a.id.localeCompare(b.id),
  )
  for (const row of sorted) {
    if (!groups.has(row.parent_id)) groups.set(row.parent_id, [])
    groups.get(row.parent_id).push(row)
  }
  function draw(container, id) {
    for (const m of groups.get(id) || []) {
      const profile = profiles.get(m.user_id)
      const name = profile?.display_name || 'Member'
      const bubble = document.createElement('div')
      bubble.className = 'bubble' + (m.user_id === uid ? ' mine' : '')
      bubble.id = m.id
      const author = document.createElement('div')
      author.textContent =
        name + ' · ' + new Date(m.created_at).toLocaleString()
      if (
        /^https:\/\/lh\d+\.googleusercontent\.com\//.test(profile?.avatar_url)
      ) {
        const img = new Image(25, 25)
        img.alt = ''
        img.referrerPolicy = 'no-referrer'
        img.src = profile.avatar_url
        author.prepend(img)
      } else author.prepend('●  ')
      bubble.append(
        author,
        m.body,
        document.createElement('br'),
        button('Reply', () => {
          parentId = m.id
          $('#cancel').hidden = false
          $('#cancel').textContent = 'Replying to ' + name + ' ×'
          input.focus()
        }),
      )
      container.append(bubble)
      const count = groups.get(m.id)?.length
      if (!count) continue
      const open = expanded.has(m.id)
      bubble.append(
        button(
          (open ? 'Hide ' : '') + count + (count === 1 ? ' reply' : ' replies'),
          () => {
            if (open) expanded.delete(m.id)
            else expanded.add(m.id)
            render()
          },
        ),
      )
      if (open) {
        const thread = document.createElement('div')
        thread.className = 'thread'
        container.append(thread)
        draw(thread, m.id)
      }
    }
  }
  feed.textContent = messages.size ? '' : 'No messages yet. Say hello!'
  draw(feed, null)
  if (bottom) feed.scrollTop = feed.scrollHeight
}

async function merge(rows) {
  const ids = [
    ...new Set(rows.map((m) => m.user_id).filter((id) => !profiles.has(id))),
  ]
  while (ids.length) {
    const { data, error } = await db
      .from('profiles')
      .select('id,display_name,avatar_url')
      .in('id', ids.splice(0, 100))
    if (error) report(error.message)
    data?.forEach((p) => profiles.set(p.id, p))
  }
  rows.forEach((m) => messages.set(m.id, m))
  render()
}

async function load() {
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from('messages')
      .select()
      .order('created_at')
      .order('id')
      .range(start, start + 499)
    if (error) {
      feed.textContent = 'Could not load messages. Refresh to retry.'
      return report(error.message)
    }
    await merge(data)
    if (data.length < 500) break
  }
}

function start(session) {
  if (uid !== undefined) {
    if (uid !== (session?.user.id || null)) location.replace('./')
    return
  }
  uid = session?.user.id || null
  if (!uid) return
  $('#welcome').hidden = true
  $('nav').hidden = false
  if (invite.get('type') === 'invite') {
    $('#setup').hidden = false
    return
  }
  $('#chat').hidden = false
  db.channel('group')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'messages' },
      (event) => merge([event.new]),
    )
    .subscribe((state) => {
      if (state === 'SUBSCRIBED') {
        report('')
        load()
      } else if (state !== 'CLOSED') {
        report('Live updates disconnected. Reconnecting…')
        load()
      }
    })
}

try {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  {
    const controls = [$('#google'), $('#signin button')]
    controls.forEach(button => button.disabled = true)
    db.rpc('uzzap_ready').then(({ data, error }) => {
      if (data !== true) {
        report(error?.code === 'PGRST202'
          ? 'Chat setup is in progress. Sign-in is temporarily unavailable.'
          : 'Could not connect to chat. Please refresh to retry.')
        return
      }
      controls.forEach(button => button.disabled = false)
    })
  }
  db.auth.onAuthStateChange((event, session) => {
    if (session || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT')
      setTimeout(() => start(session), 0)
  })
  if (invite.has('error_description')) report(invite.get('error_description'))
} catch {
  report('Chat setup is in progress. Sign-in is temporarily unavailable.')
  $('#google').disabled = $('#signin button').disabled = true
}

const form = document.querySelector('form')
const statusLine = document.querySelector('#status')
async function start() {
  const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  const { data } = await db.auth.getSession()
  if (!data.session) throw Error('Sign in to chat first.')
  db.auth.onAuthStateChange((_, s) => {
    if (s?.user.id !== data.session.user.id) location.replace('./')
  })
  async function request(body) {
    const { data, error } = await db.functions.invoke('invite-user', { body })
    if (error) {
      const result = await error.context?.json?.().catch(() => null)
      throw Error(
        result?.message ||
          'Check that invite-user is deployed and you are signed in.',
      )
    }
    return data.message
  }
  await request({ check: true })
  statusLine.textContent = ''
  form.hidden = false
  form.onsubmit = async (e) => {
    e.preventDefault()
    const button = form.querySelector('button')
    button.disabled = true
    try {
      statusLine.textContent = 'Sending…'
      statusLine.textContent = await request({
        email: form.elements.email.value,
      })
      form.reset()
    } catch (err) {
      statusLine.textContent = err.message
    } finally {
      button.disabled = false
    }
  }
}
start().catch((err) => (statusLine.textContent = err.message))

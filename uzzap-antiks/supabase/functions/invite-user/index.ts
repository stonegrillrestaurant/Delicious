import { createClient } from 'npm:@supabase/supabase-js@2'

const env = (key: string) => Deno.env.get(key) || ''
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
Deno.serve(async (req) => {
  const reply = (message: string, status = 200) =>
    Response.json({ message }, { headers, status })
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return reply('POST required', 405)
  const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return reply('Sign in first', 401)
  try {
    const db = createClient(
      env('SUPABASE_URL'),
      env('SUPABASE_SERVICE_ROLE_KEY'),
      { auth: { persistSession: false, autoRefreshToken: false } },
    )
    const {
      data: { user },
      error,
    } = await db.auth.getUser(token)
    if (error || !user) return reply('Sign in again', 401)
    const admins = env('ADMIN_EMAILS')
      .split(',')
      .map((s) => s.trim().toLowerCase())
    if (
      !user.email_confirmed_at ||
      !user.email ||
      !admins.includes(user.email.toLowerCase())
    )
      return reply('Administrator access required', 403)
    const body = await req.json().catch(() => null)
    if (body?.check === true) return reply('Authorized')
    const email =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)
      return reply('Enter a valid email', 400)
    const log = await db
      .from('allowed_emails')
      .upsert({ email, invited_by: user.id })
    if (log.error) return reply('Could not record invitation', 500)
    const invite = await db.auth.admin.inviteUserByEmail(email)
    if (invite.error) return reply(invite.error.message, 400)
    return reply('Invitation sent')
  } catch {
    return reply('Invitation service unavailable', 500)
  }
})

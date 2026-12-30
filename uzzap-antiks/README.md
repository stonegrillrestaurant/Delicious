# UZZAP ANTIKS

One shared room for **any Google user** and invited email users. Everyone in the room can see the full history. The browser loads all messages in batches, suitable for a small group. The HTML is public. Postgres protects chat data and the Edge Function authorizes every admin operation.

## 1. Prepare a dedicated Supabase project

Create a new project at https://supabase.com/dashboard and save its database password securely. Use a fresh project because the migration changes who can register across the entire project. Before distributing its URL or public key, open SQL Editor, paste all of [001_init.sql](supabase/migrations/001_init.sql) and run once. Check Database → Publications → supabase_realtime includes public.messages.

Under Authentication → Sign In / Providers, enable Email with Confirm email on. Disable anonymous sign-ins, phone and all social providers except Google. **Leave Allow new users to sign up enabled** for first-time Google sign-ins. Turning it off globally also blocks new Google users. The migration disables public email registration server-side using a deferred trigger on auth.users. It rolls back new accounts unless Supabase marks them invited or sets Google as their provider. A public signUp attempt may report a generic database error. Do not remove this trigger. If global signup is switched off only existing users and admin-provisioned accounts can join.

## 2. Configure redirects and Google

The Delicious repository uses a custom domain. Use the exact trailing slash.

1. In Authentication → URL Configuration set Site URL to https://stonegrillresto.net/uzzap-antiks/ and add it and http://localhost:8000/ to Redirect URLs. Invites go to Site URL. For local invitation testing temporarily use localhost as Site URL.
2. In Google Cloud Console → Google Auth Platform configure Branding and Audience. Choose External and add test users while in testing. Under Clients create a Web application OAuth client. Add https://stonegrillresto.net and http://localhost:8000 as JavaScript origins. Add the exact Supabase Google provider callback URL as an authorized redirect URI, normally https://PROJECT_REF.supabase.co/auth/v1/callback.
3. Enable Google in Supabase Authentication → Providers, enter the Google client ID and secret there and save. Publish the Google consent app when ready for other Google users.
4. In Supabase Authentication → SMTP Settings configure custom SMTP with a verified sender for invitations outside the project team. Supabase default mail is restricted and rate limited. Keep the default invite template with ConfirmationURL.

## 3. Deploy invitations

Install the Supabase CLI or use Node 22 and npx. Run from the repository root with your project reference and verified admin addresses.

~~~sh
npx supabase login
npx supabase secrets set ADMIN_EMAILS='ADMIN_ADDRESS,SECOND_ADMIN_ADDRESS' --project-ref PROJECT_REF
npx supabase functions deploy invite-user --project-ref PROJECT_REF --no-verify-jwt
~~~

The function validates bearer tokens with auth.getUser before any privileged operation, including when gateway JWT verification is disabled for newer signing keys. Hosted Supabase supplies SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY automatically. Keep privileged keys out of GitHub and browser code.

Sign in with a listed Google email and open admin.html. Invite a new email. The recipient opens the link, chooses a password and joins. Without the function use Authentication → Users → Add user → Send invitation. Dashboard invitations also work for bootstrapping an email admin. allowed_emails records function attempts including failed sends. Only an actual Auth invitation grants email access.

## 4. Local setup

~~~sh
cp config.example.js config.js
~~~

Fill SUPABASE_URL with the project URL from Connect and SUPABASE_ANON_KEY with the publishable key or legacy anon key from Project Settings → API Keys. Run python3 -m http.server 8000 and open http://localhost:8000/. This Pages site serves config.js directly. Only use public values.

## 5. GitHub Pages

The existing Delicious repository publishes main from / using the stonegrillresto.net custom domain. Run all setup and test commands from the uzzap-antiks folder. Commit config.js containing only the project URL and public key, then push to main. Check Actions → pages build and deployment. Open https://stonegrillresto.net/uzzap-antiks/ and https://stonegrillresto.net/uzzap-antiks/admin.html. Keep the root CNAME, homepage and Pages source intact. Only host trusted scripts on the same origin as they share browser storage.

## Verify

- Sign in with a new Google user. Open another tab and send a message. Check it appears once in both. Reply and toggle the thread. Reload to verify persistence.
- Invite a new email and accept in a private window. Sign out and back in with the password. Check the invitation form stays hidden for this non-admin and the function returns 403 on a direct authenticated POST.
- Signed out, use the browser console on the configured site to run the following. Both operations must return an error. Check Auth → Users for no unauthorized email account after attempting email signup with an unused address you control.

~~~js
const test = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
await test.from('messages').select()
await test.from('messages').insert({user_id: crypto.randomUUID(), body:'denied'})
~~~

## Local smoke tests

With Node 22.14+ run `npm install --no-save --package-lock=false @electric-sql/pglite jsdom` and `node tests/smoke.mjs`. These tests use embedded Postgres with stub Auth roles and a simulated Supabase client.

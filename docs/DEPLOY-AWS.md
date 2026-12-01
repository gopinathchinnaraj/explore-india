# Deploying Explore India on AWS

A step-by-step guide for putting the site on the internet from a fresh computer.
Follow the parts in order — each one ends with a quick check before you move on.

**What you'll end up with**

```
Visitors ──https──▶ Nginx (on an EC2 server, us-east-2)
                        │
                        └──▶ Next.js app (kept running by PM2)
                                  ├──▶ Neon PostgreSQL + Neon Auth   (stays where it is)
                                  ├──▶ S3 bucket                     (uploaded photos)
                                  └──▶ MapTiler · SerpApi · OpenAI   (as today)
```

**Why one EC2 server and not Amplify / Lambda?** The admin runs long background jobs (bulk
sync can run for many minutes) and keeps some things in memory (sync locks, rate limits).
That needs one always-on server. Serverless hosting would cut those jobs off.

**Why us-east-2 (Ohio)?** Your Neon database is there. A server in the same region keeps every
page fast. A server far away makes each page take seconds, as you saw on your Mac.

**Rough monthly cost** (check current AWS prices): EC2 t3.small ≈ $15 · 20 GB disk ≈ $2 ·
public IPv4 address ≈ $4 · S3 for photos: cents. **About $20–25/month.**

---

## Part 0 — Before you start

You need:

- [ ] An **AWS account** (aws.amazon.com).
- [ ] A **domain name** (for example `exploreindia.in`). You can buy one in AWS Route 53 or use one you already own.
- [ ] Access to the **GitHub repo** `gopinathchinnaraj/explore-india` from the new computer.
- [ ] Your **secret values** from the old Mac's `.env.local`. Copy them through a password manager, **never** by email, chat or a git commit:
  `DATABASE_URL`, `NEON_AUTH_BASE_URL`, `ADMIN_EMAILS`, `NEXT_PUBLIC_MAPTILER_KEY`, `SERPAPI_API_KEY`, `OPENAI_API_KEY`.
  (You'll create a **new** `NEON_AUTH_COOKIE_SECRET` — see Part 6.)

On the new computer you only need a terminal with `ssh`. Mac and Linux have it built in. On Windows, use **Windows Terminal** or **PowerShell**.

> Commands that start with `$` run on **your computer**. Commands in boxes marked *(server)* run on the EC2 server after you've connected with SSH.

---

## Part 1 — Secure your AWS account (10 min)

1. Sign in to the AWS Console as the **root user** (the email you signed up with).
2. Top-right menu → **Security credentials** → **Assign MFA device**. Set up an authenticator app.
3. Create an everyday admin login so you don't use root:
   **IAM** → **Users** → **Create user** → name `your-name-admin` → tick *Provide user access to the AWS Management Console* → attach policy **AdministratorAccess** → create.
   Sign out, sign back in as this user, and add MFA to it too.
4. Set a spending alert: **Billing and Cost Management** → **Budgets** → **Create budget** → *Monthly cost budget* → $30 → your email.
5. Top-right region selector → choose **US East (Ohio) us-east-2**. Do everything below in this region.

✅ Check: you're signed in as the IAM user (not root), and the region shows **Ohio**.

---

## Part 2 — S3 bucket for uploaded photos (15 min)

### 2a. Create the bucket

1. **S3** → **Create bucket**.
2. Name: something unique, e.g. `explore-india-media-2026` (lowercase, no spaces). Region: **us-east-2**.
3. **Object Ownership**: *ACLs disabled (recommended)*.
4. **Block Public Access**: untick **Block all public access**, then tick the acknowledgement.
   (Visitors need to see photos. The policy below allows *reading* photos only.)
5. **Bucket Versioning**: *Enable* (it lets you recover deleted photos).
6. Create the bucket.

### 2b. Let anyone view the photos (but not change them)

Bucket → **Permissions** → **Bucket policy** → **Edit** → paste, replacing `BUCKET_NAME`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadPhotos",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::BUCKET_NAME/*"
    }
  ]
}
```

### 2c. A key the app uses to upload — and nothing else

1. **IAM** → **Users** → **Create user** → name `explore-india-uploader`. Do **not** give it console access.
2. Skip permissions, create the user, then open it → **Add permissions** → **Create inline policy** → **JSON** → paste (replace `BUCKET_NAME`):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::BUCKET_NAME/*"
    }
  ]
}
```

3. Name it `explore-india-upload-only` → create.
4. User → **Security credentials** → **Create access key** → *Application running outside AWS* → create.
   **Save both values in your password manager now**; the secret is shown only once.

Your S3 settings for later:

```
S3_ENDPOINT=https://s3.us-east-2.amazonaws.com
S3_REGION=us-east-2
S3_BUCKET=explore-india-media-2026
S3_ACCESS_KEY_ID=<access key id>
S3_SECRET_ACCESS_KEY=<secret access key>
S3_PUBLIC_BASE_URL=https://explore-india-media-2026.s3.us-east-2.amazonaws.com
```

✅ Check: the bucket's **Permissions** tab shows the policy. The uploader user has exactly one inline policy.

---

## Part 3 — Create the server (15 min)

1. **EC2** → **Launch instance**.
2. Name: `explore-india`.
3. Image: **Ubuntu Server 24.04 LTS** (64-bit x86).
4. Instance type: **t3.small** (2 GB memory). Use **t3.medium** if you expect a lot of traffic.
5. **Key pair** → **Create new key pair** → name `explore-india-key`, type ED25519, format `.pem` → it downloads.
   Keep this file safe; it's the only way into the server.
6. **Network settings** → **Edit** → security group rules:
   - SSH (22) — Source: **My IP**
   - HTTP (80) — Source: Anywhere
   - HTTPS (443) — Source: Anywhere
7. **Storage**: 20 GiB gp3.
8. **Launch instance**.

### Give it a fixed address

**EC2** → **Elastic IPs** → **Allocate** → then **Actions → Associate** → choose the `explore-india` instance.
Write down this IP — call it `SERVER_IP`.

### Connect to it

```bash
$ chmod 400 ~/Downloads/explore-india-key.pem
$ ssh -i ~/Downloads/explore-india-key.pem ubuntu@SERVER_IP
```

(Windows PowerShell: `ssh -i $HOME\Downloads\explore-india-key.pem ubuntu@SERVER_IP`.)
Type `yes` when asked about the fingerprint.

✅ Check: the prompt changes to something like `ubuntu@ip-172-31-...:~$`.

> If your home internet IP changes later and SSH stops working, update the SSH rule's source to **My IP** again in the security group.

---

## Part 4 — Point your domain at the server (5 min, then wait)

At your domain's DNS (Route 53 → *Hosted zones*, or your registrar), add:

| Type | Name | Value |
|---|---|---|
| A | `@` (the bare domain) | `SERVER_IP` |
| A | `www` | `SERVER_IP` |

DNS can take from a few minutes to a few hours. Carry on meanwhile.

✅ Check (from your computer): `nslookup yourdomain.com` shows `SERVER_IP`.

---

## Part 5 — Prepare the server (10 min)

Run these on the server, one block at a time.

**Updates and basic tools** *(server)*

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git nginx certbot python3-certbot-nginx
```

**Extra memory for building** *(server)*. A 2 GB server can run out of memory during `npm run build`; a swap file prevents that.

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**Node.js 22 and PM2** *(server)*

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
node -v   # should print v22.x
```

**Server clock in India time** *(server, optional; makes logs easier to read)*

```bash
sudo timedatectl set-timezone Asia/Kolkata
```

✅ Check: `node -v` prints v22 and `pm2 -v` prints a version.

---

## Part 6 — Get the app and its settings onto the server (15 min)

### 6a. Clone the code *(server)*

If the repo is **public**:

```bash
cd ~ && git clone https://github.com/gopinathchinnaraj/explore-india.git
```

If it's **private**, create a read-only deploy key on the server first:

```bash
ssh-keygen -t ed25519 -C "explore-india-server" -f ~/.ssh/github_deploy -N ""
cat ~/.ssh/github_deploy.pub
```

Copy the printed line → GitHub repo → **Settings → Deploy keys → Add deploy key**. Paste it, leave *Allow write access* **unticked**, and save. Then:

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/github_deploy\n' >> ~/.ssh/config
cd ~ && git clone git@github.com:gopinathchinnaraj/explore-india.git
```

### 6b. Create the settings file *(server)*

```bash
cd ~/explore-india
cp .env.example .env.local
nano .env.local
```

Fill in every value. (In nano: paste with right-click or Ctrl+Shift+V, save with **Ctrl+O, Enter**, exit with **Ctrl+X**.)

- `NEXT_PUBLIC_APP_URL=https://yourdomain.com` (your real domain, no trailing slash).
- `NEON_AUTH_COOKIE_SECRET`: make a **new** one, because an old one was once committed to git:
  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```
  (Everyone gets signed out once. That's expected.)
- The S3 values from Part 2.
- Copy the rest from your old `.env.local`.

Then lock the file so only your user can read it:

```bash
chmod 600 .env.local
```

> `NEXT_PUBLIC_…` values are baked into the site when it's **built**. If you change one later, rebuild (Part 11).

### 6c. Install and build *(server)*

```bash
cd ~/explore-india
npm ci
npm run build
```

This takes a few minutes. `npm ci` also prepares the database client and the map files automatically.

> **Don't** run `npm run db:push` now — the database already has the latest structure. Only run it after a future change to `prisma/schema.prisma` (Part 11).

✅ Check: the build ends with a list of routes and no `Error`.

---

## Part 7 — Keep the app running with PM2 (5 min)

*(server)*

```bash
cd ~/explore-india
pm2 start npm --name explore-india -- start -- -H 127.0.0.1 -p 3000
pm2 save
pm2 startup
```

`pm2 startup` prints one `sudo env PATH=…` command. **Copy and run that printed command**; it makes the app restart after a reboot.

✅ Check: `curl -sI http://127.0.0.1:3000 | head -1` prints `HTTP/1.1 200 OK`.
Logs: `pm2 logs explore-india` (press Ctrl+C to leave).

---

## Part 8 — Nginx in front of the app (10 min)

*(server)* Create the site config, replacing `yourdomain.com` twice:

```bash
sudo nano /etc/nginx/sites-available/explore-india
```

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    # Photo uploads: up to 20 files of 8 MB in one request
    client_max_body_size 200m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-Proto $scheme;
        # Overwrite (don't append) so visitors can't fake their address and dodge rate limits
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Real-IP $remote_addr;
        # Long admin jobs (CSV import, SerpApi discovery, bulk sync)
        proxy_read_timeout 900s;
        proxy_send_timeout 900s;
    }
}
```

Turn it on:

```bash
sudo ln -s /etc/nginx/sites-available/explore-india /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

✅ Check: once DNS from Part 4 is ready, `http://yourdomain.com` shows the map. It isn't HTTPS yet, and sign-in won't work until it is.

---

## Part 9 — HTTPS certificate (5 min)

*(server)* Only after `nslookup yourdomain.com` shows `SERVER_IP`:

```bash
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

Enter your email, agree to the terms, and choose to **redirect** HTTP to HTTPS. Certificates renew automatically. Confirm with:

```bash
sudo certbot renew --dry-run
```

✅ Check: `https://yourdomain.com` loads with a padlock.

---

## Part 10 — Connect the outside services (10 min)

1. **Neon Auth**: Neon Console → your project → **Auth**. Find the list of allowed domains / trusted origins and add `https://yourdomain.com` and `https://www.yourdomain.com`. Without this, sign-in on the live site fails.
2. **Neon IP allow list**: only if you turned it on under Neon project settings. If so, add `SERVER_IP`.
3. **MapTiler**: cloud.maptiler.com → **API keys** → your key → add your domain under allowed origins, so nobody else can use up your quota.
4. **Google / YouTube / OpenAI keys**: nothing to change.

### Final check on the live site

- [ ] `https://yourdomain.com` — the map loads, and clicking a spot opens its panel.
- [ ] `https://yourdomain.com/gopinathadmin` — sign in with an email listed in `ADMIN_EMAILS` (it must be verified). You should see the dashboard, and the sidebar should say **Super admin**.
- [ ] Admin → **Settings** → *Integrations*: Database, MapTiler, Photo storage, SerpApi and OpenAI all show **Configured**.
- [ ] Open any spot → **Photos** → upload a small JPEG. The photo appears, and opening it shows an `…s3.us-east-2.amazonaws.com/…` address.
- [ ] Pages open in well under a second. The server is now next to the database.
- [ ] `https://yourdomain.com/sitemap.xml` lists your places with your domain.

---

## Part 11 — Updating the site later

When new code is merged to `main` on GitHub *(server)*:

```bash
cd ~/explore-india
git pull
npm ci
npm run build
pm2 restart explore-india
```

**Only if `prisma/schema.prisma` changed** in that update, run this before `pm2 restart`:

```bash
npm run db:push
```

`db:push` changes the live database. Read what it prints, and **stop** if it warns about data loss.

---

## Part 12 — Looking after it

- **Logs**: `pm2 logs explore-india` (app) · `sudo tail -f /var/log/nginx/error.log` (web server).
- **Restart**: `pm2 restart explore-india`.
- **After a reboot**: the app comes back by itself (Part 7). Check with `pm2 status`.
- **Security updates**: Ubuntu installs these automatically. Reboot every month or so with `sudo reboot`.
- **Backups**:
  - Database: Neon keeps restore history (how far back depends on your plan; see Neon → *Restore*).
  - Photos: S3 versioning keeps deleted or overwritten photos.
- **Server snapshot** (optional): EC2 → *Elastic Block Store → Lifecycle Manager* → weekly snapshot of the disk.
- **Secrets**: they live only in `~/explore-india/.env.local` on the server and in your password manager. Never commit that file. If one leaks, rotate it at its provider and update the file. If it's a `NEXT_PUBLIC_…` value, rebuild too.

---

## Troubleshooting

| What you see | Likely cause → fix |
|---|---|
| `502 Bad Gateway` | The app isn't running. Run `pm2 status` and `pm2 logs explore-india`; fix the error, then `pm2 restart explore-india`. |
| Build stops with `Killed` or "heap out of memory" | Not enough memory. Make sure swap is on (`free -h` shows Swap 2.0G), or move to t3.medium. |
| Sign-in fails or loops on the live site | Your domain isn't in Neon Auth's allowed domains (Part 10), or the site isn't on https. |
| Signed in but "Access denied" in the admin | The email isn't in `ADMIN_EMAILS`, or it isn't verified yet. Fix `.env.local`, then `pm2 restart explore-india`. |
| Map is blank | `NEXT_PUBLIC_MAPTILER_KEY` was missing at build time, or MapTiler's allowed origins don't include your domain. Fix it, then rebuild. |
| Photo upload: "storage service rejected the upload" | Wrong `S3_*` values, or the uploader policy names a different bucket. Check `pm2 logs` for the S3 error code. |
| Uploaded photo shows a broken image | The public-read bucket policy (Part 2b) is missing, or `S3_PUBLIC_BASE_URL` is wrong. |
| `413 Request Entity Too Large` on upload | The `client_max_body_size` line is missing in the Nginx config. Add it and reload Nginx. |
| CSV import or bulk sync stops after ~60 s | The `proxy_read_timeout` lines are missing in the Nginx config. |
| Can't SSH any more | Your home IP changed. Update the security group's SSH rule to **My IP**. |

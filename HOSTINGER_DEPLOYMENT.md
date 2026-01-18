# Afflux - Complete Clone & Deploy Guide

This guide covers cloning the Afflux platform from GitHub and deploying to Hostinger with Supabase.

## Quick Start Overview

```
GitHub Clone → Supabase Setup → Configure .env → Build → Deploy to Hostinger
```

---

## Prerequisites

- GitHub account
- Hostinger hosting account (Premium or Business plan recommended)
- Supabase account (free tier available at [supabase.com](https://supabase.com))
- Node.js 18+ installed locally
- Git installed

---

## Part 1: Clone from GitHub

### Step 1: Clone the Repository

```bash
# Clone the repository
git clone https://github.com/YOUR-USERNAME/afflux.git
cd afflux

# Install dependencies
npm install
```

### Step 2: Verify Project Structure

Ensure these key files exist:
```
afflux/
├── DATABASE_SCHEMA.sql      # Full database schema
├── src/
├── supabase/
│   └── functions/           # Edge functions
├── package.json
└── vite.config.ts
```

---

## Part 2: Supabase Setup (One-Click Database)

### Step 1: Create Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in
2. Click **"New Project"**
3. Choose your organization
4. Enter project details:
   - **Name**: `afflux` (or your preferred name)
   - **Database Password**: Generate a strong password (save this!)
   - **Region**: Choose closest to your users
5. Click **"Create new project"** and wait 2-3 minutes

### Step 2: Import Database Schema

1. In Supabase Dashboard, go to **SQL Editor** (left sidebar)
2. Click **"New Query"**
3. Open `DATABASE_SCHEMA.sql` from your cloned repo
4. Copy the ENTIRE content and paste into the SQL Editor
5. Click **"Run"** (or press Ctrl/Cmd + Enter)
6. Wait for "Success" message - this creates all 22 tables, functions, triggers, and RLS policies

### Step 3: Create Storage Buckets

1. Go to **Storage** in the left sidebar
2. Click **"New Bucket"** and create these 7 buckets:

| Bucket Name | Public | Description |
|-------------|--------|-------------|
| `kyc-documents` | ❌ No | User KYC verification documents |
| `branding` | ✅ Yes | Site logos and branding assets |
| `videos` | ✅ Yes | Tutorial and promotional videos |
| `payout-documents` | ❌ No | Payout proof documents |
| `payment-proofs` | ❌ No | Customer payment screenshots |
| `proof-of-work` | ❌ No | User work proof submissions |
| `product-media` | ✅ Yes | Product images and media |

### Step 4: Get Your API Credentials

1. Go to **Project Settings** → **API** (in left sidebar)
2. Copy these values (you'll need them for .env):
   - **Project URL**: `https://xxxxx.supabase.co`
   - **anon/public key**: `eyJhbGci...` (long string)
   - **service_role key**: `eyJhbGci...` (keep secret!)
3. Also note your **Project ID** from the URL: `https://supabase.com/dashboard/project/YOUR_PROJECT_ID`

### Step 5: Configure Authentication

1. Go to **Authentication** → **Providers**
2. Ensure **Email** is enabled
3. Go to **Authentication** → **URL Configuration**
4. Set:
   - **Site URL**: `https://yourdomain.com` (your Hostinger domain)
   - **Redirect URLs**: Add `https://yourdomain.com/*`

---

## Part 3: Configure Environment Variables

### Create .env File

In your project root, create a `.env` file:

```env
# Supabase Configuration (Frontend - exposed to browser)
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-key-here
VITE_SUPABASE_PROJECT_ID=YOUR_PROJECT_ID

# Supabase Configuration (Edge Functions - server-side only)
SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here
```

Replace the values with your actual Supabase credentials.

---

## Part 4: Deploy Edge Functions

Edge Functions must be deployed to Supabase (they run on Supabase's servers, not Hostinger).

### Step 1: Install Supabase CLI

```bash
# Install globally
npm install -g supabase

# Verify installation
supabase --version
```

### Step 2: Login and Link Project

```bash
# Login to Supabase
supabase login

# Link to your project (use your project ID)
supabase link --project-ref YOUR_PROJECT_ID
```

### Step 3: Set Edge Function Secrets

```bash
# Required secrets for edge functions
supabase secrets set SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
supabase secrets set SUPABASE_ANON_KEY=your-anon-key
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# Optional: For email sending (Resend)
supabase secrets set RESEND_API_KEY=your-resend-api-key

# Optional: For AI features (OpenAI)
supabase secrets set OPENAI_API_KEY=your-openai-api-key
```

### Step 4: Deploy All Functions

```bash
# Deploy all edge functions at once
supabase functions deploy
```

This deploys all 19 edge functions:
- `admin-reset-password` - Admin password reset
- `agent-presence-update` - Support agent online status
- `ai-support-chat` - AI customer support
- `chat-reassignment` - Chat agent reassignment
- `check-admin-exists` - Admin verification
- `cj-product-search` - CJ Dropshipping product search
- `confirm-user-email` - Email confirmation
- `create-first-admin` - Initial admin setup
- `create-public-order` - Public order creation
- `delete-user` - User deletion
- `manage-admin` - Admin management
- `process-auto-payouts` - Automated payouts
- `process-wallet-payment` - Wallet payment processing
- `reset-user-data` - User data reset
- `send-chat-failure-notification` - Chat failure alerts
- `send-login-alert` - New login notifications
- `send-mfa-email` - 2FA email codes
- `send-notification-email` - Email notifications
- `validate-ifsc` - Bank IFSC validation

---

## Part 5: Build for Production

```bash
# Build the frontend
npm run build

# This creates a 'dist' folder with production files
```

---

## Part 6: Deploy to Hostinger

### Method 1: File Manager Upload (Easiest)

1. Log into **Hostinger hPanel**
2. Go to **Files** → **File Manager**
3. Navigate to `public_html` folder
4. Delete existing files (backup first if needed)
5. Upload ALL contents from your `dist` folder
6. Create `.htaccess` file (see below)

### Method 2: Git Deployment (Recommended for Updates)

1. In hPanel, go to **Advanced** → **Git**
2. Connect your GitHub repository
3. Set deployment settings:
   - **Branch**: `main`
   - **Automatic deploy**: Enable
4. For build commands, you may need to use Hostinger's Node.js support or build locally

### Method 3: FTP Upload

1. Get FTP credentials from hPanel → **Files** → **FTP Accounts**
2. Use FileZilla or similar FTP client
3. Connect and upload `dist` folder contents to `public_html`

### Required .htaccess File

Create `.htaccess` in `public_html`:

```apache
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /

  # Handle client-side routing (SPA)
  RewriteRule ^index\.html$ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteRule . /index.html [L]
</IfModule>

# Security headers
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
  Header set X-Frame-Options "SAMEORIGIN"
  Header set X-XSS-Protection "1; mode=block"
  Header set Referrer-Policy "strict-origin-when-cross-origin"
</IfModule>

# Enable compression
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json
</IfModule>

# Caching for static assets
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType image/png "access plus 1 year"
  ExpiresByType image/jpg "access plus 1 year"
  ExpiresByType image/jpeg "access plus 1 year"
  ExpiresByType image/gif "access plus 1 year"
  ExpiresByType image/svg+xml "access plus 1 year"
  ExpiresByType image/webp "access plus 1 year"
  ExpiresByType text/css "access plus 1 month"
  ExpiresByType application/javascript "access plus 1 month"
  ExpiresByType font/woff2 "access plus 1 year"
</IfModule>
```

---

## Part 7: Domain & SSL Configuration

### In Hostinger

1. Go to **Domains** in hPanel
2. Point your domain to Hostinger nameservers (if using external domain)
3. SSL is usually auto-configured with Let's Encrypt

### In Supabase

1. Go to **Authentication** → **URL Configuration**
2. Update:
   - **Site URL**: `https://yourdomain.com`
   - **Redirect URLs**: Add `https://yourdomain.com/*`

### Update CORS (if needed)

1. Go to **Project Settings** → **API**
2. Under **CORS**, add your domain: `https://yourdomain.com`

---

## Part 8: Create First Admin

After deployment, you need to create the first admin user:

1. Visit your deployed site: `https://yourdomain.com`
2. You'll see the **Setup Page** automatically
3. Enter admin details:
   - Name
   - Email
   - Password
4. Click **"Create Admin Account"**
5. You're now the super admin!

---

## Post-Deployment Checklist

- [ ] Site loads at your domain
- [ ] SSL certificate is active (https)
- [ ] Admin account created successfully
- [ ] Can log in as admin
- [ ] Database tables visible in Supabase
- [ ] Edge functions deployed (check Supabase Dashboard → Edge Functions)
- [ ] Storage buckets created
- [ ] Test user registration
- [ ] Test order creation flow

---

## Troubleshooting

### Blank Page After Deployment

1. Check browser console (F12) for errors
2. Verify `.htaccess` is in `public_html`
3. Ensure all files from `dist` were uploaded
4. Check that environment variables are set correctly in the build

### API Connection Errors

1. Verify Supabase URL is correct (no trailing slash)
2. Check anon key is the public/anon key, not service role
3. Verify CORS settings include your domain
4. Check edge functions are deployed: `supabase functions list`

### Authentication Not Working

1. Update Site URL in Supabase Auth settings
2. Add redirect URLs for your domain
3. Check email templates in Supabase Auth → Email Templates

### Edge Functions Not Working

1. Check function logs: `supabase functions logs FUNCTION_NAME`
2. Verify secrets are set: `supabase secrets list`
3. Redeploy functions: `supabase functions deploy FUNCTION_NAME`

### 404 Errors on Page Refresh

The `.htaccess` file handles this. Make sure:
1. File is named exactly `.htaccess` (with the dot)
2. File is in `public_html` root
3. mod_rewrite is enabled on your hosting

---

## Updating Your Deployment

### When You Make Code Changes

```bash
# Pull latest changes
git pull

# Install any new dependencies
npm install

# Rebuild
npm run build

# Upload new dist folder to Hostinger
```

### When You Change Database Schema

1. Make changes in Supabase SQL Editor
2. Update `DATABASE_SCHEMA.sql` for future reference
3. No frontend redeployment needed for DB-only changes

### When You Change Edge Functions

```bash
# Deploy specific function
supabase functions deploy FUNCTION_NAME

# Or deploy all
supabase functions deploy
```

---

## Security Best Practices

1. **Never expose service_role key** in frontend code
2. **Use RLS policies** - already included in DATABASE_SCHEMA.sql
3. **Enable Row Level Security** on all tables (already done)
4. **Regular backups** - Set up in Supabase Dashboard → Database → Backups
5. **Monitor logs** - Check Supabase Dashboard → Logs regularly

---

## Cost Breakdown

| Service | Free Tier | Paid |
|---------|-----------|------|
| Supabase | 500MB DB, 1GB storage | $25/mo Pro |
| Hostinger | - | ~$3-10/mo |
| Domain | - | ~$10/year |

**Estimated monthly cost**: $3-35/month depending on traffic

---

## Support Resources

- **Supabase Docs**: [supabase.com/docs](https://supabase.com/docs)
- **Hostinger Support**: [support.hostinger.com](https://support.hostinger.com)
- **Supabase Discord**: [discord.supabase.com](https://discord.supabase.com)

---

## Quick Command Reference

```bash
# Clone
git clone https://github.com/YOUR-USERNAME/afflux.git && cd afflux && npm install

# Supabase CLI
supabase login
supabase link --project-ref PROJECT_ID
supabase functions deploy
supabase functions logs FUNCTION_NAME
supabase secrets set KEY=VALUE
supabase secrets list

# Build
npm run build

# Local development
npm run dev
```

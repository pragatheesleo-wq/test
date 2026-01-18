# Migrating from Lovable Cloud to Hostinger + Supabase

This guide walks you through migrating your Afflux app from Lovable Cloud to your own Hostinger hosting with a separate Supabase project.

## Overview

```
Current Setup:  Lovable Cloud (includes Supabase backend)
Target Setup:   Hostinger (frontend) + Supabase.com (backend)
```

---

## Step 1: Export Your Code from Lovable

### Option A: Connect to GitHub (Recommended)
1. In Lovable, go to **Settings** → **GitHub**
2. Click **Connect to GitHub**
3. Create a new repository or connect to existing
4. Push your code to GitHub

### Option B: Download as ZIP
1. In Lovable, click the **Code** button
2. Download the project as a ZIP file
3. Extract to your local machine

---

## Step 2: Create a New Supabase Project

1. Go to [supabase.com](https://supabase.com) and sign in/sign up
2. Click **New Project**
3. Configure:
   - **Name**: `afflux` (or your preferred name)
   - **Database Password**: Generate and **save securely**
   - **Region**: Choose closest to your users
4. Click **Create new project** (wait 2-3 minutes)

### Get Your API Credentials
1. Go to **Project Settings** → **API**
2. Copy and save:
   - **Project URL**: `https://xxxxx.supabase.co`
   - **anon/public key**: `eyJhbGci...`
   - **service_role key**: `eyJhbGci...` (keep secret!)
   - **Project ID**: (from the URL)

---

## Step 3: Import Database Schema

### Option A: Fresh Database (Recommended)
1. In Supabase Dashboard, go to **SQL Editor**
2. Click **New Query**
3. Copy the entire contents of `DATABASE_SCHEMA.sql` from your project
4. Click **Run** and wait for success

### Option B: Migrate Existing Data
If you need to preserve data from Lovable Cloud, you'll need to:

1. Export data from Lovable Cloud (if available)
2. Import using Supabase SQL Editor

**Note**: Lovable Cloud data export may require contacting Lovable support.

---

## Step 4: Create Storage Buckets

In Supabase Dashboard → **Storage** → **New Bucket**:

| Bucket Name | Public |
|-------------|--------|
| `kyc-documents` | ❌ No |
| `branding` | ✅ Yes |
| `videos` | ✅ Yes |
| `payout-documents` | ❌ No |
| `payment-proofs` | ❌ No |
| `proof-of-work` | ❌ No |
| `product-media` | ✅ Yes |

---

## Step 5: Create Auth Trigger

Run this in Supabase SQL Editor:

```sql
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
```

---

## Step 6: Configure Authentication

1. Go to **Authentication** → **Providers**
2. Enable **Email** provider
3. Go to **Authentication** → **URL Configuration**
4. Set:
   - **Site URL**: `https://yourdomain.com`
   - **Redirect URLs**: 
     - `https://yourdomain.com`
     - `https://yourdomain.com/*`

---

## Step 7: Set Up Edge Function Secrets

In Supabase Dashboard → **Project Settings** → **Edge Functions**:

Add these secrets:
- `RESEND_API_KEY` - Your Resend API key (for emails)
- `OPENAI_API_KEY` - OpenAI key (if using AI features)

---

## Step 8: Deploy Edge Functions

### Install Supabase CLI
```bash
npm install -g supabase
```

### Link to Your Project
```bash
supabase login
supabase link --project-ref YOUR_PROJECT_ID
```

### Set Secrets
```bash
supabase secrets set SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
supabase secrets set SUPABASE_ANON_KEY=your-anon-key
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
supabase secrets set RESEND_API_KEY=your-resend-key
```

### Deploy All Functions
```bash
supabase functions deploy
```

---

## Step 9: Update Environment Variables

Create/update `.env` file in your project root:

```env
# Supabase Configuration
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-public-key
VITE_SUPABASE_PROJECT_ID=YOUR_PROJECT_ID
```

**Important**: Replace the values with your actual Supabase credentials.

---

## Step 10: Build for Production

```bash
# Install dependencies
npm install

# Build the project
npm run build
```

This creates a `dist` folder with your production files.

---

## Step 11: Deploy to Hostinger

### Upload Files
1. Log into Hostinger → **hPanel**
2. Go to **Files** → **File Manager**
3. Navigate to `public_html`
4. Delete any existing files
5. Upload ALL contents from your `dist` folder

### Create .htaccess File
Create a file named `.htaccess` in `public_html` with this content:

```apache
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteBase /
  
  # Handle Authorization Header
  RewriteCond %{HTTP:Authorization} .
  RewriteRule .* - [E=HTTP_AUTHORIZATION:%{HTTP:Authorization}]
  
  # Redirect to HTTPS
  RewriteCond %{HTTPS} off
  RewriteRule ^(.*)$ https://%{HTTP_HOST}%{REQUEST_URI} [L,R=301]
  
  # Handle React Router (SPA)
  RewriteRule ^index\.html$ - [L]
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteCond %{REQUEST_FILENAME} !-l
  RewriteRule . /index.html [L]
</IfModule>

# Security Headers
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
  Header set X-Frame-Options "SAMEORIGIN"
  Header set X-XSS-Protection "1; mode=block"
  Header set Referrer-Policy "strict-origin-when-cross-origin"
</IfModule>

# Cache static assets
<IfModule mod_expires.c>
  ExpiresActive On
  ExpiresByType image/jpg "access plus 1 year"
  ExpiresByType image/jpeg "access plus 1 year"
  ExpiresByType image/gif "access plus 1 year"
  ExpiresByType image/png "access plus 1 year"
  ExpiresByType image/svg+xml "access plus 1 year"
  ExpiresByType text/css "access plus 1 month"
  ExpiresByType application/javascript "access plus 1 month"
</IfModule>

# Gzip compression
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/plain text/xml text/css application/javascript application/json
</IfModule>
```

### Enable SSL
1. In Hostinger → **SSL**
2. Install free Let's Encrypt SSL
3. Enable **Force HTTPS**

---

## Step 12: Final Configuration

### Update Supabase Auth URLs
1. Go to Supabase → **Authentication** → **URL Configuration**
2. Set **Site URL** to your Hostinger domain
3. Add redirect URLs for your domain

### Create First Admin
1. Visit your deployed site
2. The Setup page will appear automatically
3. Create your admin account

---

## Verification Checklist

- [ ] Site loads at your domain
- [ ] SSL certificate active (https)
- [ ] Can create admin account
- [ ] Can log in as admin
- [ ] User registration works
- [ ] Email sending works (requires Resend setup)
- [ ] File uploads work
- [ ] Database operations work

---

## Troubleshooting

### Blank Page
- Check browser console (F12) for errors
- Verify `.htaccess` exists in `public_html`
- Ensure all files from `dist` were uploaded

### API Connection Errors
- Verify Supabase URL is correct (no trailing slash)
- Check anon key is the **public/anon** key
- Verify CORS in Supabase includes your domain

### 404 on Page Refresh
- Ensure `.htaccess` file is properly configured
- Check mod_rewrite is enabled on Hostinger

### Edge Functions Not Working
```bash
# Check logs
supabase functions logs FUNCTION_NAME

# Verify secrets
supabase secrets list

# Redeploy
supabase functions deploy
```

---

## Cost Comparison

| Service | Lovable Cloud | Self-Hosted |
|---------|---------------|-------------|
| Lovable | Included | N/A |
| Supabase | Included | Free tier or $25/mo |
| Hostinger | N/A | $3-10/mo |
| **Total** | Lovable subscription | $3-35/mo |

---

## Quick Reference

### Supabase CLI Commands
```bash
supabase login
supabase link --project-ref PROJECT_ID
supabase functions deploy
supabase functions logs FUNCTION_NAME
supabase secrets set KEY=VALUE
supabase secrets list
```

### Build Commands
```bash
npm install
npm run build
npm run preview  # Test locally
```

### Important URLs
- Supabase Dashboard: `https://supabase.com/dashboard/project/YOUR_PROJECT_ID`
- Hostinger hPanel: `https://hpanel.hostinger.com`
- Your Site: `https://yourdomain.com`

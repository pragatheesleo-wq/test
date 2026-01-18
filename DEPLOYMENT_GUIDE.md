# 🚀 Complete Deployment Guide

## Table of Contents
1. [GitHub Setup](#1-github-setup)
2. [Supabase Setup](#2-supabase-setup)
3. [Resend Email Setup](#3-resend-email-setup)
4. [Hostinger Setup](#4-hostinger-setup)
5. [Deployment Checklists](#5-deployment-checklists)

---

## 1. GitHub Setup

### Step 1.1: Create GitHub Account (if needed)
- [ ] Go to [github.com](https://github.com)
- [ ] Click "Sign up"
- [ ] Complete registration with email verification

### Step 1.2: Create New Repository
- [ ] Click "+" icon → "New repository"
- [ ] Repository name: `your-project-name`
- [ ] Set to **Private** (for confidential projects)
- [ ] Do NOT initialize with README (we have code already)
- [ ] Click "Create repository"

### Step 1.3: Push Your Code
```bash
# In your project folder
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
git push -u origin main
```

### Step 1.4: Remove Personal Traces (Important!)
```bash
# Search for personal info before pushing
grep -ri "your@email.com" --include="*.ts" --include="*.tsx" --include="*.json"
grep -ri "your-name" --include="*.ts" --include="*.tsx" --include="*.md"

# Remove Git history if it contains sensitive info
rm -rf .git
git init
git add .
git commit -m "Fresh start"
```

### ✅ GitHub Checklist
- [ ] Repository created and set to Private
- [ ] All code pushed successfully
- [ ] No personal emails/names in code
- [ ] .env file is in .gitignore (never push secrets!)

---

## 2. Supabase Setup

### Step 2.1: Create Supabase Account
- [ ] Go to [supabase.com](https://supabase.com)
- [ ] Click "Start your project"
- [ ] Sign up with GitHub (recommended) or email

### Step 2.2: Create New Project
- [ ] Click "New Project"
- [ ] Select your organization
- [ ] Project name: `your-project-name`
- [ ] Database password: **Save this securely!**
- [ ] Region: Choose closest to your users
- [ ] Click "Create new project"
- [ ] Wait 2-3 minutes for setup

### Step 2.3: Get API Credentials
- [ ] Go to **Settings** → **API**
- [ ] Copy and save:
  - `Project URL` (e.g., https://xxxxx.supabase.co)
  - `anon public` key
  - `service_role` key (keep secret!)

### Step 2.4: Import Database Schema
- [ ] Go to **SQL Editor**
- [ ] Click "New query"
- [ ] Copy entire contents of `DATABASE_SCHEMA.sql`
- [ ] Paste and click "Run"
- [ ] Verify no errors

### Step 2.5: Create Auth Trigger
```sql
-- Run this in SQL Editor
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();
```

### Step 2.6: Create Storage Buckets
- [ ] Go to **Storage** → **New bucket**
- [ ] Create these buckets:

| Bucket Name | Public |
|-------------|--------|
| kyc-documents | ❌ No |
| branding | ✅ Yes |
| videos | ✅ Yes |
| payout-documents | ❌ No |
| payment-proofs | ❌ No |
| proof-of-work | ❌ No |
| product-media | ✅ Yes |

### Step 2.7: Configure Authentication
- [ ] Go to **Authentication** → **Providers**
- [ ] Enable **Email** provider
- [ ] Go to **Authentication** → **URL Configuration**
- [ ] Add your domain to **Redirect URLs**:
  - `https://yourdomain.com`
  - `https://yourdomain.com/auth`
  - `https://yourdomain.com/login`

### Step 2.8: Edge Functions Secrets
- [ ] Go to **Settings** → **Edge Functions**
- [ ] Add secrets:
  - `RESEND_API_KEY` - Your Resend API key
  - `OPENAI_API_KEY` - If using AI features

### ✅ Supabase Checklist
- [ ] Project created
- [ ] Database schema imported
- [ ] Auth trigger created
- [ ] All 7 storage buckets created
- [ ] Email provider enabled
- [ ] Redirect URLs configured
- [ ] Edge function secrets added
- [ ] API keys saved securely

---

## 3. Resend Email Setup

### Step 3.1: Create Resend Account
- [ ] Go to [resend.com](https://resend.com)
- [ ] Click "Get Started"
- [ ] Sign up with email or GitHub

### Step 3.2: Verify Your Domain
- [ ] Go to **Domains** → **Add Domain**
- [ ] Enter your domain (e.g., `yourdomain.com`)
- [ ] You'll get DNS records to add

### Step 3.3: Add DNS Records in Hostinger
- [ ] Log into Hostinger → **Domains** → **DNS Zone**
- [ ] Add the records Resend provides:

| Type | Name | Value |
|------|------|-------|
| TXT | @ | resend-verification=xxxxx |
| TXT | resend._domainkey | p=MIGfMA0... |
| MX | send | feedback-smtp.us-east-1.amazonses.com |

- [ ] Wait for verification (can take up to 48 hours)

### Step 3.4: Get API Key
- [ ] Go to **API Keys** → **Create API Key**
- [ ] Name: `Production`
- [ ] Permission: **Sending access**
- [ ] Copy the key (starts with `re_`)
- [ ] **Save it securely - shown only once!**

### Step 3.5: Configure Sender Email
- [ ] In your app admin settings, set sender email to:
  - `noreply@yourdomain.com` or
  - `support@yourdomain.com`

### ✅ Resend Checklist
- [ ] Account created
- [ ] Domain added
- [ ] DNS records added in Hostinger
- [ ] Domain verified (green checkmark)
- [ ] API key generated and saved
- [ ] Sender email configured in app

---

## 4. Hostinger Setup

### Step 4.1: Purchase Hosting
- [ ] Go to [hostinger.com](https://hostinger.com)
- [ ] Choose plan:
  - **Premium Web Hosting** ($2.99/mo) - Good for most sites
  - **Business Web Hosting** ($3.99/mo) - More resources
  - **Cloud Hosting** ($9.99/mo) - Best performance
- [ ] Complete purchase

### Step 4.2: Connect Domain
#### Option A: Buy domain from Hostinger
- [ ] During checkout, purchase domain
- [ ] It auto-connects

#### Option B: Use existing domain
- [ ] Go to **Domains** → **Add existing domain**
- [ ] Update nameservers at your registrar:
  - `ns1.hostinger.com`
  - `ns2.hostinger.com`

### Step 4.3: Build Your Project
```bash
# In your project folder
npm install
npm run build

# This creates a 'dist' folder with production files
```

### Step 4.4: Upload Files to Hostinger

#### Method A: File Manager (Easiest)
- [ ] Log into Hostinger → **Hosting** → **Manage**
- [ ] Click **File Manager**
- [ ] Navigate to `public_html`
- [ ] Delete default files (index.html, etc.)
- [ ] Click **Upload** → Select all files from `dist` folder
- [ ] Upload the `.htaccess` file too

#### Method B: FTP Upload
- [ ] Get FTP credentials from **Hosting** → **FTP Accounts**
- [ ] Use FileZilla or similar FTP client
- [ ] Connect and upload `dist` folder contents to `public_html`

#### Method C: Git Deployment (Advanced)
- [ ] Go to **Advanced** → **Git**
- [ ] Connect your GitHub repository
- [ ] Set deployment branch: `main`
- [ ] Set public directory: `dist`

### Step 4.5: Create .htaccess File
Create this file in `public_html`:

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
  
  # Handle React Router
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

### Step 4.6: Enable SSL Certificate
- [ ] Go to **Hosting** → **SSL**
- [ ] Click **Install** for free Let's Encrypt SSL
- [ ] Enable **Force HTTPS**

### Step 4.7: Setup Hostinger Email (Optional)
- [ ] Go to **Emails** → **Email Accounts**
- [ ] Create email: `support@yourdomain.com`
- [ ] Configure in your app's admin settings

### ✅ Hostinger Checklist
- [ ] Hosting plan purchased
- [ ] Domain connected
- [ ] Project built (`npm run build`)
- [ ] Files uploaded to `public_html`
- [ ] .htaccess file created
- [ ] SSL certificate installed
- [ ] Force HTTPS enabled
- [ ] Email accounts created (optional)

---

## 5. Deployment Checklists

### 🔧 Pre-Deployment Checklist
- [ ] Remove all console.log statements
- [ ] Remove test/dummy data
- [ ] Update environment variables
- [ ] Check all API keys are production keys
- [ ] Remove any hardcoded test emails/credentials
- [ ] Test build locally: `npm run build && npm run preview`

### 🔐 Security Checklist
- [ ] .env file not in repository
- [ ] No API keys in frontend code
- [ ] All passwords are strong
- [ ] RLS policies reviewed
- [ ] Admin access restricted
- [ ] HTTPS enabled

### 🌐 Post-Deployment Checklist
- [ ] Website loads without errors
- [ ] All pages navigate correctly
- [ ] User registration works
- [ ] Admin login works
- [ ] Email sending works
- [ ] File uploads work
- [ ] Payment features work
- [ ] Mobile responsive

### 🚨 Troubleshooting

#### Blank Page After Deployment
- Check .htaccess is uploaded
- Check browser console for errors
- Verify all files uploaded to public_html

#### API Errors
- Check Supabase URL is correct
- Verify API keys in environment
- Check CORS settings in Supabase

#### Email Not Sending
- Verify Resend domain is verified
- Check API key is correct
- Check sender email matches verified domain

#### Authentication Issues
- Add domain to Supabase redirect URLs
- Check email provider is enabled
- Verify auth trigger exists

---

## 📞 Quick Reference

### Important URLs to Bookmark
- GitHub: `https://github.com/YOUR_USERNAME/YOUR_REPO`
- Supabase: `https://app.supabase.com/project/YOUR_PROJECT_ID`
- Resend: `https://resend.com/overview`
- Hostinger: `https://hpanel.hostinger.com`
- Your Site: `https://yourdomain.com`

### Environment Variables Template
```env
VITE_SUPABASE_URL=https://xxxxx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=eyJhbGci...
```

### Support Contacts
- Hostinger: Live chat in dashboard
- Supabase: Discord community
- Resend: support@resend.com

# Complete VPS Self-Hosting Guide

This guide covers hosting both the Afflux frontend AND self-hosted Supabase on a Hostinger VPS.

## Prerequisites

- **Hostinger VPS Plan**: Minimum 4GB RAM, 2 vCPUs (KVM2 or higher recommended)
- **Domain**: A domain pointed to your VPS IP
- **OS**: Ubuntu 22.04 LTS (recommended)

---

## Part 1: VPS Initial Setup

### 1.1 Connect to Your VPS

```bash
ssh root@your-vps-ip
```

### 1.2 Update System & Install Dependencies

```bash
# Update packages
apt update && apt upgrade -y

# Install essential tools
apt install -y curl wget git unzip nginx certbot python3-certbot-nginx ufw

# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sh get-docker.sh

# Install Docker Compose
apt install -y docker-compose-plugin

# Verify installations
docker --version
docker compose version
```

### 1.3 Configure Firewall

```bash
ufw allow OpenSSH
ufw allow 80
ufw allow 443
ufw allow 8000   # Supabase Kong API Gateway
ufw allow 5432   # PostgreSQL (optional, for external access)
ufw enable
```

### 1.4 Install Node.js

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
node --version
npm --version
```

---

## Part 2: Self-Host Supabase on VPS

### 2.1 Clone Supabase Docker

```bash
cd /opt
git clone --depth 1 https://github.com/supabase/supabase
cd supabase/docker
```

### 2.2 Configure Environment

```bash
# Copy example env
cp .env.example .env

# Generate secure passwords/keys
openssl rand -base64 32  # For JWT_SECRET
openssl rand -base64 32  # For POSTGRES_PASSWORD
openssl rand -base64 32  # For DASHBOARD_PASSWORD
```

### 2.3 Edit .env File

```bash
nano .env
```

**Critical settings to change:**

```env
############
# Secrets
############
POSTGRES_PASSWORD=your-super-secure-postgres-password
JWT_SECRET=your-super-secure-jwt-secret-min-32-chars
ANON_KEY=generate-using-jwt-tool
SERVICE_ROLE_KEY=generate-using-jwt-tool

############
# API Settings
############
SITE_URL=https://yourdomain.com
API_EXTERNAL_URL=https://api.yourdomain.com

############
# Studio (Dashboard)
############
STUDIO_DEFAULT_ORGANIZATION=Afflux
STUDIO_DEFAULT_PROJECT=afflux-production
DASHBOARD_USERNAME=admin
DASHBOARD_PASSWORD=your-secure-dashboard-password

############
# SMTP (for auth emails)
############
SMTP_ADMIN_EMAIL=admin@yourdomain.com
SMTP_HOST=smtp.your-email-provider.com
SMTP_PORT=587
SMTP_USER=your-smtp-username
SMTP_PASS=your-smtp-password
SMTP_SENDER_NAME=Afflux
```

### 2.4 Generate JWT Keys

Use the Supabase JWT generator or this Node.js script:

```bash
# Install JWT tool
npm install -g jsonwebtoken

# Create key generator script
cat > /opt/generate-keys.js << 'EOF'
const jwt = require('jsonwebtoken');

const JWT_SECRET = process.argv[2] || 'your-jwt-secret-min-32-chars';

const anon = jwt.sign(
  {
    role: 'anon',
    iss: 'supabase',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (10 * 365 * 24 * 60 * 60) // 10 years
  },
  JWT_SECRET
);

const service = jwt.sign(
  {
    role: 'service_role',
    iss: 'supabase',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + (10 * 365 * 24 * 60 * 60) // 10 years
  },
  JWT_SECRET
);

console.log('ANON_KEY:', anon);
console.log('SERVICE_ROLE_KEY:', service);
EOF

node /opt/generate-keys.js "your-jwt-secret"
```

### 2.5 Start Supabase

```bash
cd /opt/supabase/docker
docker compose up -d

# Check status
docker compose ps

# View logs
docker compose logs -f
```

### 2.6 Import Database Schema

```bash
# Copy your schema file to VPS
scp database_schema.sql root@your-vps-ip:/opt/

# Connect to PostgreSQL and import
docker exec -i supabase-db psql -U postgres -d postgres < /opt/database_schema.sql
```

Or use the Supabase Studio (accessible at `http://your-vps-ip:3000` by default).

---

## Part 3: Deploy Frontend App

### 3.1 Clone Your Project

```bash
cd /var/www
git clone https://github.com/yourusername/afflux.git
cd afflux
npm install
```

### 3.2 Configure Environment Variables

```bash
nano .env
```

```env
VITE_SUPABASE_URL=https://api.yourdomain.com
VITE_SUPABASE_PUBLISHABLE_KEY=your-anon-key-from-step-2.4
```

### 3.3 Build for Production

```bash
npm run build
```

This creates a `dist` folder with static files.

### 3.4 Configure Nginx

```bash
nano /etc/nginx/sites-available/afflux
```

```nginx
# Main App
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;
    root /var/www/afflux/dist;
    index index.html;

    # Gzip compression
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;

    # Security headers
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-XSS-Protection "1; mode=block" always;

    # SPA routing
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Cache static assets
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2)$ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}

# Supabase API Proxy
server {
    listen 80;
    server_name api.yourdomain.com;

    location / {
        proxy_pass http://localhost:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}

# Supabase Studio (Optional - for admin access)
server {
    listen 80;
    server_name studio.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        
        # Basic auth for studio protection
        auth_basic "Supabase Studio";
        auth_basic_user_file /etc/nginx/.htpasswd;
    }
}
```

### 3.5 Enable Site & SSL

```bash
# Enable site
ln -s /etc/nginx/sites-available/afflux /etc/nginx/sites-enabled/

# Test config
nginx -t

# Restart nginx
systemctl restart nginx

# Install SSL certificates
certbot --nginx -d yourdomain.com -d www.yourdomain.com -d api.yourdomain.com -d studio.yourdomain.com

# Auto-renewal
certbot renew --dry-run
```

### 3.6 Protect Supabase Studio

```bash
# Create password file
htpasswd -c /etc/nginx/.htpasswd admin
# Enter password when prompted

# Restart nginx
systemctl restart nginx
```

---

## Part 4: Deploy Edge Functions

### 4.1 Install Supabase CLI

```bash
npm install -g supabase
```

### 4.2 Configure Functions

```bash
cd /var/www/afflux

# Login to your self-hosted Supabase
# Note: For self-hosted, you'll deploy functions directly to Docker

# Copy functions to Supabase container
docker cp supabase/functions/. supabase-edge-functions:/home/deno/functions/
```

### 4.3 Alternative: Run Edge Functions with Deno

For self-hosted Supabase, you can run edge functions using Deno Deploy or a Deno server:

```bash
# Install Deno
curl -fsSL https://deno.land/install.sh | sh

# Add to PATH
echo 'export DENO_INSTALL="/root/.deno"' >> ~/.bashrc
echo 'export PATH="$DENO_INSTALL/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc

# Create systemd service for edge functions
cat > /etc/systemd/system/afflux-functions.service << 'EOF'
[Unit]
Description=Afflux Edge Functions
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/var/www/afflux
ExecStart=/root/.deno/bin/deno run --allow-net --allow-env --allow-read supabase/functions/main.ts
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF

systemctl enable afflux-functions
systemctl start afflux-functions
```

---

## Part 5: DNS Configuration

### 5.1 Add DNS Records (at your domain registrar)

| Type | Name | Value | TTL |
|------|------|-------|-----|
| A | @ | your-vps-ip | 3600 |
| A | www | your-vps-ip | 3600 |
| A | api | your-vps-ip | 3600 |
| A | studio | your-vps-ip | 3600 |

---

## Part 6: Maintenance & Monitoring

### 6.1 Backup Database

```bash
# Create backup script
cat > /opt/backup-db.sh << 'EOF'
#!/bin/bash
BACKUP_DIR="/opt/backups"
DATE=$(date +%Y%m%d_%H%M%S)
mkdir -p $BACKUP_DIR
docker exec supabase-db pg_dump -U postgres postgres > $BACKUP_DIR/afflux_$DATE.sql
# Keep only last 7 days
find $BACKUP_DIR -name "*.sql" -mtime +7 -delete
EOF

chmod +x /opt/backup-db.sh

# Add to crontab (daily at 2 AM)
(crontab -l 2>/dev/null; echo "0 2 * * * /opt/backup-db.sh") | crontab -
```

### 6.2 Monitor Services

```bash
# Check all services
docker compose -f /opt/supabase/docker/docker-compose.yml ps
systemctl status nginx

# View logs
docker compose -f /opt/supabase/docker/docker-compose.yml logs -f

# Monitor resources
htop
```

### 6.3 Update Application

```bash
# Pull latest code
cd /var/www/afflux
git pull origin main

# Rebuild
npm install
npm run build

# No nginx restart needed for static files
```

### 6.4 Update Supabase

```bash
cd /opt/supabase/docker
git pull origin master
docker compose pull
docker compose up -d
```

---

## Part 7: Troubleshooting

### Common Issues

**1. Supabase containers not starting**
```bash
docker compose logs supabase-kong
docker compose logs supabase-auth
```

**2. Database connection errors**
- Check POSTGRES_PASSWORD in .env matches
- Verify port 5432 is accessible within Docker network

**3. Auth not working**
- Verify JWT_SECRET is at least 32 characters
- Check ANON_KEY and SERVICE_ROLE_KEY are generated correctly

**4. CORS errors**
- Update Kong configuration in `docker/volumes/api/kong.yml`
- Add your domain to allowed origins

**5. Email not sending**
- Verify SMTP settings in .env
- Check auth container logs: `docker compose logs supabase-auth`

---

## Part 8: Security Checklist

- [ ] Changed all default passwords
- [ ] Enabled UFW firewall
- [ ] SSL certificates installed
- [ ] Supabase Studio protected with auth
- [ ] Database backups configured
- [ ] Regular security updates scheduled
- [ ] Fail2ban installed for brute force protection

```bash
# Install fail2ban
apt install fail2ban -y
systemctl enable fail2ban
systemctl start fail2ban
```

---

## Quick Reference

| Service | URL | Port |
|---------|-----|------|
| Frontend | https://yourdomain.com | 443 |
| Supabase API | https://api.yourdomain.com | 8000 (proxied) |
| Supabase Studio | https://studio.yourdomain.com | 3000 (proxied) |
| PostgreSQL | internal | 5432 |

---

## Cost Estimate

| Item | Monthly Cost |
|------|--------------|
| Hostinger VPS KVM2 (4GB RAM) | ~$10-15 |
| Domain | ~$1 (annual/12) |
| **Total** | **~$11-16/month** |

This is significantly cheaper than using Supabase Cloud + separate hosting!

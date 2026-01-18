# Complete Prompt to Rebuild Afflux Platform

Copy and paste the entire prompt below into a new Lovable project to rebuild this application with 100% functional parity:

---

## PROMPT START

Build a complete **Afflux Affiliate Marketing Platform** - a comprehensive e-commerce affiliate system where users can create their own storefronts, sell products, and earn commissions. This is a full-stack application with admin and user dashboards. **CRITICAL: Implement EVERY feature exactly as described - no simplifications, no shortcuts, no re-interpretations.**

### Tech Stack
- React 18 with TypeScript
- Vite build system
- Tailwind CSS with custom design system (multiple themes)
- Shadcn/UI components
- Supabase for backend (database, auth, storage, edge functions)
- React Query for data fetching
- React Router for navigation
- Zod for validation
- Recharts for analytics charts
- date-fns for date formatting
- jsPDF for PDF exports
- Framer Motion for animations
- next-themes for theme management

---

## DESIGN SYSTEM

### Theme System (6 Themes)
Implement a complete multi-theme system with theme selector:

**1. Light Theme (Default)**
```css
--background: 220 20% 97%;
--foreground: 222 47% 11%;
--primary: 222 47% 11%;        /* Deep navy */
--accent: 38 92% 50%;          /* Warm amber */
--sidebar-background: 222 47% 11%;
```

**2. Dark Theme**
```css
--background: 222 47% 6%;
--foreground: 210 40% 98%;
--primary: 210 40% 98%;
--accent: 38 92% 50%;
--sidebar-background: 222 47% 6%;
```

**3. Trading Theme (Dark with Amber/Gold)**
```css
--background: 220 15% 5%;
--foreground: 45 10% 95%;
--primary: 45 80% 50%;         /* Gold */
--accent: 38 70% 55%;
--trading-green: 142 71% 45%;
--trading-red: 0 72% 55%;
```

**4. Blue Theme**
```css
--background: 210 40% 96%;
--primary: 217 91% 60%;        /* Bright blue */
--accent: 199 89% 48%;         /* Cyan */
--sidebar-background: 217 91% 55%;
```

**5. Green Theme**
```css
--background: 140 30% 96%;
--primary: 142 71% 45%;        /* Emerald */
--accent: 160 84% 39%;         /* Teal */
--sidebar-background: 142 71% 40%;
```

**6. Purple Theme**
```css
--background: 270 30% 97%;
--primary: 262 83% 58%;        /* Violet */
--accent: 280 85% 55%;         /* Magenta */
--sidebar-background: 262 83% 52%;
```

### Status Colors (Consistent Across Themes)
```css
--status-pending: 38 92% 50%;     /* Amber */
--status-paid: 217 91% 60%;       /* Blue */
--status-processing: 262 83% 58%; /* Purple */
--status-completed: 142 71% 45%;  /* Green */
--status-cancelled: 0 84% 60%;    /* Red */
```

### Typography
- **Font**: "Plus Jakarta Sans" from Google Fonts
- Weights: 300-800
- Font-smoothing: antialiased

### Design Components
- Glass-morphism cards: `bg-card/80 backdrop-blur-xl border border-border/50 shadow-lg`
- Gradient text: `bg-clip-text text-transparent` with accent gradient
- Status badges with semantic colors
- Custom shadows (sm, md, lg, xl)
- Animations: fade-in, slide-up, slide-in-right, scale-in
- Glow effects on hover
- Mesh gradients for hero sections
- Full dark mode support

---

## DATABASE SCHEMA

### Enums
```sql
CREATE TYPE app_role AS ENUM ('admin', 'user');
CREATE TYPE kyc_status AS ENUM ('not_submitted', 'submitted', 'approved', 'rejected');
CREATE TYPE order_status AS ENUM ('pending_payment', 'paid_by_user', 'processing', 'completed', 'cancelled');
CREATE TYPE user_level AS ENUM ('bronze', 'silver', 'gold', 'platinum', 'diamond');
CREATE TYPE user_status AS ENUM ('pending', 'approved', 'rejected', 'suspended');
CREATE TYPE chat_session_status AS ENUM ('active', 'waiting', 'closed');
```

### Tables (Complete List - 26 Tables)

1. **profiles** - User profile data
   - id (uuid, PK)
   - user_id (uuid, unique, references auth.users)
   - name, email (text)
   - user_status (user_status enum, default 'pending')
   - user_level (user_level enum, default 'bronze')
   - wallet_balance (numeric, default 0)
   - commission_override (numeric, nullable)
   - storefront_name, storefront_slug (text, unique), storefront_banner (text with default)
   - saved_payment_details (jsonb)
   - last_login_at (timestamp)
   - last_ip_address (text)
   - profile_image_url (text)
   - is_active (boolean, default true)
   - created_at, updated_at (timestamps)

2. **user_roles** - Role-based access control (CRITICAL: separate from profiles)
   - id (uuid, PK)
   - user_id (uuid, unique)
   - role (app_role enum)
   - created_at (timestamp)

3. **user_preferences** - User theme preferences
   - id (uuid, PK)
   - user_id (uuid, unique)
   - theme (varchar, default 'light')
   - created_at, updated_at (timestamps)

4. **products** - Master product catalog (admin managed)
   - id (uuid, PK)
   - name (text)
   - sku (text, unique)
   - description (text)
   - base_price (numeric)
   - stock (integer, default 0)
   - category (text)
   - image_url (text)
   - is_active (boolean, default true)
   - created_at, updated_at (timestamps)

5. **product_media** - Multiple images/videos per product
   - id (uuid, PK)
   - product_id (uuid, FK to products)
   - url (text)
   - media_type (text: 'image' | 'video')
   - alt_text (text)
   - sort_order (integer)
   - created_at, updated_at (timestamps)

6. **product_reviews** - Customer product reviews
   - id (uuid, PK)
   - product_id (uuid, FK)
   - storefront_product_id (uuid, FK, nullable)
   - customer_name, customer_email (text)
   - rating (integer, 1-5)
   - review_text (text)
   - is_verified_purchase (boolean, default false)
   - is_approved (boolean, default false)
   - created_at, updated_at (timestamps)

7. **storefront_products** - User's storefront product listings
   - id (uuid, PK)
   - user_id (uuid)
   - product_id (uuid, FK to products)
   - selling_price (numeric)
   - custom_description (text)
   - is_active (boolean, default true)
   - created_at, updated_at (timestamps)
   - UNIQUE(product_id, user_id)

8. **orders** - Order management
   - id (uuid, PK)
   - order_number (text, auto-generated: ORD-XXXXXX)
   - storefront_product_id (uuid, FK)
   - affiliate_user_id (uuid)
   - customer_name, customer_email, customer_phone, customer_address (text)
   - quantity (integer, default 1)
   - selling_price, base_price (numeric)
   - status (order_status enum, default 'pending_payment')
   - payment_link (text)
   - payment_link_clicked_at, payment_link_updated_at (timestamp)
   - payment_link_updated_by (uuid)
   - payment_proof_url (text)
   - paid_at, completed_at (timestamp)
   - created_at, updated_at (timestamps)

9. **order_status_history** - Order status change tracking
   - id (uuid, PK)
   - order_id (uuid, FK)
   - old_status, new_status (text)
   - notes (text)
   - changed_by (uuid)
   - changed_by_type (text: 'user' | 'admin' | 'system')
   - created_at (timestamp)

10. **wallet_transactions** - Commission and transaction tracking
    - id (uuid, PK)
    - user_id (uuid)
    - order_id (uuid, FK, nullable)
    - amount (numeric)
    - type (text: 'commission', 'payout', 'adjustment', 'order_value', 'credit', 'debit')
    - description (text)
    - created_at (timestamp)

11. **payout_requests** - Withdrawal requests
    - id (uuid, PK)
    - user_id (uuid)
    - amount (numeric)
    - payment_method (text, default 'bank_transfer')
    - payment_details (jsonb)
    - status (text: 'pending', 'approved', 'rejected', 'processing', 'completed')
    - admin_notes (text)
    - processed_at (timestamp)
    - processed_by (uuid)
    - created_at, updated_at (timestamps)

12. **payout_status_history** - Payout status change tracking
    - id (uuid, PK)
    - payout_id (uuid, FK to payout_requests)
    - old_status, new_status (text)
    - notes (text)
    - changed_by (uuid)
    - created_at (timestamp)

13. **kyc_submissions** - Identity verification
    - id (uuid, PK)
    - user_id (uuid, unique)
    - first_name, last_name (text)
    - date_of_birth (date)
    - mobile_number (text) - Mandatory field
    - aadhaar_number (text, 12 digits)
    - pan_number (text, format: ABCDE1234F)
    - aadhaar_front_url, aadhaar_back_url, pan_document_url (text)
    - face_image_url (text)
    - bank_statement_url (text, optional)
    - status (kyc_status enum, default 'submitted')
    - rejection_reason (text)
    - reviewed_by (uuid), reviewed_at (timestamp)
    - submitted_at, created_at, updated_at (timestamps)

14. **chat_messages** - Support chat system
    - id (uuid, PK)
    - user_id (uuid)
    - message (text)
    - sender_role (text: 'user', 'admin')
    - is_read (boolean, default false)
    - created_at (timestamp)

15. **chat_sessions** - Chat session management
    - id (uuid, PK)
    - user_id (uuid)
    - assigned_agent_id (uuid, nullable)
    - previous_agent_id (uuid, nullable)
    - status (chat_session_status enum, default 'active')
    - reassignment_count (integer, default 0)
    - grace_period_expires_at (timestamp, nullable)
    - user_left_at (timestamp, nullable)
    - last_user_activity_at (timestamp)
    - created_at, updated_at (timestamps)

16. **chat_reassignment_logs** - Chat reassignment tracking
    - id (uuid, PK)
    - chat_session_id (uuid, FK)
    - user_id (uuid)
    - previous_agent_id, new_agent_id (uuid, nullable)
    - trigger_reason (text)
    - metadata (jsonb)
    - created_at (timestamp)

17. **chat_ratings** - Chat support feedback
    - id (uuid, PK)
    - user_id (uuid)
    - rating (integer, 1-5)
    - feedback (text)
    - created_at (timestamp)

18. **chat_customer_names** - Anonymous names for chat privacy
    - id (uuid, PK)
    - user_id (uuid, unique)
    - indian_name_id (uuid, FK to indian_names)
    - assigned_at (timestamp)

19. **indian_names** - Pool of anonymous names
    - id (uuid, PK)
    - name (text, unique)
    - is_active (boolean, default true)
    - created_by (uuid)
    - created_at (timestamp)

20. **order_chat_messages** - Order-specific chat (customer-affiliate-admin)
    - id (uuid, PK)
    - order_id (uuid, FK to orders)
    - message (text)
    - sender_type (text: 'customer', 'user', 'admin')
    - sender_user_id (uuid, nullable)
    - admin_id (uuid, nullable)
    - is_read (boolean, default false)
    - created_at (timestamp)

21. **order_chat_quick_replies** - Admin quick reply templates
    - id (uuid, PK)
    - title, message (text)
    - category (text)
    - sort_order (integer)
    - is_active (boolean, default true)
    - created_by (uuid)
    - created_at, updated_at (timestamps)

22. **order_chat_audit_logs** - Order chat moderation logs
    - id (uuid, PK)
    - order_id (uuid, FK)
    - admin_id (uuid)
    - message_id (uuid, FK, nullable)
    - action (text)
    - metadata (jsonb)
    - created_at (timestamp)

23. **order_customer_names** - Anonymous names for order customers
    - id (uuid, PK)
    - order_id (uuid, FK, unique)
    - indian_name_id (uuid, FK)
    - assigned_at (timestamp)

24. **platform_settings** - Dynamic configuration
    - id (uuid, PK)
    - key (text, unique)
    - value (text)
    - description (text)
    - created_at, updated_at (timestamps)
    
    **Required Settings Keys:**
    - platform_name, platform_logo
    - commission_rate (default percentage)
    - min_payout_amount
    - auto_user_approval (boolean)
    - auto_credit_on_complete (boolean)
    - faq_items (JSON array)
    - promo_video_url
    - level_commissions (JSON: bronze/silver/gold/platinum/diamond rates)
    - selling_percentage_min, selling_percentage_max
    - payment_gateway_enabled
    - razorpay_key_id
    - notification_sound_enabled
    - support_available
    - crypto_wallets (JSON array)
    - usd_wallet_enabled
    - usd_wallet_address, usd_wallet_network
    - payout_methods_enabled (JSON)
    - landing_show_features, landing_show_how_it_works, landing_show_testimonials

25. **audit_logs** - Admin action tracking
    - id (uuid, PK)
    - action_type (text)
    - entity_type (text)
    - entity_id (uuid)
    - user_id, admin_id (uuid)
    - old_value, new_value (jsonb)
    - reason (text)
    - metadata (jsonb)
    - created_at (timestamp)

26. **ip_logs** - User IP address tracking
    - id (uuid, PK)
    - user_id (uuid)
    - ip_address (text)
    - action_type (text: 'login', 'logout', 'order_created', 'payout_request', etc.)
    - city, region, country (text)
    - created_at (timestamp)

27. **otp_verifications** - Mobile OTP verification
    - id (uuid, PK)
    - user_id (uuid)
    - mobile_number (text)
    - otp_code (text)
    - purpose (text, default 'kyc_mobile')
    - attempts (integer, default 0)
    - is_verified (boolean, default false)
    - expires_at (timestamp)
    - created_at (timestamp)

28. **force_logout_events** - Force user logout
    - id (uuid, PK)
    - user_id (uuid)
    - reason (text)
    - triggered_by (uuid)
    - created_at (timestamp)

29. **crypto_payments** - Cryptocurrency payment tracking
    - id (uuid, PK)
    - user_id (uuid)
    - order_id (uuid, FK, nullable)
    - wallet_name (text)
    - wallet_address (text)
    - amount (numeric)
    - currency_symbol (text, default '$')
    - transaction_hash (text, nullable)
    - status (text: 'pending', 'verified', 'rejected')
    - admin_notes (text, nullable)
    - verified_at (timestamp, nullable)
    - verified_by (uuid, nullable)
    - created_at, updated_at (timestamps)

30. **support_agent_presence** - Admin online status
    - id (uuid, PK)
    - user_id (uuid)
    - is_online (boolean, default false)
    - active_chat_count (integer, default 0)
    - last_seen_at (timestamp)
    - created_at, updated_at (timestamps)

### Storage Buckets
- **kyc-documents** (private) - KYC verification files with RLS
- **branding** (public) - Platform logos, banners
- **videos** (public) - Promo videos
- **payout-documents** (private) - Payout proof documents
- **payment-proofs** (private) - User payment screenshots with RLS:
  - Users can upload to their own folder (user_id/*)
  - Users can view their own files
  - Admins can view and delete all files

---

## ROW LEVEL SECURITY (RLS)

Implement comprehensive RLS policies:
- Users can only view/edit their own data
- Admins can view/manage all data
- Public storefront products visible only for approved, active users
- Customer data masking for affiliates (only admins see full details)
- Protected fields trigger prevents users modifying wallet_balance, user_status, commission_override, is_active
- Public read access to non-sensitive platform_settings

### Critical Security Function
```sql
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;
```

---

## DATABASE FUNCTIONS

1. **handle_new_user()** - Trigger on auth.users insert
   - Create profile with pending/approved status based on auto_user_approval setting
   - Assign 'user' role automatically

2. **generate_order_number()** - Trigger on orders insert
   - Generate ORD-XXXXXX format with random 6-digit number

3. **get_affiliate_orders_masked()** - Security definer function
   - Return orders with masked customer data for affiliates
   - Full data for admins
   - Mask format: "J*** S***" for names, "j***@email.com" for emails, "***-***-1234" for phones

4. **get_public_storefront_profile(slug)** - Security definer
   - Public access to storefront info without auth

5. **protect_profile_fields()** - Trigger on profiles update
   - Prevent users from modifying: wallet_balance, user_status, commission_override, is_active
   - Admins can modify all fields

6. **validate_kyc_submission()** - Trigger
   - Validate Aadhaar (exactly 12 digits)
   - Validate PAN format (5 letters, 4 digits, 1 letter)
   - Validate date of birth

7. **get_user_commission_rate(user_id)** - Get commission rate
   - Check override first, then level-based, then default

8. **credit_wallet_on_order_completed()** - Trigger on orders update
   - Auto-credit wallet when order status changes to 'completed'
   - Only if auto_credit_on_complete setting is enabled
   - Idempotent (prevents double-crediting)

9. **create_audit_log()** - Create audit log entries

10. **is_user_approved(user_id)** - Check if user is approved
11. **is_kyc_approved(user_id)** - Check if KYC is approved
12. **get_kyc_status(user_id)** - Get current KYC status
13. **get_user_role(user_id)** - Get user's role
14. **update_updated_at_column()** - Trigger for auto-updating updated_at

---

## FEATURES BY SECTION

### 1. PUBLIC PAGES

**Landing Page (/)**
- Hero section with mesh gradient background
- Animated text with stagger delays
- Feature showcase cards (Create Store, Sell Products, Earn Commissions) with glow effects
- "How it Works" section with numbered steps and connectors
- FAQ accordion (content from platform_settings)
- Promo video modal player
- Testimonials carousel (optional, controlled by settings)
- Trusted brands section
- CTA buttons: "Get Started Free", "Sign In"
- Theme toggle in header
- Responsive mobile menu with hamburger
- Animated counter for stats

**Authentication (/auth)**
- Tab-based Login/Register forms
- Login: email, password, remember me checkbox
- Register: name, email, password with real-time strength indicator
  - Validation: length (8+), uppercase, lowercase, number, special char
  - Visual strength meter (weak/medium/strong/very strong)
- Forgot password dialog with email reset
- Form validation with Zod
- Auto-confirm email signups (no email verification required)
- Error handling with toast notifications
- Redirect to dashboard on success
- MFA verification dialog (if enabled)

**Setup Page (/setup)**
- First-time admin creation
- Check if admin exists via edge function, redirect if yes
- Create admin with name, email, password
- Auto-login after creation
- Clean UI with logo

**Public Storefront (/store/:slug)**
- Fetch store by slug using `get_public_storefront_profile` function
- Display store banner, name, affiliate info
- Product grid with images, prices, category badges
- Featured products carousel
- Product search and category filter
- Add to cart functionality (local state)
- Shopping cart sidebar/modal
- Product detail page with media gallery
- Product reviews display
- Shopify-style checkout form:
  - Customer name, email, phone, address
  - Order summary with quantity selector
- Order creation via edge function (no auth required)
- Order confirmation with tracking number display and copy button

**Product Page (/store/:slug/product/:productId)**
- Product media gallery with thumbnails
- Video support in gallery
- Product details and description
- Price display
- Add to cart button
- Related products section
- Customer reviews section

**Order Tracking (/track-order, /track)**
- Search form: order number + email
- Visual timeline showing order status progression
- Status icons and timestamps for each step
- Current status highlighted with animation
- Order details display
- No authentication required

### 2. USER DASHBOARD (/dashboard/*)

**Layout (DashboardLayout component)**
- Collapsible sidebar with navigation
- User profile display in sidebar header with avatar
- Wallet balance display with currency symbol
- User level badge (bronze/silver/gold/platinum/diamond)
- Navigation items with icons:
  - Dashboard, Products, Orders, Storefront, Payments, KYC, Support, Chat, AI Assistant, Help, Profile
- Mobile-responsive hamburger menu
- Theme selector dropdown
- Logout button with confirmation
- Notification indicators

**Dashboard Home (/dashboard)**
- Stats cards with icons: Total Orders, Pending, Completed, Wallet Balance
- Animated number counters
- Recent orders table (last 5) with status badges
- Quick action buttons: Add Product, View Storefront
- Earnings trend chart (Recharts area chart, 30 days)
- Order status pie chart
- Status alerts:
  - Pending approval banner (if user_status = 'pending')
  - KYC required banner (if not approved)
  - Disabled account banner
- Level milestone celebration with confetti (when level changes)
- Push notification opt-in prompt

**Products (/dashboard/products)**
- Two tabs: Available Products, My Storefront
- **Available Products:**
  - Grid of master products with images
  - Search by name
  - Category filter dropdown
  - Product cards with image, name, base price, stock indicator
  - "Add to Storefront" button opens price dialog
  - Set selling price with minimum markup validation
- **My Storefront:**
  - Grid of added products
  - Edit selling price
  - Edit custom description
  - Toggle active/inactive
  - Remove from storefront

**Orders (/dashboard/orders)**
- Filter tabs: All, Pending, Paid, Processing, Completed, Cancelled
- Search by order number
- Date range filter
- Orders table:
  - Order number (clickable), product name, customer (masked), status badge, date, amount
- Order details dialog:
  - Full order info
  - Customer details (masked: J*** S***, j***@email.com)
  - Status timeline with timestamps
  - Update payment link (if pending_payment)
  - Order chat section with messages
  - Payment proof viewer (if uploaded)
- Payment confirmation dialog:
  - Upload payment proof (image/PDF, max 10MB)
  - Image preview before submission
  - Confirm payment button
- Export orders to CSV
- Real-time order notifications

**Storefront Settings (/dashboard/storefront)**
- Edit storefront name
- Edit storefront slug (with real-time availability check)
- Upload custom banner image with cropper
- Preview storefront button (opens in new tab)
- Copy shareable link button with toast confirmation
- Banner preview
- Storefront URL display

**Payments (/dashboard/payments)**
- Wallet balance card (large display with currency)
- Add funds section:
  - Crypto payment options (from platform settings)
  - USD wallet payment option
  - Payment instructions display
- Transaction history table:
  - Date, type badge, description, amount (+/- with colors)
  - Pagination
  - Export to CSV button
- Request payout section (if wallet > min_payout_amount and KYC approved):
  - Amount input with max button
  - Payment method selector (UPI, Bank Transfer, PayPal, Crypto)
  - Payment details form (dynamic based on method)
  - IFSC validation for bank transfers
  - Submit request button
- Pending payout requests list with status
- Payout history with status badges
- Crypto payment history tab

**KYC Verification (/dashboard/kyc)**
- KYC status banner at top (submitted/approved/rejected with reason)
- Multi-step form:
  1. Personal Info: first name, last name, date of birth (date picker)
  2. Contact: mobile number (mandatory)
  3. ID Documents: Aadhaar number (12 digits), PAN number (format validation)
  4. Document Uploads:
     - Aadhaar front (camera capture or file upload)
     - Aadhaar back
     - PAN card
     - Face photo (camera capture required with overlay guide)
     - Bank statement (optional)
- Camera capture component with live preview and capture button
- File upload with drag-drop zone
- Validation on each step
- Progress indicator
- Submit and view status
- Resubmission for rejected applications with rejection reason display

**Support (/dashboard/support)**
- Support ticket view
- Ticket categories: General, Technical, Billing
- Ticket submission form
- Ticket history with status

**Chat (/dashboard/chat)**
- Real-time chat interface with admin
- Message history (scrollable with auto-scroll)
- Message input with send button
- Typing indicator (real-time)
- Unread message count badge
- Date separators between messages
- Message read receipts
- Support availability indicator (online/offline)
- Chat rating dialog (after conversation, 1-5 stars + feedback)
- Agent change notification banner

**AI Assistant (/dashboard/ai)**
- AI chatbot interface
- Streaming responses
- Context about Afflux platform
- Suggested questions
- Message history

**Help (/dashboard/help)**
- FAQ accordion (from platform settings)
- Contact support link
- Documentation links

**Profile (/dashboard/profile)**
- User profile card with avatar
- View/edit personal information (name, email)
- Upload profile image
- Change password dialog with strength indicator
- MFA settings (enable/disable 2FA)
- Login activity log (IP, location, time)
- Account status display
- User level display with progress to next level
- Saved payment details management
- Theme preference selector

### 3. ADMIN DASHBOARD (/admin/*)

**Dashboard Home (/admin)**
- Platform-wide stats cards with trends:
  - Total Users, Total Products, Total Orders, Total Revenue
  - Pending Payouts, Pending KYC, Unread Messages, Active Chats
- Revenue analytics chart (daily/weekly/monthly toggle)
- Recent orders table with quick actions
- Notification center panel with real-time updates
- Quick action buttons
- New order alerts with sound
- User registration alerts

**Products Management (/admin/products)**
- Products table with all columns
- Add product dialog:
  - Name, SKU (auto-generate option), description (rich text)
  - Category dropdown
  - Base price, stock
  - Image URL input or upload
- Edit product dialog
- Delete product with confirmation
- Toggle active status
- Bulk import via CSV upload
- Category filter
- Search by name/SKU
- Product media manager (multiple images/videos)
- Sort by date, name, price

**Users Management (/admin/users)**
- Users table:
  - Avatar, Name, email, status badge, level badge, wallet balance, KYC status, last login, created date
- Search users by name/email
- Filter by status (pending/approved/rejected/suspended)
- Filter by level
- User actions:
  - Approve user
  - Reject user with reason
  - Suspend user
  - Change level (with reason, creates audit log)
  - View details dialog (full profile, orders, transactions)
  - Adjust wallet balance (credit/debit with reason)
  - Set commission override
  - Force logout
  - Reset password (generate or set custom, email option, copy to clipboard)
  - Delete user (with confirmation)
- Level change history viewer
- IP logs viewer per user
- Bulk approve users

**Orders Management (/admin/orders)**
- All orders table with full customer details (unmasked)
- Search by order number, customer name, email
- Filter by status, date range, affiliate
- Order details dialog:
  - Full customer info (unmasked)
  - Product details with image
  - Affiliate info
  - Status timeline with editor info
  - Payment proof viewer with download button
  - Update status dropdown with notes
  - Update/add payment link
  - Order chat with quick replies
  - Audit log for order chat
- Bulk order creation dialog
- Create single order dialog
- Export orders (CSV with all fields)
- Order status bulk update

**Wallet & Transactions (/admin/wallet)**
- All transactions table
- Filter by user, type, date range
- Affiliate wallets list with balances
- Adjust balance dialog:
  - Select user (searchable)
  - Credit or debit radio
  - Amount and reason (required)
  - Creates audit log
- Export transactions (CSV)
- Transaction type breakdown chart

**Payouts (/admin/payouts)**
- Pending payout requests table
- Payout details:
  - User info with avatar
  - Amount, payment method
  - Payment details (bank/UPI/PayPal/Crypto)
  - Status history timeline
- Actions:
  - Approve with notes
  - Reject with reason (required)
  - Mark as processing
  - Mark as completed
- Auto-payout configuration:
  - Enable/disable toggle
  - Threshold amount
  - Schedule (daily/weekly)
- Payout history table with filters
- Export payouts

**KYC Management (/admin/kyc)**
- Pending KYC submissions table
- KYC details dialog:
  - Personal info display
  - Document images (clickable to enlarge in lightbox)
  - Face photo
  - Document verification checklist
- Actions:
  - Approve
  - Reject with reason input (required)
- KYC history table with status filter
- Bulk approval option
- Download documents

**Chat Support (/admin/chat)**
- User conversations list with last message preview
- Search users
- Unread indicators with count
- Chat window:
  - Message history with timestamps
  - Quick replies selector (categorized)
  - Send message input
  - Mark all as read
  - Typing indicator
- Anonymous name display (from indian_names)
- Agent presence toggle (online/offline)
- Chat reassignment logs viewer
- Chat rating statistics

**IP Logs (/admin/ip-logs)**
- IP logs table:
  - User (with link), IP address, action type badge, location (city, region, country), timestamp
- Filter by user, action type, date range
- Search by IP address
- Export logs

**Crypto Payments (/admin/crypto-payments)**
- Pending crypto payments table
- Payment details:
  - User info
  - Wallet name, address
  - Amount, transaction hash
- Actions:
  - Verify payment
  - Reject with notes
- Payment history with status filter

**Reports (/admin/reports)**
- Date range selector
- Report types:
  - Orders report
  - Revenue report (with charts)
  - Affiliate performance (top earners)
  - Product performance (best sellers)
- Export options: CSV, PDF
- Charts and summaries:
  - Revenue by date (area chart)
  - Top affiliates (bar chart)
  - Top products (bar chart)
  - Order status breakdown (pie chart)
  - Commission distribution

**Settings (/admin/settings)**
Multiple settings sections with accordion:

1. **Branding:**
   - Platform name
   - Logo upload with preview
   - Favicon upload
   - Banner settings

2. **Commission:**
   - Default commission rate slider
   - Level-based rates (bronze/silver/gold/platinum/diamond)
   - Min/max selling percentage

3. **Payments:**
   - Minimum payout amount
   - Payment methods enabled toggles
   - Razorpay integration settings
   - Crypto wallets configuration:
     - Add/edit/delete wallets
     - Wallet name, network, address, QR code
   - USD wallet settings

4. **User Management:**
   - Auto user approval toggle
   - Auto credit on complete toggle
   - Default user level

5. **Content:**
   - FAQ items management (add/edit/delete/reorder)
   - Promo video URL
   - Landing page section toggles

6. **Notifications:**
   - Sound enabled toggle with preview
   - Sound file upload
   - Email notifications toggle
   - Support availability toggle

7. **Quick Replies:**
   - Manage order chat quick replies
   - Add/edit/delete replies
   - Categorize replies (general, payment, shipping, etc.)
   - Sort order

8. **Indian Names:**
   - Manage anonymous name pool
   - Add single or bulk names
   - Toggle active/inactive
   - Delete names

9. **Chat Reassignment:**
   - Enable/disable auto-reassignment
   - Timeout settings
   - Grace period settings

10. **Audit Logs:**
    - View all admin actions
    - Filter by type, admin, date
    - Export logs

---

## EDGE FUNCTIONS (16 Functions)

1. **ai-support-chat**
   - Uses Lovable AI gateway
   - Context about Afflux platform
   - Streaming responses
   - Rate limiting

2. **create-public-order**
   - Validate storefront product exists and is active
   - Validate affiliate user is approved
   - Create order with generated order number
   - Return order details

3. **create-first-admin**
   - Create initial admin user
   - Only works if no admin exists
   - Creates auth user and assigns admin role

4. **check-admin-exists**
   - Check if any admin user exists
   - Used for setup page logic

5. **manage-admin**
   - Admin management functions
   - Role assignments
   - Promote/demote users

6. **delete-user**
   - Safely delete user and all related data
   - Cascade delete orders, transactions, etc.

7. **admin-reset-password**
   - Reset user password (generate or custom)
   - Option to email new password to user
   - Requires admin authentication

8. **validate-ifsc**
   - Validate Indian bank IFSC codes
   - External API integration (Razorpay IFSC API)

9. **process-auto-payouts**
   - Check auto-payout settings
   - Find eligible users (balance > threshold)
   - Create payout records
   - Update wallet balances

10. **send-notification-email**
    - Email notifications for order updates
    - Admin notifications
    - Uses configured email service

11. **send-login-alert**
    - Alert users of new login
    - Include IP and location info

12. **send-chat-failure-notification**
    - Notify admins of chat failures

13. **chat-reassignment**
    - Auto-reassign inactive chats
    - Grace period handling

14. **agent-presence-update**
    - Update agent online status
    - Track active chat count

15. **confirm-user-email**
    - Confirm user email for admin

16. **cj-product-search**
    - CJ dropshipping product search integration

---

## IMPORTANT IMPLEMENTATION NOTES

### Security (CRITICAL)
- **NEVER** store roles in profiles table - use separate user_roles table
- Always use has_role() function for role checks
- Implement comprehensive RLS policies on ALL tables
- Mask customer data for affiliates using database function
- Protect profile fields trigger
- Rate limit public endpoints
- Validate file uploads (type: image/pdf, size: 10MB max)
- Never check admin status via localStorage - always server-side

### Commission System
- Bronze level: 80% of markup (selling_price - base_price)
- Silver level: 85% of markup
- Gold level: 90% of markup
- Platinum level: 95% of markup
- Diamond level: 100% of markup
- Individual overrides take priority
- Configurable via platform_settings

### Order Flow
```
pending_payment → paid_by_user → processing → completed
                                     ↓
                               cancelled (any stage)
```
- Affiliate can: update payment link, confirm payment with proof
- Admin can: update all statuses, view payment proofs
- Auto-credit wallet on completion (if enabled)

### KYC Flow
- Required for payouts
- Document validation rules:
  - Aadhaar: exactly 12 digits
  - PAN: 5 uppercase letters + 4 digits + 1 uppercase letter (e.g., ABCDE1234F)
- Camera capture for face photo with guide overlay
- Admin review required
- Can resubmit if rejected

### IP Logging
- Capture IP on login, logout
- Capture IP on significant actions (order, payout request)
- Store with geolocation data (city, region, country)
- Use multiple fallback IP detection services

### Real-time Features (Enable Supabase Realtime)
- chat_messages
- order_chat_messages
- orders (status updates)
- support_agent_presence
- notifications

### Responsive Design
- Mobile-first approach
- Collapsible sidebar on mobile
- Touch-friendly interfaces
- Responsive tables with horizontal scroll or card view on mobile
- Modal dialogs optimized for mobile
- Bottom navigation option for mobile

### Notification System
- Browser push notifications (with permission request)
- In-app toast notifications
- Sound notifications (configurable)
- Real-time order alerts for admins
- Real-time status updates for users

---

## PROMPT END

---

## Additional Setup Notes

After the project is created:

1. **First Admin User**: Navigate to /setup to create the first admin account

2. **Platform Settings**: Configure in Admin > Settings:
   - Platform name and logo
   - Commission rates for each level
   - FAQ items
   - Payment methods
   - Crypto wallets
   - Auto-approval settings

3. **Storage Buckets**: Create these buckets:
   - kyc-documents (private)
   - branding (public)
   - videos (public)
   - payout-documents (private)
   - payment-proofs (private)

4. **Indian Names Pool**: Add names in Admin > Settings > Indian Names for anonymous chat

5. **Quick Replies**: Add templates in Admin > Settings > Quick Replies for order chat

6. **Enable Realtime**: Run ALTER PUBLICATION supabase_realtime ADD TABLE for:
   - chat_messages
   - order_chat_messages
   - orders
   - support_agent_presence

7. **Configure Auth**: Enable auto-confirm email signups in Supabase Auth settings
